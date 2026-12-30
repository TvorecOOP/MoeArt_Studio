import { $, tauriInvoke, sharedState } from "./core.js";
import { galState, isInsideFavorites, updatePasteButton, refreshGallery } from "./gallery.js";

export function bindGalleryControls() {
  document.addEventListener("click", () => $("gal-ctx-menu")?.classList.remove("open"));
  const toggleRight = () => {
    const isCollapsed = $("drawer-history").classList.toggle("collapsed");
    const icon = isCollapsed ? "‹" : "›";
    $("btn-right-handle").textContent = icon;
    if ($("btn-right-edge")) $("btn-right-edge").textContent = icon;
  };
  $("btn-right-handle").onclick = toggleRight;
  if ($("btn-right-edge")) $("btn-right-edge").onclick = toggleRight;

  $("btn-gal-back").onclick = () => {
    const parts = sharedState.currentGalleryPath.split("/").filter(Boolean);
    parts.pop(); sharedState.currentGalleryPath = parts.join("/"); refreshGallery();
  };
  $("btn-gal-refresh").onclick = () => refreshGallery();
  $("btn-gal-new-folder").onclick = () => { $("gal-new-folder-box").style.display = "flex"; $("inp-new-folder").value = ""; $("inp-new-folder").focus(); };
  $("btn-create-folder-cancel").onclick = () => { $("gal-new-folder-box").style.display = "none"; };

  const submitFolder = async () => {
    const name = $("inp-new-folder").value.trim();
    if (!name) return;
    try { await tauriInvoke("create_media_folder", { relPath: sharedState.currentGalleryPath, folderName: name }); $("gal-new-folder-box").style.display = "none"; refreshGallery(); } catch {}
  };
  $("btn-create-folder-ok").onclick = submitFolder;
  $("inp-new-folder").onkeydown = (e) => { if (e.key === "Enter") submitFolder(); if (e.key === "Escape") $("gal-new-folder-box").style.display = "none"; };

  $("btn-gal-paste").onclick = async () => {
    if (!galState.cutClipboard) return;
    try {
      await tauriInvoke("move_media_file", { srcRel: galState.cutClipboard.srcRel, dstRel: sharedState.currentGalleryPath, fileName: galState.cutClipboard.fileName });
      galState.cutClipboard = null; updatePasteButton(); refreshGallery();
    } catch {}
  };
  $("ctx-fav").onclick = async () => {
    if (!galState.ctxTargetFile) return;
    try {
      if (isInsideFavorites()) await tauriInvoke("delete_media_file", { relPath: sharedState.currentGalleryPath, fileName: galState.ctxTargetFile });
      else await tauriInvoke("favorite_media_file", { srcRel: sharedState.currentGalleryPath, fileName: galState.ctxTargetFile });
      refreshGallery();
    } catch {}
  };
  $("ctx-cut").onclick = () => { if (!galState.ctxTargetFile) return; galState.cutClipboard = { srcRel: sharedState.currentGalleryPath, fileName: galState.ctxTargetFile }; updatePasteButton(); refreshGallery(); };
  $("ctx-del").onclick = async () => {
    if (!galState.ctxTargetFile) return;
    try {
      await tauriInvoke("delete_media_file", { relPath: sharedState.currentGalleryPath, fileName: galState.ctxTargetFile });
      if (galState.cutClipboard?.srcRel === sharedState.currentGalleryPath && galState.cutClipboard?.fileName === galState.ctxTargetFile) { galState.cutClipboard = null; updatePasteButton(); }
      refreshGallery();
    } catch {}
  };
}
