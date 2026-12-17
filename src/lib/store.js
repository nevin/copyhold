import { isExpired } from "./entries.js";
import { seal, sealedFields } from "./lock.js";
import { t } from "./i18n.js";

let database;

// Sorts like the clip list: pinned first, then most recently used. ISO dates sort as text.
export function orderKey(entry) {
  return `${entry.pinned ? 1 : 0}:${entry.lastUsedAt ?? entry.createdAt}`;
}

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    // The database keeps its pre-rename name; renaming it would orphan existing clips.
    const request = indexedDB.open("clipfile", 7);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) request.result.createObjectStore("entries", { keyPath: "id" });
      if (oldVersion < 2) request.result.createObjectStore("clipboard");
      const entries = request.transaction.objectStore("entries");
      if (oldVersion < 3) entries.createIndex("expiresAt", "expiresAt");
      // The store holds settings and capture state, not clipboard contents.
      if (oldVersion < 4) request.transaction.objectStore("clipboard").name = "meta";
      if (oldVersion < 5) {
        // "order" loads the first screenful quickly; "hash" finds an existing copy of the same content.
        entries.createIndex("order", "order");
        entries.createIndex("hash", "hash");
        const cursorRequest = entries.openCursor();
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (!cursor) return;
          cursor.update({ ...cursor.value, order: orderKey(cursor.value) });
          cursor.continue();
        };
      }
      if (oldVersion < 6) {
        // Deleted clips wait in the trash before they're removed for good.
        request.result.createObjectStore("trash", { keyPath: "id" }).createIndex("deletedAt", "deletedAt");
        // Snippet abbreviations are looked up without loading every clip.
        entries.createIndex("abbreviation", "abbreviation");
      }
      // Finds a clip that differs only in spacing or capitals; filled in by backfillHashes.
      if (oldVersion < 7) entries.createIndex("similar", "similar");
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        database = undefined;
      };
      db.onclose = () => { database = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    database = undefined;
    throw error;
  });
  return database;
}

async function transact(mode, work, stores = ["entries"]) {
  const db = await openDatabase();
  const transaction = db.transaction(stores, mode);
  const complete = new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error("Storage transaction aborted."));
  });
  let request;
  try {
    request = work(transaction.objectStore(stores[0]), transaction);
  } catch (error) {
    transaction.abort();
    await complete.catch(() => {});
    throw error;
  }
  await complete;
  return request?.result;
}

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return btoa(String.fromCharCode(...digest));
}

/**
 * Identifies clipboard content without storing another copy of it.
 * @param {{ text?: string, image?: Blob }} content
 */
export async function contentDigest(content) {
  if (content.image) return `img:${await sha256(await content.image.arrayBuffer())}`;
  // Hash UTF-16 code units to distinguish all JavaScript strings.
  const text = content.text ?? "";
  return sha256(Uint16Array.from({ length: text.length }, (_, index) => text.charCodeAt(index)));
}

/** Text as compared for similar clips: spacing and capitals don't matter. */
export function similarText(text) {
  return text.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export async function similarDigest(text) {
  return `sim:${await contentDigest({ text: similarText(text) })}`;
}

export function list() {
  return transact("readonly", (store) => store.getAll())
    .then((entries) => entries.filter((entry) => !isExpired(entry)));
}

// The first clips in list order, read from the index without loading the whole history.
export async function listRecent(limit) {
  const entries = [];
  await transact("readonly", (store) => {
    const request = store.index("order").openCursor(null, "prev");
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor || entries.length >= limit) return;
      if (!isExpired(cursor.value)) entries.push(cursor.value);
      cursor.continue();
    };
  });
  return entries;
}

export function countUnpinned() {
  return transact("readonly", (store) => store.index("order").count(IDBKeyRange.upperBound("1", true)));
}

export async function getMeta(keys) {
  const requests = new Map();
  await transact("readonly", (meta) => {
    for (const key of keys) requests.set(key, meta.get(key));
  }, ["meta"]);
  return Object.fromEntries([...requests]
    .filter(([, request]) => request.result !== undefined)
    .map(([key, request]) => [key, request.result]));
}

export function setMeta(values, { keepExisting = false } = {}) {
  return transact("readwrite", (meta) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) {
        meta.delete(key);
        continue;
      }
      if (!keepExisting) {
        meta.put(value, key);
        continue;
      }
      const existing = meta.get(key);
      existing.onsuccess = () => {
        if (existing.result === undefined) meta.put(value, key);
      };
    }
  }, ["meta"]);
}

export async function getLock() {
  return (await getMeta(["lock"])).lock;
}

// The next automatic capture records the clipboard without saving it.
export function skipCurrentClipboard() {
  return setMeta({ skipClipboard: true });
}

export async function removeExpired() {
  let removed = false;
  await transact("readwrite", (store) => {
    const request = store.index("expiresAt").openCursor(IDBKeyRange.upperBound(new Date().toISOString()));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      cursor.delete();
      removed = true;
      cursor.continue();
    };
  });
  return removed;
}

