const $ = (id) => document.getElementById(id);

async function tauriInvoke(cmd, args = {}) {
  const t = window["__TAURI__"];
  if (t?.core?.invoke) return await t.core.invoke(cmd, args);
  if (t?.invoke) return await t.invoke(cmd, args);
  throw new Error("Tauri API недоступен");
}

let detectedVramGb = 0;
let recommendedMaxBatch = 0;

function updateBatchWarning() {
  const val = parseInt($("inp-batch").value, 10) || 1;
  const warnEl = $("batch-warn");
  if (!warnEl) return;
  if (recommendedMaxBatch > 0 && val > recommendedMaxBatch) {
    warnEl.textContent = "⚠ Не рекомендуется: для " + detectedVramGb + " ГБ VRAM оптимально до " + recommendedMaxBatch + " шт. подряд (повышенный нагрев и нагрузка на ноутбук).";
    warnEl.style.display = "block";
  } else {
    warnEl.style.display = "none";
  }
}

async function detectGpuLimit() {
  if (detectedVramGb > 0) return;
  try {
    const gb = await tauriInvoke("get_vram_gb");
    if (gb && gb > 0) {
      detectedVramGb = gb;
      recommendedMaxBatch = Math.max(1, Math.floor(gb / 4));
      $("vram-hint").textContent = gb + " ГБ (макс. " + recommendedMaxBatch + ")";
      $("vram-hint").style.color = "#4ade80";
      updateBatchWarning();
    }
  } catch {}
}

let uiState = {
  lastModel: "",
  resByModel: {},
  stepsByModel: {},
  batchSize: 1
};

function syncPresetHighlight(w, h) {
  document.querySelectorAll(".preset-btn:not(.step-preset)").forEach((btn) => {
    const match = Number(btn.dataset.w) === Number(w) && Number(btn.dataset.h) === Number(h);
    btn.classList.toggle("active", match);
  });
}

function syncStepsHighlight(s) {
  $("steps-val").textContent = s;
  document.querySelectorAll(".step-preset").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.s) === Number(s));
  });
}

function applySettingsForModel(modelKey) {
  const key = modelKey || "__default__";
  const savedRes = uiState.resByModel[key];
  const w = savedRes?.width || 832;
  const h = savedRes?.height || 1216;
  $("inp-width").value = w;
  $("inp-height").value = h;
  syncPresetHighlight(w, h);

  const s = uiState.stepsByModel[key] || 28;
  $("inp-steps").value = s;
  syncStepsHighlight(s);
}

async function persistUiSettings() {
  const modelKey = $("model-select").value || "__default__";
  const w = parseInt($("inp-width").value, 10) || 832;
  const h = parseInt($("inp-height").value, 10) || 1216;
  const s = parseInt($("inp-steps").value, 10) || 28;
  const bs = Math.max(1, parseInt($("inp-batch").value, 10) || 1);

  uiState.lastModel = $("model-select").value;
  uiState.resByModel[modelKey] = { width: w, height: h };
  uiState.stepsByModel[modelKey] = s;
  uiState.batchSize = bs;

  syncPresetHighlight(w, h);
  syncStepsHighlight(s);
  updateBatchWarning();
  try {
    await tauriInvoke("save_ui_settings", { ui: uiState });
  } catch {}
}

async function initUiSettings() {
  try {
    const saved = await tauriInvoke("get_ui_settings");
    if (saved && typeof saved === "object") {
      uiState.lastModel = saved.lastModel || "";
      uiState.resByModel = saved.resByModel || {};
      uiState.stepsByModel = saved.stepsByModel || {};
      uiState.batchSize = saved.batchSize || 1;
    }
  } catch {}
  $("inp-batch").value = uiState.batchSize;
  applySettingsForModel(uiState.lastModel);
  updateBatchWarning();
}

$("btn-drawer-handle").onclick = () => {
  const drawer = $("drawer-params");
  const handle = $("btn-drawer-handle");
  const isCollapsed = drawer.classList.toggle("collapsed");
  handle.textContent = isCollapsed ? "›" : "‹";
};

document.querySelectorAll(".preset-btn:not(.step-preset)").forEach((btn) => {
  btn.onclick = () => {
    $("inp-width").value = btn.dataset.w;
    $("inp-height").value = btn.dataset.h;
    persistUiSettings();
  };
});

