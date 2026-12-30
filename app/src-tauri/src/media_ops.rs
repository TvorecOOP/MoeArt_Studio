use std::path::Path;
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
