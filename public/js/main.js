import { loadPartials } from "./core.js";
import { initUiSettings } from "./settings.js";
import { bindParamsUi } from "./params-ui.js";
import { refreshAllModelLists, refreshExePath, updateComfyStatus, bindComfyControls } from "./comfy-ctrl.js";
import { pollAppLogs, bindLogCopyButtons } from "./logs.js";
import { refreshGallery } from "./gallery.js";
import { bindGalleryControls } from "./gallery-actions.js";
import { bindGenerateButton } from "./generate.js";
import { bindRefImageControls } from "./ref-image.js";

(async () => {
  await loadPartials();
  bindParamsUi(refreshAllModelLists);
  bindComfyControls();
  bindLogCopyButtons();
  bindGalleryControls();
  bindGenerateButton();
  bindRefImageControls();

  await initUiSettings();
  await refreshExePath();
  await refreshGallery();

  pollAppLogs();
  updateComfyStatus();

  setInterval(pollAppLogs, 600);
  setInterval(updateComfyStatus, 3000);
})();
