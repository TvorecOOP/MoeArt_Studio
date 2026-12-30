use base64::{engine::general_purpose, Engine as _};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub(crate) fn resolve_safe_subpath(rel: &str) -> Result<PathBuf, String> {
    let base = PathBuf::from(r"C:\Users\Admin\Desktop\Services\MoeArtStudio\media");
    let _ = std::fs::create_dir_all(&base);
    let _ = std::fs::create_dir_all(base.join("Избранное"));
    let mut target = base;
    for part in rel.replace('\\', "/").split('/') {
        let p = part.trim();
        if p.is_empty() || p == "." { continue; }
        if p == ".." || p.contains(':') { return Err("Недопустимый путь".into()); }
        target.push(p);
    }
    Ok(target)
}

#[tauri::command]
pub async fn list_media(rel_path: String) -> Result<Value, String> {
    let dir = resolve_safe_subpath(&rel_path)?;
    let _ = tokio::fs::create_dir_all(&dir).await;
    let (mut folders, mut files) = (Vec::new(), Vec::new());

    if let Ok(mut rd) = tokio::fs::read_dir(&dir).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            let name = entry.file_name().to_string_lossy().to_string();
            if let Ok(ft) = entry.file_type().await {
                if ft.is_dir() && !name.starts_with('.') {
                    folders.push(name);
                } else if ft.is_file() && name.to_lowercase().ends_with(".png") {
                    let modified = entry.metadata().await.ok().and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
                    let meta: Value = tokio::fs::read_to_string(entry.path().with_extension("json")).await.ok()
                        .and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_else(|| json!({}));
                    files.push(json!({ "name": name, "modified": modified, "meta": meta }));
                }
            }
        }
    }
    folders.sort_by(|a, b| match (a == "Избранное", b == "Избранное") {
        (true, _) => std::cmp::Ordering::Less,
        (_, true) => std::cmp::Ordering::Greater,
        _ => a.to_lowercase().cmp(&b.to_lowercase()),
    });
    files.sort_by(|a, b| b["modified"].as_u64().unwrap_or(0).cmp(&a["modified"].as_u64().unwrap_or(0)));
    Ok(json!({ "folders": folders, "files": files }))
}

#[tauri::command]
pub async fn read_media_b64(rel_path: String, file_name: String) -> Result<String, String> {
    let dir = resolve_safe_subpath(&rel_path)?;
    let safe_name = Path::new(&file_name).file_name().ok_or("Некорректное имя файла")?;
    let bytes = tokio::fs::read(dir.join(safe_name)).await.map_err(|e| e.to_string())?;
    Ok(format!("data:image/png;base64,{}", general_purpose::STANDARD.encode(&bytes)))
}

#[tauri::command]
pub fn open_media_folder() -> Result<(), String> {
    let dir = resolve_safe_subpath("")?;
    std::process::Command::new("explorer")
        .arg(dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
