use base64::{engine::general_purpose, Engine as _};
use serde_json::{json, Value};
use std::path::Path;
use std::time::UNIX_EPOCH;
use crate::media_fs::resolve_safe_subpath;

#[tauri::command]
pub async fn create_media_folder(rel_path: String, folder_name: String) -> Result<(), String> {
    let clean: String = folder_name.trim().chars()
        .filter(|c| !['\\', '/', ':', '*', '?', '"', '<', '>', '|'].contains(c)).collect();
    if clean.is_empty() || clean == "." || clean == ".." { return Err("Некорректное имя папки".into()); }
    let dir = resolve_safe_subpath(&rel_path)?;
    tokio::fs::create_dir_all(dir.join(clean)).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn move_media_file(src_rel: String, dst_rel: String, file_name: String) -> Result<(), String> {
    let (src_dir, dst_dir) = (resolve_safe_subpath(&src_rel)?, resolve_safe_subpath(&dst_rel)?);
    let _ = tokio::fs::create_dir_all(&dst_dir).await;
    let safe_name = Path::new(&file_name).file_name().ok_or("Некорректное имя")?;
    let (src_png, dst_png) = (src_dir.join(safe_name), dst_dir.join(safe_name));
    tokio::fs::rename(&src_png, &dst_png).await.map_err(|e| e.to_string())?;
    if src_png.with_extension("json").exists() {
        let _ = tokio::fs::rename(src_png.with_extension("json"), dst_png.with_extension("json")).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn favorite_media_file(src_rel: String, file_name: String) -> Result<(), String> {
    let (src_dir, fav_dir) = (resolve_safe_subpath(&src_rel)?, resolve_safe_subpath("Избранное")?);
    let safe_name = Path::new(&file_name).file_name().ok_or("Некорректное имя")?;
    let (src_png, dst_png) = (src_dir.join(safe_name), fav_dir.join(safe_name));
    tokio::fs::copy(&src_png, &dst_png).await.map_err(|e| e.to_string())?;
    if src_png.with_extension("json").exists() {
        let _ = tokio::fs::copy(src_png.with_extension("json"), dst_png.with_extension("json")).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_media_file(rel_path: String, file_name: String) -> Result<(), String> {
    let dir = resolve_safe_subpath(&rel_path)?;
    let safe_name = Path::new(&file_name).file_name().ok_or("Некорректное имя")?;
    let png = dir.join(safe_name);
    let _ = tokio::fs::remove_file(&png).await;
    let _ = tokio::fs::remove_file(png.with_extension("json")).await;
    Ok(())
}

#[tauri::command]
pub async fn save_ref_history(data_url: String, orig_name: String) -> Result<(), String> {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};
    let dir = resolve_safe_subpath(".refs")?;
    let _ = tokio::fs::create_dir_all(&dir).await;
    let b64 = data_url.split_once(',').map(|x| x.1).unwrap_or(&data_url);
    let bytes = general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    let stem = format!("ref_{:016x}", hasher.finish());
    let png_path = dir.join(format!("{}.png", stem));
    tokio::fs::write(&png_path, &bytes).await.map_err(|e| e.to_string())?;
    let _ = tokio::fs::write(dir.join(format!("{}.json", stem)), json!({"name": orig_name}).to_string()).await;
    Ok(())
}

#[tauri::command]
pub async fn list_ref_history() -> Result<Vec<Value>, String> {
    let dir = resolve_safe_subpath(".refs")?;
    let mut items = Vec::new();
    if let Ok(mut rd) = tokio::fs::read_dir(&dir).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.ends_with(".png") {
                let modified = entry.metadata().await.ok().and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
                if let Ok(bytes) = tokio::fs::read(entry.path()).await {
                    let meta: Value = tokio::fs::read_to_string(entry.path().with_extension("json")).await.ok()
                        .and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_else(|| json!({}));
                    items.push(json!({
                        "file": name, "modified": modified,
                        "origName": meta["name"].as_str().unwrap_or(&name),
                        "src": format!("data:image/png;base64,{}", general_purpose::STANDARD.encode(&bytes))
                    }));
                }
            }
        }
    }
    items.sort_by(|a, b| b["modified"].as_u64().unwrap_or(0).cmp(&a["modified"].as_u64().unwrap_or(0)));
    items.truncate(40);
    Ok(items)
}