// Deletes the least recently used unpinned clips beyond the limit, and returns how many it removed.
// Unpinned clips sort first in the order index, oldest first, so this reads only the clips it deletes.
export async function trimHistory(limit) {
  if (!limit) return 0;
  let removed = 0;
  await transact("readwrite", (store) => {
    const unpinned = IDBKeyRange.upperBound("1", true);
    const count = store.index("order").count(unpinned);
    count.onsuccess = () => {
      let excess = count.result - limit;
      if (excess <= 0) return;
      const request = store.index("order").openCursor(unpinned);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor || excess <= 0) return;
        cursor.delete();
        removed++;
        excess--;
        cursor.continue();
      };
    };
  });
  return removed;
}

// Adds the derived fields every stored clip has, and encrypts its contents when the lock is on.
async function prepare(entry, lock) {
  const record = { ...entry, order: orderKey(entry) };
  if (lock) {
    delete record.hash;
    delete record.similar;
    return seal(record, lock);
  }
  record.hash ??= await contentDigest(record);
  if (record.kind !== "image") record.similar ??= await similarDigest(record.text);
  return record;
}

export async function add(entries) {
  const lock = await getLock();
  const records = [];
  for (const entry of entries) records.push(await prepare(entry, lock));
  return transact("readwrite", (store) => {
    for (const record of records) store.add(record);
  });
}

// Puts back records exactly as remove returned them, for undo, and takes them out of the trash.
export function restore(records) {
  return transact("readwrite", (store, transaction) => {
    const trash = transaction.objectStore("trash");
    for (const record of records) {
      const { deletedAt, ...entry } = record;
      store.put(entry);
      trash.delete(record.id);
    }
  }, ["entries", "trash"]);
}

// Returns an unexpired clip with the same content, if there is one. Locked clips have no hash.
export async function findByHash(hash) {
  const matches = await transact("readonly", (store) => store.index("hash").getAll(hash));
  return matches.find((entry) => !isExpired(entry));
}

// Returns an unexpired clip whose text differs only in spacing or capitals. Locked clips have no digest.
export async function findSimilar(digest) {
  const matches = await transact("readonly", (store) => store.index("similar").getAll(digest));
  return matches.find((entry) => !isExpired(entry));
}

// The fields sync shares; changing one records when, so the newest edit wins between computers.
const editedFields = ["text", "title", "description", "category", "subcategory", "tags", "abbreviation", "template", "pinned"];

export async function update(id, changes) {
  const contentChanged = sealedFields.some((field) => field in changes);
  let sealedChanges;
  let hash;
  let similar;
  if (contentChanged) {
    const lock = await getLock();
    if (lock) sealedChanges = await seal({ ...changes }, lock);
    else if ("text" in changes) {
      hash = await contentDigest({ text: changes.text });
      similar = await similarDigest(changes.text);
    }
  }
  const edited = editedFields.some((field) => field in changes);
  const entry = await transact("readwrite", (store) => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (!request.result) return;
      // The revision tells views that this clip changed without comparing its contents.
      const next = { ...request.result, ...(sealedChanges ?? changes), revision: (request.result.revision ?? 0) + 1 };
      if (sealedChanges) next.sealed = { ...request.result.sealed, ...sealedChanges.sealed };
      if (hash) next.hash = hash;
      if (similar && next.kind !== "image") next.similar = similar;
      // Sync passes the time of the edit it applies, so the clip doesn't look newly edited here.
      if (edited && !("editedAt" in changes)) next.editedAt = new Date().toISOString();
      // Pinning records when, so pinned clips keep stable Alt+number slots.
      if (changes.pinned === true && !request.result.pinned && !changes.pinnedAt) next.pinnedAt = new Date().toISOString();
      if (changes.pinned === false) delete next.pinnedAt;
      // An empty abbreviation is removed, so it isn't indexed.
      if ("abbreviation" in changes && !changes.abbreviation) delete next.abbreviation;
      if (next.pinned && next.defaultExpiry) {
        next.expiresAt = null;
        next.defaultExpiry = false;
      }
      next.order = orderKey(next);
      store.put(next);
    };
    return request;
  });
  if (!entry) throw new Error(t("errorClipRemoved"));
}

export function remove(id) {
  return removeMany([id]);
}

/**
 * Deletes clips, moving them to the trash unless permanent is set. Returns the records as they were.
 * Expiry, history trimming, and freeing space delete permanently; deleting by hand goes to the trash.
 * @param {string[]} ids
 * @param {{ permanent?: boolean }} [options]
 */
export async function removeMany(ids, { permanent = false } = {}) {
  const removed = [];
  const deletedAt = new Date().toISOString();
  await transact("readwrite", (store, transaction) => {
    const trash = transaction.objectStore("trash");
    for (const id of new Set(ids)) {
      const request = store.get(id);
      request.onsuccess = () => {
        if (!request.result) return;
        removed.push(request.result);
        store.delete(id);
        if (!permanent) trash.put({ ...request.result, deletedAt });
      };
    }
  }, ["entries", "trash"]);
  return removed;
}

