export const $ = (id) => document.getElementById(id);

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
  seedLocked: false,
  lastUsedSeed: null,
  currentGalleryPath: "",
  detectedVramGb: 0,
  recommendedMaxBatch: 0,
};

export function updateSeedLockUi() {
  const btn = $("btn-seed-lock");
  const hint = $("seed-mode-hint");
  if (!btn || !hint) return;
  btn.classList.toggle("locked", sharedState.seedLocked);
  btn.textContent = sharedState.seedLocked ? "🔒" : "🔓";
  if (sharedState.seedLocked) {
    hint.textContent = "Зафиксировано";
    hint.style.color = "#fb923c";
  } else {
    hint.textContent = "Случайное";
    hint.style.color = "#64748b";
  }
}

export async function loadPartials() {
  const [leftHtml, rightHtml] = await Promise.all([
    fetch("/partials/left-drawer.html").then((r) => r.text()),
    fetch("/partials/right-drawer.html").then((r) => r.text()),
  ]);
  $("slot-left-drawer").innerHTML = leftHtml;
  $("slot-right-drawer").innerHTML = rightHtml;
}
