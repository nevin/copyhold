// Pasting without opening the popup: the paste menu over the page, Paste from Copyhold in the right-click
// menu of text fields, and the paste queue's Paste next shortcut.
import { isExpired, sortEntries } from "../lib/entries.js";
import { shortAge } from "../lib/format.js";
import { openPasteMenu } from "../lib/paste-menu.js";
import { pasteIntoTab } from "../lib/paste.js";
import { getQueue, onQueueChange, takeNext } from "../lib/queue.js";
import { matchesKeywords, parseQuery, scoreClip } from "../lib/search.js";
import { onLockChange } from "../lib/session.js";
import { getSettings, onSettingsChange } from "../lib/settings.js";
import * as store from "../lib/store.js";
import { t } from "../lib/i18n.js";
import { flashBadge, showQueueCount } from "./badge.js";
import { clipLabel, markUsed, openClips, pasteText } from "./clips.js";
import { saveSelectionMenu } from "./shortcuts.js";

const pasteRoot = "copyhold-paste";
const pasteNextItem = "copyhold-paste-next";
const searchItem = "copyhold-paste-search";
const clipPrefix = "copyhold-paste:";
const tokensKey = "copyholdPasteMenus";
const tokenLifetime = 10 * 60_000;
const pinnedInMenu = 9;
const recentInMenu = 5;
// Firefox reads & in menu titles as an access key, so a literal one is doubled.
const firefox = chrome.runtime.getURL("").startsWith("moz-extension:");

function menuTitle(text) {
  const title = text.length > 60 ? `${text.slice(0, 59)}…` : text;
  return firefox ? title.replace(/&/g, "&&") : title;
}

// ---- Right-click menu ----

let building = Promise.resolve();
let lastSignature = "";

/** Recreates the context menu items: Save selection, and Paste from Copyhold with pinned and recent clips. */
function buildMenus() {
  building = building.then(async () => {
    const settings = await getSettings();
    const { clips, locked } = await openClips(await store.listRecent(pinnedInMenu + recentInMenu + 40));
    const text = clips.filter((clip) => clip.kind !== "image");
    const pinned = sortEntries(text.filter((clip) => clip.pinned), "recent")
      .sort((first, second) => (first.pinnedAt ?? "").localeCompare(second.pinnedAt ?? "")).slice(0, pinnedInMenu);
    const recent = text.filter((clip) => !clip.pinned).slice(0, recentInMenu);
    const queued = (await getQueue()).length;
    const items = [
      ...pinned.map((clip) => ({ id: clipPrefix + clip.id, title: menuTitle(clipLabel(clip, settings.hidePreviews)) })),
      ...(pinned.length && recent.length ? [{ id: "copyhold-paste-separator", type: "separator" }] : []),
      ...recent.map((clip) => ({ id: clipPrefix + clip.id, title: menuTitle(clipLabel(clip, settings.hidePreviews)) })),
    ];
    const signature = JSON.stringify([items, locked, queued]);
    if (signature === lastSignature) return;
    lastSignature = signature;
    await chrome.contextMenus.removeAll();
    const create = (properties) => new Promise((resolve) => {
      chrome.contextMenus.create(properties, () => resolve(void chrome.runtime.lastError));
    });
    await create({ id: saveSelectionMenu, title: t("menuSaveSelection"), contexts: ["selection"] });
    await create({ id: pasteRoot, title: t("menuPasteFromCopyhold"), contexts: ["editable"] });
    const child = (properties) => create({ contexts: ["editable"], parentId: pasteRoot, ...properties });
    if (queued) await child({ id: pasteNextItem, title: t("menuPasteNext", queued) });
    if (locked) await child({ id: "copyhold-paste-locked", title: t("menuUnlockToPaste"), enabled: false });
    for (const item of items) await child(item);
    if (!items.length && !locked) await child({ id: "copyhold-paste-empty", title: t("menuNoClips"), enabled: false });
    await child({ id: "copyhold-paste-separator-2", type: "separator" });
    await child({ id: searchItem, title: t("menuSearchClips") });
  }).catch((error) => console.error("Copyhold menus:", error));
  return building;
}

let rebuildTimer;
function rebuildSoon() {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(buildMenus, 300);
}

buildMenus();
new BroadcastChannel("copyhold-entries").addEventListener("message", rebuildSoon);
onQueueChange(() => {
  rebuildSoon();
  showQueueCount();
});
onLockChange(rebuildSoon);
onSettingsChange((changes) => {
  if ("hidePreviews" in changes) rebuildSoon();
});
chrome.runtime.onInstalled.addListener(() => {
  lastSignature = "";
  buildMenus();
});
showQueueCount();

// ---- Pasting a clip ----

/** Reads a clip's text for pasting, or null with the reason it can't. */
async function textFor(id) {
  const entry = await store.get(id);
  if (!entry || isExpired(entry) || entry.kind === "image") return { error: t("errorClipRemoved") };
  const { clips, locked } = await openClips([entry]);
  if (locked || !clips.length) return { error: t("errorLockedPaste") };
  return { clip: clips[0], text: pasteText(clips[0]) };
}

