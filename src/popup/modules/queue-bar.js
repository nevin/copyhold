// The paste queue in the popup: a bar saying what's queued and what pastes next, the Collect copies
// switch in the ⋯ menu, and adding clips from a clip's menu or a selection.
import { addToQueue, clearQueue, getQueue, onQueueChange } from "../../lib/queue.js";
import { getSettings, onSettingsChange, updateSettings } from "../../lib/settings.js";
import * as store from "../../lib/store.js";
import { t, tn } from "../../lib/i18n.js";
import { byId, run, status } from "./dom.js";
import { clipName, loaders } from "./list.js";
import { state } from "./state.js";

const bar = byId("queue-bar");
const collectItem = byId("queue-collect");
let collecting = false;

function shortcut() {
  return state.pasteNextShortcut || t("pasteNextUnset");
}

export async function showQueue() {
  const ids = await getQueue();
  collectItem.setAttribute("aria-checked", String(collecting));
  byId("queue-stop").hidden = !collecting;
  bar.hidden = !ids.length && !collecting;
  if (bar.hidden) return;
  const next = ids.length ? await store.get(ids[0]) : undefined;
  const [opened] = next ? await loaders.prepare([next]).catch(() => []) : [];
  const parts = [ids.length ? tn("queueCount", ids.length) : t("queueEmptyCollecting")];
  if (opened) parts.push(t("queueNext", clipName(opened), shortcut()));
  if (collecting) parts.push(t("queueCollecting"));
  byId("queue-summary").textContent = parts.join(" ");
}

/** Adds text clips to the end of the queue. */
export function queueClips(clips) {
  return run(async () => {
    const text = clips.filter((clip) => clip.kind !== "image");
    if (!text.length) return;
    await addToQueue(text.map(({ id }) => id));
    status(tn("queuedClips", text.length, shortcut()));
  });
}

collectItem.addEventListener("click", () => run(async () => {
  byId("app-menu").hidePopover();
  await updateSettings({ collectToQueue: !collecting });
  status(collecting ? t("queueCollectOff") : t("queueCollectOn", shortcut()));
}));
byId("queue-stop").addEventListener("click", () => run(() => updateSettings({ collectToQueue: false })));
byId("queue-clear").addEventListener("click", () => run(async () => {
  await clearQueue();
  status(t("queueCleared"));
}));

onQueueChange(() => run(showQueue));
onSettingsChange((changes) => {
  if (!("collectToQueue" in changes)) return;
  collecting = changes.collectToQueue;
  run(showQueue);
});
// The name of the next clip can change when it's edited or the lock opens.
new BroadcastChannel("copyhold-entries").addEventListener("message", () => run(showQueue));
run(async () => {
  collecting = (await getSettings()).collectToQueue;
  await showQueue();
});
