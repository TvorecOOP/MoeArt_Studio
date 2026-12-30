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
  cfgByModel: {},
  samplerByModel: {},
  schedulerByModel: {},
  batchSize: 1
};

let seedLocked = false;
let lastUsedSeed = null;

function updateSeedLockUi() {
  const btn = $("btn-seed-lock");
  const hint = $("seed-mode-hint");
  btn.classList.toggle("locked", seedLocked);
  btn.textContent = seedLocked ? "🔒" : "🔓";
  if (seedLocked) {
    hint.textContent = "Зафиксировано";
    hint.style.color = "#fb923c";
  } else {
    hint.textContent = "Случайное";
    hint.style.color = "#64748b";
  }
}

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

  const c = uiState.cfgByModel[key] || 5.0;
  $("inp-cfg").value = c;
  $("cfg-val").textContent = Number(c).toFixed(1);

  const smp = uiState.samplerByModel[key] || "euler_ancestral";
  const sch = uiState.schedulerByModel[key] || "normal";
  if ([...$("sel-sampler").options].some((o) => o.value === smp)) $("sel-sampler").value = smp;
  if ([...$("sel-scheduler").options].some((o) => o.value === sch)) $("sel-scheduler").value = sch;
}

async function persistUiSettings() {
  const modelKey = $("model-select").value || "__default__";
  const w = parseInt($("inp-width").value, 10) || 832;
  const h = parseInt($("inp-height").value, 10) || 1216;
  const s = parseInt($("inp-steps").value, 10) || 28;
  const c = parseFloat($("inp-cfg").value) || 5.0;
  const smp = $("sel-sampler").value || "euler_ancestral";
  const sch = $("sel-scheduler").value || "normal";
  const bs = Math.max(1, parseInt($("inp-batch").value, 10) || 1);

  uiState.lastModel = $("model-select").value;
  uiState.resByModel[modelKey] = { width: w, height: h };
  uiState.stepsByModel[modelKey] = s;
  uiState.cfgByModel[modelKey] = c;
  uiState.samplerByModel[modelKey] = smp;
  uiState.schedulerByModel[modelKey] = sch;
  uiState.batchSize = bs;

  syncPresetHighlight(w, h);
  syncStepsHighlight(s);
  $("cfg-val").textContent = c.toFixed(1);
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
      uiState.cfgByModel = saved.cfgByModel || {};
      uiState.samplerByModel = saved.samplerByModel || {};
      uiState.schedulerByModel = saved.schedulerByModel || {};
      uiState.batchSize = saved.batchSize || 1;
    }
  } catch {}
  $("inp-batch").value = uiState.batchSize;
  applySettingsForModel(uiState.lastModel);
  updateBatchWarning();
  updateSeedLockUi();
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

$("inp-steps").oninput = () => syncStepsHighlight($("inp-steps").value);
$("inp-steps").onchange = persistUiSettings;

$("inp-cfg").oninput = () => {
  $("cfg-val").textContent = parseFloat($("inp-cfg").value).toFixed(1);
};
$("inp-cfg").onchange = persistUiSettings;

$("sel-sampler").onchange = persistUiSettings;
$("sel-scheduler").onchange = persistUiSettings;

$("inp-width").onchange = persistUiSettings;
$("inp-height").onchange = persistUiSettings;
$("inp-batch").oninput = persistUiSettings;
$("inp-batch").onchange = persistUiSettings;

$("btn-seed-rand").onclick = () => {
  seedLocked = false;
  $("inp-seed").value = "";
  updateSeedLockUi();
};

$("btn-seed-lock").onclick = () => {
  seedLocked = !seedLocked;
  if (seedLocked && !$("inp-seed").value && lastUsedSeed !== null) {
    $("inp-seed").value = lastUsedSeed;
  }
  updateSeedLockUi();
};

$("inp-seed").oninput = () => {
  seedLocked = $("inp-seed").value.trim() !== "";
  updateSeedLockUi();
};

