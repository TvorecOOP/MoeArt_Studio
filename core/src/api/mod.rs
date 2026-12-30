mod auth;
mod devices;
mod jobs;
mod system;

use axum::{
    http::HeaderMap,
    routing::{get, post},
    Router,
};
use std::sync::Arc;

use crate::config::Config;
use crate::db::Db;

pub struct AppState {
    pub db: Db,
    pub cfg: Config,
}

pub fn router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/api/me", get(auth::me))
        .route("/api/login", post(auth::login))
        .route("/api/logout", post(auth::logout))
        .route("/api/generate", post(jobs::generate))
        .route("/api/status", get(jobs::status))
        .route("/api/next", get(jobs::next_job))
        .route("/api/complete", post(jobs::complete))
        .route("/api/register-base", post(system::register_base))
        .route("/api/devices", get(devices::devices))
        .route("/api/devices/block", post(devices::block_device))
        .route("/api/media/:file", get(system::media))
        .route("/api/comfy-log", get(system::comfy_log))
        .with_state(state)
}

pub(crate) fn now_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as i64
}

pub(crate) fn require_session(_state: &AppState, _headers: &HeaderMap) -> Option<String> {
    Some("local-admin".to_string())
}
