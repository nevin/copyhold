// Loads the built Chrome extension in Chrome for Testing and drives the popup like a person would.
// Run with `npm run test:e2e` after `npm run build`.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";
import { insertIntoFocusedField } from "../src/lib/paste.js";
import { openPasteMenu } from "../src/lib/paste-menu.js";

const extensionPath = fileURLToPath(new URL("../dist/chromium", import.meta.url));
let browser;
let page;
let origin;

// A made-up key, assembled at runtime so secret scanners don't mistake it for a real one.
const fakeApiKey = ["sk", "live", "51HxQabcdefghijklmnopqrstu"].join("_");
const expanderSource = await readFile(new URL("../src/content/expander.js", import.meta.url), "utf8");
const axeSource = await readFile(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const text = (selector) => page.$eval(selector, (element) => element.textContent.trim());
const clipTexts = () => page.$$eval(".clip .preview", (previews) => previews.map((preview) => preview.textContent));
const status = () => text("#status");

async function setClipboard(value) {
  await page.bringToFront();
  await page.evaluate((value) => navigator.clipboard.writeText(value), value);
}

async function readClipboard() {
  await page.bringToFront();
  return page.evaluate(() => navigator.clipboard.readText());
}

// Clips as stored in IndexedDB, read through the extension's own store module.
function storedClips() {
  return page.evaluate(async () => (await import("/lib/store.js")).list());
}

async function openPopup() {
  await page.goto(`${origin}/popup/popup.html?view=tab`);
  await page.waitForFunction(() => !document.querySelector("#count:empty") || !document.querySelector("#empty").hidden);
}

async function saveClipboard(value) {
  await page.evaluate(() => { document.querySelector("#status").textContent = ""; });
  await setClipboard(value);
  await page.click("#capture");
  await page.waitForFunction(() => document.querySelector("#status").textContent);
  const message = await status();
  await page.evaluate(() => { document.querySelector("#status").textContent = ""; });
  return message;
}

// Settings and less frequent actions live in the ⋯ menu in the header.
async function chooseFromMenu(id) {
  await page.click("#app-menu-button");
  await page.waitForSelector("#app-menu:popover-open");
  await page.click(`#${id}`);
}

// Points at the row containing the text, once it's shown, and clicks one of its buttons.
async function clickRowAction(snippet, action) {
  await page.waitForFunction((snippet) => [...document.querySelectorAll(".clip")].some((row) => row.textContent.includes(snippet)), {}, snippet);
  await page.evaluate((snippet, action) => {
    const row = [...document.querySelectorAll(".clip")].find((item) => item.textContent.includes(snippet));
    row.dispatchEvent(new PointerEvent("pointerenter"));
    row.querySelector(`.${action}`).click();
  }, snippet, action);
}

before(async () => {
  browser = await puppeteer.launch({
    headless: process.env.HEADFUL ? false : true,
    pipe: true,
    enableExtensions: [extensionPath],
  });
  const target = await browser.waitForTarget((candidate) => candidate.type() === "service_worker");
  origin = `chrome-extension://${new URL(target.url()).host}`;
  page = await browser.newPage();
  page.on("pageerror", (error) => { throw error; });
  await openPopup();
});

after(() => browser?.close());

test("first run asks before saving copied text automatically", async () => {
  assert.equal(await text("#empty-title"), "Welcome to Copyhold");
  await page.waitForFunction(() => !document.querySelector("#capture-prompt").hidden);
  await page.click("#capture-prompt-off");
  assert.equal(await page.$eval("#capture-prompt", (prompt) => prompt.hidden), true);
  await page.waitForFunction(async () =>
    (await (await import("/lib/store.js")).getMeta(["autoCaptureAsked"])).autoCaptureAsked === true);
  await openPopup();
  await wait(300);
  assert.equal(await page.$eval("#capture-prompt", (prompt) => prompt.hidden), true);
});

test("Save clipboard saves text once and moves repeats to the top", async () => {
  assert.equal(await saveClipboard("first clip"), "Saved.");
  assert.equal(await saveClipboard("second clip"), "Saved.");
  assert.deepEqual(await clipTexts(), ["second clip", "first clip"]);
  assert.equal(await saveClipboard("first clip"), "Already saved. Moved it to the top.");
  assert.deepEqual(await clipTexts(), ["first clip", "second clip"]);
});

test("text that looks like a secret is saved masked", async () => {
  assert.match(await saveClipboard(fakeApiKey), /masked, because it looks like an API key/);
  const preview = await page.$eval(".clip .preview", (element) => ({ text: element.textContent, masked: element.classList.contains("protected") }));
  assert.equal(preview.masked, true);
  assert.equal(preview.text.includes("abcdefgh"), false);
});

test("a new clip can be written, searched, and copied with Enter", async () => {
  await chooseFromMenu("new");
  await page.type("#text", "written by hand");
  await page.type("#title", "Greeting");
  await page.click("#save-edit");
  await page.waitForFunction(() => document.querySelector("#status").textContent === "Clip added.");
  await page.click("#search");
  await page.type("#search", "by hand");
  await page.waitForFunction(() => document.querySelectorAll(".clip").length === 1);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector(".clip.is-copied"));
  assert.equal(await readClipboard(), "written by hand");
  await page.click("#clear-search");
});

test("the editor saves as you type, with a category, subcategory, and tags", async () => {
  await chooseFromMenu("new");
  await page.type("#text", "Quarterly invoice 2026-Q3");
  await page.type("#category", "Work");
  await page.type("#subcategory", "Invoices");
  await page.type("#tag-input", "urgent");
  await page.keyboard.press("Enter");
  await page.type("#tag-input", "#finance,");
  assert.deepEqual(await page.$$eval("#tag-list .tag", (tags) => tags.map((tag) => tag.firstChild.textContent)), ["urgent", "finance"]);
  // Saved without pressing anything, while the editor is still open.
  await page.waitForFunction(() => document.querySelector("#save-state").dataset.state === "saved");
  const saved = (await storedClips()).find((clip) => clip.text === "Quarterly invoice 2026-Q3");
  assert.deepEqual([saved.category, saved.subcategory, saved.tags], ["Work", "Invoices", ["urgent", "finance"]]);
  await page.type("#title", "Invoice");
  await page.evaluate(() => { document.querySelector("#status").textContent = ""; });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector("#status").textContent === "Clip added.");
  assert.equal((await storedClips()).find((clip) => clip.text === "Quarterly invoice 2026-Q3").title, "Invoice");
  assert.equal((await storedClips()).filter((clip) => clip.text === "Quarterly invoice 2026-Q3").length, 1);

  const row = await page.$$eval(".clip", (rows) => {
    const invoice = rows.find((item) => item.textContent.includes("Quarterly invoice"));
    return { category: invoice.querySelector(".clip-labels .category").textContent, tags: [...invoice.querySelectorAll(".clip-labels .tag")].map((tag) => tag.textContent) };
  });
  assert.deepEqual(row, { category: "Work › Invoices", tags: ["#urgent", "#finance"] });

  // Editing an existing clip also saves on its own.
  await page.evaluate(() => {
    const row = [...document.querySelectorAll(".clip")].find((item) => item.textContent.includes("second clip"));
    row.dispatchEvent(new PointerEvent("pointerenter"));
    row.querySelector(".edit").click();
  });
  await page.type("#category", "Home");
  await page.type("#tag-input", "urgent");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#save-state").dataset.state === "saved");
  await page.evaluate(() => { document.querySelector("#status").textContent = ""; });
  await page.click("#save-edit");
  await page.waitForFunction(() => document.querySelector("#status").textContent === "Clip updated.");
});