$("model-select").onchange = () => {
  const selected = $("model-select").value;
  applySettingsForModel(selected);
  persistUiSettings();
};

let samplerInfoLoaded = false;
async function loadSamplerInfo() {
  if (samplerInfoLoaded) return;
  try {
    const info = await tauriInvoke("get_sampler_info");
    if (info && Array.isArray(info.samplers) && Array.isArray(info.schedulers)) {
      const smpSel = $("sel-sampler");
      const schSel = $("sel-scheduler");
      smpSel.innerHTML = "";
      info.samplers.forEach((s) => {
        const opt = document.createElement("option");
        opt.value = s;
        opt.textContent = s;
        smpSel.appendChild(opt);
      });
      schSel.innerHTML = "";
      info.schedulers.forEach((sc) => {
        const opt = document.createElement("option");
        opt.value = sc;
        opt.textContent = sc;
        schSel.appendChild(opt);
      });
      applySettingsForModel($("model-select").value || uiState.lastModel);
      samplerInfoLoaded = true;
    }
  } catch {}
}

let modelsLoaded = false;
async function loadModels(force = false) {
  if (modelsLoaded && !force) return;
  try {
    const models = await tauriInvoke("get_models");
    if (Array.isArray(models) && models.length > 0) {
      const sel = $("model-select");
      const savedModel = sel.value || uiState.lastModel;
      sel.innerHTML = "";
      models.forEach((m) => {
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = m.replace(/\.(safetensors|ckpt|pt)$/i, "");
        sel.appendChild(opt);
      });
      const chosen = (savedModel && models.includes(savedModel)) ? savedModel : models[0];
      sel.value = chosen;
      applySettingsForModel(chosen);
      if (uiState.lastModel !== chosen) {
        persistUiSettings();
      }
      modelsLoaded = true;
    }
  } catch {}
}

