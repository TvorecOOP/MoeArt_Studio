use base64::{engine::general_purpose, Engine as _};
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use crate::media_fs::resolve_safe_subpath;

fn image_hash_stem(image_data_url: &str) -> Result<String, String> {
    let b64 = image_data_url.split_once(',').map(|x| x.1).unwrap_or(image_data_url);
    let bytes = general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    Ok(format!("mask_{:016x}", hasher.finish()))
}

#[tauri::command]
pub async fn save_image_mask(image_data_url: String, mask_data_url: String) -> Result<(), String> {
    let dir = resolve_safe_subpath(".masks")?;
    let _ = tokio::fs::create_dir_all(&dir).await;
    let stem = image_hash_stem(&image_data_url)?;
    let b64 = mask_data_url.split_once(',').map(|x| x.1).unwrap_or(&mask_data_url);
    let bytes = general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    tokio::fs::write(dir.join(format!("{}.png", stem)), &bytes).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_image_mask(image_data_url: String) -> Result<Option<String>, String> {
    let dir = resolve_safe_subpath(".masks")?;
    let stem = image_hash_stem(&image_data_url)?;
    let path = dir.join(format!("{}.png", stem));
    if !path.exists() { return Ok(None); }
    let bytes = tokio::fs::read(&path).await.map_err(|e| e.to_string())?;
    Ok(Some(format!("data:image/png;base64,{}", general_purpose::STANDARD.encode(&bytes))))
}

#[tauri::command]
pub async fn delete_image_mask(image_data_url: String) -> Result<(), String> {
    let dir = resolve_safe_subpath(".masks")?;
    let stem = image_hash_stem(&image_data_url)?;
    let _ = tokio::fs::remove_file(dir.join(format!("{}.png", stem))).await;
    Ok(())
}