document.querySelectorAll(".step-preset").forEach((btn) => {
  btn.onclick = () => {
    $("inp-steps").value = btn.dataset.s;
    persistUiSettings();
  };
});

$("inp-steps").oninput = () => {
  syncStepsHighlight($("inp-steps").value);
};
$("inp-steps").onchange = persistUiSettings;

$("inp-width").onchange = persistUiSettings;
$("inp-height").onchange = persistUiSettings;
$("inp-batch").oninput = persistUiSettings;
$("inp-batch").onchange = persistUiSettings;

$("model-select").onchange = () => {
  const selected = $("model-select").value;
  applySettingsForModel(selected);
  persistUiSettings();
};
let modelsLoaded = false;
async function loadModels(force = false) {
  if (modelsLoaded && !force) return;
  try {
    const models = await tauriInvoke("get_models");
    if (Array.isArray(models) && models.length > 0) {
      const sel = $("model-select");
      const targetModel = sel.value || uiState.lastModel;
      sel.innerHTML = '<option value="">По умолчанию (из схемы)</option>';
      models.forEach((m) => {
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = m;
        sel.appendChild(opt);
      });
      if (targetModel && models.includes(targetModel)) {
        sel.value = targetModel;
        applySettingsForModel(targetModel);
      }
      modelsLoaded = true;
    }
  } catch {}
}

$("btn-refresh-models").onclick = () => {
  modelsLoaded = false;
  loadModels(true);
};

