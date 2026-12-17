// Clips as the background reads them for pasting: decrypted while Copyhold is unlocked, and labelled
// without revealing masked or hidden text.
import { isExpired } from "../lib/entries.js";
import { clipPreview } from "../lib/format.js";
import { createOpener } from "../lib/lock.js";
import { getUnlockedKey } from "../lib/session.js";
import * as store from "../lib/store.js";
import { fillTemplateNow } from "../lib/transforms.js";
import { t } from "../lib/i18n.js";

/**
 * Opens sealed clips with the unlocked key. While Copyhold is locked, sealed clips are left out.
 * @param {any[]} entries
 * @returns {Promise<{ clips: any[], locked: boolean }>}
 */
export async function openClips(entries) {
  const live = entries.filter((entry) => !isExpired(entry));
  if (!live.some((entry) => entry.sealed)) return { clips: live, locked: false };
  const key = await getUnlockedKey();
  if (!key) return { clips: live.filter((entry) => !entry.sealed), locked: true };
  const open = createOpener(key);
  const clips = [];
  for (const entry of live) {
    try {
      clips.push(await open(entry));
    } catch (error) {
      console.error("Copyhold could not open a clip:", error);
    }
  }
  return { clips, locked: false };
}

/** A clip's name for menus. Masked and hidden clips, and every clip while previews are hidden, show no text. */
export function clipLabel(clip, hidePreviews = false) {
  if (clip.title) return clip.title;
  if (clip.kind === "image") return t("image");
  if (hidePreviews || clip.visibility === "hidden") return t("untitledClip");
  if (clip.visibility === "masked") return clipPreview(clip.text, "masked");
  return clip.text.trim().replace(/\s+/g, " ").slice(0, 80) || t("spacesOnly");
}

/** The text a clip pastes as, with a template's placeholders filled in. */
export function pasteText(clip) {
  return clip.template ? fillTemplateNow(clip.text) : clip.text;
}

export function announceEntries() {
  const changes = new BroadcastChannel("copyhold-entries");
  changes.postMessage("updated");
  changes.close();
}

/** Records that a clip was pasted, so it moves to the top like a copied clip. */
export async function markUsed(clip) {
  await store.update(clip.id, { lastUsedAt: new Date().toISOString(), useCount: (clip.useCount ?? 0) + 1 });
  announceEntries();
}
