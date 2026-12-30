import { $, escapeHtml, sharedState, updateSeedLockUi } from "./core.js";
import { persistUiSettings } from "./settings.js";

let activeMeta = null, scale = 1, panX = 0, panY = 0, panning = false, moved = false, startX = 0, startY = 0;

function applyTransform() {
  const img = $("lb-img"), area = $("lb-img-area");
  if (!img || !area) return;
  const maxX = Math.abs(area.clientWidth - img.offsetWidth * scale) / 2;
  const maxY = Math.abs(area.clientHeight - img.offsetHeight * scale) / 2;
  panX = Math.min(maxX, Math.max(-maxX, panX));
  panY = Math.min(maxY, Math.max(-maxY, panY));
  img.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
  if ($("lb-zoom-badge")) $("lb-zoom-badge").textContent = Math.round(scale * 100) + "%";
}
function resetTransform() { scale = 1; panX = 0; panY = 0; applyTransform(); }

function ensureLightboxDom() {
  if ($("lightbox")) return;
  const wrap = document.createElement("div");
  wrap.id = "lightbox"; wrap.className = "lightbox";
  wrap.innerHTML = `<div class="lightbox-top"><div id="lb-zoom-badge" class="lb-zoom-pill">100%</div><button type="button" id="lb-close" class="lightbox-close">✕</button></div><div id="lb-img-area" class="lightbox-img-wrap"><img id="lb-img" draggable="false" /></div><div class="lightbox-bar"><div id="lb-meta" class="meta-tags"></div><button type="button" id="lb-repeat" class="btn-primary" style="width:auto;padding:9px 18px;font-size:13px;">🔁 Повторить (кроме модели)</button></div>`;
  document.body.appendChild(wrap);

  const area = $("lb-img-area"), img = $("lb-img");
  $("lb-close").onclick = closeImageViewer; $("lb-zoom-badge").onclick = resetTransform;
  img.ondblclick = (e) => { e.stopPropagation(); resetTransform(); }; wrap.oncontextmenu = (e) => e.preventDefault();
  wrap.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = area.getBoundingClientRect(), cx = e.clientX - (r.left + r.width / 2), cy = e.clientY - (r.top + r.height / 2);
    const next = Math.min(6, Math.max(0.5, scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15))), ratio = next / scale;
    panX = cx - (cx - panX) * ratio; panY = cy - (cy - panY) * ratio; scale = next; applyTransform();
  }, { passive: false });

  area.addEventListener("mousedown", (e) => { if (e.button === 0 || e.button === 2) { e.preventDefault(); panning = true; moved = false; startX = e.clientX - panX; startY = e.clientY - panY; area.classList.add("grabbing"); } });
  window.addEventListener("mousemove", (e) => { if (!panning) return; const dx = e.clientX - startX, dy = e.clientY - startY; if (Math.abs(dx - panX) > 3 || Math.abs(dy - panY) > 3) moved = true; panX = dx; panY = dy; applyTransform(); });
  window.addEventListener("mouseup", (e) => { if (!panning) return; panning = false; area.classList.remove("grabbing"); if (!moved && e.target !== img) closeImageViewer(); });

  $("lb-repeat").onclick = () => {
    if (!activeMeta) return;
    const m = activeMeta;
    $("inp-width").value = m.width; $("inp-height").value = m.height; $("inp-steps").value = m.steps; $("inp-cfg").value = m.cfg;
    if ([...$("sel-sampler").options].some((o) => o.value === m.sampler)) $("sel-sampler").value = m.sampler;
    if ([...$("sel-scheduler").options].some((o) => o.value === m.scheduler)) $("sel-scheduler").value = m.scheduler;
    if (m.seed !== "" && m.seed != null) { $("inp-seed").value = m.seed; sharedState.seedLocked = true; updateSeedLockUi(); }
    if (m.prompt) $("prompt").value = m.prompt; if (m.negative !== undefined) $("negative").value = m.negative;
    persistUiSettings(); closeImageViewer();
    $("gen-status").textContent = "Параметры кадра (кроме модели) подставлены в форму ✓"; $("gen-status").style.color = "#38bdf8";
  };
}

export function openImageViewer(src, meta) {
  ensureLightboxDom(); activeMeta = meta || {}; resetTransform(); $("lb-img").src = src;
  const pills = [
    ["Разрешение", `${meta.width || 832} × ${meta.height || 1216}`], ["Модель", meta.modelName || "—"],
    ["Качество проработки", meta.steps || 28], ["Точность (CFG)", Number(meta.cfg || 5).toFixed(1)],
    ["Сэмплер", meta.sampler || "euler_ancestral"], ["Планировщик", meta.scheduler || "normal"],
    ["Сид (Seed)", (meta.seed !== "" && meta.seed !== undefined) ? meta.seed : "—"],
  ];
  $("lb-meta").innerHTML = pills.map(([k, v]) => `<div class="meta-pill"><span>${k}:</span><b>${escapeHtml(String(v))}</b></div>`).join("");
  $("lightbox").classList.add("open");
}

export function closeImageViewer() { $("lightbox")?.classList.remove("open"); }
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeImageViewer(); });

