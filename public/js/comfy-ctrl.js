import { $, tauriInvoke } from "./core.js";
import { uiState, applySettingsForModel, persistUiSettings, detectGpuLimit } from "./settings.js";
import { getRefImageDataUrl } from "./ref-image.js";

let samplerInfoLoaded = false, modelsLoaded = false, comfyState = "stopped";

export function isComfyOnline() {
  return comfyState === "running";
}

function syncComfyLockUI(isOnline) {
  const hasRef = Boolean(getRefImageDataUrl());

  document.querySelectorAll("#drawer-params .control-group").forEach((grp) => {
    const isRefOnly = grp.querySelector("#inp-cfg, #inp-denoise");
    if (!isOnline) {
      grp.classList.add("disabled-group");
    } else {
      grp.classList.toggle("disabled-group", Boolean(isRefOnly && !hasRef));
    }
  });

  const genBtn = $("btn-generate");
  if (genBtn && !genBtn.classList.contains("btn-stop-gen")) {
    genBtn.disabled = !isOnline;
    genBtn.textContent = isOnline ? "✨ Сгенерировать изображение" : "⏳ Ожидание запуска ComfyUI...";
  }
}

export async function loadSamplerInfo() {
  if (samplerInfoLoaded) return;
  try {
    const info = await tauriInvoke("get_sampler_info");
    if (Array.isArray(info?.samplers) && Array.isArray(info?.schedulers)) {
      $("sel-sampler").innerHTML = info.samplers.map((s) => `<option value="${s}">${s}</option>`).join("");
      $("sel-scheduler").innerHTML = info.schedulers.map((sc) => `<option value="${sc}">${sc}</option>`).join("");
      applySettingsForModel($("model-select").value || uiState.lastModel);
      samplerInfoLoaded = true;
    }
  } catch {}
}

export async function loadModels(force = false) {
  if (modelsLoaded && !force) return;
  try {
    const models = await tauriInvoke("get_models");
    if (Array.isArray(models) && models.length > 0) {
      const sel = $("model-select"), saved = sel.value || uiState.lastModel;
      sel.innerHTML = models.map((m) => `<option value="${m}">${m.replace(/\.(safetensors|ckpt|pt)$/i, "")}</option>`).join("");
      const chosen = (saved && models.includes(saved)) ? saved : models[0];
      sel.value = chosen; applySettingsForModel(chosen);
      if (uiState.lastModel !== chosen) persistUiSettings();
      modelsLoaded = true;
    }
  } catch {}
}

export function refreshAllModelLists() { modelsLoaded = false; samplerInfoLoaded = false; loadModels(true); loadSamplerInfo(); }

export async function refreshExePath() {
  try {
    const p = await tauriInvoke("get_comfy_exe"), el = $("exe-path-display");
    if (p) { el.textContent = p; el.title = p; el.style.color = "#4ade80"; }
    else { el.textContent = "Путь не выбран (нажмите 📂 Выбрать .exe)"; el.style.color = "#facc15"; }
  } catch {}
}

function renderToggleButton() {
  const btn = $("btn-toggle-comfy"), st = $("comfy-status");
  if (comfyState === "starting") {
    btn.disabled = true; btn.className = "btn-wait"; btn.textContent = "◌ Запуск ComfyUI...";
    st.textContent = "Сервер ComfyUI: ◌ ЗАПУСК..."; st.style.color = "#facc15";
    syncComfyLockUI(false);
  } else if (comfyState === "running") {
    btn.disabled = false; btn.className = "btn-red"; btn.textContent = "■ Остановить ComfyUI";
    st.textContent = "Сервер ComfyUI: ● В СЕТИ (127.0.0.1:8188)"; st.style.color = "#4ade80";
    syncComfyLockUI(true);
    loadModels(); loadSamplerInfo(); detectGpuLimit();
  } else {
    btn.disabled = false; btn.className = "btn-green"; btn.textContent = "▶ Запустить ComfyUI";
    st.textContent = "Сервер ComfyUI: ○ ОТКЛЮЧЕН"; st.style.color = "#f87171";
    syncComfyLockUI(false);
  }
}

export async function updateComfyStatus(force = false) {
  if (comfyState === "starting" && !force) return;
  try { comfyState = (await tauriInvoke("comfy_status")) === "running" ? "running" : "stopped"; renderToggleButton(); } catch {}
}

export function bindComfyControls() {
  syncComfyLockUI(false);
  $("btn-pick-exe").onclick = async () => {
    try { const p = await tauriInvoke("pick_comfy_exe"); if (p) { $("exe-path-display").textContent = p; $("exe-path-display").title = p; $("exe-path-display").style.color = "#4ade80"; } } catch {}
  };
  $("btn-toggle-comfy").onclick = async () => {
    if (comfyState === "starting") return;
    if (comfyState === "stopped") {
      comfyState = "starting"; renderToggleButton();
      try { await tauriInvoke("start_comfy"); } catch (e) { $("gen-status").textContent = String(e); }
      await updateComfyStatus(true);
    } else if (comfyState === "running") {
      $("btn-toggle-comfy").disabled = true;
      try { await tauriInvoke("stop_comfy"); } catch {}
      comfyState = "stopped"; renderToggleButton();
    }
  };
}

document.addEventListener("click", (e) => {
  if (e.target?.id === "btn-open-media") tauriInvoke("open_media_folder").catch(() => {});
});