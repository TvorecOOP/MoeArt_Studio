pub mod api;
pub mod auth;
pub mod bridge;
pub mod config;
pub mod db;
pub mod discovery;

use axum::Router;
use std::sync::Arc;
use tower_http::services::ServeDir;
use tower_http::cors::CorsLayer;

use crate::api::AppState;
use crate::config::Config;

pub async fn run() {
    let cfg = Config::from_env();
    std::fs::create_dir_all(&cfg.media_dir).ok();
    let db = db::open(&cfg.db_path);
    let state = Arc::new(AppState { db, cfg: cfg.clone() });

    let public_dir = std::env::var("PUBLIC_DIR").unwrap_or_else(|_| "public".into());
    let workflow_path = std::env::var("WORKFLOW_PATH").unwrap_or_else(|_| "sdxl_simple_example.json".into());

    let api_url = format!("http://127.0.0.1:{}", cfg.port);
    let comfy_url = std::env::var("COMFY_URL").unwrap_or_else(|_| "http://127.0.0.1:8188".into());
    let media_dir = cfg.media_dir.clone();
    tokio::spawn(async move {
        bridge::run(api_url, comfy_url, workflow_path, media_dir).await;
    });

    let app = Router::new()
        .merge(api::router(state.clone()))
        .fallback_service(ServeDir::new(public_dir))
        .layer(CorsLayer::permissive());

    let port = state.cfg.port;
    discovery::advertise(port);

    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{}", port)).await.unwrap();
    println!("[core] http://0.0.0.0:{}", port);
    axum::serve(listener, app).await.unwrap();
}