async function pasteClip(id, tabId, frameId) {
  const { clip, text, error } = await textFor(id);
  if (error) return flashBadge({ error });
  if (!await pasteIntoTab(tabId, text, frameId)) return flashBadge({ error: t("errorNoTextField") });
  await markUsed(clip);
}

async function pasteNext(tabId, frameId) {
  let failure = "";
  const { used, empty, remaining } = await takeNext(async (entry) => {
    const { clip, text, error } = await textFor(entry.id);
    if (error) {
      failure = error;
      return false;
    }
    if (!await pasteIntoTab(tabId, text, frameId)) {
      failure = t("errorNoTextField");
      return false;
    }
    await markUsed(clip);
    return true;
  });
  if (empty) await flashBadge({ error: t("queueEmpty") });
  else if (!used) await flashBadge({ error: failure });
  else if (!remaining) await flashBadge({ message: t("queueFinished") });
}

// ---- The paste menu over the page ----

async function readTokens() {
  /** @type {any} */
  const { [tokensKey]: tokens = {} } = await chrome.storage.session.get(tokensKey);
  const now = Date.now();
  return Object.fromEntries(Object.entries(tokens).filter(([, value]) => value.expires > now));
}

async function openMenu(tab) {
  if (tab?.id === undefined) return;
  const token = crypto.randomUUID();
  // The menu may only ask for clips from the tab it was opened in, for a few minutes.
  const tokens = await readTokens();
  tokens[token] = { tabId: tab.id, expires: Date.now() + tokenLifetime };
  await chrome.storage.session.set({ [tokensKey]: tokens });
  const strings = {
    title: t("pasteMenuTitle"),
    search: t("pasteMenuSearch"),
    empty: t("pasteMenuEmpty"),
    locked: t("pasteMenuLocked"),
    copyOnly: t("pasteMenuCopyOnly"),
    close: t("close"),
  };
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: openPasteMenu,
      args: [token, strings, false],
    });
    if (results.some((result) => result.result === true)) return;
    // No frame had focus that Copyhold could reach, so the menu opens in the page itself to copy.
    await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, func: openPasteMenu, args: [token, strings, true] });
  } catch {
    await flashBadge({ error: t("errorPasteMenuPage") });
  }
}

/** Checks that a paste menu message comes from the tab the menu was opened in. */
async function validToken(token, sender) {
  if (typeof token !== "string" || sender.id !== chrome.runtime.id || sender.tab?.id === undefined) return false;
  const session = (await readTokens())[token];
  return Boolean(session && session.tabId === sender.tab.id);
}

async function searchClips(query) {
  const [{ clips, locked }, settings] = await Promise.all([openClips(await store.list()), getSettings()]);
  const parsed = parseQuery(String(query).slice(0, 200));
  const scored = [];
  for (const clip of sortEntries(clips.filter((entry) => entry.kind !== "image"), "recent")) {
    if (!matchesKeywords(clip, parsed)) continue;
    // With previews hidden, only titles and organization are searched, as in the popup.
    const score = scoreClip(settings.hidePreviews ? { ...clip, text: "" } : clip, parsed.words, { fuzzy: true });
    if (score) scored.push({ clip, score });
  }
  if (parsed.words.length) scored.sort((first, second) => second.score - first.score);
  return {
    locked,
    items: scored.slice(0, 30).map(({ clip }) => ({
      id: clip.id,
      label: clipLabel(clip, settings.hidePreviews),
      detail: clip.pinned ? t("pinnedShort") : shortAge(clip.lastUsedAt ?? clip.createdAt),
    })),
  };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === "copyhold-paste-search") {
    validToken(message.token, sender)
      .then((valid) => (valid ? searchClips(message.query ?? "") : /** @type {any} */ ({ expired: true })))
      .then(respond, () => respond({ expired: true }));
    return true;
  }
  if (message?.type === "copyhold-paste-pick" && typeof message.id === "string") {
    validToken(message.token, sender).then(async (valid) => {
      if (!valid) return {};
      const tokens = await readTokens();
      delete tokens[message.token];
      await chrome.storage.session.set({ [tokensKey]: tokens });
      const { clip, text } = await textFor(message.id);
      if (!clip) return {};
      await markUsed(clip);
      return { text };
    }).then(respond, () => respond({}));
    return true;
  }
});

// ---- Commands and menu clicks ----

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "paste-menu") openMenu(tab).catch((error) => console.error("Copyhold paste menu:", error));
  if (command === "paste-next" && tab?.id !== undefined) pasteNext(tab.id).catch((error) => console.error("Copyhold paste queue:", error));
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (tab?.id === undefined) return;
  const id = String(info.menuItemId);
  const work = id === pasteNextItem ? pasteNext(tab.id, info.frameId)
    : id === searchItem ? openMenu(tab)
    : id.startsWith(clipPrefix) ? pasteClip(id.slice(clipPrefix.length), tab.id, info.frameId)
    : undefined;
  work?.catch((error) => console.error("Copyhold paste:", error));
});
