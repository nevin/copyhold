// Finding clips to clean up: duplicates and clips not used for a long time. Clips set up by hand, such as
// pinned clips, snippets, and templates, are never chosen.
import { similarText } from "./store.js";

const dayMs = 86_400_000;

// Clips set up by hand are never cleaned up.
function isProtected(clip) {
  return clip.pinned || Boolean(clip.abbreviation) || clip.template;
}

// How much of its organization a clip has, to keep the most organized copy of a duplicate.
function organization(clip) {
  return Number(Boolean(clip.title)) + Number(Boolean(clip.description)) + Number(Boolean(clip.category)) + (clip.tags?.length ?? 0);
}

/** Copies to remove: in each group of clips that differ only in spacing or capitals, all but the best one. */
export function findDuplicates(clips) {
  const groups = new Map();
  for (const clip of clips) {
    const key = clip.kind === "image" ? clip.hash && `image:${clip.hash}` : `text:${similarText(clip.text ?? "")}`;
    if (!key) continue;
    groups.set(key, [...groups.get(key) ?? [], clip]);
  }
  const extra = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const removable = group.filter((clip) => !isProtected(clip));
    // When no copy was set up by hand, the most organized, most recently used one stays.
    if (removable.length === group.length) {
      removable.sort((first, second) => organization(second) - organization(first) ||
        (second.lastUsedAt ?? second.createdAt).localeCompare(first.lastUsedAt ?? first.createdAt));
      removable.shift();
    }
    extra.push(...removable);
  }
  return extra;
}

/** Unprotected clips last used (or saved) before the cutoff. */
export function findOldClips(clips, days, now = Date.now()) {
  const cutoff = new Date(now - days * dayMs).toISOString();
  return clips.filter((clip) => !isProtected(clip) && (clip.lastUsedAt ?? clip.createdAt) < cutoff);
}