$("btn-refresh-models").onclick = () => {
  modelsLoaded = false;
  samplerInfoLoaded = false;
  loadModels(true);
  loadSamplerInfo();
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
    loadSamplerInfo();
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
    try { await tauriInvoke("start_comfy"); } catch (e) { $("gen-status").textContent = String(e); }
    await updateComfyStatus(true);
  } else if (comfyState === "running") {
    $("btn-toggle-comfy").disabled = true;
    try { await tauriInvoke("stop_comfy"); } catch {}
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
    try { await tauriInvoke("interrupt_comfy"); } catch {}
    return;
  }

  const prompt = $("prompt").value.trim();
  const negative = $("negative").value.trim();
  if (!prompt) return;

  const model = $("model-select").value;
  const width = parseInt($("inp-width").value, 10) || 832;
  const height = parseInt($("inp-height").value, 10) || 1216;
  const steps = parseInt($("inp-steps").value, 10) || 28;
  const cfg = parseFloat($("inp-cfg").value) || 5.0;
  const sampler = $("sel-sampler").value || "euler_ancestral";
  const scheduler = $("sel-scheduler").value || "normal";
  const totalCount = Math.max(1, parseInt($("inp-batch").value, 10) || 1);

  const rawSeed = $("inp-seed").value.trim();
  const baseSeed = (seedLocked && rawSeed !== "") ? parseInt(rawSeed, 10) : -1;

  isGenerating = true;
  abortRequested = false;
  setGenerateButtonState("running");

  const grid = $("results-grid");
  grid.innerHTML = "";
  let completedCount = 0;

  try {
    for (let i = 1; i <= totalCount; i++) {
      if (abortRequested) break;
      const currentSeed = baseSeed >= 0 ? (baseSeed + i - 1) : -1;

      $("gen-status").textContent = totalCount > 1
        ? "Генерация " + i + " из " + totalCount + " (" + width + "×" + height + ", " + steps + " шагов)..."
        : "Идёт генерация (" + width + "×" + height + ", " + steps + " шагов)...";
      $("gen-status").style.color = "#fbbf24";

      const res = await tauriInvoke("generate_direct", {
        prompt, negative, model: model || null, width, height,
        batchSize: 1, steps, cfg, sampler, scheduler, seed: currentSeed
      });

      const images = (res && Array.isArray(res.images)) ? res.images : [];
      if (res && res.seed !== undefined) {
        lastUsedSeed = res.seed;
        $("inp-seed").value = res.seed;
      }

      if (images.length > 0) {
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
    $("gen-status").textContent = abortRequested ? "Генерация прервана." : ("Ошибка: " + e);
    $("gen-status").style.color = abortRequested ? "#facc15" : "#f87171";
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
// Копирование текущей конфигурации и всех доступных вариаций
function flashCopyBtn(btn, okText) {
  const orig = btn.textContent;
  btn.textContent = okText;
  btn.style.borderColor = "#4ade80";
  btn.style.color = "#4ade80";
  setTimeout(() => {
    btn.textContent = orig;
    btn.style.borderColor = "";
    btn.style.color = "";
  }, 1500);
}

if ($("btn-copy-cfg")) {
  $("btn-copy-cfg").onclick = async () => {
    const model = $("model-select").value || "не выбрана";
    const w = $("inp-width").value || 832;
    const h = $("inp-height").value || 1216;
    const count = $("inp-batch").value || 1;
    const steps = $("inp-steps").value || 28;
    const cfg = $("inp-cfg").value || 5.0;
    const sampler = $("sel-sampler").value || "euler_ancestral";
    const scheduler = $("sel-scheduler").value || "normal";
    const seedVal = $("inp-seed").value.trim() || "Случайно (-1)";
    const seedState = seedLocked ? "Зафиксировано" : "Случайное";
    const pos = $("prompt").value.trim() || "(пусто)";
    const neg = $("negative").value.trim() || "(пусто)";

    const text = [
      "=== ТЕКУЩАЯ КОНФИГУРАЦИЯ MOEART STUDIO ===",
      "Модель: " + model,
      "Разрешение: " + w + "x" + h,
      "Количество генераций: " + count,
      "Качество проработки (Steps): " + steps,
      "Точность запроса (CFG): " + cfg,
      "Сэмплер: " + sampler,
      "Планировщик: " + scheduler,
      "Зерно (Seed): " + seedVal + " [" + seedState + "]",
      "Позитивный запрос: " + pos,
      "Негативный запрос: " + neg
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      flashCopyBtn($("btn-copy-cfg"), "Конфигурация скопирована ✓");
    } catch {}
  };
}

if ($("btn-copy-vars")) {
  $("btn-copy-vars").onclick = async () => {
    const models = [...$("model-select").options].map((o) => o.value).filter(Boolean);
    const samplers = [...$("sel-sampler").options].map((o) => o.value).filter(Boolean);
    const schedulers = [...$("sel-scheduler").options].map((o) => o.value).filter(Boolean);

    const text = [
      "=== ВСЕ ДОСТУПНЫЕ ВАРИАЦИИ MOEART STUDIO ===",
      "Доступные модели (" + models.length + "): " + (models.join(", ") || "нет"),
      "Пресеты разрешения: 832x1216 (Вертикаль), 1024x1024 (Квадрат), 1216x832 (Горизонталь), 768x1344 (Портрет 9:16), либо любое от 256 до 2048 (шаг 64)",
      "Количество генераций: от 1 до 100 (очередь по 1 шт.)",
      "Качество проработки (Steps): от 10 до 50 (пресеты: 18 Быстро, 28 Стандарт, 36 Детали)",
      "Точность запроса (CFG): от 1.0 до 12.0 (шаг 0.5)",
      "Доступные сэмплеры (" + samplers.length + "): " + samplers.join(", "),
      "Доступные планировщики (" + schedulers.length + "): " + schedulers.join(", "),
      "Зерно генерации (Seed): случайное (-1) или любое зафиксированное число"
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      flashCopyBtn($("btn-copy-vars"), "Все вариации скопированы ✓");
    } catch {}
  };
}
// Заготовка для списка подключённых мобильных устройств (LAN-сервер :8000)
function updateConnectedDevices(list = []) {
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