test("clips can be filtered by tags, category, and #tag searches", async () => {
  const shown = () => page.$$eval(".clip", (rows) => rows.map((item) => item.querySelector(".preview, .image-size").textContent));
  await page.click("#filter-button");
  await page.waitForSelector("#filter-panel:popover-open");
  await page.evaluate(() => [...document.querySelectorAll("#filter-panel .tag")].find((tag) => tag.textContent.startsWith("#finance")).click());
  await page.waitForFunction(() => document.querySelectorAll(".clip").length === 1);
  assert.deepEqual(await shown(), ["Quarterly invoice 2026-Q3"]);
  assert.equal(await text("#filter-count"), "1");
  await page.evaluate(() => [...document.querySelectorAll("#filter-panel .tag")].find((tag) => tag.textContent.startsWith("#finance")).click());
  await page.evaluate(() => [...document.querySelectorAll("#filter-panel .filter-option")].find((item) => item.textContent.startsWith("Home")).click());
  await page.waitForFunction(() => document.querySelectorAll(".clip").length === 1);
  assert.deepEqual(await shown(), ["second clip"]);
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#active-filters", (bar) => bar.hidden), false);
  await page.click("#active-filters .clear-filters");
  await page.waitForFunction(() => document.querySelector("#active-filters").hidden);

  await page.click("#search");
  await page.type("#search", "#urg");
  await page.waitForFunction(() => document.querySelectorAll(".clip").length === 2);
  await page.type("#search", " invoice");
  await page.waitForFunction(() => document.querySelectorAll(".clip").length === 1);
  await page.click("#clear-search");

  // Selecting a tag on a clip filters by it.
  await page.evaluate(() => [...document.querySelectorAll(".clip-labels .tag")].find((tag) => tag.textContent === "#finance").click());
  await page.waitForFunction(() => document.querySelectorAll(".clip").length === 1);
  await page.click("#active-filters .clear-filters");
});

test("categories and tags can be renamed and deleted across clips", async () => {
  await chooseFromMenu("open-settings");
  await page.$eval("#manage-organization", (button) => button.click());
  await page.waitForSelector("#manage-dialog[open]");
  const clickInRow = (label, action) => page.evaluate((label, action) => {
    const row = [...document.querySelectorAll("#manage-dialog .manage-item")].find((item) => item.querySelector(".name")?.textContent === label);
    [...row.querySelectorAll("button")].find((button) => button.textContent === action).click();
  }, label, action);
  await clickInRow("#urgent", "Rename");
  await page.keyboard.down(process.platform === "darwin" ? "Meta" : "Control");
  await page.keyboard.press("KeyA");
  await page.keyboard.up(process.platform === "darwin" ? "Meta" : "Control");
  await page.keyboard.type("important");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#manage-status").textContent === "Renamed in 2 clips.");
  await clickInRow("Home", "Delete");
  await page.click("#confirm-action");
  await page.waitForFunction(() => document.querySelector("#manage-status").textContent === "Removed from 1 clip.");
  await page.click("#manage-dialog .primary");
  assert.equal(await page.$eval("#settings", (settings) => settings.open), true);
  await page.click("#close-settings");
  const clips = await storedClips();
  assert.deepEqual(clips.find((clip) => clip.text === "Quarterly invoice 2026-Q3").tags, ["important", "finance"]);
  const second = clips.find((clip) => clip.text === "second clip");
  assert.deepEqual([second.category, second.tags], ["", ["important"]]);
});

test("an image on the clipboard is saved with a thumbnail and copied back", async () => {
  await page.bringToFront();
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(320, 180);
    const context = canvas.getContext("2d");
    context.fillStyle = "#4334a3";
    context.fillRect(0, 0, 320, 180);
    context.fillStyle = "#7fe0bf";
    context.fillRect(40, 40, 120, 100);
    const png = await canvas.convertToBlob({ type: "image/png" });
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
  });
  await page.evaluate(() => { document.querySelector("#status").textContent = ""; });
  await page.click("#capture");
  await page.waitForFunction(() => document.querySelector("#status").textContent === "Saved.");
  await page.waitForFunction(() => document.querySelector(".clip .image-preview img")?.complete);
  assert.equal(await text(".clip .image-size"), "320 × 180");
  const stored = await page.evaluate(async () => {
    const image = (await (await import("/lib/store.js")).list()).find((clip) => clip.kind === "image");
    return { type: image.image.type, thumbnail: image.thumbnail.type, width: image.width };
  });
  assert.deepEqual(stored, { type: "image/png", thumbnail: "image/webp", width: 320 });

  await setClipboard("something else");
  await page.click("#search");
  // Alt+1 copies the first clip, which is the image just saved.
  await page.keyboard.down("Alt");
  await page.keyboard.press("Digit1");
  await page.keyboard.up("Alt");
  await page.waitForFunction(async () => (await navigator.clipboard.read())[0].types.includes("image/png"));
});

test("the Preview button on a row shows the whole clip", async () => {
  await page.evaluate(() => {
    const row = [...document.querySelectorAll(".clip")].find((item) => item.textContent.includes("second clip"));
    row.dispatchEvent(new PointerEvent("pointerenter"));
    row.querySelector(".row-action.show-preview").click();
  });
  await page.waitForSelector("#clip-preview[open]");
  assert.equal(await text("#clip-preview-text"), "second clip");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("#clip-preview").open);
});

