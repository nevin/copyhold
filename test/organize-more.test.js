import assert from "node:assert/strict";
import test from "node:test";
import "./helpers/environment.js";
import * as clipboard from "../src/lib/clipboard.js";
import { findDuplicates, findOldClips } from "../src/lib/cleanup.js";
import { createEntry } from "../src/lib/entries.js";
import * as queue from "../src/lib/queue.js";
import * as settings from "../src/lib/settings.js";
import * as store from "../src/lib/store.js";

async function clear() {
  await store.removeMany((await store.list()).map(({ id }) => id), { permanent: true });
  await queue.clearQueue();
}

test("copies that differ only in spacing or capitals replace the older clip", async () => {
  await clear();
  await clipboard.saveContent({ text: "Meeting at Noon" }, "automatic");
  const [first] = await store.list();
  await store.update(first.id, { category: "Work" });
  const result = await clipboard.saveContent({ text: "  meeting   at noon " }, "automatic");
  assert.equal(result.merged, true);
  const clips = await store.list();
  assert.equal(clips.length, 1);
  assert.equal(clips[0].text, "  meeting   at noon ");
  assert.equal(clips[0].category, "Work");
});

test("pinned clips and snippets keep their exact text, and merging can be turned off", async () => {
  await clear();
  await clipboard.saveContent({ text: "Hello World" }, "automatic");
  const [pinned] = await store.list();
  await store.update(pinned.id, { pinned: true });
  assert.equal((await clipboard.saveContent({ text: "hello world" }, "automatic")).added, true);
  await clear();
  await settings.updateSettings({ mergeSimilar: false });
  await clipboard.saveContent({ text: "Same" }, "automatic");
  assert.equal((await clipboard.saveContent({ text: "same" }, "automatic")).added, true);
  await settings.updateSettings({ mergeSimilar: true });
});

test("collecting copies queues them in order, and Paste next takes them one at a time", async () => {
  await clear();
  await settings.updateSettings({ collectToQueue: true });
  for (const text of ["one", "two", "three"]) await clipboard.saveContent({ text }, "automatic");
  await settings.updateSettings({ collectToQueue: false });
  await clipboard.saveContent({ text: "not queued" }, "automatic");
  const pasted = [];
  const paste = async (entry) => {
    pasted.push(entry.text);
    return true;
  };
  assert.deepEqual(await queue.takeNext(paste), { used: true, empty: false, remaining: 2 });
  // A paste that fails, such as with no text field, leaves the clip at the front.
  assert.deepEqual(await queue.takeNext(async () => false), { used: false, empty: false, remaining: 2 });
  // Deleted clips are skipped.
  const two = (await store.list()).find((clip) => clip.text === "two");
  await store.remove(two.id);
  await queue.takeNext(paste);
  assert.deepEqual(await queue.takeNext(paste), { used: false, empty: true, remaining: 0 });
  assert.deepEqual(pasted, ["one", "three"]);
});

test("the paste queue keeps at most its limit, dropping the oldest", async () => {
  await clear();
  await queue.addToQueue(Array.from({ length: queue.maxQueue + 5 }, (_, index) => `id-${index}`));
  const ids = await queue.getQueue();
  assert.equal(ids.length, queue.maxQueue);
  assert.equal(ids[0], "id-5");
  await queue.clearQueue();
});

test("clean-up finds duplicates and old clips but never pinned clips, snippets, or templates", () => {
  const day = 86_400_000;
  const now = Date.parse("2026-12-01T00:00:00Z");
  const at = (days) => new Date(now - days * day).toISOString();
  const clips = [
    createEntry({ text: "Report", title: "Q3", createdAt: at(400) }),
    createEntry({ text: "report ", createdAt: at(2) }),
    createEntry({ text: "REPORT", createdAt: at(1) }),
    createEntry({ text: "snippet", abbreviation: ";s", createdAt: at(500) }),
    createEntry({ text: "Snippet", createdAt: at(3) }),
    createEntry({ text: "pinned", pinned: true, createdAt: at(600) }),
    createEntry({ text: "unique", createdAt: at(10) }),
  ];
  // The titled copy stays; the snippet stays and its plain copy goes.
  assert.deepEqual(findDuplicates(clips).map((clip) => clip.text).sort(), ["REPORT", "Snippet", "report "]);
  assert.deepEqual(findOldClips(clips, 365, now).map((clip) => clip.text), ["Report"]);
});

test("edits to shared fields record when, and pinned clips and snippets are listed for sync", async () => {
  await clear();
  await store.add([createEntry({ text: "plain" }), createEntry({ text: "pin", pinned: true }), createEntry({ text: "abbr", abbreviation: ";a" })]);
  const plain = (await store.list()).find((clip) => clip.text === "plain");
  assert.equal(plain.editedAt, undefined);
  await store.update(plain.id, { lastUsedAt: new Date().toISOString() });
  assert.equal((await store.get(plain.id)).editedAt, undefined);
  await store.update(plain.id, { title: "Named" });
  assert.ok((await store.get(plain.id)).editedAt);
  assert.deepEqual((await store.listSyncable()).map((clip) => clip.text).sort(), ["abbr", "pin"]);
  await store.addWithIds([{ ...createEntry({ text: "from another computer" }), id: plain.id }]);
  assert.equal((await store.get(plain.id)).text, "plain");
});
