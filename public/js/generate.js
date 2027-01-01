import { $, tauriInvoke, sharedState, uiLog } from "./core.js";
import { openImageViewer } from "./lightbox.js";
import { refreshGallery } from "./gallery.js";
import { pollAppLogs } from "./logs.js";
import { getRefImageDataUrl, getRefMaskDataUrl } from "./ref-image.js";

let isGenerating = false;
let abortRequested = false;

function setGenerateButtonState(state) {
  const btn = $("btn-generate");
  if (state === "running") {
    btn.disabled = false; btn.className = "btn-stop-gen"; btn.textContent = "⏹ Прервать генерацию";
  } else if (state === "stopping") {
    btn.disabled = true; btn.className = "btn-stop-gen"; btn.textContent = "◌ Остановка...";
  } else {
    btn.disabled = false; btn.className = "btn-primary"; btn.textContent = "✨ Сгенерировать изображение";
  }
}

export function bindGenerateButton() {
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
    const baseSeed = (sharedState.seedLocked && rawSeed !== "") ? parseInt(rawSeed, 10) : -1;
    const refImg = getRefImageDataUrl();
    const maskImg = refImg ? getRefMaskDataUrl() : null;
    const denoise = parseFloat($("inp-denoise")?.value) || 0.60;

    if (refImg) uiLog("INFO", maskImg ? `Запуск Inpaint с маской (denoise=${denoise.toFixed(2)})...` : `Запуск img2img (denoise=${denoise.toFixed(2)})...`);

    isGenerating = true; abortRequested = false; setGenerateButtonState("running");
    const grid = $("results-grid"); grid.innerHTML = "";
    let completedCount = 0;

    try {
      for (let i = 1; i <= totalCount; i++) {
        if (abortRequested) break;
        const currentSeed = baseSeed >= 0 ? (baseSeed + i - 1) : -1;
        $("gen-status").textContent = totalCount > 1
          ? `Генерация ${i} из ${totalCount} (${width}×${height}, ${steps} шагов)...`
          : `Идёт генерация (${width}×${height}, ${steps} шагов)...`;
        $("gen-status").style.color = "#fbbf24";

        const res = await tauriInvoke("generate_direct", {
          prompt, negative, model: model || null, width, height,
          batchSize: 1, steps, cfg, sampler, scheduler, seed: currentSeed,
          saveRelPath: sharedState.currentGalleryPath,
          refImageB64: refImg || null, maskImageB64: maskImg || null, denoise,
        });

        const images = Array.isArray(res?.images) ? res.images : [];
        if (res?.seed !== undefined) { sharedState.lastUsedSeed = res.seed; $("inp-seed").value = res.seed; }

        if (images.length > 0) {
          $("placeholder-text").style.display = "none";
          const selEl = $("model-select");
          const modelLabel = selEl?.selectedIndex >= 0 ? selEl.options[selEl.selectedIndex].textContent : (model || "По умолчанию");
          const shotMeta = { width, height, modelName: modelLabel, steps, cfg, sampler, scheduler, seed: res?.seed ?? "", prompt, negative };
          images.forEach((src) => {
            const img = document.createElement("img");
            img.src = src; img.style.cursor = "zoom-in"; img.title = "Нажмите для просмотра и параметров";
            img.addEventListener("click", () => openImageViewer(src, shotMeta));
            grid.appendChild(img);
            completedCount++;
          });
          grid.className = completedCount > 1 ? "results-grid multi" : "results-grid single";
          refreshGallery();
        }
        if (abortRequested) break;
      }

      $("gen-status").textContent = abortRequested
        ? (completedCount > 0 ? `Прервано. Успело сохраниться: ${completedCount} из ${totalCount}` : "Генерация прервана пользователем.")
        : `Готово! Сохранено изображений: ${completedCount}`;
      $("gen-status").style.color = abortRequested ? "#facc15" : "#4ade80";
    } catch (e) {
      $("gen-status").textContent = abortRequested ? "Генерация прервана." : ("Ошибка: " + e);
      $("gen-status").style.color = abortRequested ? "#facc15" : "#f87171";
    } finally {
      isGenerating = false; abortRequested = false; setGenerateButtonState("idle"); pollAppLogs();
    }
  };
}
