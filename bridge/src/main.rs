use reqwest::Client;
use serde_json::{json, Value};
use std::time::Duration;

const API_URL: &str = "http://127.0.0.1:8000";
const COMFY_URL: &str = "http://127.0.0.1:8188";

#[tokio::main]
async fn main() {
    let client = Client::builder().timeout(Duration::from_secs(600)).build().unwrap();
    loop {
        let job: Value = match client.get(format!("{}/api/next", API_URL)).send().await {
            Ok(r) => r.json().await.unwrap_or(json!({"empty": true})),
            Err(_) => { tokio::time::sleep(Duration::from_secs(3)).await; continue; }
        };
        if job.get("empty").and_then(|v| v.as_bool()).unwrap_or(true) {
            tokio::time::sleep(Duration::from_secs(3)).await;
            continue;
        }
        let id = job["id"].as_str().unwrap_or("").to_string();
        let prompt = job["prompt"].as_str().unwrap_or("").to_string();
        let negative = job["negative"].as_str().unwrap_or("").to_string();
        println!("[job] {} prompt={}", &id[..id.len().min(8)], prompt);

        match generate(&client, &prompt, &negative).await {
            Ok(file) => {
                let _ = client.post(format!("{}/api/complete", API_URL))
                    .json(&json!({"id": id, "image_file": file}))
                    .send().await;
            }
            Err(e) => {
                let _ = client.post(format!("{}/api/complete", API_URL))
                    .json(&json!({"id": id, "error": e.to_string()}))
                    .send().await;
            }
        }
    }
}

async fn generate(client: &Client, prompt: &str, negative: &str) -> Result<String, Box<dyn std::error::Error>> {
    let wf_raw = std::fs::read_to_string("sdxl_simple_example.json")?;
    let mut wf: Value = serde_json::from_str(&wf_raw)?;
    // подставляем prompt/negative в ноды 6/15 (positive) и 7/16 (negative)
    if let Some(v) = wf.get_mut("6").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("text")) { *v = json!(prompt); }
    if let Some(v) = wf.get_mut("15").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("text")) { *v = json!(prompt); }
    if let Some(v) = wf.get_mut("7").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("text")) { *v = json!(negative); }
    if let Some(v) = wf.get_mut("16").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("text")) { *v = json!(negative); }
    if let Some(v) = wf.get_mut("10").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("noise_seed")) {
        *v = json!(rand_seed());
    }

    let resp: Value = client.post(format!("{}/prompt", COMFY_URL)).json(&json!({"prompt": wf, "client_id": "moeart-bridge"})).send().await?.json().await?;
    let prompt_id = resp["prompt_id"].as_str().ok_or("no prompt_id")?.to_string();

    let mut entry = None;
    for _ in 0..300 {
        tokio::time::sleep(Duration::from_secs(2)).await;
        let hist: Value = client.get(format!("{}/history/{}", COMFY_URL, prompt_id)).send().await?.json().await?;
        if let Some(v) = hist.get(&prompt_id) {
            entry = Some(v.clone());
            break;
        }
    }
    let entry = entry.ok_or("timeout")?;
    let outputs = entry.get("outputs").ok_or("no outputs")?;
    let first_node = outputs.as_object().and_then(|o| o.values().next()).ok_or("no node")?;
    let img = &first_node["images"][0];
    let filename = img["filename"].as_str().ok_or("no filename")?.to_string();
    let subfolder = img["subfolder"].as_str().unwrap_or("");
    let _type = img["type"].as_str().unwrap_or("output");
    let url = format!("{}/view?filename={}&subfolder={}&type={}", COMFY_URL, filename, subfolder, _type);
    let bytes = client.get(url).send().await?.bytes().await?;
    std::fs::create_dir_all("media")?;
    let out_name = format!("{}.png", prompt_id);
    std::fs::write(std::path::Path::new("media").join(&out_name), &bytes)?;
    Ok(out_name)
}

fn rand_seed() -> u64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    let t = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos() as u64;
    t % 1_000_000_000
}
