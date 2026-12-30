use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use std::sync::Arc;

use super::{require_session, AppState};

pub async fn devices(State(st): State<Arc<AppState>>, headers: HeaderMap) -> impl IntoResponse {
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
pub struct BlockReq { id: String, blocked: bool }

pub async fn block_device(State(st): State<Arc<AppState>>, headers: HeaderMap, Json(req): Json<BlockReq>) -> impl IntoResponse {
    if require_session(&st, &headers).is_none() {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error":"unauthorized"}))).into_response();
    }
    let conn = st.db.lock().unwrap();
    let _ = conn.execute("UPDATE devices SET blocked = ? WHERE id = ?", rusqlite::params![if req.blocked {1} else {0}, req.id]);
    Json(serde_json::json!({"ok": true})).into_response()
}
