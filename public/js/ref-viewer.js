import { $, tauriInvoke, escapeHtml } from "./core.js";
import {
  isInpaintActive, setInpaintEnabled, setBrushSize, setMaskTool,
  clearInpaintMask, undoMaskStroke, loadMaskForImage, syncMaskGeometry,
  onMaskDown, onMaskMove, onMaskUp, updateCursorPos, hideBrushCursor,
} from "./inpaint-mask.js";

let scale = 1, panX = 0, panY = 0, panning = false, moved = false, startX = 0, startY = 0;
let onSelectCb = null, histPath = "", activeSrc = null;

function applyTransform() {
  const img = $("rv-img"), area = $("rv-area");
  if (!img || !area) return;
  const maxX = Math.abs(area.clientWidth - img.offsetWidth * scale) / 2;
  const maxY = Math.abs(area.clientHeight - img.offsetHeight * scale) / 2;
  panX = Math.min(maxX, Math.max(-maxX, panX));
  panY = Math.min(maxY, Math.max(-maxY, panY));
  img.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
  syncMaskGeometry(img, scale, panX, panY);
  if ($("rv-zoom")) $("rv-zoom").textContent = Math.round(scale * 100) + "%";
}
function resetTransform() { scale = 1; panX = 0; panY = 0; applyTransform(); }

async function loadLeftRecentRefs() {
  const grid = $("rv-recent-grid");
  if (!grid) return;
  try {
    const list = await tauriInvoke("list_ref_history");
    grid.innerHTML = "";
    if (!Array.isArray(list) || list.length === 0) {
      grid.innerHTML = '<div style="grid-column:1/-1;color:#475569;font-size:11px;text-align:center;padding:16px 0;">Пока пусто</div>';
      return;
    }
    list.forEach((entry) => {
      const item = document.createElement("div"); item.className = "ref-hist-item"; item.title = entry.origName || "";
      const img = document.createElement("img"); img.src = entry.src; item.appendChild(img);
      item.onclick = () => { if (onSelectCb) onSelectCb(entry.src, entry.origName, false); openRefViewer(entry.src, null, onSelectCb); };
      grid.appendChild(item);
    });
  } catch {}
}

async function loadRightGenHistory() {
  const grid = $("rv-hist-grid"), back = $("rv-hist-back");
  if (!grid) return;
  if (back) back.disabled = !histPath;
  try {
    const data = await tauriInvoke("list_media", { relPath: histPath });
    const folders = data?.folders || [], files = data?.files || [];
    grid.innerHTML = "";
    folders.forEach((f) => {
      const btn = document.createElement("div");
      btn.className = "folder-item"; btn.style.gridColumn = "1 / -1";
      btn.textContent = (f === "Избранное" ? "❤️ " : "📁 ") + f;
      btn.onclick = () => { histPath = histPath ? `${histPath}/${f}` : f; loadRightGenHistory(); };
      grid.appendChild(btn);
    });
    for (const fileObj of files) {
      const b64 = await tauriInvoke("read_media_b64", { relPath: histPath, fileName: fileObj.name }).catch(() => null);
      if (!b64) continue;
      const item = document.createElement("div"); item.className = "ref-hist-item";
      const img = document.createElement("img"); img.src = b64; item.appendChild(img);
      item.onclick = () => { if (onSelectCb) onSelectCb(b64, fileObj.name, false); openRefViewer(b64, fileObj.meta, onSelectCb); };
      grid.appendChild(item);
    }
  } catch {}
}

function bindInpaintBar(wrap) {
  const btnToggle = $("rv-inp-toggle"), tools = $("rv-inp-tools");
  btnToggle.onclick = () => {
    const next = !isInpaintActive();
    setInpaintEnabled(next);
    btnToggle.classList.toggle("active", next);
    btnToggle.textContent = next ? "🎨 Inpaint: ВКЛ" : "🎨 Inpaint: ВЫКЛ";
    tools.classList.toggle("open", next);
    $("rv-area").style.cursor = next ? "crosshair" : "grab";
  };
  $("rv-tool-brush").onclick = () => { setMaskTool("brush"); $("rv-tool-brush").classList.add("active"); $("rv-tool-eraser").classList.remove("active"); };
  $("rv-tool-eraser").onclick = () => { setMaskTool("eraser"); $("rv-tool-eraser").classList.add("active"); $("rv-tool-brush").classList.remove("active"); };
  $("rv-brush-size").oninput = (e) => { setBrushSize(e.target.value); $("rv-brush-val").textContent = e.target.value; };
  $("rv-mask-undo").onclick = () => undoMaskStroke();
  $("rv-mask-clear").onclick = () => clearInpaintMask();
  document.addEventListener("keydown", (e) => {
    if (!wrap.classList.contains("open")) return;
    if (e.key === "Escape") { hideBrushCursor(); wrap.classList.remove("open"); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undoMaskStroke(); }
  });
}

