use base64::{engine::general_purpose, Engine as _};
use reqwest::{multipart, Client};
use serde_json::Value;
use std::time::{SystemTime, UNIX_EPOCH};

pub async fn upload_ref_to_comfy(client: &Client, comfy_url: &str, data_url: &str) -> Result<String, String> {
    let b64 = data_url.split_once(',').map(|x| x.1).unwrap_or(data_url);
    let bytes = general_purpose::STANDARD.decode(b64).map_err(|e| format!("Ошибка декодирования фото: {}", e))?;
    let ts = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
    let filename = format!("moeart_ref_{}.png", ts);

    let part = multipart::Part::bytes(bytes)
        .file_name(filename.clone())
        .mime_str("image/png")
        .map_err(|e| e.to_string())?;
    let form = multipart::Form::new()
        .part("image", part)
        .text("overwrite", "true");

    let resp: Value = client
        .post(format!("{}/api/upload/image", comfy_url))
        .multipart(form)
        .send().await.map_err(|e| format!("Сбой загрузки фото в ComfyUI: {}", e))?
        .json().await.map_err(|e| e.to_string())?;

    resp["name"]
        .as_str()
        .map(|s| s.to_string())
        .ok_or_else(|| format!("ComfyUI не вернул имя загруженного файла: {}", resp))
}