test("Preview keeps text concealed while previews are hidden", async () => {
  await chooseFromMenu("hide-previews");
  await page.evaluate(() => {
    const row = [...document.querySelectorAll(".clip")].find((item) => item.querySelector(".clip-title")?.textContent === "Greeting");
    row.dispatchEvent(new PointerEvent("pointerenter"));
    row.querySelector(".show-preview").click();
  });
  await page.waitForSelector("#clip-preview[open]");
  assert.equal((await text("#clip-preview-text")).includes("written by hand"), false);
  assert.equal(await page.$eval("#clip-preview-reveal", (button) => button.hidden), false);
  await page.click("#clip-preview-reveal");
  assert.equal(await text("#clip-preview-text"), "written by hand");
  await page.keyboard.press("Escape");
  await chooseFromMenu("hide-previews");
});

test("Escape closes the preview first, then the popup", async () => {
  const popup = await browser.newPage();
  await popup.goto(`${origin}/popup/popup.html`);
  await popup.waitForFunction(() => document.querySelectorAll(".clip").length > 0);
  await popup.evaluate(() => {
    const row = document.querySelector(".clip");
    row.dispatchEvent(new PointerEvent("pointerenter"));
    row.querySelector(".show-preview").click();
  });
  await popup.waitForSelector("#clip-preview[open]");
  assert.match(await popup.$eval("#clip-preview-details", (details) => details.textContent), /Saved/);
  await popup.keyboard.press("Escape");
  await popup.waitForFunction(() => !document.querySelector("#clip-preview").open);
  assert.equal(popup.isClosed(), false);
  const closed = new Promise((resolve) => popup.once("close", resolve));
  // The popup can close between key down and key up, which ends the key press early.
  await popup.keyboard.press("Escape").catch(() => {});
  await Promise.race([closed, wait(3000).then(() => { throw new Error("The popup didn't close"); })]);
  await page.bringToFront();
});

test("deleting a clip can be undone", async () => {
  const before = (await storedClips()).length;
  await page.hover(".clip");
  await page.click(".clip .delete");
  await page.waitForFunction(() => !document.querySelector("#undo-bar").hidden);
  assert.equal((await storedClips()).length, before - 1);
  await page.click("#undo-delete");
  await page.waitForFunction(() => document.querySelector("#status").textContent === "Deletion undone.");
  assert.equal((await storedClips()).length, before);
});

test("the pinned group collapses, stays collapsed, and leaves keyboard navigation", async () => {
  await page.evaluate(() => {
    const row = [...document.querySelectorAll("#recent-group .clip")].find((item) => item.textContent.includes("first clip"));
    row.dispatchEvent(new PointerEvent("pointerenter"));
    row.querySelector(".pin").click();
  });
  await page.waitForFunction(() => document.querySelectorAll("#pinned-group .clip").length === 1);
  assert.equal(await text("#pinned-count"), "1");
  await page.click("#pinned-toggle");
  await page.waitForFunction(() => document.querySelectorAll("#pinned-group .clip").length === 0);
  assert.equal(await page.$eval("#pinned-toggle-sr", (toggle) => toggle.getAttribute("aria-expanded")), "false");
  assert.equal(await page.$eval("#pinned-group", (group) => group.hidden), false);
  // The first shown clip is now the first recent one, for arrows, Enter, and Alt+1.
  const firstShown = await page.$eval(".clip", (item) => item.closest("#recent-group") !== null);
  assert.equal(firstShown, true);

  await page.waitForFunction(async () =>
    (await (await import("/lib/settings.js")).getSettings()).pinnedCollapsed === true);
  await openPopup();
  await page.waitForFunction(() => document.querySelector("#pinned-toggle-sr").getAttribute("aria-expanded") === "false");
  assert.equal(await page.$$eval("#pinned-group .clip", (rows) => rows.length), 0);
  // The Pinned filter still lists pinned clips.
  await page.click("#pinned-clips");
  await page.waitForFunction(() => document.querySelectorAll("#pinned-group .clip").length === 1);
  await page.click("#all-clips");
  await page.click("#pinned-toggle");
  await page.waitForFunction(() => document.querySelectorAll("#pinned-group .clip").length === 1);
});

test("import and export are in the footer, outside Settings", async () => {
  assert.equal(await page.$eval("#settings", (settings) => settings.open), false);
  for (const id of ["#import", "#export"]) {
    assert.equal(await page.$eval(id, (button) => button.closest(".list-footer") !== null && button.checkVisibility()), true);
  }
});

test("several selected clips can be organized at once", async () => {
  await page.click("#select-all");
  await page.waitForFunction(() => !document.querySelector("#bulk-actions").hidden);
  const selected = await page.$$eval(".clip.is-selected", (rows) => rows.length);
  await page.click("#organize-selected");
  await page.waitForSelector("#organize-dialog[open]");
  await page.type("#organize-category", "Inbox");
  await page.type("#organize-add-tags", "triage, later");
  await page.click("#apply-organize");
  await page.waitForFunction(() => /^Organized \d+ clips?\.$/.test(document.querySelector("#status").textContent));
  const clips = (await storedClips()).filter((clip) => clip.kind !== "image");
  assert.ok(clips.filter((clip) => clip.category === "Inbox" && clip.tags.includes("triage")).length >= Math.min(selected, clips.length) - 1);
  // Removing a tag from the same clips.
  await page.click("#organize-selected");
  await page.type("#organize-remove-tags", "later");
  await page.click("#apply-organize");
  await page.waitForFunction(async () =>
    !(await (await import("/lib/store.js")).list()).some((clip) => clip.tags?.includes("later")));
  await page.click("#finish-selection");
});

test("auto-tag rules organize new clips and can be applied to existing ones", async () => {
  await chooseFromMenu("open-settings");
  await page.$eval("#manage-rules", (button) => button.click());
  await page.waitForSelector("#rules-dialog[open]");
  await page.select("#rule-kind", "contains");
  await page.type("#rule-value", "invoice");
  await page.type("#rule-category", "Finance");
  await page.type("#rule-tags", "billing");
  await page.click("#rule-save");
  await page.waitForFunction(() => document.querySelector("#rules-list").textContent.includes("invoice"));
  await page.click("#apply-rules");
  await page.waitForFunction(() => /^Rules updated/.test(document.querySelector("#rules-apply-status").textContent));
  await page.click("#close-rules");
  await page.click("#close-settings");
  const invoice = (await storedClips()).find((clip) => clip.text === "Quarterly invoice 2026-Q3");
  assert.ok(invoice.tags.includes("billing"));
  assert.equal(await saveClipboard("Invoice INV-77 is due"), "Saved.");
  const saved = (await storedClips()).find((clip) => clip.text === "Invoice INV-77 is due");
  assert.deepEqual([saved.category, saved.tags], ["Finance", ["billing"]]);
});

