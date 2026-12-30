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
      if (el) { el.innerHTML = lines.map(formatLogLine).join(""); el.scrollTop = el.scrollHeight; }
    }
  } catch {}
}

export function bindLogCopyButtons() {
  $("btn-copy-app").onclick = async () => {
    const text = $("log")?.innerText || "";
    try {
      await navigator.clipboard.writeText(text);
      const orig = $("btn-copy-app").textContent;
      $("btn-copy-app").textContent = "Скопировано ✓";
      setTimeout(() => { $("btn-copy-app").textContent = orig; }, 1500);
    } catch {}
  };

  if ($("btn-copy-comfy")) {
    $("btn-copy-comfy").onclick = async () => {
      try {
        const text = await tauriInvoke("read_comfy_logs");
        await navigator.clipboard.writeText(text || "Лог пуст");
        const btn = $("btn-copy-comfy"), orig = btn.textContent;
        btn.textContent = "Лог сервера скопирован ✓";
        btn.style.borderColor = "#4ade80"; btn.style.color = "#4ade80";
        setTimeout(() => { btn.textContent = orig; btn.style.borderColor = ""; btn.style.color = ""; }, 1500);
      } catch {}
    };
  }
}
