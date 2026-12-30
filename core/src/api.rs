use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use std::sync::Arc;
use uuid::Uuid;

use crate::config::Config;
use crate::db::Db;
use crate::auth::sha256hex;

pub struct AppState {
    pub db: Db,
    pub cfg: Config,
}

pub fn router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/api/me", get(me))
        .route("/api/login", post(login))
        .route("/api/logout", post(logout))
        .route("/api/generate", post(generate))
        .route("/api/status", get(status))
        .route("/api/next", get(next_job))
        .route("/api/complete", post(complete))
        .route("/api/register-base", post(register_base))
        .route("/api/devices", get(devices))
        .route("/api/devices/block", post(block_device))
        .route("/api/media/:file", get(media))
        .route("/api/comfy-log", get(comfy_log))
        .with_state(state)
}

fn now_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as i64
}

fn cookie_sid(headers: &HeaderMap) -> Option<String> {
    let c = headers.get("cookie")?.to_str().ok()?;
    for part in c.split(';') {
        let p = part.trim();
        if let Some(v) = p.strip_prefix("sid=") {
            return Some(v.to_string());
        }
    }
    None
}

fn require_session(_state: &AppState, _headers: &HeaderMap) -> Option<String> {
    Some("local-admin".to_string())
}

async fn me(State(st): State<Arc<AppState>>, headers: HeaderMap) -> impl IntoResponse {
    match require_session(&st, &headers) {
        Some(sid) => Json(serde_json::json!({"ok": true, "sid": sid})).into_response(),
        None => (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error":"unauthorized"}))).into_response(),
    }
}

#[derive(Deserialize)]
struct LoginReq { login: String, password: String }

async fn login(State(st): State<Arc<AppState>>, Json(req): Json<LoginReq>) -> impl IntoResponse {
    if req.login != st.cfg.admin_login || sha256hex(&req.password) != st.cfg.admin_password_sha256 {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error":"bad credentials"}))).into_response();
    }
    let sid = Uuid::new_v4().to_string();
    let conn = st.db.lock().unwrap();
    let _ = conn.execute(
        "INSERT INTO sessions (id, login, ip, user_agent, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
        rusqlite::params![sid, req.login, "", "", now_ms(), now_ms()],
    );
    (
        StatusCode::OK,
        [(axum::http::header::SET_COOKIE, format!("sid={}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000", sid))],
        Json(serde_json::json!({"ok": true})),
    ).into_response()
}

async fn logout(State(st): State<Arc<AppState>>, headers: HeaderMap) -> impl IntoResponse {
    if let Some(sid) = cookie_sid(&headers) {
        let conn = st.db.lock().unwrap();
        let _ = conn.execute("UPDATE sessions SET revoked = 1 WHERE id = ?", rusqlite::params![sid]);
    }
    (
        StatusCode::OK,
        [(axum::http::header::SET_COOKIE, "sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0".to_string())],
        Json(serde_json::json!({"ok": true})),
    )
}

#[derive(Deserialize)]
struct GenReq { prompt: String, negative: Option<String> }

async fn generate(State(st): State<Arc<AppState>>, headers: HeaderMap, Json(req): Json<GenReq>) -> impl IntoResponse {
    if require_session(&st, &headers).is_none() {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error":"unauthorized"}))).into_response();
    }
    if req.prompt.trim().is_empty() {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({"error":"prompt required"}))).into_response();
    }
    let id = Uuid::new_v4().to_string();
    let conn = st.db.lock().unwrap();
    let _ = conn.execute(
        "INSERT INTO jobs (id, prompt, negative, status, created_at) VALUES (?, ?, ?, 'pending', ?)",
        rusqlite::params![id, req.prompt.trim(), req.negative.unwrap_or_default(), now_ms()],
    );
    Json(serde_json::json!({"id": id, "status": "pending"})).into_response()
}

#[derive(Deserialize)]
struct StatusQ { id: String }

