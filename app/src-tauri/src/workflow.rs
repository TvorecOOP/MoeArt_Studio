use serde_json::{json, Value};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};
use crate::logger::push_log;

pub struct GenParams {
    pub prompt: String,
    pub negative: String,
    pub model: Option<String>,
    pub width: u64,
    pub height: u64,
    pub batch_size: u64,
    pub steps: u64,
    pub cfg: f64,
    pub sampler: String,
    pub scheduler: String,
    pub seed: Option<i64>,
}

pub async fn build_workflow(p: &GenParams) -> Result<(Value, u64), String> {
    push_log("INFO", "WORK", "Загрузка графа sdxl_simple_example.json...");
    let wf_path = if Path::new("sdxl_simple_example.json").exists() {
        "sdxl_simple_example.json".to_string()
    } else {
        r"C:\Users\Admin\Desktop\Services\MoeArtStudio\sdxl_simple_example.json".to_string()
    };

    let wf_raw = tokio::fs::read_to_string(&wf_path).await.map_err(|e| {
        let err = format!("Не удалось открыть {}: {}", wf_path, e);
        push_log("ERR", "FS", &err);
        err
    })?;

    let mut wf: Value = serde_json::from_str(wf_raw.trim_start_matches('\u{feff}')).map_err(|e| {
        let err = format!("Ошибка парсинга JSON: {}", e);
        push_log("ERR", "JSON", &err);
        err
    })?;

    for id in ["6", "15"] {
        if let Some(v) = wf.get_mut(id).and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("text")) { *v = json!(p.prompt); }
    }
    for id in ["7", "16"] {
        if let Some(v) = wf.get_mut(id).and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("text")) { *v = json!(p.negative); }
    }

    let actual_seed: u64 = match p.seed {
        Some(s) if s >= 0 => s as u64,
        _ => SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos() as u64 % 1_000_000_000_000,
    };
    if let Some(v) = wf.get_mut("10").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("noise_seed")) {
        *v = json!(actual_seed);
    }
    if let Some(ref m) = p.model {
        if !m.is_empty() {
            for id in ["4", "12"] {
                if let Some(v) = wf.get_mut(id).and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("ckpt_name")) { *v = json!(m); }
            }
        }
    }
    if let Some(inputs) = wf.get_mut("5").and_then(|n| n.get_mut("inputs")) {
        inputs["width"] = json!(p.width);
        inputs["height"] = json!(p.height);
        inputs["batch_size"] = json!(p.batch_size);
    }
    for id in ["20", "21"] {
        if let Some(v) = wf.get_mut(id).and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("value")) { *v = json!(p.steps); }
    }
    for id in ["10", "11"] {
        if let Some(inputs) = wf.get_mut(id).and_then(|n| n.get_mut("inputs")) {
            inputs["steps"] = json!(p.steps);
            inputs["end_at_step"] = json!(p.steps);
            inputs["cfg"] = json!(p.cfg);
            inputs["sampler_name"] = json!(p.sampler);
            inputs["scheduler"] = json!(p.scheduler);
        }
    }
    Ok((wf, actual_seed))
}
