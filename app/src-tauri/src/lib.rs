mod comfy_info;
mod comfy_logs;
mod comfy_proc;
mod comfy_upload;
mod config;
mod generate;
mod logger;
mod mask_ops;
mod media_fs;
mod media_ops;
mod workflow;

use comfy_info::*;
use comfy_logs::*;
use comfy_proc::*;
use config::*;
use generate::*;
use logger::*;
use mask_ops::*;
use media_fs::*;
use media_ops::*;

pub fn run() {
    push_log("INFO", "BOOT", "Инициализация ядра MoeArt Studio v0.1.0...");
    let saved = load_saved_exe_path();
    if saved.is_empty() { push_log("WARN", "CFG", "Путь к ComfyUI ещё не указан. Выберите .exe файл в интерфейсе."); }
    else { push_log("INFO", "CFG", format!("Загружен путь к ComfyUI: {}", saved)); }

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            start_comfy, stop_comfy, comfy_status, read_comfy_logs, generate_direct,
            get_app_logs, get_comfy_exe, pick_comfy_exe, get_models, get_ui_settings,
            save_ui_settings, get_vram_gb, interrupt_comfy, get_sampler_info,
            list_media, read_media_b64, open_media_folder, create_media_folder, move_media_file,
            favorite_media_file, delete_media_file, save_ref_history, list_ref_history, save_image_mask, load_image_mask, delete_image_mask
        ])
        .setup(|_app| {
            push_log("INFO", "NET", "Запуск фонового LAN-сервера (порт 8000)...");
            std::thread::spawn(|| {
                let rt = tokio::runtime::Runtime::new().unwrap();
                rt.block_on(async { moeart_core::run().await; });
            });
            push_log("OK", "BOOT", "Система готова к работе.");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