test("Copy as changes the text, and templates fill in placeholders", async () => {
  await page.evaluate(async () => {
    const { add } = await import("/lib/store.js");
    const { createEntry } = await import("/lib/entries.js");
    await add([
      createEntry({ text: "  mixed Case text  ", createdAt: new Date().toISOString() }),
      createEntry({ text: "Today is {isodate}. Pasted: {clipboard}", template: true, createdAt: new Date(Date.now() + 1000).toISOString() }),
    ]);
  });
  await openPopup();
  const openMenuFor = (snippet) => page.evaluate((snippet) => {
    const row = [...document.querySelectorAll(".clip")].find((item) => item.textContent.includes(snippet));
    row.dispatchEvent(new PointerEvent("pointerenter"));
    row.querySelector(".more").click();
  }, snippet);
  await openMenuFor("mixed Case text");
  await page.waitForSelector("#clip-menu:popover-open");
  await page.keyboard.press("c");
  await page.waitForFunction(() => document.querySelector("#clip-menu .menu-heading")?.textContent === "Copy as…");
  await page.keyboard.press("u");
  await page.waitForFunction(async () => (await navigator.clipboard.readText()) === "  MIXED CASE TEXT  ");
  await page.waitForFunction(() => document.querySelector("#status").textContent === "Copied as UPPERCASE.");

  await setClipboard("from the clipboard");
  await page.evaluate(() => {
    const row = [...document.querySelectorAll(".clip")].find((item) => item.textContent.includes("{isodate}"));
    row.dispatchEvent(new PointerEvent("pointerenter"));
    row.querySelector(".copy").click();
  });
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  await page.waitForFunction(async (iso) =>
    (await navigator.clipboard.readText()) === `Today is ${iso}. Pasted: from the clipboard`, {}, iso);
  const template = (await storedClips()).find((clip) => clip.template);
  assert.equal(template.useCount, 1);
});

test("clips can be sorted, and categories get colours", async () => {
  await page.select("#sort-order", "name");
  await page.waitForFunction(async () =>
    (await (await import("/lib/settings.js")).getSettings()).sortOrder === "name");
  const recentTexts = await page.$$eval("#recent-group .clip", (rows) => rows.slice(0, 3).map((row) => row.querySelector(".clip-title, .preview")?.textContent.trim().toLocaleLowerCase()));
  assert.deepEqual(recentTexts, [...recentTexts].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
  await page.select("#sort-order", "used");
  await page.waitForFunction(() => document.querySelector("#recent-group .clip")?.textContent.includes("{isodate}") ||
    document.querySelector("#recent-group .clip")?.textContent.includes("MIXED") || document.querySelector("#recent-group .clip")?.textContent.includes("mixed"));
  await page.select("#sort-order", "recent");

  await chooseFromMenu("open-settings");
  await page.$eval("#manage-organization", (button) => button.click());
  await page.waitForSelector("#manage-dialog[open]");
  await page.evaluate(() => {
    const row = [...document.querySelectorAll("#manage-dialog .manage-item")].find((item) => item.querySelector(".name")?.textContent === "Finance");
    row.querySelector(".color-button").click();
  });
  await page.click('#manage-dialog .color-swatch[aria-label="Teal"]');
  await page.waitForFunction(async () =>
    (await (await import("/lib/settings.js")).getSettings()).categoryColors.finance === "teal");
  await page.click("#manage-dialog .primary");
  await page.click("#close-settings");
  await page.waitForFunction(() => document.querySelector('.clip-labels .category-dot[data-color="teal"]'));
});

test("the command palette runs actions and filters", async () => {
  const shortcut = process.platform === "darwin" ? "Meta" : "Control";
  await page.focus("#search");
  await page.keyboard.down(shortcut);
  await page.keyboard.press("KeyK");
  await page.keyboard.up(shortcut);
  await page.waitForSelector("#palette[open]");
  await page.type("#palette-input", "tag billing");
  await page.waitForFunction(() => document.querySelector("#palette-list .palette-item")?.textContent.includes("#billing"));
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !document.querySelector("#palette").open && document.querySelector("#filter-count").textContent === "1");
  await chooseFromMenu("open-palette");
  await page.type("#palette-input", "clear filters");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#active-filters").hidden);
  await chooseFromMenu("open-palette");
  await page.type("#palette-input", "theme dark");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await chooseFromMenu("open-palette");
  await page.type("#palette-input", "theme system");
  await page.keyboard.press("Enter");
});

test("Settings shows storage use and can delete image clips", async () => {
  await chooseFromMenu("open-settings");
  await page.waitForFunction(() => /clips/.test(document.querySelector("#storage-summary").textContent));
  assert.match(await text("#storage-summary"), /1 image/);
  await page.$eval("#delete-images", (button) => button.click());
  await page.click("#confirm-action");
  await page.waitForFunction(async () =>
    !(await (await import("/lib/store.js")).list()).some((clip) => clip.kind === "image"));
  await page.waitForFunction(() => document.querySelector("#delete-images").hidden);
  await page.click("#close-settings");
});

test("search ranks the best match first, highlights it, and forgives a typo", async () => {
  await page.evaluate(async () => {
    const { add } = await import("/lib/store.js");
    const { createEntry } = await import("/lib/entries.js");
    const now = Date.now();
    await add([
      createEntry({ text: "zebras everywhere", createdAt: new Date(now).toISOString() }),
      createEntry({ text: "a zebra crossing", createdAt: new Date(now - 1000).toISOString() }),
      createEntry({ text: "notes body", title: "Zebra notes", createdAt: new Date(now - 2000).toISOString() }),
      createEntry({ text: "https://zoo.example.com/zebra", createdAt: new Date(now - 3000).toISOString() }),
    ]);
  });
  await openPopup();
  await page.click("#search");
  await page.type("#search", "zebra");
  await page.waitForFunction(() => document.querySelectorAll("#recent-group .clip").length === 4);
  assert.equal(await page.$eval("#recent-group .clip", (row) => row.querySelector(".clip-title")?.textContent), "Zebra notes");
  assert.ok(await page.$$eval("#recent-group .clip mark", (marks) => marks.length) >= 3);
  await page.click("#search", { count: 3 });
  await page.type("#search", "zbra");
  await page.waitForFunction(() => document.querySelectorAll("#recent-group .clip").length >= 3);
  await page.click("#search", { count: 3 });
  await page.type("#search", "zebra type:link");
  await page.waitForFunction(() => document.querySelectorAll(".clip").length === 1);
  assert.match(await text(".clip .preview"), /zoo\.example\.com/);
  await page.click("#clear-search");
});

