import { $, tauriInvoke, uiLog } from "./core.js";

let canvas = null, ctx = null, cursorEl = null;
let inpaintEnabled = false, brushSize = 40, toolMode = "brush";
let isDrawing = false, hasStrokes = false, activeImageSrc = null;
const undoStack = [];

export const isInpaintActive = () => inpaintEnabled;
export const hasInpaintMask = () => hasStrokes && Boolean(canvas);

function ensureCursor() {
  if (!cursorEl) {
    cursorEl = document.createElement("div");
    cursorEl.className = "brush-cursor";
    document.body.appendChild(cursorEl);
  }
}

export function updateCursorPos(e, imgEl) {
  ensureCursor();
  if (!inpaintEnabled || !imgEl || imgEl.style.display === "none") { cursorEl.style.display = "none"; return; }
  const r = imgEl.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  cursorEl.style.display = inside ? "block" : "none";
  if (inside) { cursorEl.style.left = e.clientX + "px"; cursorEl.style.top = e.clientY + "px"; cursorEl.style.width = brushSize + "px"; cursorEl.style.height = brushSize + "px"; }
}
export function hideBrushCursor() { if (cursorEl) cursorEl.style.display = "none"; }

export function setInpaintEnabled(flag) {
  inpaintEnabled = Boolean(flag);
  if (!inpaintEnabled) hideBrushCursor();
  if (canvas) canvas.style.visibility = inpaintEnabled ? "visible" : "hidden";
  const badge = $("ref-inpaint-badge");
  if (badge) {
    badge.textContent = inpaintEnabled ? "INPAINT: ВКЛ" : "INPAINT: ВЫКЛ";
    badge.style.color = inpaintEnabled ? "#fb923c" : "#64748b";
    badge.style.borderColor = inpaintEnabled ? "rgba(234, 88, 12, 0.5)" : "#334155";
    badge.style.background = inpaintEnabled ? "rgba(234, 88, 12, 0.15)" : "#1e293b";
  }
  syncMiniMaskPreview();
}
export function setBrushSize(sz) { brushSize = Math.max(6, Math.min(180, Number(sz) || 40)); }
export function setMaskTool(mode) { toolMode = mode === "eraser" ? "eraser" : "brush"; }

function checkCanvasHasInk() {
  if (!canvas || !ctx || canvas.width === 0 || canvas.height === 0) return false;
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] > 15) return true;
  }
  return false;
}

export function syncMiniMaskPreview() {
  const mini = $("ref-mask-preview");
  if (!mini) return;
  if (inpaintEnabled && hasStrokes && canvas) { mini.src = canvas.toDataURL("image/png"); mini.style.display = "block"; }
  else { mini.style.display = "none"; mini.removeAttribute("src"); }
}

async function persistMaskToDisk() {
  if (!activeImageSrc) return;
  try {
    if (hasStrokes && canvas) {
      await tauriInvoke("save_image_mask", { imageDataUrl: activeImageSrc, maskDataUrl: canvas.toDataURL("image/png") });
      uiLog("INFO", `Маска сохранена (${canvas.width}x${canvas.height})`);
    } else {
      await tauriInvoke("delete_image_mask", { imageDataUrl: activeImageSrc });
    }
  } catch (e) { uiLog("ERR", `Ошибка сохранения маски: ${e}`); }
}

export async function clearInpaintMask() {
  if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
  undoStack.length = 0; hasStrokes = false; syncMiniMaskPreview();
  await persistMaskToDisk();
}

export async function undoMaskStroke() {
  if (!ctx || !canvas || undoStack.length === 0) return;
  ctx.putImageData(undoStack.pop(), 0, 0);
  hasStrokes = checkCanvasHasInk();
  syncMiniMaskPreview();
  await persistMaskToDisk();
}

