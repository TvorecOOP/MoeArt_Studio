use std::env;

#[derive(Clone)]
pub struct Config {
    pub port: u16,
    pub db_path: String,
    pub media_dir: String,
    pub admin_login: String,
    pub admin_password_sha256: String,
    pub bridge_token: String,
}

impl Config {
    pub fn from_env() -> Self {
        Self {
            port: env::var("PORT").ok().and_then(|v| v.parse().ok()).unwrap_or(8000),
            db_path: env::var("DB_PATH").unwrap_or_else(|_| "moeart.db".into()),
            media_dir: env::var("MEDIA_DIR").unwrap_or_else(|_| "media".into()),
            admin_login: env::var("ADMIN_LOGIN").unwrap_or_else(|_| "admin".into()),
            admin_password_sha256: env::var("ADMIN_PASSWORD_SHA256")
                .unwrap_or_else(|_| "0b8d096323f33b55e51884e3c81bdafa97022d2186e48103b0a7fed2f964c359".into()),
            bridge_token: env::var("BRIDGE_TOKEN").unwrap_or_default(),
        }
    }
}

