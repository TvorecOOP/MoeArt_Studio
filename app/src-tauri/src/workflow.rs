use serde_json::{json, Value};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};
use crate::logger::push_log;

pub struct GenParams {
    pub prompt: String, pub negative: String, pub model: Option<String>,
    pub width: u64, pub height: u64, pub batch_size: u64,
    pub steps: u64, pub cfg: f64, pub sampler: String, pub scheduler: String,
    pub seed: Option<i64>, pub ref_image_name: Option<String>,
    pub mask_image_name: Option<String>, pub denoise: f64,
}

pub async fn build_workflow(p: &GenParams) -> Result<(Value, u64), String> {
    let wf_path = if Path::new("sdxl_simple_example.json").exists() { "sdxl_simple_example.json" } else { r"C:\Users\Admin\Desktop\Services\MoeArtStudio\sdxl_simple_example.json" };
    let wf_raw = tokio::fs::read_to_string(wf_path).await.map_err(|e| format!("Ошибка чтения графа: {}", e))?;
    let mut wf: Value = serde_json::from_str(wf_raw.trim_start_matches('\u{feff}')).map_err(|e| format!("Ошибка JSON: {}", e))?;

    for id in ["6", "15"] { if let Some(v) = wf.get_mut(id).and_then(|n| n["inputs"].get_mut("text")) { *v = json!(p.prompt); } }
    for id in ["7", "16"] { if let Some(v) = wf.get_mut(id).and_then(|n| n["inputs"].get_mut("text")) { *v = json!(p.negative); } }
    let actual_seed: u64 = match p.seed {
        Some(s) if s >= 0 => s as u64,
        _ => SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos() as u64 % 1_000_000_000_000,
    };
    if let Some(v) = wf.get_mut("10").and_then(|n| n["inputs"].get_mut("noise_seed")) { *v = json!(actual_seed); }
    if let Some(ref m) = p.model {
        if !m.is_empty() {
            for id in ["4", "12"] { if let Some(v) = wf.get_mut(id).and_then(|n| n["inputs"].get_mut("ckpt_name")) { *v = json!(m); } }
        }
    }

    if let (Some(ref img_name), Some(ref mask_name)) = (&p.ref_image_name, &p.mask_image_name) {
        push_log("INFO", "INPAINT", format!("Режим Inpaint с маской: {} (denoise {:.2})", mask_name, p.denoise));

        wf["5"] = json!({ "class_type": "LoadImage", "inputs": { "image": img_name, "upload": "image" } });
        wf["30"] = json!({ "class_type": "ImageScale", "inputs": { "image": ["5", 0], "upscale_method": "lanczos", "width": p.width, "height": p.height, "crop": "center" } });
        wf["31"] = json!({ "class_type": "VAEEncode", "inputs": { "pixels": ["30", 0], "vae": ["4", 2] } });

        wf["32"] = json!({ "class_type": "LoadImageMask", "inputs": { "image": mask_name, "channel": "red", "upload": "image" } });
        wf["37"] = json!({ "class_type": "FeatherMask", "inputs": { "mask": ["32", 0], "left": 12, "top": 12, "right": 12, "bottom": 12 } });
        wf["33"] = json!({ "class_type": "SetLatentNoiseMask", "inputs": { "samples": ["31", 0], "mask": ["37", 0] } });

        wf["10"] = json!({
            "class_type": "KSampler",
            "inputs": {
                "seed": actual_seed,
                "steps": p.steps,
                "cfg": p.cfg,
                "sampler_name": p.sampler,
                "scheduler": p.scheduler,
                "denoise": p.denoise,
                "model": ["4", 0],
                "positive": ["6", 0],
                "negative": ["7", 0],
                "latent_image": ["33", 0]
            }
        });

        wf["17"] = json!({ "class_type": "VAEDecode", "inputs": { "samples": ["10", 0], "vae": ["4", 2] } });
        wf["38"] = json!({
            "class_type": "ImageCompositeMasked",
            "inputs": {
                "destination": ["30", 0],
                "source": ["17", 0],
                "mask": ["32", 0],
                "x": 0, "y": 0, "resize_source": false
            }
        });
        wf["19"] = json!({ "class_type": "SaveImage", "inputs": { "filename_prefix": "ComfyUI", "images": ["38", 0] } });

        if let Some(obj) = wf.as_object_mut() {
            for id in ["8", "9", "11", "12", "20", "21"] { obj.remove(id); }
        }

        return Ok((wf, actual_seed));
    }

    let mut start_step: u64 = 0;
    if let Some(ref img_name) = p.ref_image_name {
        push_log("INFO", "IMG2IMG", format!("Режим перерисовки фото: {} (denoise {:.2})", img_name, p.denoise));
        wf["5"] = json!({ "class_type": "LoadImage", "inputs": { "image": img_name, "upload": "image" } });
        wf["30"] = json!({ "class_type": "ImageScale", "inputs": { "image": ["5", 0], "upscale_method": "lanczos", "width": p.width, "height": p.height, "crop": "center" } });
        wf["31"] = json!({ "class_type": "VAEEncode", "inputs": { "pixels": ["30", 0], "vae": ["4", 2] } });
        if let Some(inputs) = wf.get_mut("10").and_then(|n| n.get_mut("inputs")) { inputs["latent_image"] = json!(["31", 0]); }
        start_step = ((p.steps as f64) * (1.0 - p.denoise.clamp(0.05, 1.0))).round() as u64;
    } else if let Some(inputs) = wf.get_mut("5").and_then(|n| n.get_mut("inputs")) {
        inputs["width"] = json!(p.width); inputs["height"] = json!(p.height); inputs["batch_size"] = json!(p.batch_size);
    }

    for id in ["20", "21"] { if let Some(v) = wf.get_mut(id).and_then(|n| n["inputs"].get_mut("value")) { *v = json!(p.steps); } }
    for id in ["10", "11"] {
        if let Some(inputs) = wf.get_mut(id).and_then(|n| n.get_mut("inputs")) {
            inputs["steps"] = json!(p.steps); inputs["end_at_step"] = json!(p.steps);
            inputs["cfg"] = json!(p.cfg); inputs["sampler_name"] = json!(p.sampler); inputs["scheduler"] = json!(p.scheduler);
        }
    }
    if let Some(inputs) = wf.get_mut("10").and_then(|n| n.get_mut("inputs")) { inputs["start_at_step"] = json!(start_step); }
    Ok((wf, actual_seed))
}

