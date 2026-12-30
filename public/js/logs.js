import { $, tauriInvoke, escapeHtml } from "./core.js";

function formatLogLine(line) {
  const parts = line.split(" | ");
  if (parts.length >= 4) {
    const [time, lvl, mod, ...rest] = parts;
    const cleanLvl = lvl.trim();
    const msg = escapeHtml(rest.join(" | "));
    return '<div class="log-line"><span style="color:#64748b">' + time + '</span> | <span class="lvl-' + cleanLvl + '">' + lvl + '</span> | <span style="color:#94a3b8">' + mod + '</span> | ' + msg + '</div>';
  }
  return '<div class="log-line">' + escapeHtml(line) + '</div>';
}

let lastAppLogCount = 0;
export async function pollAppLogs() {
  try {
    const lines = await tauriInvoke("get_app_logs");
    if (Array.isArray(lines) && lines.length !== lastAppLogCount) {
      lastAppLogCount = lines.length;
      const el = $("log");
      el.innerHTML = lines.map(formatLogLine).join("");
      el.scrollTop = el.scrollHeight;
    }
  } catch {}
}

let lastComfyLogText = "";
export async function pollComfyLog() {
  try {
    const text = await tauriInvoke("read_comfy_logs");
    if (text && text !== lastComfyLogText) {
      lastComfyLogText = text;
      const translated = text
        .replace("=== COMFYUI LIVE TELEMETRY", "=== ЖИВАЯ ТЕЛЕМЕТРИЯ COMFYUI")
        .replace("VRAM свободно:", "Видеопамять свободно:");
      const el = $("comfy-log");
      el.textContent = translated;
      el.scrollTop = el.scrollHeight;
    }
  } catch {}
}

export function bindLogCopyButtons() {
  [
    ["btn-copy-app", "log"],
    ["btn-copy-comfy", "comfy-log"],
  ].forEach(([btnId, sourceId]) => {
    $(btnId).onclick = async () => {
      const text = $(sourceId).innerText || "";
      try {
        await navigator.clipboard.writeText(text);
        const orig = $(btnId).textContent;
        $(btnId).textContent = "Скопировано ✓";
        setTimeout(() => { $(btnId).textContent = orig; }, 1500);
      } catch {}
    };
  });
}

export function updateConnectedDevices(list = []) {
  const sel = $("sel-devices");
  const lbl = $("devices-label");
  if (!sel || !lbl) return;
  lbl.textContent = "📱 Устройства (" + list.length + "):";
  sel.innerHTML = "";
  if (list.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Нет подключённых устройств";
    sel.appendChild(opt);
  } else {
    list.forEach((dev) => {
      const opt = document.createElement("option");
      opt.value = dev.id || dev.ip || dev;
      opt.textContent = dev.name ? (dev.name + " (" + dev.ip + ")") : String(dev);
      sel.appendChild(opt);
    });
  }
}
