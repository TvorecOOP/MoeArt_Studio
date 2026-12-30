use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

static APP_LOGS: Mutex<Option<VecDeque<String>>> = Mutex::new(None);

pub(crate) fn push_log(level: &str, module: &str, msg: impl AsRef<str>) {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let total_secs = now.as_secs() % 86400;
    let h = (total_secs / 3600 + 3) % 24;
    let m = (total_secs % 3600) / 60;
    let s = total_secs % 60;
    let ms = now.subsec_millis();
    let line = format!("{:02}:{:02}:{:02}.{:03} | {:<5} | {:<6} | {}", h, m, s, ms, level, module, msg.as_ref());

    if let Ok(mut guard) = APP_LOGS.lock() {
        let queue = guard.get_or_insert_with(|| VecDeque::with_capacity(300));
        if queue.len() >= 300 {
            queue.pop_front();
        }
        queue.push_back(line);
    }
}

#[tauri::command]
pub fn get_app_logs() -> Vec<String> {
    if let Ok(guard) = APP_LOGS.lock() {
        if let Some(queue) = guard.as_ref() {
            return queue.iter().cloned().collect();
        }
    }
    vec![]
}
