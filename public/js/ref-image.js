import { $ } from "./core.js";
import { openImageViewer } from "./lightbox.js";

let currentRefSrc = null;
let currentRefMeta = null;

function setRefImage(file) {
  if (!file || !file.type.startsWith("image/")) return;
  const reader = new FileReader();
  reader.onload = () => {
    currentRefSrc = reader.result;
    const probe = new Image();
    probe.onload = () => {
      currentRefMeta = {
        width: probe.naturalWidth,
        height: probe.naturalHeight,
        modelName: file.name,
        steps: "—",
        cfg: 0,
        sampler: "Исходник",
        scheduler: "—",
        seed: "—",
      };
    };
    probe.src = currentRefSrc;
    $("ref-preview").src = currentRefSrc;
    $("ref-preview").style.display = "block";
    $("ref-placeholder").style.display = "none";
    $("btn-ref-clear").style.display = "inline-block";
  };
  reader.readAsDataURL(file);
}

function clearRefImage() {
  currentRefSrc = null;
  currentRefMeta = null;
  $("inp-ref-file").value = "";
  $("ref-preview").src = "";
  $("ref-preview").style.display = "none";
  $("ref-placeholder").style.display = "block";
  $("btn-ref-clear").style.display = "none";
}

export function bindRefImageControls() {
  const box = $("ref-box"), drop = $("ref-drop-area"), inp = $("inp-ref-file");
  if (!box || !drop || !inp) return;

  $("btn-ref-pick").onclick = (e) => { e.stopPropagation(); inp.click(); };
  $("btn-ref-clear").onclick = (e) => { e.stopPropagation(); clearRefImage(); };
  inp.onchange = () => { if (inp.files?.[0]) setRefImage(inp.files[0]); };

  drop.onclick = () => {
    if (currentRefSrc) openImageViewer(currentRefSrc, currentRefMeta || {});
    else inp.click();
  };

  box.ondragover = (e) => { e.preventDefault(); box.classList.add("dragover"); };
  box.ondragleave = () => box.classList.remove("dragover");
  box.ondrop = (e) => {
    e.preventDefault();
    box.classList.remove("dragover");
    if (e.dataTransfer?.files?.[0]) setRefImage(e.dataTransfer.files[0]);
  };
}
