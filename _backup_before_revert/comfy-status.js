import { $, tauriInvoke, uiLog, sharedState, isComfyRunning, setComfyRunning, setIsGenerating } from "./core.js";
import { loadModels } from "./models.js";
import { openPathModal } from "./path-modal.js";

function applyComfyLockUI(online) {
  const locked = !online;
  const leftAside = document.querySelector("aside") || document.querySelector(".workspace > div:first-child");
  if (leftAside) leftAside.classList.toggle("ui-locked-until-comfy", locked);

  const btn = $("btn-generate");
  if (btn && !btn.dataset.generating) {
    btn.disabled = locked;
    btn.classList.toggle("ui-locked-until-comfy", locked);
    btn.textContent = locked ? "⏳ Ожидание загрузки ComfyUI..." : "✨ Сгенерировать изображение";
  }
}

export function setComfyStatusUI(online) {
  const wasRunning = isComfyRunning();
  setComfyRunning(online);
  applyComfyLockUI(online);
  const pill = $("comfy-status-pill"), label = $("comfy-status-text"), toggleBtn = $("btn-comfy-toggle");
  pill.className = "status-pill " + (online ? "online" : "offline");
  label.textContent = online ? "Сервер ComfyUI: • В СЕТИ (127.0.0.1:8188)" : "Сервер ComfyUI: • ОФФЛАЙН";
  toggleBtn.className = "btn " + (online ? "btn-stop-comfy" : "btn-start-comfy");
  toggleBtn.textContent = online ? "■ Остановить ComfyUI" : "▶ Запустить ComfyUI";
  if (online && !wasRunning) {
    loadModels(true);
    setTimeout(() => { if ($("model-select").options.length <= 1) loadModels(true); }, 3500);
  }
}

export async function refreshComfyStatus() {
  try { setComfyStatusUI(Boolean(await tauriInvoke("check_comfy_status"))); }
  catch { setComfyStatusUI(false); }
}

export async function startComfyAuto(isBoot = false) {
  const saved = await tauriInvoke("get_saved_comfy_path");
  if (saved) $("comfy-path-label").textContent = saved;
  const toggleBtn = $("btn-comfy-toggle");
  toggleBtn.disabled = true; toggleBtn.textContent = "⏳ Запуск ComfyUI...";
  uiLog("INFO", isBoot ? "Автозапуск ComfyUI при старте программы..." : "Запуск сервера ComfyUI...");
  try {
    const res = await tauriInvoke("launch_comfy_server", { customPath: null });
    if (res?.savedPath) $("comfy-path-label").textContent = res.savedPath;
    if (res?.alreadyRunning) { uiLog("OK", "ComfyUI уже работает."); setComfyStatusUI(true); }
    else { uiLog("WAIT", "Ожидаем инициализацию PyTorch и API (до 90 сек)..."); await pollUntilReady(); }
  } catch (err) {
    uiLog("ERR", String(err));
    if (!isBoot && String(err).includes("Не найден")) openPathModal();
  } finally { toggleBtn.disabled = false; await refreshComfyStatus(); }
}

export async function pollUntilReady() {
  for (let i = 1; i <= 45; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    if (await tauriInvoke("check_comfy_status")) {
      uiLog("OK", `API ComfyUI готово к работе (${i * 2} сек)`);
      setComfyStatusUI(true); return;
    }
  }
  uiLog("ERR", "Таймаут ожидания ComfyUI (90 сек).");
}

export function initComfyControls() {
  applyComfyLockUI(false);
  $("btn-comfy-toggle").addEventListener("click", async () => {
    if (isComfyRunning()) {
      $("btn-comfy-toggle").disabled = true;
      try {
        await tauriInvoke("stop_comfy_server");
        setIsGenerating(false); setComfyStatusUI(false);
        uiLog("INFO", "Сервер ComfyUI остановлен.");
      } catch (e) { uiLog("ERR", `Ошибка остановки: ${e}`); }
      finally { $("btn-comfy-toggle").disabled = false; }
    } else { await startComfyAuto(false); }
  });
}
