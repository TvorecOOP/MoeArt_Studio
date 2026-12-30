import { persistUiSettings } from "./settings.js";
import { $, tauriInvoke, escapeHtml, sharedState } from "./core.js";
import { openImageViewer } from "./lightbox.js";

export const galState = { cutClipboard: null, ctxTargetFile: null };
const MAX_CACHE = 100;
const thumbCache = new Map();
let loadSeq = 0;

export function isInsideFavorites() {
  const p = sharedState.currentGalleryPath;
  return p === "Избранное" || p.startsWith("Избранное/");
}

export function updatePasteButton() {
  const btn = $("btn-gal-paste");
  if (!btn) return;
  if (galState.cutClipboard && galState.cutClipboard.srcRel !== sharedState.currentGalleryPath) {
    btn.style.display = "inline-block"; btn.title = "Переместить " + galState.cutClipboard.fileName + " сюда";
  } else btn.style.display = "none";
}

function renderBreadcrumbs() {
  const bar = $("gal-breadcrumbs");
  if (!bar) return;
  const parts = sharedState.currentGalleryPath ? sharedState.currentGalleryPath.split("/").filter(Boolean) : [];
  let html = '<span class="crumb" data-path="">media</span>', acc = "";
  parts.forEach((p) => { acc = acc ? `${acc}/${p}` : p; html += ` <span>/</span> <span class="crumb" data-path="${escapeHtml(acc)}">${escapeHtml(p)}</span>`; });
  bar.innerHTML = html;
  bar.querySelectorAll(".crumb").forEach((el) => { el.onclick = () => { sharedState.currentGalleryPath = el.dataset.path; refreshGallery(); }; });
  if ($("btn-gal-back")) $("btn-gal-back").disabled = parts.length === 0;
}

function openCtxMenu(x, y, fileName) {
  galState.ctxTargetFile = fileName;
  const menu = $("gal-ctx-menu");
  if (!menu) return;
  if ($("ctx-fav")) $("ctx-fav").textContent = isInsideFavorites() ? "💔 Убрать из избранного" : "❤️ В избранное";
  menu.classList.add("open");
  menu.style.left = Math.min(window.innerWidth - 200, x) + "px";
  menu.style.top = Math.min(window.innerHeight - 115, y) + "px";
}

async function getImageSrc(relPath, fileName) {
  const key = `${relPath}/${fileName}`;
  if (thumbCache.has(key)) {
    const cached = thumbCache.get(key);
    thumbCache.delete(key);
    thumbCache.set(key, cached);
    return cached;
  }
  const b64 = await tauriInvoke("read_media_b64", { relPath, fileName });
  if (thumbCache.size >= MAX_CACHE) thumbCache.delete(thumbCache.keys().next().value);
  thumbCache.set(key, b64);
  return b64;
}

export async function refreshGallery() {
  const foldersBox = $("gal-folders"), gridBox = $("gal-grid"), emptyBox = $("gal-empty");
  if (!foldersBox || !gridBox) return;
  const seq = ++loadSeq, targetPath = sharedState.currentGalleryPath;
  renderBreadcrumbs(); updatePasteButton();
  persistUiSettings();
  try {
    const data = await tauriInvoke("list_media", { relPath: targetPath });
    if (seq !== loadSeq) return;
    const folders = Array.isArray(data?.folders) ? data.folders : [], files = Array.isArray(data?.files) ? data.files : [];
    const fragFolders = document.createDocumentFragment();
    folders.forEach((f) => {
      const div = document.createElement("div"), isFav = targetPath === "" && f === "Избранное";
      div.className = isFav ? "folder-item fav" : "folder-item"; div.textContent = (isFav ? "❤️ " : "📁 ") + f;
      div.onclick = () => { sharedState.currentGalleryPath = targetPath ? `${targetPath}/${f}` : f; refreshGallery(); };
      fragFolders.appendChild(div);
    });
    foldersBox.replaceChildren(fragFolders);
    if (emptyBox) emptyBox.style.display = (folders.length === 0 && files.length === 0) ? "block" : "none";

    const cards = await Promise.all(files.map(async (fileObj) => {
      const b64 = await getImageSrc(targetPath, fileObj.name).catch(() => null);
      if (!b64) return null;
      const card = document.createElement("div");
      const isCut = galState.cutClipboard?.srcRel === targetPath && galState.cutClipboard?.fileName === fileObj.name;
      card.className = isCut ? "gal-card cut" : "gal-card";
      const img = document.createElement("img"); img.src = b64;
      await img.decode().catch(() => {});
      card.appendChild(img);
      card.onclick = () => openImageViewer(b64, fileObj.meta || {});
      card.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); openCtxMenu(e.clientX, e.clientY, fileObj.name); };
      return card;
    }));
    if (seq === loadSeq) gridBox.replaceChildren(...cards.filter(Boolean));
  } catch {}
}

