# MoeArt Studio (Rust)

Локальная клиент-серверная архитектура:
- `core` — Rust-сервер (Axum + SQLite + mDNS + media)
- `bridge` — Rust-мост к ComfyUI
- `app` — Tauri (EXE для ноута, APK для телефона)
- `public` — общий фронт (HTML/CSS/JS)

## Сборка
cargo build --workspace
cargo run -p core
cargo run -p bridge
