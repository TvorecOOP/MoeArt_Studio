use axum::{
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use std::sync::Arc;
use uuid::Uuid;

use super::{now_ms, require_session, AppState};

#[derive(Deserialize)]
pub struct GenReq { prompt: String, negative: Option<String> }

pub async fn generate(State(st): State<Arc<AppState>>, headers: HeaderMap, Json(req): Json<GenReq>) -> impl IntoResponse {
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
pub struct StatusQ { id: String }

pub async fn status(State(st): State<Arc<AppState>>, headers: HeaderMap, Query(q): Query<StatusQ>) -> impl IntoResponse {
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

pub async fn next_job(State(st): State<Arc<AppState>>) -> impl IntoResponse {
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
pub struct CompleteReq { id: String, image_file: Option<String>, error: Option<String> }

pub async fn complete(State(st): State<Arc<AppState>>, Json(req): Json<CompleteReq>) -> impl IntoResponse {
    let conn = st.db.lock().unwrap();
    let status = if req.error.is_some() { "error" } else { "done" };
    let _ = conn.execute(
        "UPDATE jobs SET status=?, image_file=?, error=?, updated_at=? WHERE id=?",
        rusqlite::params![status, req.image_file, req.error, now_ms(), req.id],
    );
    Json(serde_json::json!({"ok": true}))
}
