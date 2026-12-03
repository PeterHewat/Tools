/**
 * Tags on a task: short names that group it, separate from the tasks it waits on. A project
 * remembers each tag by the spelling first used. Matching ignores case, so "Electrical" and
 * "electrical" are one tag.
 */
import type { Task } from "./types.js";

/** The longest tag, in characters. Long enough for a trade or a place, short enough for a chip. */
export const TAG_MAX = 40;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** The same tag, ignoring case and accents as the project's name order does. */
export const sameTag = (a: string, b: string): boolean => collator.compare(a, b) === 0;

/**
 * `text` as a tag: trimmed, with the spaces inside collapsed. Null when it is empty or longer
 * than {@link TAG_MAX}.
 */
export function cleanTag(text: string): string | null {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (!cleaned || cleaned.length > TAG_MAX) return null;
  return cleaned;
}

/** Tags used on these tasks, the first spelling of each kept, in name order. */
export function knownTags(tasks: readonly Pick<Task, "tags">[]): string[] {
  const tags: string[] = [];
  for (const task of tasks)
    for (const tag of task.tags) if (!tags.some((t) => sameTag(t, tag))) tags.push(tag);
  return tags.sort((a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0));
}

/** The known spelling of `text`, or the cleaned text when the project has not used it. */
export function adoptTag(known: readonly string[], text: string): string | null {
  const cleaned = cleanTag(text);
  if (!cleaned) return null;
  return known.find((tag) => sameTag(tag, cleaned)) ?? cleaned;
}

/** `tags` plus `text`, or null when that adds nothing (empty, or already there). */
export function withTag(
  tags: readonly string[],
  known: readonly string[],
  text: string
): string[] | null {
  const tag = adoptTag(known, text);
  if (!tag || tags.some((t) => sameTag(t, tag))) return null;
  return [...tags, tag];
}

/** `tags` without `tag`. */
export const withoutTag = (tags: readonly string[], tag: string): string[] =>
  tags.filter((t) => !sameTag(t, tag));

/**
 * Known tags not already on the task, in name order. An empty `query` is every one of them;
 * otherwise only those whose name contains it.
 */
export function suggestTags(
  known: readonly string[],
  has: readonly string[],
  query: string
): string[] {
  const q = query.trim().toLocaleLowerCase();
  return known.filter(
    (tag) => !has.some((t) => sameTag(t, tag)) && (!q || tag.toLocaleLowerCase().includes(q))
  );
}

/** Every selected tag is on the task. Nothing selected matches every task. */
export const matchesTags = (tags: readonly string[], selected: readonly string[]): boolean =>
  selected.every((wanted) => tags.some((tag) => sameTag(tag, wanted)));

/** The selected tags still in use, in the spelling the project keeps, and in the selection's order. */
export function keptTags(selected: readonly string[], known: readonly string[]): string[] {
  return selected.flatMap((wanted) => {
    const tag = known.find((t) => sameTag(t, wanted));
    return tag === undefined ? [] : [tag];
  });
}
