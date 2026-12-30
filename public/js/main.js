import { loadPartials } from "./core.js";
import { initUiSettings } from "./settings.js";
import { bindParamsUi } from "./params-ui.js";
import { refreshAllModelLists, refreshExePath, updateComfyStatus, bindComfyControls } from "./comfy-ctrl.js";
import { pollAppLogs, pollComfyLog, bindLogCopyButtons } from "./logs.js";
import { refreshGallery } from "./gallery.js";
import { bindGalleryControls } from "./gallery-actions.js";
import { bindGenerateButton } from "./generate.js";

(async () => {
  await loadPartials();
  bindParamsUi(refreshAllModelLists);
  bindComfyControls();
  bindLogCopyButtons();
  bindGalleryControls();
  bindGenerateButton();

  await initUiSettings();
  await refreshExePath();
  await refreshGallery();

  pollAppLogs();
  pollComfyLog();
  updateComfyStatus();

  setInterval(pollAppLogs, 600);
  setInterval(pollComfyLog, 2000);
  setInterval(updateComfyStatus, 3000);
})();
