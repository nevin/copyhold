// Sync: shares pinned clips and snippets between computers through the browser's own sync storage, when
// the person turns it on. Only clips with plain, visible text are shared, and sync pauses while the
// passphrase lock is on, so locked clips never leave this computer unencrypted.
//
// Each shared clip is one sync item, "clip.<id>", holding its text and organization and when it was last
// edited; the newest edit wins. A clip that stops being shared leaves a marker saying whether it was
// deleted or just unpinned, so other computers do the same. Markers are removed after 30 days.
import { createEntry, isExpired } from "../lib/entries.js";
import { getSettings, onSettingsChange } from "../lib/settings.js";
import * as store from "../lib/store.js";
import { announceEntries } from "./clips.js";
import { everyMinute } from "./tick.js";

const prefix = "clip.";
const sharedFields = ["text", "title", "description", "category", "subcategory", "tags", "abbreviation", "template", "pinned", "pinnedAt", "createdAt"];
// Chrome allows 100 KB of sync storage and 8 KB an item; Copyhold leaves room for other writes.
const totalBudget = 96_000;
const itemBudget = 8_000;
const markerLifetime = 30 * 86_400_000;

function editedAt(entry) {
  return entry.editedAt ?? entry.createdAt;
}

/** Whether a clip is shared: pinned or a snippet, with visible text that doesn't expire. */
export function isShared(entry) {
  return entry.kind !== "image" && !entry.sealed && (entry.pinned || Boolean(entry.abbreviation)) &&
    entry.visibility === "visible" && !entry.sensitive && !entry.expiresAt;
}

export function syncPayload(entry) {
  const payload = Object.fromEntries(sharedFields.filter((field) => entry[field] !== undefined).map((field) => [field, entry[field]]));
  return { ...payload, editedAt: editedAt(entry) };
}

// The fields another computer's copy sets here, with fields it left out cleared.
function remoteChanges(value) {
  const changes = {
    text: value.text ?? "", title: value.title ?? "", description: value.description ?? "",
    category: value.category ?? "", subcategory: value.subcategory ?? "", tags: value.tags ?? [],
    abbreviation: value.abbreviation ?? "", template: value.template === true, pinned: value.pinned === true,
  };
  if (value.pinnedAt) changes.pinnedAt = value.pinnedAt;
  return changes;
}

function itemSize(key, value) {
  return key.length + new TextEncoder().encode(JSON.stringify(value)).length;
}

async function setStatus(status) {
  await store.setMeta({ syncStatus: { at: Date.now(), ...status } });
  const channel = new BroadcastChannel("copyhold-sync");
  channel.postMessage("updated");
  channel.close();
}

/** Applies another computer's changes here, then shares this computer's changes. */
export function syncNow() {
  return navigator.locks.request("copyhold-sync", async () => {
    const { syncClips } = await getSettings();
    if (!syncClips) return;
    if (await store.getLock()) {
      await setStatus({ paused: "locked" });
      return;
    }
    const now = Date.now();
    /** @type {Record<string, any>} */
    const stored = await chrome.storage.sync.get(null);
    const remote = new Map(Object.entries(stored).filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key.slice(prefix.length), value]));
    const { syncKnown = [] } = await store.getMeta(["syncKnown"]);
    const known = new Set(syncKnown);
    /** @type {Record<string, any>} */
    const writes = {};
    const removes = [];
    let pulled = false;

    // Another computer's changes.
    const added = [];
    for (const [id, value] of remote) {
      const local = await store.get(id);
      if (value.gone) {
        if (now - Date.parse(value.editedAt) > markerLifetime) removes.push(prefix + id);
        if (!local || local.sealed || editedAt(local) >= value.editedAt) continue;
        if (value.gone === "deleted") await store.removeMany([id]);
        else await store.update(id, { pinned: false, abbreviation: "", editedAt: value.editedAt });
        known.delete(id);
        pulled = true;
        continue;
      }
      if (!local) {
        // Deleted here since the last sync: other computers delete it too.
        if (known.has(id)) {
          writes[prefix + id] = { gone: "deleted", editedAt: new Date(now).toISOString() };
          known.delete(id);
          continue;
        }
        // The same text saved separately on this computer gives way to the shared copy, so there's one.
        const duplicate = await store.findByHash(await store.contentDigest({ text: value.text ?? "" }));
        if (duplicate && !remote.has(duplicate.id) && !known.has(duplicate.id)) await store.removeMany([duplicate.id]);
        added.push({ ...createEntry(value), id, editedAt: value.editedAt });
        known.add(id);
        continue;
      }
      known.add(id);
      if (!local.sealed && value.editedAt > editedAt(local)) {
        await store.update(id, { ...remoteChanges(value), editedAt: value.editedAt });
        pulled = true;
      }
    }
    if (added.length) {
      await store.addWithIds(added);
      pulled = true;
    }

    // This computer's changes.
    const shared = (await store.listSyncable()).filter(isShared);
    const sharedIds = new Set(shared.map(({ id }) => id));
    let skipped = 0;
    for (const entry of shared) {
      const key = prefix + entry.id;
      const payload = syncPayload(entry);
      if (itemSize(key, payload) > itemBudget) {
        skipped++;
        continue;
      }
      const current = remote.get(entry.id);
      if (!current || current.editedAt < payload.editedAt) writes[key] = payload;
      known.add(entry.id);
    }
    // Clips shared before that are no longer pinned or snippets here.
    for (const [id, value] of remote) {
      if (value.gone || sharedIds.has(id) || writes[prefix + id]) continue;
      const local = await store.get(id);
      if (!local || isExpired(local) || local.sealed || editedAt(local) <= value.editedAt) continue;
      writes[prefix + id] = { gone: "unsynced", editedAt: editedAt(local) };
      known.delete(id);
    }

    // Keep within the sync quota: the largest new items wait if everything doesn't fit.
    const final = new Map([...remote].map(([id, value]) => [prefix + id, value]));
    for (const key of removes) final.delete(key);
    for (const [key, value] of Object.entries(writes)) final.set(key, value);
    let total = [...final].reduce((sum, [key, value]) => sum + itemSize(key, value), 0);
    for (const [key, value] of Object.entries(writes).sort(([, first], [, second]) => JSON.stringify(second).length - JSON.stringify(first).length)) {
      if (total <= totalBudget) break;
      if (value.gone) continue;
      total -= itemSize(key, value) - (remote.has(key.slice(prefix.length)) ? itemSize(key, remote.get(key.slice(prefix.length))) : 0);
      delete writes[key];
      known.delete(key.slice(prefix.length));
      skipped++;
    }

    if (Object.keys(writes).length) await chrome.storage.sync.set(writes);
    if (removes.length) await chrome.storage.sync.remove(removes);
    await store.setMeta({ syncKnown: [...known] });
    await setStatus({ count: shared.length - skipped, skipped });
    if (pulled) announceEntries();
  }).catch(async (error) => {
    console.error("Copyhold sync:", error);
    await setStatus({ error: true }).catch(() => {});
  });
}

let timer;
function syncSoon(delay = 3000) {
  clearTimeout(timer);
  timer = setTimeout(syncNow, delay);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && Object.keys(changes).some((key) => key.startsWith(prefix))) syncSoon(500);
});
new BroadcastChannel("copyhold-entries").addEventListener("message", () => syncSoon());
onSettingsChange((changes) => {
  if (changes.syncClips) syncSoon(0);
});
chrome.runtime.onStartup.addListener(() => syncSoon(0));
everyMinute(syncNow);