test("the Type filter shows only one kind of clip", async () => {
  await page.click("#filter-button");
  await page.waitForSelector("#filter-panel:popover-open");
  await page.evaluate(() => [...document.querySelectorAll("#filter-panel .tag")].find((chip) => chip.textContent.startsWith("Links")).click());
  await page.waitForFunction(() => [...document.querySelectorAll(".clip")].every((row) => row.querySelector(".preview.link")));
  await page.keyboard.press("Escape");
  await page.click("#active-filters .clear-filters");
  await page.waitForFunction(() => document.querySelector("#active-filters").hidden);
});

test("deleted clips go to the Trash and can be restored or removed for good", async () => {
  await clickRowAction("a zebra crossing", "delete");
  await page.waitForFunction(() => document.querySelector("#undo-message").textContent === "Clip moved to trash");
  await chooseFromMenu("open-trash");
  await page.waitForSelector("#trash-dialog[open]");
  await page.waitForFunction(() => document.querySelector("#trash-list").textContent.includes("a zebra crossing"));
  await page.evaluate(() => [...document.querySelectorAll("#trash-list button")].find((button) => button.textContent === "Restore").click());
  await page.waitForFunction(() => document.querySelector("#trash-status").textContent === "Restored.");
  assert.ok((await storedClips()).some((clip) => clip.text === "a zebra crossing"));
  await page.click("#close-trash");
  await clickRowAction("a zebra crossing", "delete");
  await chooseFromMenu("open-trash");
  await page.click("#empty-trash");
  await page.click("#confirm-action");
  await page.waitForFunction(() => document.querySelector("#trash-list").textContent === "The trash is empty.");
  await page.click("#close-trash");
  assert.equal(await page.evaluate(async () => (await import("/lib/store.js")).countTrash()), 0);
});

test("selected clips can be combined into one", async () => {
  await page.click("#search");
  await page.type("#search", "zebra");
  await page.waitForFunction(() => document.querySelectorAll("#recent-group .clip").length >= 2);
  const selected = await page.$$eval(".clip", (rows) => rows.filter((row) => !row.querySelector(".image-preview")).length);
  await page.click("#select-all");
  await page.click("#combine-selected");
  await page.waitForSelector("#combine-dialog[open]");
  await page.click('#combine-form input[value="comma"]');
  await page.click("#combine-form .primary");
  await page.waitForFunction((count) => document.querySelector("#status").textContent === `Combined ${count} clips.`, {}, selected);
  const combined = (await storedClips()).find((clip) => clip.title === `Combined from ${selected} clips`);
  assert.equal(combined.text.split(", ").length, selected);
  await page.click("#clear-search");
});

test("pinned clips keep Alt+1 whatever the search", async () => {
  const pinned = (await storedClips()).filter((clip) => clip.pinned)
    .sort((first, second) => (first.pinnedAt ?? first.createdAt).localeCompare(second.pinnedAt ?? second.createdAt))[0];
  await page.click("#search");
  await page.type("#search", "zebras");
  await page.waitForFunction(() => document.querySelectorAll(".clip").length >= 1);
  await page.keyboard.down("Alt");
  await page.keyboard.press("Digit1");
  await page.keyboard.up("Alt");
  await page.waitForFunction(async (text) => (await navigator.clipboard.readText()) === text, {}, pinned.text);
  await page.click("#clear-search");
});

test("formatted text keeps its formatting, and can be copied without it", async () => {
  await page.bringToFront();
  await page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
    "text/plain": new Blob(["Bold heading"], { type: "text/plain" }),
    "text/html": new Blob(["<b>Bold heading</b>"], { type: "text/html" }),
  })]));
  await page.evaluate(() => { document.querySelector("#status").textContent = ""; });
  await page.click("#capture");
  await page.waitForFunction(() => document.querySelector("#status").textContent === "Saved.");
  const saved = (await storedClips()).find((clip) => clip.text === "Bold heading");
  assert.match(saved.html, /<b>Bold heading<\/b>/);
  await setClipboard("something else");
  await clickRowAction("Bold heading", "copy");
  await page.waitForFunction(async () => (await navigator.clipboard.read())[0].types.includes("text/html"));
  await clickRowAction("Bold heading", "more");
  await page.waitForSelector("#clip-menu:popover-open");
  await page.keyboard.press("f");
  await page.waitForFunction(() => document.querySelector("#status").textContent === "Copied without formatting.");
  assert.deepEqual(await page.evaluate(async () => (await navigator.clipboard.read())[0].types), ["text/plain"]);
});

test("pasting puts the clip into the focused field of a page", async () => {
  const other = await browser.newPage();
  await other.setContent('<input id="field" value="Hello "><div id="editor" contenteditable="true">Dear team</div>');
  await other.focus("#field");
  await other.evaluate(() => document.querySelector("#field").setSelectionRange(6, 6));
  assert.equal(await other.evaluate(insertIntoFocusedField, "world"), true);
  assert.equal(await other.$eval("#field", (field) => field.value), "Hello world");
  await other.evaluate(() => {
    const editor = document.querySelector("#editor");
    editor.focus();
    getSelection().collapse(editor.firstChild, 9);
  });
  assert.equal(await other.evaluate(insertIntoFocusedField, "!"), true);
  assert.equal(await other.$eval("#editor", (editor) => editor.textContent), "Dear team!");
  await other.evaluate(() => document.activeElement.blur());
  assert.equal(await other.evaluate(insertIntoFocusedField, "nowhere"), false);
  await other.close();
  await page.bringToFront();
});

test("typing a snippet abbreviation in a page expands it", async () => {
  const other = await browser.newPage();
  await other.setContent('<textarea id="field"></textarea>');
  // The page script asks Copyhold for abbreviations and text; here a stand-in answers.
  await other.evaluate(() => {
    globalThis.chrome = { runtime: { sendMessage: async (message) => {
      if (message.type === "copyhold-abbreviations") return [";addr"];
      return message.abbreviation === ";addr" ? { text: "221B Baker Street" } : {};
    } } };
  });
  await other.addScriptTag({ content: expanderSource });
  await wait(100);
  await other.click("#field");
  await other.keyboard.type("Ship to ;addr");
  await other.waitForFunction(() => document.querySelector("#field").value === "Ship to 221B Baker Street");
  // Input a page fakes doesn't expand.
  await other.evaluate(() => {
    const field = document.querySelector("#field");
    field.value = "x ;addr";
    field.setSelectionRange(7, 7);
    field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "r" }));
  });
  await wait(200);
  assert.equal(await other.$eval("#field", (field) => field.value), "x ;addr");
  await other.close();
  await page.bringToFront();
});

