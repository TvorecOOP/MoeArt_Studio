mod api;
mod auth;
mod config;
mod db;
mod discovery;

use axum::Router;
use std::sync::Arc;
use tower_http::services::ServeDir;

use crate::api::AppState;
use crate::config::Config;

#[tokio::main]
async fn main() {
    let cfg = Config::from_env();
    std::fs::create_dir_all(&cfg.media_dir).ok();
    let db = db::open(&cfg.db_path);
    let state = Arc::new(AppState { db, cfg });

    let public_dir = std::env::var("PUBLIC_DIR").unwrap_or_else(|_| "public".into());

    let app = Router::new()
        .merge(api::router(state.clone()))
        .fallback_service(ServeDir::new(public_dir))
        ;

    let port = state.cfg.port;
    discovery::advertise(port);

    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{}", port)).await.unwrap();
    println!("[core] http://0.0.0.0:{}", port);
    axum::serve(listener, app).await.unwrap();
}
