import * as store from "./store.js";

// Automatic capture stays off until the person turns it on, from the first-run prompt or Settings.
export const defaultSettings = {
  autoCapture: false,
  autoCaptureAsked: false,
  pausedUntil: 0,
  retentionDays: 0,
  closeAfterCopy: true,
  // Choosing a clip in the popup also pastes it into the text field you were typing in.
  pasteIntoPage: true,
  // Typing a clip's abbreviation in a web page expands it. Needs site access, asked for when turned on.
  expandAbbreviations: false,
  // Text that differs only in spacing or capitals from a saved clip replaces it instead of adding another.
  mergeSimilar: true,
  // Each automatically saved copy joins the end of the paste queue.
  collectToQueue: false,
  // Pinned clips and snippets are shared through the browser's sync, while the lock is off.
  syncClips: false,
  // The version whose "what's new" tip was dismissed.
  tipsSeen: "",
  // 0 keeps every clip.
  historyLimit: 0,
  density: "comfortable",
  hidePreviews: false,
  pinnedCollapsed: false,
  // "recent", "used", "oldest", or "name"; pinned clips always come first.
  sortOrder: "recent",
  // Colour names from the palette, keyed by lower-case category name.
  categoryColors: {},
  // Rules that categorize and tag new clips; see rules.js.
  rules: [],
  // What automatic capture does with text that looks like a password, key, or card number: mask, skip, or keep.
  sensitiveClips: "mask",
  captureImages: false,
  // Minutes without opening Copyhold before the lock closes again; 0 waits until the browser closes.
  lockAfterMinutes: 15,
};
const settingsChannel = "copyhold-settings";
const themeKey = "copyhold-theme";
const legacyThemeKey = "clipfile-theme";

export async function getSettings() {
  return { ...defaultSettings, ...await store.getMeta(Object.keys(defaultSettings)) };
}

export async function updateSettings(changes) {
  await store.setMeta(changes);
  const channel = new BroadcastChannel(settingsChannel);
  channel.postMessage(changes);
  channel.close();
}

/** Tells other views about changes stored elsewhere, such as settings encrypted under the lock. */
export function announceSettings(changes) {
  const channel = new BroadcastChannel(settingsChannel);
  channel.postMessage(changes);
  channel.close();
}

// The listener receives the changed settings, including changes made in this view.
// Returns a function that stops listening.
export function onSettingsChange(listener) {
  const channel = new BroadcastChannel(settingsChannel);
  channel.addEventListener("message", ({ data }) => listener(data));
  return () => channel.close();
}

// The theme is read synchronously so each view opens in the right colors without a flash.
export function getTheme() {
  const legacy = localStorage.getItem(legacyThemeKey);
  if (legacy !== null) {
    if (localStorage.getItem(themeKey) === null) localStorage.setItem(themeKey, legacy);
    localStorage.removeItem(legacyThemeKey);
  }
  const theme = localStorage.getItem(themeKey);
  return theme === "light" || theme === "dark" ? theme : "system";
}

export function setTheme(theme) {
  localStorage.setItem(themeKey, theme);
}

export function onThemeChange(listener) {
  addEventListener("storage", (event) => {
    if (event.key === themeKey || event.key === null) listener(getTheme());
  });
}
