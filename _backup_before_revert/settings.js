import { $, tauriInvoke, sharedState, updateSeedLockUi } from "./core.js";

export const uiState = {
  lastModel: "", resByModel: {}, stepsByModel: {}, cfgByModel: {},
  samplerByModel: {}, schedulerByModel: {}, batchSize: 1, lastGalleryPath: "",
};

let settingsReady = false;

export function updateBatchWarning() {
  const val = parseInt($("inp-batch").value, 10) || 1, warnEl = $("batch-warn");
  if (!warnEl) return;
  if (sharedState.recommendedMaxBatch > 0 && val > sharedState.recommendedMaxBatch) {
    warnEl.textContent = `⚠ Не рекомендуется: для ${sharedState.detectedVramGb} ГБ VRAM оптимально до ${sharedState.recommendedMaxBatch} шт. подряд (повышенный нагрев и нагрузка на ноутбук).`;
    warnEl.style.display = "block";
  } else warnEl.style.display = "none";
}

export async function detectGpuLimit() {
  if (sharedState.detectedVramGb > 0) return;
  try {
    const gb = await tauriInvoke("get_vram_gb");
    if (gb > 0) {
      sharedState.detectedVramGb = gb;
      sharedState.recommendedMaxBatch = Math.max(1, Math.floor(gb / 4));
      $("vram-hint").textContent = `${gb} ГБ (макс. ${sharedState.recommendedMaxBatch})`;
      $("vram-hint").style.color = "#4ade80";
      updateBatchWarning();
    }
  } catch {}
}

export function syncPresetHighlight(w, h) {
  document.querySelectorAll(".preset-btn:not(.step-preset)").forEach((b) => b.classList.toggle("active", Number(b.dataset.w) === Number(w) && Number(b.dataset.h) === Number(h)));
}

export function syncStepsHighlight(s) {
  $("steps-val").textContent = s;
  document.querySelectorAll(".step-preset").forEach((b) => b.classList.toggle("active", Number(b.dataset.s) === Number(s)));
}

export function applySettingsForModel(modelKey) {
  const key = modelKey || "__default__", res = uiState.resByModel[key];
  const w = res?.width || 832, h = res?.height || 1216, s = uiState.stepsByModel[key] || 28, c = uiState.cfgByModel[key] || 5.0;
  $("inp-width").value = w; $("inp-height").value = h; syncPresetHighlight(w, h);
  $("inp-steps").value = s; syncStepsHighlight(s);
  $("inp-cfg").value = c; $("cfg-val").textContent = Number(c).toFixed(1);
  const smp = uiState.samplerByModel[key] || "euler_ancestral", sch = uiState.schedulerByModel[key] || "normal";
  if ([...$("sel-sampler").options].some((o) => o.value === smp)) $("sel-sampler").value = smp;
  if ([...$("sel-scheduler").options].some((o) => o.value === sch)) $("sel-scheduler").value = sch;
}

export async function persistUiSettings() {
  if (!settingsReady) return;
  const key = $("model-select").value || "__default__";
  const w = parseInt($("inp-width").value, 10) || 832, h = parseInt($("inp-height").value, 10) || 1216;
  const s = parseInt($("inp-steps").value, 10) || 28, c = parseFloat($("inp-cfg").value) || 5.0;
  uiState.lastModel = $("model-select").value;
  uiState.batchSize = Math.max(1, parseInt($("inp-batch").value, 10) || 1);
  uiState.lastGalleryPath = sharedState.currentGalleryPath || "";
  uiState.resByModel[key] = { width: w, height: h };
  uiState.stepsByModel[key] = s;
  uiState.cfgByModel[key] = c;
  uiState.samplerByModel[key] = $("sel-sampler").value || "euler_ancestral";
  uiState.schedulerByModel[key] = $("sel-scheduler").value || "normal";
  syncPresetHighlight(w, h); syncStepsHighlight(s); $("cfg-val").textContent = c.toFixed(1); updateBatchWarning();
  try { await tauriInvoke("save_ui_settings", { ui: uiState }); } catch {}
}

export async function initUiSettings() {
  try {
    const saved = await tauriInvoke("get_ui_settings");
    if (saved && typeof saved === "object") Object.assign(uiState, saved);
  } catch {}
  $("inp-batch").value = uiState.batchSize || 1;
  sharedState.currentGalleryPath = uiState.lastGalleryPath || "";
  applySettingsForModel(uiState.lastModel);
  updateBatchWarning();
  updateSeedLockUi();
  settingsReady = true;
}
