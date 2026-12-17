// The toolbar badge: the paste queue's length, or for a few seconds the result of a save or paste made
// without opening the popup.
import { getQueue } from "../lib/queue.js";
import { t } from "../lib/i18n.js";

let flashing = false;
let flashTimer;

/** Shows how many clips wait in the paste queue, or nothing when it's empty. */
export async function showQueueCount() {
  if (flashing) return;
  try {
    const count = (await getQueue()).length;
    await chrome.action.setBadgeBackgroundColor({ color: "#4334a3" });
    await chrome.action.setBadgeText({ text: count ? String(Math.min(count, 99)) : "" });
    await chrome.action.setTitle({ title: count ? t("badgeQueueTitle", count) : t("extName") });
  } catch (error) {
    console.error("Copyhold badge:", error);
  }
}

/**
 * Confirms an action with a tick, or shows ! and the error in the tooltip.
 * @param {{ error?: string, message?: string }} result
 */
export async function flashBadge(result) {
  const failed = Boolean(result?.error);
  flashing = true;
  clearTimeout(flashTimer);
  try {
    await chrome.action.setBadgeBackgroundColor({ color: failed ? "#9a2340" : "#176044" });
    await chrome.action.setBadgeText({ text: failed ? "!" : "✓" });
    await chrome.action.setTitle({ title: t("badgeTitle", failed ? result.error : result.message) });
  } catch (error) {
    console.error("Copyhold badge:", error);
  }
  flashTimer = setTimeout(() => {
    flashing = false;
    showQueueCount();
  }, 4000);
}
