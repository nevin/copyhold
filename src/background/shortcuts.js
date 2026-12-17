import { describeSave, saveSelection } from "../lib/clipboard.js";
import { t } from "../lib/i18n.js";
import { flashBadge } from "./badge.js";

export const saveSelectionMenu = "copyhold-save-selection";

async function showResult(result) {
  await flashBadge(result);
  if (!result?.error) {
    const changes = new BroadcastChannel("copyhold-entries");
    changes.postMessage("updated");
    changes.close();
  }
}

/**
 * Handles the Save clipboard keyboard command and the Save selection context menu item, which
 * paste.js creates with the other menu items.
 * @param {() => Promise<any>} saveClipboard Reads and saves the clipboard in this browser's background.
 */
export function setUpShortcuts(saveClipboard) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== saveSelectionMenu || !info.selectionText) return;
    saveSelection(info.selectionText, { url: info.pageUrl, title: tab?.title })
      .then((result) => showResult({ ...result, message: describeSave(result) }))
      .catch((error) => showResult({ error: error.message || t("errorSaveSelection") }));
  });
  chrome.commands.onCommand.addListener((command) => {
    if (command !== "save-clipboard") return;
    saveClipboard()
      .then(showResult)
      .catch((error) => showResult({ error: error.message || t("errorSaveClipboard") }));
  });
}
