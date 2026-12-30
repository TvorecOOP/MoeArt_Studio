use reqwest::Client;
use serde_json::{json, Value};
use std::time::Duration;
use crate::logger::push_log;

const COMFY_HOST: &str = "http://127.0.0.1:8188";

#[tauri::command]
pub async fn get_vram_gb() -> Result<u64, String> {
    let client = Client::builder().timeout(Duration::from_secs(2)).build().map_err(|e| e.to_string())?;
    let stats: Value = client
        .get(format!("{}/system_stats", COMFY_HOST))
        .send().await.map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let vram_bytes = stats["devices"][0]["vram_total"].as_u64().unwrap_or(0);
    let gb = (vram_bytes as f64 / (1024.0 * 1024.0 * 1024.0)).round() as u64;
    Ok(gb)
}

#[tauri::command]
pub async fn interrupt_comfy() -> Result<String, String> {
    push_log("WARN", "COMFY", "Отправка сигнала прерывания генерации (POST /interrupt)...");
    let client = Client::builder().timeout(Duration::from_secs(3)).build().map_err(|e| e.to_string())?;
    let _ = client.post(format!("{}/interrupt", COMFY_HOST)).send().await;
    let _ = client.post(format!("{}/queue", COMFY_HOST)).json(&json!({"clear": true})).send().await;
    push_log("OK", "COMFY", "Сигнал прерывания принят сервером.");
    Ok("interrupted".into())
}

#[tauri::command]
pub async fn get_sampler_info() -> Result<Value, String> {
    let client = Client::builder().timeout(Duration::from_secs(3)).build().map_err(|e| e.to_string())?;
    let resp: Value = client
        .get(format!("{}/object_info/KSamplerAdvanced", COMFY_HOST))
        .send().await.map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let samplers = resp["KSamplerAdvanced"]["input"]["required"]["sampler_name"][0].clone();
    let schedulers = resp["KSamplerAdvanced"]["input"]["required"]["scheduler"][0].clone();
    Ok(json!({ "samplers": samplers, "schedulers": schedulers }))
}

#[tauri::command]
pub async fn get_models() -> Result<Vec<String>, String> {
    let client = Client::builder().timeout(Duration::from_secs(3)).build().map_err(|e| e.to_string())?;
    let resp: Value = client
        .get(format!("{}/object_info/CheckpointLoaderSimple", COMFY_HOST))
        .send().await.map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let mut list = Vec::new();
    if let Some(arr) = resp["CheckpointLoaderSimple"]["input"]["required"]["ckpt_name"][0].as_array() {
        for item in arr {
            if let Some(s) = item.as_str() {
                list.push(s.to_string());
            }
        }
    }
    Ok(list)
}
