import { $, tauriInvoke } from "./core.js";
import { openRefViewer } from "./ref-viewer.js";

let currentRefSrc = null;
let currentRefMeta = null;

function syncImg2ImgControlsState() {
  const active = Boolean(currentRefSrc);
  ["inp-cfg", "inp-denoise"].forEach((id) => {
    const grp = $(id)?.closest(".control-group");
    if (grp) grp.classList.toggle("disabled-group", !active);
  });
}

async function applyRefDataUrl(dataUrl, fileName = "reference.png", saveToHistory = false) {
  currentRefSrc = dataUrl;
  const probe = new Image();
  probe.onload = () => {
    currentRefMeta = { width: probe.naturalWidth, height: probe.naturalHeight, modelName: fileName };
    if ($("rv-img") && $("ref-lightbox")?.classList.contains("open")) {
      $("rv-img").style.display = "block";
      $("rv-img").src = dataUrl;
      $("rv-res").innerHTML = `<span>Разрешение:</span><b>${probe.naturalWidth} × ${probe.naturalHeight}</b>`;
    }
  };
  probe.src = dataUrl;
  $("ref-preview").src = dataUrl;
  $("ref-preview").style.display = "block";
  $("ref-placeholder").style.display = "none";
  $("btn-ref-clear").style.display = "inline-block";
  syncImg2ImgControlsState();

  if (saveToHistory) {
    try {
      await tauriInvoke("save_ref_history", { dataUrl, origName: fileName });
      if ($("ref-lightbox")?.classList.contains("open")) openRefViewer(dataUrl, currentRefMeta || {}, applyRefDataUrl);
    } catch {}
  }
}

function setRefImage(file) {
  if (!file || !file.type.startsWith("image/")) return;
  const reader = new FileReader();
  reader.onload = () => applyRefDataUrl(reader.result, file.name, true);
  reader.readAsDataURL(file);
}

function clearRefImage() {
  currentRefSrc = null; currentRefMeta = null;
  $("inp-ref-file").value = ""; $("ref-preview").src = "";
  $("ref-preview").style.display = "none"; $("ref-placeholder").style.display = "block";
  $("btn-ref-clear").style.display = "none";
  syncImg2ImgControlsState();
}

export function bindRefImageControls() {
  const box = $("ref-box"), drop = $("ref-drop-area"), inp = $("inp-ref-file");
  if (!box || !drop || !inp) return;
  syncImg2ImgControlsState();

  $("btn-ref-clear").onclick = (e) => { e.stopPropagation(); clearRefImage(); };
  inp.onchange = () => { if (inp.files?.[0]) setRefImage(inp.files[0]); };

  drop.onclick = () => openRefViewer(currentRefSrc, currentRefMeta || {}, applyRefDataUrl);

  box.ondragover = (e) => { e.preventDefault(); box.classList.add("dragover"); };
  box.ondragleave = () => box.classList.remove("dragover");
  box.ondrop = (e) => { e.preventDefault(); box.classList.remove("dragover"); if (e.dataTransfer?.files?.[0]) setRefImage(e.dataTransfer.files[0]); };
}

export function getRefImageDataUrl() {
  return currentRefSrc;
}
