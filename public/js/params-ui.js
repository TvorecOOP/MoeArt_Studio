import { $, sharedState, updateSeedLockUi } from "./core.js";
import { syncStepsHighlight, applySettingsForModel, persistUiSettings } from "./settings.js";

function flashCopyBtn(btn, okText) {
  const orig = btn.textContent;
  btn.textContent = okText; btn.style.borderColor = "#4ade80"; btn.style.color = "#4ade80";
  setTimeout(() => { btn.textContent = orig; btn.style.borderColor = ""; btn.style.color = ""; }, 1500);
}

export function bindParamsUi(onRefreshLists) {
  const toggleLeft = () => {
    const isCollapsed = $("drawer-params").classList.toggle("collapsed");
    const icon = isCollapsed ? "›" : "‹";
    $("btn-drawer-handle").textContent = icon;
    if ($("btn-left-edge")) $("btn-left-edge").textContent = icon;
  };
  $("btn-drawer-handle").onclick = toggleLeft;
  if ($("btn-left-edge")) $("btn-left-edge").onclick = toggleLeft;

  document.querySelectorAll(".preset-btn:not(.step-preset)").forEach((btn) => {
    btn.onclick = () => { $("inp-width").value = btn.dataset.w; $("inp-height").value = btn.dataset.h; persistUiSettings(); };
  });
  document.querySelectorAll(".step-preset").forEach((btn) => {
    btn.onclick = () => { $("inp-steps").value = btn.dataset.s; persistUiSettings(); };
  });

  $("inp-steps").oninput = () => syncStepsHighlight($("inp-steps").value);
  $("inp-steps").onchange = persistUiSettings;
  $("inp-cfg").oninput = () => { $("cfg-val").textContent = parseFloat($("inp-cfg").value).toFixed(1); };
  $("inp-cfg").onchange = persistUiSettings;
  $("sel-sampler").onchange = persistUiSettings;
  $("sel-scheduler").onchange = persistUiSettings;
  $("inp-width").onchange = persistUiSettings;
  $("inp-height").onchange = persistUiSettings;
  $("inp-batch").oninput = persistUiSettings;
  $("inp-batch").onchange = persistUiSettings;

  $("btn-seed-rand").onclick = () => { sharedState.seedLocked = false; $("inp-seed").value = ""; updateSeedLockUi(); };
  $("btn-seed-lock").onclick = () => {
    sharedState.seedLocked = !sharedState.seedLocked;
    if (sharedState.seedLocked && !$("inp-seed").value && sharedState.lastUsedSeed !== null) $("inp-seed").value = sharedState.lastUsedSeed;
    updateSeedLockUi();
  };
  $("inp-seed").oninput = () => { sharedState.seedLocked = $("inp-seed").value.trim() !== ""; updateSeedLockUi(); };

  $("model-select").onchange = () => { applySettingsForModel($("model-select").value); persistUiSettings(); };
  $("btn-refresh-models").onclick = () => onRefreshLists();

  $("btn-copy-cfg").onclick = async () => {
    const text = [
      "=== ТЕКУЩАЯ КОНФИГУРАЦИЯ MOEART STUDIO ===",
      "Модель: " + ($("model-select").value || "не выбрана"),
      "Разрешение: " + ($("inp-width").value || 832) + "x" + ($("inp-height").value || 1216),
      "Количество генераций: " + ($("inp-batch").value || 1),
      "Качество проработки (Steps): " + ($("inp-steps").value || 28),
      "Точность запроса (CFG): " + ($("inp-cfg").value || 5.0),
      "Сэмплер: " + ($("sel-sampler").value || "euler_ancestral"),
      "Планировщик: " + ($("sel-scheduler").value || "normal"),
      "Зерно (Seed): " + ($("inp-seed").value.trim() || "Случайно (-1)") + " [" + (sharedState.seedLocked ? "Зафиксировано" : "Случайное") + "]",
      "Позитивный запрос: " + ($("prompt").value.trim() || "(пусто)"),
      "Негативный запрос: " + ($("negative").value.trim() || "(пусто)"),
    ].join("\n");
    try { await navigator.clipboard.writeText(text); flashCopyBtn($("btn-copy-cfg"), "Конфигурация скопирована ✓"); } catch {}
  };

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
      "Зерно генерации (Seed): случайное (-1) или любое зафиксированное число",
    ].join("\n");
    try { await navigator.clipboard.writeText(text); flashCopyBtn($("btn-copy-vars"), "Все вариации скопированы ✓"); } catch {}
  };
}

document.addEventListener("input", (e) => {
  if (e.target?.id === "inp-denoise") {
    const v = parseFloat(e.target.value).toFixed(2);
    if ($("denoise-val")) $("denoise-val").textContent = v;
    document.querySelectorAll(".denoise-preset").forEach((b) => b.classList.toggle("active", Number(b.dataset.d) === Number(v)));
  }
});
document.addEventListener("click", (e) => {
  const btn = e.target?.closest(".denoise-preset");
  if (btn && $("inp-denoise")) {
    $("inp-denoise").value = btn.dataset.d;
    $("inp-denoise").dispatchEvent(new Event("input", { bubbles: true }));
  }
});