test("the paste menu over a page searches clips and pastes the chosen one", async () => {
  const other = await browser.newPage();
  await other.setContent('<input id="field" value="Ship to: ">');
  // The menu asks Copyhold for clips; here a stand-in answers, as the background would.
  await other.evaluate(() => {
    globalThis.picked = [];
    globalThis.chrome = { runtime: { sendMessage: async (message) => {
      if (message.token !== "token") return { expired: true };
      if (message.type === "copyhold-paste-search") {
        const clips = [{ id: "a", label: "Office address", detail: "Pinned" }, { id: "b", label: "Home address", detail: "2d" }];
        return { items: clips.filter((clip) => clip.label.toLowerCase().includes(message.query.toLowerCase())) };
      }
      globalThis.picked.push(message.id);
      return { text: message.id === "b" ? "1 Home Lane" : "221B Baker Street" };
    } } };
  });
  await other.focus("#field");
  await other.evaluate(() => document.querySelector("#field").setSelectionRange(9, 9));
  assert.equal(await other.evaluate(openPasteMenu, "token", { title: "Copyhold", search: "Search clips", empty: "None", locked: "Locked", copyOnly: "Copy", close: "Close" }, false), true);
  // The menu's contents are in a closed shadow root, out of the page's reach.
  assert.equal(await other.$eval("#copyhold-paste-menu", (host) => host.shadowRoot), null);
  await other.keyboard.type("home");
  await wait(150);
  await other.keyboard.press("Enter");
  await other.waitForFunction(() => document.querySelector("#field").value === "Ship to: 1 Home Lane");
  assert.equal(await other.evaluate(() => document.activeElement.id), "field");
  assert.deepEqual(await other.evaluate(() => globalThis.picked), ["b"]);
  assert.equal(await other.$("#copyhold-paste-menu"), null);
  // Escape closes it without pasting.
  await other.evaluate(openPasteMenu, "token", { title: "Copyhold", search: "Search", empty: "None", locked: "Locked", copyOnly: "Copy", close: "Close" }, false);
  await other.keyboard.press("Escape");
  assert.equal(await other.$("#copyhold-paste-menu"), null);
  assert.equal(await other.$eval("#field", (field) => field.value), "Ship to: 1 Home Lane");
  await other.close();
  await page.bringToFront();
});

test("Copyhold answers the paste menu only with a token for that tab", async () => {
  await openPopup();
  const answers = await page.evaluate(async () => {
    const tabId = (await chrome.tabs.getCurrent()).id;
    await chrome.storage.session.set({ copyholdPasteMenus: { good: { tabId, expires: Date.now() + 60_000 }, other: { tabId: tabId + 1000, expires: Date.now() + 60_000 } } });
    const search = (token, query) => chrome.runtime.sendMessage({ type: "copyhold-paste-search", token, query });
    const found = await search("good", "first clip");
    const pick = (token) => chrome.runtime.sendMessage({ type: "copyhold-paste-pick", token, id: found.items[0]?.id });
    return {
      labels: found.items.map((item) => item.label),
      wrongTab: await search("other", ""),
      unknown: await search("made-up", ""),
      picked: await pick("good"),
      // A token works for one paste.
      again: await pick("good"),
    };
  });
  assert.equal(answers.labels[0], "first clip");
  assert.deepEqual(answers.wrongTab, { expired: true });
  assert.deepEqual(answers.unknown, { expired: true });
  assert.deepEqual(answers.picked, { text: "first clip" });
  assert.deepEqual(answers.again, {});
});

test("selected clips join the paste queue, and copies can be collected", async () => {
  await openPopup();
  assert.equal(await page.$eval("#queue-bar", (bar) => bar.hidden), true);
  await page.click(".clip:nth-of-type(1) .preview", { modifiers: ["Shift"] }).catch(() => {});
  await page.evaluate(() => document.querySelector("#select-all").click());
  await page.waitForSelector("#bulk-actions:not([hidden])");
  await page.click("#queue-selected");
  await page.waitForSelector("#queue-bar:not([hidden])");
  assert.match(await text("#queue-summary"), /^Paste queue: \d+ clips\. Next: .+ pastes it\.$/);
  const queued = await page.evaluate(async () => (await (await import("/lib/queue.js")).getQueue()).length);
  assert.ok(queued > 1);
  await page.click("#queue-clear");
  await page.waitForSelector("#queue-bar[hidden]", { hidden: true });
  await chooseFromMenu("queue-collect");
  await page.waitForFunction(() => document.querySelector("#queue-summary").textContent.includes("New copies join the queue"));
  assert.equal(await page.$eval("#queue-collect", (item) => item.getAttribute("aria-checked")), "true");
  await saveClipboard("collected copy");
  // Save clipboard is a manual save, so it doesn't join; only automatic copies do.
  assert.equal(await page.evaluate(async () => (await (await import("/lib/queue.js")).getQueue()).length), 0);
  await page.click("#queue-stop");
  await page.waitForFunction(() => document.querySelector("#queue-bar").hidden);
});

test("Settings merges similar copies and cleans up duplicates and old clips", async () => {
  await page.evaluate(async () => {
    const store = await import("/lib/store.js");
    const { createEntry } = await import("/lib/entries.js");
    const old = new Date(Date.now() - 400 * 86_400_000).toISOString();
    await store.add([
      createEntry({ text: "Duplicate Me" }),
      createEntry({ text: "duplicate  me", createdAt: old }),
      createEntry({ text: "very old note", createdAt: old }),
    ]);
  });
  await openPopup();
  await chooseFromMenu("open-settings");
  assert.equal(await page.$eval("#merge-similar", (input) => input.checked), true);
  await page.waitForSelector("#remove-duplicates:not([hidden])");
  assert.equal(await text("#remove-duplicates"), "Remove 1 duplicate");
  await page.$eval("#remove-duplicates", (button) => button.click());
  await page.waitForFunction(async () => !(await (await import("/lib/store.js")).list()).some((clip) => clip.text === "duplicate  me"));
  await page.waitForFunction(() => /^Move 1 to the Trash$/.test(document.querySelector("#trash-old-clips").textContent));
  await page.$eval("#trash-old-clips", (button) => button.click());
  await page.waitForFunction(async () => !(await (await import("/lib/store.js")).list()).some((clip) => clip.text === "very old note"));
  assert.ok((await page.evaluate(async () => (await (await import("/lib/store.js")).listTrash()).map((clip) => clip.text))).includes("very old note"));
  await page.click("#close-settings");
});