function ensureRefViewerDom() {
  if ($("ref-lightbox")) return;
  const wrap = document.createElement("div");
  wrap.id = "ref-lightbox"; wrap.className = "lightbox";
  wrap.innerHTML = `<div class="inpaint-topbar"><button type="button" id="rv-inp-toggle" class="inp-pill-btn">🎨 Inpaint: ВЫКЛ</button><div id="rv-inp-tools" class="inp-tools-group"><button type="button" id="rv-tool-brush" class="inp-pill-btn active">🖌 Кисть</button><button type="button" id="rv-tool-eraser" class="inp-pill-btn">🧽 Ластик</button><input id="rv-brush-size" type="range" min="8" max="160" value="40" style="width:90px;margin:0 4px;" /><span id="rv-brush-val" style="font-size:11px;color:#fb923c;min-width:24px;">40</span><button type="button" id="rv-mask-undo" class="inp-pill-btn" title="Отменить мазок (Ctrl+Z)">↶</button><button type="button" id="rv-mask-clear" class="inp-pill-btn" style="color:#f87171;" title="Очистить маску">🗑</button></div></div><div class="lightbox-top"><div id="rv-zoom" class="lb-zoom-pill">100%</div><button type="button" id="rv-close" class="lightbox-close">✕</button></div><div class="ref-viewer-body"><div class="ref-side-history"><span class="ref-hist-title">Загруженные фото</span><button type="button" id="rv-pick-pc" class="btn-sec" style="width:100%;padding:9px 12px;font-size:13px;">📂 Загрузить с компьютера</button><div id="rv-recent-grid" class="ref-hist-grid"></div></div><div id="rv-area" class="lightbox-img-wrap"><button type="button" id="rv-center-pick" class="btn-primary" style="width:auto;padding:14px 26px;font-size:15px;">📂 Выбрать фото с компьютера</button><img id="rv-img" draggable="false" /></div><div class="ref-side-history"><div style="display:flex;justify-content:space-between;align-items:center;"><span class="ref-hist-title">Из генераций</span><button type="button" id="rv-hist-back" class="btn-mini" disabled>⬅</button></div><div id="rv-hist-grid" class="ref-hist-grid"></div></div></div><div class="lightbox-bar" style="justify-content:center;"><div id="rv-res" class="meta-pill"></div></div>`;
  document.body.appendChild(wrap);

  const area = $("rv-area"), img = $("rv-img");
  $("rv-close").onclick = () => { hideBrushCursor(); wrap.classList.remove("open"); };
  $("rv-zoom").onclick = resetTransform;
  const openPcPicker = (e) => { e.stopPropagation(); $("inp-ref-file")?.click(); };
  $("rv-pick-pc").onclick = openPcPicker; $("rv-center-pick").onclick = openPcPicker;
  $("rv-hist-back").onclick = () => { const p = histPath.split("/").filter(Boolean); p.pop(); histPath = p.join("/"); loadRightGenHistory(); };
  img.ondblclick = (e) => { if (!isInpaintActive()) { e.stopPropagation(); resetTransform(); } };
  img.onload = async () => {
    $("rv-res").innerHTML = `<span>Разрешение:</span><b>${img.naturalWidth} × ${img.naturalHeight}</b>`;
    await loadMaskForImage(activeSrc, img, area);
    setInpaintEnabled(isInpaintActive());
    applyTransform();
  };
  wrap.oncontextmenu = (e) => e.preventDefault();
  wrap.addEventListener("wheel", (e) => {
    if (e.target.closest(".ref-side-history, .inpaint-topbar")) return;
    e.preventDefault();
    const r = area.getBoundingClientRect(), cx = e.clientX - (r.left + r.width / 2), cy = e.clientY - (r.top + r.height / 2);
    const next = Math.min(6, Math.max(0.5, scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15))), ratio = next / scale;
    panX = cx - (cx - panX) * ratio; panY = cy - (cy - panY) * ratio; scale = next; applyTransform();
  }, { passive: false });

  area.addEventListener("mousedown", (e) => {
    if (e.target.closest("button")) return;
    if (isInpaintActive() && e.button === 0) { e.preventDefault(); onMaskDown(e, img); return; }
    if (e.button === 0 || e.button === 2) { e.preventDefault(); panning = true; moved = false; startX = e.clientX - panX; startY = e.clientY - panY; area.classList.add("grabbing"); }
  });
  window.addEventListener("mousemove", (e) => {
    if (wrap.classList.contains("open")) updateCursorPos(e, img);
    if (onMaskMove(e, img)) return;
    if (!panning) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    if (Math.abs(dx - panX) > 3 || Math.abs(dy - panY) > 3) moved = true;
    panX = dx; panY = dy; applyTransform();
  });
  window.addEventListener("mouseup", (e) => {
    if (onMaskUp()) return;
    if (!panning) return;
    panning = false; area.classList.remove("grabbing");
    if (!moved && e.target !== img && !e.target.closest("button, .ref-side-history, .inpaint-topbar")) { hideBrushCursor(); wrap.classList.remove("open"); }
  });
  bindInpaintBar(wrap);
}

export function openRefViewer(src, meta, onSelectFromHistory) {
  ensureRefViewerDom(); onSelectCb = onSelectFromHistory; activeSrc = src || null; resetTransform();
  const img = $("rv-img");
  if (src) {
    if ($("rv-center-pick")) $("rv-center-pick").style.display = "none";
    img.style.display = "block"; img.src = src;
    const w = meta?.width || "?", h = meta?.height || "?";
    $("rv-res").innerHTML = `<span>Разрешение:</span><b>${escapeHtml(`${w} × ${h}`)}</b>`;
  } else {
    if ($("rv-center-pick")) $("rv-center-pick").style.display = "inline-block";
    img.style.display = "none"; img.removeAttribute("src");
    $("rv-res").innerHTML = `<span>Изображение не выбрано — выберите слева, справа или нажмите «📂 С компа»</span>`;
  }
  $("ref-lightbox").classList.add("open");
  loadLeftRecentRefs(); loadRightGenHistory();
}

