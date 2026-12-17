// How much space Copyhold uses, shown in Settings, with a warning when the browser's limit is near.
import { t, tn } from "../../lib/i18n.js";
import * as store from "../../lib/store.js";
import { byId, run, status } from "./dom.js";
import { confirmAction } from "./editor.js";
import { findDuplicates, findOldClips } from "../../lib/cleanup.js";
import { loaders, refresh } from "./list.js";
import { offerUndo } from "./undo.js";

const warnAt = 0.8;
const largeImage = 1_000_000;
const sizeFormat = new Intl.NumberFormat(undefined, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });

export function formatSize(bytes) {
  return bytes < 100_000 ? t("sizeKilobytes", Math.max(1, Math.round(bytes / 1000)).toLocaleString())
    : bytes >= 1e9 ? t("sizeGigabytes", (bytes / 1e9).toLocaleString(undefined, { maximumFractionDigits: 1 }))
    : sizeFormat.format(bytes / 1e6);
}

// Locked clips keep their image bytes in sealed boxes, which are counted the same way.
function imageBytes(record) {
  const sealedSize = (field) => record.sealed?.[field]?.data?.byteLength ?? 0;
  return (record.image?.size ?? sealedSize("image")) + (record.thumbnail?.size ?? sealedSize("thumbnail"));
}

async function measure() {
  const records = await store.list();
  const images = records.filter((record) => record.kind === "image");
  const estimate = await navigator.storage?.estimate?.().catch(() => null) ?? null;
  return {
    clips: records.length,
    images,
    imageBytes: images.reduce((total, record) => total + imageBytes(record), 0),
    usage: estimate?.usage ?? 0,
    quota: estimate?.quota ?? 0,
  };
}

async function openedClips() {
  return loaders.prepare(await store.list());
}

async function showCleanups() {
  const clips = await openedClips();
  const duplicates = findDuplicates(clips);
  const removeDuplicates = byId("remove-duplicates");
  removeDuplicates.hidden = !duplicates.length;
  removeDuplicates.textContent = tn("removeDuplicates", duplicates.length);
  const large = clips.filter((clip) => clip.kind === "image" && imageBytes(clip) > largeImage);
  const deleteLarge = byId("delete-large-images");
  deleteLarge.hidden = !large.length;
  deleteLarge.textContent = tn("deleteLargeImages", large.length);
  const old = findOldClips(clips, Number(byId("old-clips-age").value));
  const trashOld = byId("trash-old-clips");
  trashOld.disabled = !old.length;
  trashOld.textContent = old.length ? tn("trashOldClips", old.length) : t("noOldClips");
}

async function showStorage() {
  run(showCleanups);
  const { clips, images, imageBytes: bytes, usage, quota } = await measure();
  const parts = [tn("clipCount", clips)];
  if (images.length) parts.push(t("imagesUsing", tn("imageCount", images.length), formatSize(bytes)));
  if (quota) parts.push(t("storageUsage", formatSize(usage), formatSize(quota)));
  byId("storage-summary").textContent = parts.join(" · ");
  const share = quota ? usage / quota : 0;
  byId("storage-fill").style.inlineSize = `${Math.min(100, Math.max(share * 100, usage ? 1 : 0))}%`;
  byId("storage-fill").parentElement.classList.toggle("is-full", share >= warnAt);
  const deleteImages = byId("delete-images");
  deleteImages.hidden = !images.length;
  deleteImages.textContent = tn("deleteImageCount", images.length);
  return share;
}

byId("settings").addEventListener("toggle", () => {
  if (byId("settings").open) run(showStorage);
});

byId("delete-images").addEventListener("click", () => run(async () => {
  const images = (await store.list()).filter((record) => record.kind === "image");
  if (!images.length) return;
  if (!await confirmAction(
    tn("deleteImagesTitle", images.length),
    t("deleteImagesMessage", formatSize(images.reduce((total, record) => total + imageBytes(record), 0))),
    t("delete"),
    true,
  )) return;
  // Freeing space deletes for good, so the trash doesn't keep the images.
  offerUndo(await store.removeMany(images.map(({ id }) => id), { permanent: true }));
  await refresh();
  await showStorage();
}));

byId("old-clips-age").addEventListener("change", () => run(showCleanups));

byId("remove-duplicates").addEventListener("click", () => run(async () => {
  const duplicates = findDuplicates(await openedClips());
  if (!duplicates.length) return;
  offerUndo(await store.removeMany(duplicates.map(({ id }) => id)));
  await refresh(tn("duplicatesRemoved", duplicates.length));
  await showStorage();
}));

byId("delete-large-images").addEventListener("click", () => run(async () => {
  const large = (await store.list()).filter((record) => record.kind === "image" && imageBytes(record) > largeImage);
  if (!large.length) return;
  if (!await confirmAction(
    tn("deleteImagesTitle", large.length),
    t("deleteImagesMessage", formatSize(large.reduce((total, record) => total + imageBytes(record), 0))),
    t("delete"),
    true,
  )) return;
  offerUndo(await store.removeMany(large.map(({ id }) => id), { permanent: true }));
  await refresh();
  await showStorage();
}));

byId("trash-old-clips").addEventListener("click", () => run(async () => {
  const old = findOldClips(await openedClips(), Number(byId("old-clips-age").value));
  if (!old.length) return;
  offerUndo(await store.removeMany(old.map(({ id }) => id)));
  await refresh(tn("oldClipsTrashed", old.length));
  await showStorage();
}));

// A warning on open, so the history can be trimmed before the browser refuses to save more.
run(async () => {
  const estimate = await navigator.storage?.estimate?.().catch(() => null);
  if (estimate?.quota && estimate.usage / estimate.quota >= warnAt) status(t("storageAlmostFull"), true);
});