export async function loadMaskForImage(imageSrc, imgEl, wrapEl) {
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.style.cssText = "position:absolute;pointer-events:none;border-radius:10px;opacity:0.55;transform-origin:center center;will-change:transform;";
    ctx = canvas.getContext("2d");
  }
  if (wrapEl && !wrapEl.contains(canvas)) wrapEl.appendChild(canvas);

  if (!imageSrc) {
    activeImageSrc = null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    undoStack.length = 0; hasStrokes = false;
    syncMiniMaskPreview();
    return;
  }

  if (activeImageSrc === imageSrc && checkCanvasHasInk()) {
    hasStrokes = true;
    syncMiniMaskPreview();
    return;
  }

  activeImageSrc = imageSrc;
  const w = imgEl?.naturalWidth || 832, h = imgEl?.naturalHeight || 1216;
  canvas.width = w; canvas.height = h;
  ctx.clearRect(0, 0, w, h); undoStack.length = 0; hasStrokes = false;

  try {
    const saved = await tauriInvoke("load_image_mask", { imageDataUrl: imageSrc });
    if (saved) {
      await new Promise((resolve) => {
        const mImg = new Image();
        mImg.onload = () => {
          ctx.drawImage(mImg, 0, 0, w, h);
          hasStrokes = checkCanvasHasInk();
          if (hasStrokes) uiLog("OK", `Загружена маска с диска (${w}x${h})`);
          syncMiniMaskPreview();
          resolve();
        };
        mImg.onerror = () => resolve();
        mImg.src = saved;
      });
    } else {
      syncMiniMaskPreview();
    }
  } catch { syncMiniMaskPreview(); }
}

export function syncMaskGeometry(imgEl, scale, panX, panY) {
  if (!canvas || !imgEl || imgEl.style.display === "none") { if (canvas) canvas.style.display = "none"; return; }
  canvas.style.display = "block";
  canvas.style.width = imgEl.offsetWidth + "px"; canvas.style.height = imgEl.offsetHeight + "px";
  canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
}

function drawAt(e, imgEl) {
  const r = imgEl.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * canvas.width, y = ((e.clientY - r.top) / r.height) * canvas.height;
  const k = canvas.width / r.width;
  ctx.save();
  ctx.globalCompositeOperation = toolMode === "eraser" ? "destination-out" : "source-over";
  ctx.fillStyle = "#ff3b30";
  ctx.beginPath(); ctx.arc(x, y, (brushSize * k) / 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (toolMode === "brush") hasStrokes = true;
}

export function onMaskDown(e, imgEl) {
  if (!inpaintEnabled || e.button !== 0 || !canvas || imgEl.style.display === "none") return false;
  const r = imgEl.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return false;
  undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  if (undoStack.length > 25) undoStack.shift();
  isDrawing = true; drawAt(e, imgEl); return true;
}
export function onMaskMove(e, imgEl) { if (!isDrawing) return false; drawAt(e, imgEl); return true; }
export function onMaskUp() {
  if (!isDrawing) return false;
  isDrawing = false;
  hasStrokes = checkCanvasHasInk();
  syncMiniMaskPreview(); persistMaskToDisk();
  return true;
}

export function exportComfyMaskDataUrl() {
  if (!inpaintEnabled || !canvas || !checkCanvasHasInk()) {
    uiLog("INFO", "Экспорт маски: активных мазков нет (режим без маски)");
    return null;
  }
  const out = document.createElement("canvas");
  out.width = canvas.width; out.height = canvas.height;
  const octx = out.getContext("2d");
  octx.fillStyle = "#000000"; octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(canvas, 0, 0);
  const imgData = octx.getImageData(0, 0, out.width, out.height), d = imgData.data;
  let whitePixels = 0;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] > 15 ? 255 : 0;
    if (v === 255) whitePixels++;
    d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
  }
  octx.putImageData(imgData, 0, 0);
  const pct = ((whitePixels / (out.width * out.height)) * 100).toFixed(1);
  uiLog("OK", `Экспорт маски для ComfyUI: ${out.width}x${out.height}, покрытие ${pct}%`);
  return out.toDataURL("image/png");
}


