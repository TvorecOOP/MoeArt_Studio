use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use std::sync::Arc;
use uuid::Uuid;

use super::{now_ms, require_session, AppState};
use crate::auth::sha256hex;

fn cookie_sid(headers: &HeaderMap) -> Option<String> {
    let c = headers.get("cookie")?.to_str().ok()?;
    for part in c.split(';') {
        if let Some(v) = part.trim().strip_prefix("sid=") {
            return Some(v.to_string());
        }
    }
    None
}

pub async fn me(State(st): State<Arc<AppState>>, headers: HeaderMap) -> impl IntoResponse {
    match require_session(&st, &headers) {
        Some(sid) => Json(serde_json::json!({"ok": true, "sid": sid})).into_response(),
        None => (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error":"unauthorized"}))).into_response(),
    }
}

#[derive(Deserialize)]
pub struct LoginReq { login: String, password: String }

pub async fn login(State(st): State<Arc<AppState>>, Json(req): Json<LoginReq>) -> impl IntoResponse {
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

pub async fn logout(State(st): State<Arc<AppState>>, headers: HeaderMap) -> impl IntoResponse {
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
