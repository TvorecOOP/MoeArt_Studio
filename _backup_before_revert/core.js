export const $ = (id) => document.getElementById(id);

export function uiLog(level, msg) {
  const el = $("log");
  if (!el) return;
  const now = new Date().toTimeString().slice(0, 8);
  const div = document.createElement("div");
  div.className = "log-line";
  div.innerHTML = `<span style="color:#64748b">${now}.000</span> | <span class="lvl-${level}">${level.padEnd(5)}</span> | <span style="color:#94a3b8">UI    </span> | ${escapeHtml(String(msg))}`;
  el.appendChild(div);
  el.scrollTop = el.scrollHeight;
}

window.addEventListener("error", (e) => uiLog("ERR", `${e.message} (${e.filename?.split("/").pop()}:${e.lineno})`));
window.addEventListener("unhandledrejection", (e) => uiLog("ERR", `Promise: ${e.reason}`));

export async function tauriInvoke(cmd, args = {}) {
  const t = window["__TAURI__"];
  if (t?.core?.invoke) return await t.core.invoke(cmd, args);
  if (t?.invoke) return await t.invoke(cmd, args);
  throw new Error("Tauri API недоступен");
}

export function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export const sharedState = {
  seedLocked: false, lastUsedSeed: null, currentGalleryPath: "",
  detectedVramGb: 0, recommendedMaxBatch: 0,
};

export function updateSeedLockUi() {
  const btn = $("btn-seed-lock"), hint = $("seed-mode-hint");
  if (!btn || !hint) return;
  btn.classList.toggle("locked", sharedState.seedLocked);
  btn.textContent = sharedState.seedLocked ? "🔒" : "🔓";
  hint.textContent = sharedState.seedLocked ? "Зафиксировано" : "Случайное";
  hint.style.color = sharedState.seedLocked ? "#fb923c" : "#64748b";
}

export async function loadPartials() {
  const [leftRes, rightRes] = await Promise.all([
    fetch("/partials/left-drawer.html"),
    fetch("/partials/right-drawer.html"),
  ]);
  if (!leftRes.ok || !rightRes.ok) throw new Error(`Partials HTTP ${leftRes.status}/${rightRes.status}`);
  $("slot-left-drawer").innerHTML = await leftRes.text();
  $("slot-right-drawer").innerHTML = await rightRes.text();
}

document.addEventListener("contextmenu", (e) => {
  if (!e.target.closest("textarea, input, .gal-card, #lightbox")) e.preventDefault();
});

setTimeout(() => setComfyRunning(comfyRunning), 50);