/** Clips in the trash, most recently deleted first. */
export async function listTrash() {
  const records = await transact("readonly", (trash) => trash.getAll(), ["trash"]);
  return records.sort((first, second) => second.deletedAt.localeCompare(first.deletedAt));
}

export function countTrash() {
  return transact("readonly", (trash) => trash.count(), ["trash"]);
}

/** Moves clips from the trash back into the history. */
export async function restoreFromTrash(ids) {
  const records = await transact("readonly", (trash) => {
    const found = [];
    for (const id of ids) {
      const request = trash.get(id);
      request.onsuccess = () => { if (request.result) found.push(request.result); };
    }
    // transact returns request.result once the transaction completes, so this hands back the found records.
    return { get result() { return found; } };
  }, ["trash"]);
  await restore(records);
  return records.length;
}

/** Deletes clips from the trash for good, or all of them when no ids are given. */
export function deleteFromTrash(ids) {
  return transact("readwrite", (trash) => {
    if (!ids) trash.clear();
    else for (const id of ids) trash.delete(id);
  }, ["trash"]);
}

/** Removes trashed clips deleted more than the given number of days ago. Returns whether any were removed. */
export async function purgeTrash(days = 30) {
  let removed = false;
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  await transact("readwrite", (trash) => {
    const request = trash.index("deletedAt").openCursor(IDBKeyRange.upperBound(cutoff));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      cursor.delete();
      removed = true;
      cursor.continue();
    };
  }, ["trash"]);
  return removed;
}

/** Abbreviations in use, with the ids of their clips. */
export async function listAbbreviations() {
  const found = [];
  await transact("readonly", (store) => {
    const request = store.index("abbreviation").openKeyCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      found.push({ abbreviation: String(cursor.key), id: String(cursor.primaryKey) });
      cursor.continue();
    };
  });
  return found;
}

export function get(id) {
  return transact("readonly", (store) => store.get(id));
}

// Clips saved before version 1.2 have no hash, and before 1.5 no similar-text digest; this adds them so
// duplicates can be found.
export async function backfillHashes() {
  const missing = (await transact("readonly", (store) => store.getAll()))
    .filter((entry) => !entry.sealed && (!entry.hash || (entry.kind !== "image" && !entry.similar)));
  if (!missing.length) return 0;
  const digests = new Map();
  for (const entry of missing) {
    digests.set(entry.id, {
      hash: entry.hash ?? await contentDigest(entry),
      ...(entry.kind === "image" ? {} : { similar: await similarDigest(entry.text) }),
    });
  }
  await transact("readwrite", (store) => {
    for (const [id, digest] of digests) {
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result && !request.result.sealed) store.put({ ...request.result, ...digest });
      };
    }
  });
  return digests.size;
}

/** Pinned clips and clips with an abbreviation, read from indexes rather than the whole history. */
export async function listSyncable() {
  const found = new Map();
  await transact("readonly", (store) => {
    const pinned = store.index("order").getAll(IDBKeyRange.lowerBound("1:"));
    pinned.onsuccess = () => { for (const entry of pinned.result) found.set(entry.id, entry); };
    const abbreviated = store.index("abbreviation").getAll();
    abbreviated.onsuccess = () => { for (const entry of abbreviated.result) found.set(entry.id, entry); };
  });
  return [...found.values()].filter((entry) => !isExpired(entry));
}

/** Adds clips with the ids they already have, such as clips from another computer. Skips ids in use. */
export async function addWithIds(entries) {
  const lock = await getLock();
  const records = [];
  for (const entry of entries) records.push(await prepare(entry, lock));
  return transact("readwrite", (store) => {
    for (const record of records) {
      const existing = store.getKey(record.id);
      existing.onsuccess = () => { if (existing.result === undefined) store.add(record); };
    }
  });
}

/**
 * Rewrites every clip, for turning the lock on or off. The transform runs before the write
 * transaction, because encryption is asynchronous and a transaction can't wait for it.
 * @param {(entry: any) => Promise<any>} transform
 * @param {Record<string, unknown>} meta Meta values to write in the same transaction.
 */
export async function rewriteAll(transform, meta) {
  const records = [];
  for (const entry of await transact("readonly", (store) => store.getAll())) records.push(await transform(entry));
  // Trashed clips are rewritten too, so turning the lock on encrypts them as well.
  const trashed = [];
  for (const entry of await transact("readonly", (trash) => trash.getAll(), ["trash"])) {
    const { deletedAt, ...rest } = entry;
    trashed.push({ ...await transform(rest), deletedAt });
  }
  await transact("readwrite", (store, transaction) => {
    for (const record of records) store.put({ ...record, order: orderKey(record) });
    const trash = transaction.objectStore("trash");
    for (const record of trashed) trash.put(record);
    const metaStore = transaction.objectStore("meta");
    for (const [key, value] of Object.entries(meta)) {
      if (value === undefined) metaStore.delete(key);
      else metaStore.put(value, key);
    }
  }, ["entries", "meta", "trash"]);
}