async fn status(State(st): State<Arc<AppState>>, headers: HeaderMap, Query(q): Query<StatusQ>) -> impl IntoResponse {
    if require_session(&st, &headers).is_none() {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error":"unauthorized"}))).into_response();
    }
    let conn = st.db.lock().unwrap();
    let row: Option<(String, String, Option<String>, Option<String>)> = conn.query_row(
        "SELECT id, status, image_file, error FROM jobs WHERE id = ?",
        [&q.id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    ).ok();
    match row {
        Some((id, status, image_file, error)) => {
            let image_url = image_file.map(|f| format!("/api/media/{}", f));
            Json(serde_json::json!({"id": id, "status": status, "error": error, "imageUrl": image_url})).into_response()
        }
        None => (StatusCode::NOT_FOUND, Json(serde_json::json!({"error":"not found"}))).into_response(),
    }
}

async fn next_job(State(st): State<Arc<AppState>>) -> impl IntoResponse {
    let conn = st.db.lock().unwrap();
    let row: Option<(String, String, Option<String>)> = conn.query_row(
        "UPDATE jobs SET status='processing', updated_at=? WHERE id=(SELECT id FROM jobs WHERE status='pending' ORDER BY created_at ASC LIMIT 1) RETURNING id, prompt, negative",
        rusqlite::params![now_ms()],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    ).ok();
    match row {
        Some((id, prompt, negative)) => Json(serde_json::json!({"id": id, "prompt": prompt, "negative": negative.unwrap_or_default()})),
        None => Json(serde_json::json!({"empty": true})),
    }
}

#[derive(Deserialize)]
struct CompleteReq { id: String, image_file: Option<String>, error: Option<String> }

async fn complete(State(st): State<Arc<AppState>>, Json(req): Json<CompleteReq>) -> impl IntoResponse {
    let conn = st.db.lock().unwrap();
    let status = if req.error.is_some() { "error" } else { "done" };
    let _ = conn.execute(
        "UPDATE jobs SET status=?, image_file=?, error=?, updated_at=? WHERE id=?",
        rusqlite::params![status, req.image_file, req.error, now_ms(), req.id],
    );
    Json(serde_json::json!({"ok": true}))
}

#[derive(Deserialize)]
struct BaseReq { base: String }

async fn register_base(State(st): State<Arc<AppState>>, Json(req): Json<BaseReq>) -> impl IntoResponse {
    let conn = st.db.lock().unwrap();
    let _ = conn.execute(
        "INSERT INTO settings (key, value) VALUES ('tunnel_base', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params![req.base],
    );
    Json(serde_json::json!({"ok": true}))
}

async fn devices(State(st): State<Arc<AppState>>, headers: HeaderMap) -> impl IntoResponse {
    if require_session(&st, &headers).is_none() {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error":"unauthorized"}))).into_response();
    }
    let conn = st.db.lock().unwrap();
    let mut stmt = conn.prepare("SELECT id, name, fingerprint, last_seen, blocked FROM devices ORDER BY last_seen DESC").unwrap();
    let rows: Vec<serde_json::Value> = stmt.query_map([], |r| {
        Ok(serde_json::json!({
            "id": r.get::<_, String>(0)?,
            "name": r.get::<_, Option<String>>(1)?,
            "fingerprint": r.get::<_, Option<String>>(2)?,
            "last_seen": r.get::<_, Option<i64>>(3)?,
            "blocked": r.get::<_, i64>(4)? != 0,
        }))
    }).unwrap().filter_map(|x| x.ok()).collect();
    Json(serde_json::json!({"devices": rows})).into_response()
}

#[derive(Deserialize)]
struct BlockReq { id: String, blocked: bool }

async fn block_device(State(st): State<Arc<AppState>>, headers: HeaderMap, Json(req): Json<BlockReq>) -> impl IntoResponse {
    if require_session(&st, &headers).is_none() {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error":"unauthorized"}))).into_response();
    }
    let conn = st.db.lock().unwrap();
    let _ = conn.execute("UPDATE devices SET blocked = ? WHERE id = ?", rusqlite::params![if req.blocked {1} else {0}, req.id]);
    Json(serde_json::json!({"ok": true})).into_response()
}

async fn media(State(st): State<Arc<AppState>>, Path(file): Path<String>) -> impl IntoResponse {
    let path = std::path::Path::new(&st.cfg.media_dir).join(&file);
    match tokio::fs::read(&path).await {
        Ok(bytes) => (StatusCode::OK, bytes).into_response(),
        Err(_) => (StatusCode::NOT_FOUND, "not found").into_response(),
    }
}


async fn comfy_log() -> impl IntoResponse {
    let path = std::env::var("COMFY_LOG").unwrap_or_else(|_| "comfyui.log".into());
    match tokio::fs::read_to_string(&path).await {
        Ok(s) => {
            let lines: Vec<&str> = s.lines().rev().take(200).collect();
            let text: Vec<&str> = lines.into_iter().rev().collect();
            (StatusCode::OK, text.join("\n")).into_response()
        }
        Err(_) => (StatusCode::OK, "").into_response(),
    }
}

