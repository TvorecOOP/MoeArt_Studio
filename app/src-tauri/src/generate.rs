use base64::{engine::general_purpose, Engine as _};
use reqwest::Client;
use serde_json::{json, Value};
use std::time::Duration;
use crate::comfy_upload::upload_ref_to_comfy;
use crate::logger::push_log;
use crate::media_fs::resolve_safe_subpath;
use crate::workflow::{build_workflow, GenParams};

#[tauri::command]
pub async fn generate_direct(
    prompt: String, negative: String, model: Option<String>,
    width: Option<u64>, height: Option<u64>, batch_size: Option<u64>,
    steps: Option<u64>, cfg: Option<f64>, sampler: Option<String>,
    scheduler: Option<String>, seed: Option<i64>, save_rel_path: Option<String>,
    ref_image_b64: Option<String>, mask_image_b64: Option<String>, denoise: Option<f64>,
) -> Result<Value, String> {
    let client = Client::builder().timeout(Duration::from_secs(600)).build().map_err(|e| e.to_string())?;
    let comfy_url = "http://127.0.0.1:8188";

    let has_ref = ref_image_b64.as_ref().map(|s| !s.trim().is_empty()).unwrap_or(false);
    let has_mask = mask_image_b64.as_ref().map(|s| !s.trim().is_empty()).unwrap_or(false);
    let mode_tag = match (has_ref, has_mask) {
        (true, true) => "INPAINT (Фото + Маска)",
        (true, false) => "IMG2IMG (Только фото)",
        _ => "TXT2IMG (С нуля)",
    };
    push_log("INFO", "MODE", format!("Режим запуска: {} | ref={} байт | mask={} байт",
        mode_tag,
        ref_image_b64.as_ref().map(|s| s.len()).unwrap_or(0),
        mask_image_b64.as_ref().map(|s| s.len()).unwrap_or(0)
    ));

    let ref_image_name = match ref_image_b64 {
        Some(ref data) if !data.trim().is_empty() => {
            push_log("NET", "UPLOAD", "Загрузка исходного фото в ComfyUI...");
            let uploaded = upload_ref_to_comfy(&client, comfy_url, data).await?;
            push_log("OK", "UPLOAD", format!("Исходник загружен как: {}", uploaded));
            Some(uploaded)
        }
        _ => None,
    };
    let mask_image_name = match (&ref_image_name, mask_image_b64) {
        (Some(_), Some(ref mdata)) if !mdata.trim().is_empty() => {
            push_log("NET", "UPLOAD", "Загрузка маски Inpaint в ComfyUI...");
            let uploaded = upload_ref_to_comfy(&client, comfy_url, mdata).await?;
            push_log("OK", "UPLOAD", format!("Маска загружена как: {}", uploaded));
            Some(uploaded)
        }
        _ => None,
    };

    let p = GenParams {
        prompt, negative, model, width: width.unwrap_or(832), height: height.unwrap_or(1216),
        batch_size: batch_size.unwrap_or(1).max(1), steps: steps.unwrap_or(28).clamp(5, 60),
        cfg: cfg.unwrap_or(5.0).clamp(1.0, 20.0), sampler: sampler.unwrap_or_else(|| "euler_ancestral".into()),
        scheduler: scheduler.unwrap_or_else(|| "normal".into()), seed, ref_image_name, mask_image_name,
        denoise: denoise.unwrap_or(0.60).clamp(0.10, 1.0),
    };

    let (wf, actual_seed) = build_workflow(&p).await?;
    push_log("INFO", "PARAMS", format!("{}x{} | Шаги: {} | CFG: {:.1} | Denoise: {:.2} | {}/{} | Seed: {}", p.width, p.height, p.steps, p.cfg, p.denoise, p.sampler, p.scheduler, actual_seed));

    let resp: Value = client.post(format!("{}/prompt", comfy_url)).json(&json!({"prompt": wf, "client_id": "moeart-desktop"})).send().await.map_err(|e| e.to_string())?.json().await.map_err(|e| e.to_string())?;
    let prompt_id = resp["prompt_id"].as_str().ok_or_else(|| format!("Ошибка ComfyUI: {}", resp))?.to_string();
    push_log("OK", "QUEUE", format!("Задача в очереди. ID: {}", prompt_id));

    for i in 1..300 {
        tokio::time::sleep(Duration::from_secs(1)).await;
        let hist: Value = client.get(format!("{}/history/{}", comfy_url, prompt_id)).send().await.map_err(|e| e.to_string())?.json().await.map_err(|e| e.to_string())?;
        if let Some(entry) = hist.get(&prompt_id) {
            push_log("OK", "RENDER", format!("Рендер завершен за {} сек. Загрузка...", i));
            let node = entry["outputs"].get("19").or_else(|| entry["outputs"].as_object().and_then(|o| o.values().next())).ok_or("Нет выходной ноды")?;
            let images_arr = node["images"].as_array().ok_or("Нет массива images")?;
            let target_dir = resolve_safe_subpath(save_rel_path.as_deref().unwrap_or(""))?;
            let _ = tokio::fs::create_dir_all(&target_dir).await;
            let mut results_b64 = Vec::new();
            let meta_json = json!({ "width": p.width, "height": p.height, "modelName": p.model.as_deref().unwrap_or("По умолчанию"), "steps": p.steps, "cfg": p.cfg, "sampler": p.sampler, "scheduler": p.scheduler, "seed": actual_seed, "prompt": p.prompt, "negative": p.negative });
            for (idx, img) in images_arr.iter().enumerate() {
                let filename = img["filename"].as_str().unwrap_or_default();
                if filename.is_empty() { continue; }
                let url = format!("{}/view?filename={}&subfolder={}&type={}", comfy_url, filename, img["subfolder"].as_str().unwrap_or(""), img["type"].as_str().unwrap_or("output"));
                let bytes = client.get(&url).send().await.map_err(|e| e.to_string())?.bytes().await.map_err(|e| e.to_string())?;
                let date_prefix = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S").to_string();
                let file_tag = if images_arr.len() > 1 { format!("{}_{}_{}", date_prefix, prompt_id, idx + 1) } else { format!("{}_{}", date_prefix, prompt_id) };
                let out_path = target_dir.join(format!("{}.png", file_tag));
                tokio::fs::write(&out_path, &bytes).await.map_err(|e| e.to_string())?;
                let _ = tokio::fs::write(out_path.with_extension("json"), serde_json::to_string(&meta_json).unwrap_or_default()).await;
                push_log("OK", "DISK", format!("Сохранено: {}.png ({} КБ)", file_tag, bytes.len() / 1024));
                results_b64.push(format!("data:image/png;base64,{}", general_purpose::STANDARD.encode(&bytes)));
            }
            return Ok(json!({ "images": results_b64, "seed": actual_seed }));
        }
        if i % 3 == 0 { push_log("WAIT", "GPU", format!("Сэмплирование KSampler... {} сек", i)); }
    }
    Err("Таймаут генерации".into())
}