test("sync shares pinned clips and applies changes from other computers", async () => {
  await openPopup();
  await chooseFromMenu("open-settings");
  await page.$eval("#sync-clips", (input) => input.click());
  await page.click("#close-settings");
  const pinnedId = await page.evaluate(async () => {
    const store = await import("/lib/store.js");
    const clip = (await store.list()).find((entry) => entry.text === "second clip");
    await store.update(clip.id, { pinned: true });
    new BroadcastChannel("copyhold-entries").postMessage("updated");
    return clip.id;
  });
  await page.waitForFunction(async (id) => (await chrome.storage.sync.get(`clip.${id}`))[`clip.${id}`]?.text === "second clip", { timeout: 15_000 }, pinnedId);
  // A clip pinned on another computer arrives here, then its deletion there moves it to the Trash.
  const now = new Date().toISOString();
  await page.evaluate((now) => chrome.storage.sync.set({ "clip.from-laptop": { text: "from the laptop", pinned: true, pinnedAt: now, createdAt: now, editedAt: now } }), now);
  await page.waitForFunction(async () => (await (await import("/lib/store.js")).get("from-laptop"))?.text === "from the laptop", { timeout: 15_000 });
  const later = new Date(Date.now() + 1000).toISOString();
  await page.evaluate((later) => chrome.storage.sync.set({ "clip.from-laptop": { gone: "deleted", editedAt: later } }), later);
  await page.waitForFunction(async () => !(await (await import("/lib/store.js")).get("from-laptop")), { timeout: 15_000 });
  // Unpinning here tells other computers.
  await page.evaluate(async (id) => {
    await (await import("/lib/store.js")).update(id, { pinned: false });
    new BroadcastChannel("copyhold-entries").postMessage("updated");
  }, pinnedId);
  await page.waitForFunction(async (id) => (await chrome.storage.sync.get(`clip.${id}`))[`clip.${id}`]?.gone === "unsynced", { timeout: 15_000 }, pinnedId);
  await page.evaluate(async () => (await import("/lib/settings.js")).updateSettings({ syncClips: false }));
  await page.evaluate(() => chrome.storage.sync.clear());
});

test("the side panel view stays open, and ? shows the keyboard shortcuts", async () => {
  const panel = await browser.newPage();
  await panel.goto(`${origin}/popup/popup.html?view=panel`);
  await panel.waitForFunction(() => document.documentElement.classList.contains("side-panel"));
  assert.equal(await panel.$eval("#open-side-panel", (item) => item.hidden), true);
  await panel.focus("#search");
  await panel.keyboard.press("Escape");
  await wait(300);
  assert.equal(panel.isClosed(), false);
  await panel.keyboard.press("?");
  await panel.waitForSelector("#shortcuts-dialog[open]");
  assert.match(await panel.$eval("#shortcuts-list", (list) => list.textContent), /Paste the chosen clip/);
  await panel.close();
  await page.bringToFront();
});

test("the what's-new tip can be dismissed for good", async () => {
  await openPopup();
  await page.waitForSelector("#tip-bar:not([hidden])");
  await page.click("#dismiss-tip");
  await page.waitForFunction(async () => (await (await import("/lib/settings.js")).getSettings()).tipsSeen === "1.5");
  await openPopup();
  await wait(300);
  assert.equal(await page.$eval("#tip-bar", (tip) => tip.hidden), true);
});

test("automatic saving captures copied text with the popup closed", async () => {
  await page.click("#capture-switch");
  await page.waitForFunction(() => document.querySelector("#capture-switch").getAttribute("aria-checked") === "true");
  // The service worker starts the monitor on its own, even though headless Chrome reports the computer
  // as idle: only a locked screen stops it.
  await page.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: "copyhold-capture-health" }).catch(() => null))?.lastSuccess > 0, { timeout: 10_000 });
  assert.equal(await page.$eval("#capture-switch", (dot) => dot.dataset.state), "active");
  await setClipboard("captured in the background");
  await page.waitForFunction(async () => {
    const { list } = await import("/lib/store.js");
    return (await list()).some((clip) => clip.text === "captured in the background");
  }, { timeout: 10_000 });
  // Copying a clip from Copyhold doesn't save it again.
  await setClipboard("first clip");
  await wait(2500);
  assert.equal((await storedClips()).filter((clip) => clip.text === "first clip").length, 1);
  await page.click("#capture-switch");
  await page.waitForFunction(() => document.querySelector("#capture-switch").getAttribute("aria-checked") === "false");
  // Turning automatic saving off stops the monitor.
  await page.waitForFunction(async () => !(await chrome.runtime.sendMessage({ type: "copyhold-capture-health" }).catch(() => null)), { timeout: 10_000 });
});

test("a large history shows its first screenful, then the rest", async () => {
  await page.evaluate(async () => {
    const { add } = await import("/lib/store.js");
    const { createEntry } = await import("/lib/entries.js");
    const start = Date.parse("2025-01-01T00:00:00Z");
    await add(Array.from({ length: 450 }, (_, index) =>
      createEntry({ text: `bulk clip ${index}`, createdAt: new Date(start + index * 1000).toISOString() })));
  });
  await openPopup();
  await page.waitForFunction(() => /^\d+ clips$/.test(document.querySelector("#count").textContent));
  await page.waitForFunction(() => document.querySelectorAll(".clip").length === 100);
  assert.match(await text("#show-more"), /Show 100 more of 3\d\d/);
});

