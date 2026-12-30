use serde_json::{json, Value};
use std::path::PathBuf;
use crate::logger::push_log;

pub(crate) fn config_file_path() -> PathBuf {
    PathBuf::from(r"C:\Users\Admin\Desktop\Services\MoeArtStudio\app_settings.json")
}

pub(crate) fn load_saved_exe_path() -> String {
    if let Ok(raw) = std::fs::read_to_string(config_file_path()) {
        if let Ok(v) = serde_json::from_str::<Value>(&raw) {
            if let Some(p) = v.get("comfy_exe").and_then(|x| x.as_str()) {
                if !p.is_empty() {
                    return p.to_string();
                }
            }
        }
    }
    String::new()
}

pub(crate) fn save_exe_path(path: &str) {
    let mut cfg: Value = std::fs::read_to_string(config_file_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({}));
    cfg["comfy_exe"] = json!(path);
    let _ = std::fs::write(config_file_path(), serde_json::to_string_pretty(&cfg).unwrap_or_default());
}

#[tauri::command]
pub fn get_ui_settings() -> Value {
    std::fs::read_to_string(config_file_path())
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.get("ui").cloned())
        .unwrap_or_else(|| json!({}))
}

#[tauri::command]
pub fn save_ui_settings(ui: Value) -> Result<(), String> {
    let mut cfg: Value = std::fs::read_to_string(config_file_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({}));
    cfg["ui"] = ui;
    std::fs::write(config_file_path(), serde_json::to_string_pretty(&cfg).unwrap_or_default())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_comfy_exe() -> String {
    load_saved_exe_path()
}

#[tauri::command]
pub async fn pick_comfy_exe() -> Result<String, String> {
    push_log("INFO", "CFG", "Открытие диалога выбора исполняемого файла...");
    let file = rfd::AsyncFileDialog::new()
        .set_title("Выберите Comfy Desktop.exe или запускающий скрипт")
        .add_filter("Executable", &["exe", "bat", "cmd"])
        .pick_file()
        .await;

    if let Some(handle) = file {
        let path_str = handle.path().to_string_lossy().to_string();
        save_exe_path(&path_str);
        push_log("OK", "CFG", format!("Путь сохранён: {}", path_str));
        return Ok(path_str);
    }
    Err("Выбор отменён".into())
}
