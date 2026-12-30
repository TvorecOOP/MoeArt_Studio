use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use std::sync::Arc;

use super::AppState;

#[derive(Deserialize)]
pub struct BaseReq { base: String }

pub async fn register_base(State(st): State<Arc<AppState>>, Json(req): Json<BaseReq>) -> impl IntoResponse {
    let conn = st.db.lock().unwrap();
    let _ = conn.execute(
        "INSERT INTO settings (key, value) VALUES ('tunnel_base', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params![req.base],
    );
    Json(serde_json::json!({"ok": true}))
}

pub async fn media(State(st): State<Arc<AppState>>, Path(file): Path<String>) -> impl IntoResponse {
    let path = std::path::Path::new(&st.cfg.media_dir).join(&file);
    match tokio::fs::read(&path).await {
        Ok(bytes) => (StatusCode::OK, bytes).into_response(),
        Err(_) => (StatusCode::NOT_FOUND, "not found").into_response(),
    }
}

pub async fn comfy_log() -> impl IntoResponse {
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