function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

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
async function pollAppLogs() {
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
async function pollComfyLog() {
  try {
    let text = await tauriInvoke("read_comfy_logs");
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

function setupCopyButton(btnId, sourceId) {
  $(btnId).onclick = async () => {
    const text = $(sourceId).innerText || "";
    try {
      await navigator.clipboard.writeText(text);
      const orig = $(btnId).textContent;
      $(btnId).textContent = "Скопировано ✓";
      setTimeout(() => { $(btnId).textContent = orig; }, 1500);
    } catch {}
  };
}
setupCopyButton("btn-copy-app", "log");
setupCopyButton("btn-copy-comfy", "comfy-log");

async function refreshExePath() {
  try {
    const p = await tauriInvoke("get_comfy_exe");
    if (p) {
      $("exe-path-display").textContent = p;
      $("exe-path-display").title = p;
      $("exe-path-display").style.color = "#4ade80";
    } else {
      $("exe-path-display").textContent = "Путь не выбран (нажмите 📂 Выбрать .exe)";
      $("exe-path-display").style.color = "#facc15";
    }
  } catch {}
}

$("btn-pick-exe").onclick = async () => {
  try {
    const p = await tauriInvoke("pick_comfy_exe");
    if (p) {
      $("exe-path-display").textContent = p;
      $("exe-path-display").title = p;
      $("exe-path-display").style.color = "#4ade80";
    }
  } catch {}
};

let comfyState = "stopped";

function renderToggleButton() {
  const btn = $("btn-toggle-comfy");
  if (comfyState === "starting") {
    btn.disabled = true;
    btn.className = "btn-wait";
    btn.textContent = "◌ Запуск ComfyUI...";
    $("comfy-status").textContent = "Сервер ComfyUI: ◌ ЗАПУСК...";
    $("comfy-status").style.color = "#facc15";
  } else if (comfyState === "running") {
    btn.disabled = false;
    btn.className = "btn-red";
    btn.textContent = "■ Остановить ComfyUI";
    $("comfy-status").textContent = "Сервер ComfyUI: ● В СЕТИ (127.0.0.1:8188)";
    $("comfy-status").style.color = "#4ade80";
    loadModels();
    detectGpuLimit();
  } else {
    btn.disabled = false;
    btn.className = "btn-green";
    btn.textContent = "▶ Запустить ComfyUI";
    $("comfy-status").textContent = "Сервер ComfyUI: ○ ОТКЛЮЧЕН";
    $("comfy-status").style.color = "#f87171";
  }
}

$("btn-toggle-comfy").onclick = async () => {
  if (comfyState === "starting") return;

  if (comfyState === "stopped") {
    comfyState = "starting";
    renderToggleButton();
    try {
      await tauriInvoke("start_comfy");
    } catch (e) {
      $("gen-status").textContent = String(e);
    }
    await updateComfyStatus(true);
  } else if (comfyState === "running") {
    $("btn-toggle-comfy").disabled = true;
    try {
      await tauriInvoke("stop_comfy");
    } catch {}
    comfyState = "stopped";
    renderToggleButton();
  }
};

async function updateComfyStatus(force = false) {
  if (comfyState === "starting" && !force) return;
  try {
    const st = await tauriInvoke("comfy_status");
    comfyState = (st === "running") ? "running" : "stopped";
    renderToggleButton();
  } catch {}
}

let isGenerating = false;
let abortRequested = false;

function setGenerateButtonState(state) {
  const btn = $("btn-generate");
  if (state === "running") {
    btn.disabled = false;
    btn.className = "btn-stop-gen";
    btn.textContent = "⏹ Прервать генерацию";
  } else if (state === "stopping") {
    btn.disabled = true;
    btn.className = "btn-stop-gen";
    btn.textContent = "◌ Остановка...";
  } else {
    btn.disabled = false;
    btn.className = "btn-primary";
    btn.textContent = "✨ Сгенерировать изображение";
  }
}

$("btn-generate").onclick = async () => {
  if (isGenerating) {
    abortRequested = true;
    setGenerateButtonState("stopping");
    $("gen-status").textContent = "Прерывание после текущего шага...";
    $("gen-status").style.color = "#f87171";
    try {
      await tauriInvoke("interrupt_comfy");
    } catch {}
    return;
  }

  const prompt = $("prompt").value.trim();
  const negative = $("negative").value.trim();
  if (!prompt) return;

  const model = $("model-select").value;
  const width = parseInt($("inp-width").value, 10) || 832;
  const height = parseInt($("inp-height").value, 10) || 1216;
  const steps = parseInt($("inp-steps").value, 10) || 28;
  const totalCount = Math.max(1, parseInt($("inp-batch").value, 10) || 1);

  isGenerating = true;
  abortRequested = false;
  setGenerateButtonState("running");

  const grid = $("results-grid");
  grid.innerHTML = "";
  let completedCount = 0;

  try {
    for (let i = 1; i <= totalCount; i++) {
      if (abortRequested) break;

      $("gen-status").textContent = totalCount > 1
        ? "Генерация " + i + " из " + totalCount + " (" + width + "×" + height + ", " + steps + " шагов)..."
        : "Идёт генерация (" + width + "×" + height + ", " + steps + " шагов)...";
      $("gen-status").style.color = "#fbbf24";

      const images = await tauriInvoke("generate_direct", {
        prompt,
        negative,
        model: model || null,
        width,
        height,
        batchSize: 1,
        steps
      });

      if (Array.isArray(images) && images.length > 0) {
        $("placeholder-text").style.display = "none";
        images.forEach((src) => {
          const img = document.createElement("img");
          img.src = src;
          grid.appendChild(img);
          completedCount++;
        });
        grid.className = completedCount > 1 ? "results-grid multi" : "results-grid single";
      }

      if (abortRequested) break;
    }

    if (abortRequested) {
      $("gen-status").textContent = completedCount > 0
        ? "Прервано. Успело сохраниться: " + completedCount + " из " + totalCount
        : "Генерация прервана пользователем.";
      $("gen-status").style.color = "#facc15";
    } else {
      $("gen-status").textContent = "Готово! Сохранено изображений: " + completedCount;
      $("gen-status").style.color = "#4ade80";
    }
  } catch (e) {
    if (abortRequested) {
      $("gen-status").textContent = completedCount > 0
        ? "Прервано. Успело сохраниться: " + completedCount + " из " + totalCount
        : "Генерация прервана пользователем.";
      $("gen-status").style.color = "#facc15";
    } else {
      $("gen-status").textContent = "Ошибка: " + e;
      $("gen-status").style.color = "#f87171";
    }
  } finally {
    isGenerating = false;
    abortRequested = false;
    setGenerateButtonState("idle");
    pollAppLogs();
    pollComfyLog();
  }
};

(async () => {
  await initUiSettings();
  await refreshExePath();
  pollAppLogs();
  pollComfyLog();
  updateComfyStatus();
  setInterval(pollAppLogs, 600);
  setInterval(pollComfyLog, 2000);
  setInterval(updateComfyStatus, 3000);
})();