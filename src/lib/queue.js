// The paste queue: clips waiting to be pasted one after another, each with the Paste next shortcut.
// It holds clip ids only, so it reveals nothing while Copyhold is locked.
import { isExpired } from "./entries.js";
import * as store from "./store.js";

const channelName = "copyhold-queue";
// A queue longer than this is trimmed from the front, so collecting copies can't grow it without end.
export const maxQueue = 100;

function withQueueLock(work) {
  return navigator.locks.request("copyhold-queue", work);
}

/** @returns {Promise<string[]>} Clip ids, next first. */
export async function getQueue() {
  const { pasteQueue } = await store.getMeta(["pasteQueue"]);
  return Array.isArray(pasteQueue) ? pasteQueue : [];
}

async function save(ids) {
  await store.setMeta({ pasteQueue: ids.length ? ids : undefined });
  const channel = new BroadcastChannel(channelName);
  channel.postMessage(ids.length);
  channel.close();
}

/** Adds clips to the end of the queue. */
export function addToQueue(ids) {
  return withQueueLock(async () => save([...await getQueue(), ...ids].slice(-maxQueue)));
}

export function clearQueue() {
  return withQueueLock(() => save([]));
}

/** Removes one position from the queue. */
export function removeFromQueue(index) {
  return withQueueLock(async () => {
    const ids = await getQueue();
    ids.splice(index, 1);
    await save(ids);
  });
}

/**
 * Takes the next clip that still exists off the front of the queue and gives it to use. If use returns
 * false, such as when there was no text field to paste into, the clip stays at the front.
 * @param {(entry: any) => Promise<boolean>} use
 * @returns {Promise<{ used: boolean, empty: boolean, remaining: number }>}
 */
export function takeNext(use) {
  return withQueueLock(async () => {
    const ids = await getQueue();
    let entry;
    while (ids.length && !entry) {
      entry = await store.get(ids[0]);
      if (entry && isExpired(entry)) entry = undefined;
      if (!entry) ids.shift();
    }
    if (!entry) {
      await save(ids);
      return { used: false, empty: true, remaining: 0 };
    }
    const used = await use(entry);
    if (used) ids.shift();
    await save(ids);
    return { used, empty: false, remaining: ids.length };
  });
}

/** Calls the listener with the queue's length whenever it changes, in any Copyhold page. */
export function onQueueChange(listener) {
  const channel = new BroadcastChannel(channelName);
  channel.addEventListener("message", ({ data }) => listener(data));
  return () => channel.close();
}