test("backups can be protected with a passphrase and imported with it", async () => {
  const downloads = await mkdtemp(join(tmpdir(), "copyhold-export-"));
  const session = await page.createCDPSession();
  await session.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  await page.click("#export");
  await page.waitForSelector("#export-dialog[open]");
  await page.type("#export-passphrase", "backup passphrase");
  await page.type("#export-confirm", "different");
  await page.click("#confirm-export");
  await page.waitForFunction(() => document.querySelector("#export-status").textContent === "The passphrases don't match.");
  await page.click("#export-confirm", { count: 3 });
  await page.type("#export-confirm", "backup passphrase");
  await page.click("#confirm-export");
  let file;
  for (let attempt = 0; attempt < 60 && !file; attempt++) {
    await wait(500);
    file = (await readdir(downloads)).find((name) => name.endsWith("-protected.json"));
  }
  assert.ok(file, "the protected backup was downloaded");
  const contents = await readFile(join(downloads, file), "utf8");
  assert.equal(contents.includes("first clip"), false);
  assert.equal(JSON.parse(contents).version, 2);

  const before = (await storedClips()).length;
  const input = await page.$("#file");
  await input.uploadFile(join(downloads, file));
  await page.waitForSelector("#import-passphrase-dialog[open]");
  await page.type("#import-passphrase", "wrong passphrase");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#import-passphrase-status").textContent === "That passphrase doesn't open this backup.", { timeout: 30_000 });
  await page.click("#import-passphrase", { count: 3 });
  await page.type("#import-passphrase", "backup passphrase");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => /^Imported \d+ clips\.$/.test(document.querySelector("#status").textContent), { timeout: 30_000 });
  assert.equal((await storedClips()).length, before * 2);
  await rm(downloads, { recursive: true, force: true });
});

test("the passphrase lock encrypts clips and asks for the passphrase", async () => {
  await chooseFromMenu("open-settings");
  await page.$eval("#lock-setup", (button) => button.click());
  await page.type("#new-passphrase", "correct horse battery");
  await page.type("#confirm-passphrase", "correct horse battery");
  await page.click("#save-lock");
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Lock is on"), { timeout: 30_000 });
  const records = await storedClips();
  assert.ok(records.length > 400, `${records.length} clips`);
  const unsealed = records.filter((record) => !record.sealed || record.text !== undefined);
  assert.deepEqual(unsealed.map((record) => Object.keys(record).join(",")), []);
  // Rules and colours name categories and tags, so they're sealed too.
  const meta = await page.evaluate(async () => {
    const values = await (await import("/lib/store.js")).getMeta(["rules", "categoryColors", "sealedSettings"]);
    return { plainRules: "rules" in values, plainColors: "categoryColors" in values, sealed: Boolean(values.sealedSettings) };
  });
  assert.deepEqual(meta, { plainRules: false, plainColors: false, sealed: true });

  await page.click("#close-settings");
  await chooseFromMenu("lock-now");
  await page.waitForFunction(() => !document.querySelector("#lock-screen").hidden);
  assert.equal(await page.$eval("#clips-panel", (panel) => panel.hidden), true);
  // Saving while locked works; the encrypted rules run on the clip at the next unlock.
  await setClipboard("Invoice saved while locked");
  await page.click("#capture");
  await page.waitForFunction(async () =>
    (await (await import("/lib/store.js")).list()).some((record) => record.rulesPending));

  await page.type("#unlock-passphrase", "wrong passphrase");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#unlock-status").textContent === "That passphrase isn't right.", { timeout: 30_000 });

  await page.click("#unlock-passphrase", { count: 3 });
  await page.type("#unlock-passphrase", "correct horse battery");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#lock-screen").hidden, { timeout: 30_000 });
  await page.waitForFunction(() => document.querySelectorAll(".clip").length === 100);
  await page.waitForFunction(() => [...document.querySelectorAll(".clip")].some((row) =>
    row.textContent.includes("Invoice saved while locked") && row.textContent.includes("Finance")), { timeout: 15_000 });

  // Saving still works while unlocked, and the new clip is encrypted too.
  assert.equal(await saveClipboard("saved under the lock"), "Saved.");
  const saved = (await storedClips()).filter((record) => record.sealed);
  assert.equal(saved.length, records.length + 2);
  assert.ok((await clipTexts()).includes("saved under the lock"));

  await chooseFromMenu("open-settings");
  await page.click("#lock-remove");
  await page.click("#confirm-action");
  await page.waitForFunction(() => document.querySelector("#status").textContent === "Lock is off.", { timeout: 30_000 });
  const plain = await storedClips();
  assert.ok(plain.every((record) => !record.sealed && typeof record.text === "string" && record.hash));
});

test("the Firefox-only background script is left out of the Chrome build", async () => {
  const response = await page.evaluate(() => fetch("/background/firefox.js").then((result) => result.status, () => 404));
  assert.equal(response, 404);
});

// Runs axe on the page as it is now and fails on serious or critical problems.
async function checkAccessibility(view) {
  // Evaluating the source directly works under the extension's script policy, which blocks injected script tags.
  await page.evaluate(`${axeSource};0`);
  const violations = await page.evaluate(async () => {
    const results = await globalThis.axe.run(document, { resultTypes: ["violations"] });
    return results.violations
      .filter((violation) => ["serious", "critical"].includes(violation.impact))
      .map((violation) => `${violation.id}: ${violation.nodes.slice(0, 3).map((node) => node.target.join(" ")).join(", ")}`);
  });
  assert.deepEqual(violations, [], `Accessibility problems in ${view}`);
}

test("the main views have no serious accessibility problems", async () => {
  await openPopup();
  await checkAccessibility("the clip list");
  await page.click("#app-menu-button");
  await page.waitForSelector("#app-menu:popover-open");
  await checkAccessibility("the ⋯ menu");
  await page.keyboard.press("Escape");
  await chooseFromMenu("open-settings");
  await checkAccessibility("Settings");
  await page.click("#close-settings");
  await page.click("#filter-button");
  await page.waitForSelector("#filter-panel:popover-open");
  await checkAccessibility("the filter panel");
  await page.keyboard.press("Escape");
  await chooseFromMenu("new");
  await checkAccessibility("the editor");
  await page.keyboard.press("Escape");
  await page.keyboard.down(process.platform === "darwin" ? "Meta" : "Control");
  await page.keyboard.press("KeyK");
  await page.keyboard.up(process.platform === "darwin" ? "Meta" : "Control");
  await page.waitForSelector("#palette[open]");
  await checkAccessibility("the command palette");
  await page.keyboard.press("Escape");
  await page.focus("#search");
  await page.keyboard.down("Shift");
  await page.keyboard.press("Enter");
  await page.keyboard.up("Shift");
  await page.waitForSelector("#clip-menu:popover-open");
  await checkAccessibility("the actions menu");
  await page.keyboard.press("Escape");
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  await page.evaluate(() => localStorage.setItem("copyhold-theme", "dark"));
  await openPopup();
  await checkAccessibility("the dark theme");
  await page.evaluate(() => localStorage.setItem("copyhold-theme", "system"));
  await page.emulateMediaFeatures([]);
  await openPopup();
});

// Wait briefly so a stray error from the last action surfaces inside the test run.
test("no page errors", () => wait(200));
