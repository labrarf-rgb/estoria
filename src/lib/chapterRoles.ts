/**
 * Chapter roles: Prologue, Interlude, Coda and Epilogue (docs/SPECS.md,
 * "Chapter roles").
 *
 * A role is an optional `Chapter.role`. A chapter with one keeps everything a
 * chapter has but is not numbered: it shows its name where the number goes.
 * The stored `num` stays plain position (both apps rewrite it on every move),
 * so the number a reader sees is worked out here, from the **whole** chapter
 * list. Every place that prints a chapter number goes through this module.
 *
 * A value this build doesn't know is left in the file and shown as an ordinary
 * chapter. Anthologies and single pieces don't use roles, but keep them.
 */

import type { Chapter, ChapterRole, StoryDoc } from "@/types";

export const CHAPTER_ROLES: readonly ChapterRole[] = ["prologue", "interlude", "coda", "epilogue"];

export const ROLE_NAMES: Record<ChapterRole, string> = {
  prologue: "Prologue",
  interlude: "Interlude",
  coda: "Coda",
  epilogue: "Epilogue",
};

/** Where each one lands, under its name in the add menu. */
export const ADD_HINTS: Record<ChapterRole | "chapter", string> = {
  chapter: "After the last chapter, before a Coda or Epilogue",
  prologue: "At the start, after other Prologues",
  interlude: "After the last chapter, then drag it into place",
  coda: "At the end, before an Epilogue",
  epilogue: "At the end",
};

type Form = Pick<StoryDoc, "form">;

/** Books (standalone or in a series) use roles; anthologies and pieces don't. */
export const usesRoles = (doc: Form): boolean => doc.form !== "anthology" && doc.form !== "piece";

/** The role this build knows, or null for an ordinary chapter. */
export function roleOf(c: { role?: unknown }): ChapterRole | null {
  return CHAPTER_ROLES.includes(c.role as ChapterRole) ? (c.role as ChapterRole) : null;
}

export interface ChapterLabel {
  role: ChapterRole | null;
  /** The number a reader sees; null when the chapter shows a role instead. */
  n: number | null;
  /** The card badge: "03" or "Prologue". */
  badge: string;
  /** Lists: "Ch 3" or "Prologue". */
  short: string;
  /** Sentences: "Chapter 3" or "Prologue". */
  long: string;
}

function labelFor(role: ChapterRole | null, n: number): ChapterLabel {
  if (role) {
    const name = ROLE_NAMES[role];
    return { role, n: null, badge: name, short: name, long: name };
  }
  return { role: null, n, badge: String(n).padStart(2, "0"), short: `Ch ${n}`, long: `Chapter ${n}` };
}

/**
 * Every chapter's label, by id. Pass one board's whole list: a filtered list
 * would renumber what is left in it. With no roles, the number is `num`.
 */
export function chapterLabels(doc: Form, chapters: readonly Chapter[]): Map<string, ChapterLabel> {
  const on = usesRoles(doc);
  const out = new Map<string, ChapterLabel>();
  let skipped = 0;
  for (const c of chapters) {
    const role = on ? roleOf(c) : null;
    out.set(c.id, labelFor(role, c.num - skipped));
    if (role) skipped++;
  }
  return out;
}

/** One chapter's label. A chapter that isn't in the list reads by its `num`. */
export function labelOf(doc: Form, chapters: readonly Chapter[], c: Chapter): ChapterLabel {
  return chapterLabels(doc, chapters).get(c.id) ?? labelFor(usesRoles(doc) ? roleOf(c) : null, c.num);
}

/** How many chapters carry a number: what "8 chapters" counts. */
export function numberedCount(doc: Form, chapters: readonly Chapter[]): number {
  return usesRoles(doc) ? chapters.filter((c) => !roleOf(c)).length : chapters.length;
}

/** Is the title only the role's name (or nothing)? Then it is printed once. */
export function isRoleTitle(title: string, role: ChapterRole): boolean {
  const t = title.trim().toLowerCase();
  return !t || t === ROLE_NAMES[role].toLowerCase();
}

/** Does the title start with the role's name and a colon, period or dash? */
const namesRole = (title: string, role: ChapterRole): boolean =>
  new RegExp(`^${ROLE_NAMES[role]}\\s*(?::|\\.(?=\\s)|\\s-\\s|[–—])`, "i").test(title);

/** The manuscript heading: "Chapter 3. Title", "Prologue. Title" or "Prologue". */
export function chapterHeading(label: ChapterLabel, title: string): string {
  const t = title.trim();
  if (label.role) {
    if (isRoleTitle(t, label.role)) return label.long;
    // "Prologue: Before the Flood" already names itself: print it once.
    return namesRole(t, label.role) ? t : `${label.long}. ${t}`;
  }
  return t ? `${label.long}. ${t}` : label.long;
}

/*
 * Placement. The "opening" is the unbroken run of Prologues at the start, the
 * "closing" the unbroken run of Codas and Epilogues at the end, and the "body"
 * everything between. Both are read from the list as it stands: lifting a
 * chapter out first could join two separate runs.
 */

function openingEnd(chapters: readonly Chapter[]): number {
  let i = 0;
  while (i < chapters.length && roleOf(chapters[i]) === "prologue") i++;
  return i;
}

/** Where the run of these roles that ends the book begins. */
function trailingStart(chapters: readonly Chapter[], roles: readonly ChapterRole[]): number {
  let i = chapters.length;
  while (i > 0 && roles.includes(roleOf(chapters[i - 1])!)) i--;
  return i;
}

const CLOSING: readonly ChapterRole[] = ["coda", "epilogue"];

const renumbered = (chapters: readonly Chapter[]): Chapter[] => chapters.map((c, i) => ({ ...c, num: i + 1 }));

/**
 * Where an appended chapter goes: before the run of Coda / Epilogue that closes
 * the book, or at the very end when there is none.
 */
export function appendIndex(doc: Form, chapters: readonly Chapter[]): number {
  return usesRoles(doc) ? trailingStart(chapters, CLOSING) : chapters.length;
}

/** Where a new chapter of this role goes. */
export function insertIndex(doc: Form, chapters: readonly Chapter[], role: ChapterRole | null): number {
  if (!usesRoles(doc)) return chapters.length;
  if (role === "prologue") return openingEnd(chapters);
  if (role === "coda") {
    const closing = trailingStart(chapters, CLOSING);
    const epilogue = chapters.findIndex((c, i) => i >= closing && roleOf(c) === "epilogue");
    return epilogue === -1 ? chapters.length : epilogue;
  }
  if (role === "epilogue") return chapters.length;
  return appendIndex(doc, chapters);
}

/**
 * The position (counted without the chapter itself) that a chapter belongs in
 * once it is labelled `role`. Its own position when it can stay where it is.
 */
function labelIndex(chapters: readonly Chapter[], id: string, role: ChapterRole | null): number {
  const from = chapters.findIndex((c) => c.id === id);
  if (role === "prologue") return Math.min(from, openingEnd(chapters));
  if (role === "epilogue") return chapters.length - 1;
  if (role === "coda") {
    // Read before the label changes: marking the last chapter must not pull an
    // Epilogue just ahead of it (the end of a Part One) into the closing.
    const closing = trailingStart(chapters, CLOSING);
    const epilogue = chapters.findIndex((c, i) => i >= closing && c.id !== id && roleOf(c) === "epilogue");
    // Already there: in the closing or right before it, ahead of any Epilogue.
    if (from >= closing - 1 && (epilogue === -1 || from < epilogue)) return from;
    if (epilogue === -1) return chapters.length - 1;
    return epilogue > from ? epilogue - 1 : epilogue;
  }
  // A Chapter or Interlude only moves if it has to leave the opening or closing.
  const opening = openingEnd(chapters);
  if (from < opening) return opening - 1;
  const closing = trailingStart(chapters, CLOSING);
  return from >= closing ? closing : from;
}

/**
 * The list after a chapter is relabelled: its new label and, where the label
 * calls for it, its new place. `moved` says whether the order changed.
 * `filled` is the title the app itself gave it, if any (lib/filledTitles.ts).
 */
export function relabel(
  doc: Form,
  chapters: readonly Chapter[],
  id: string,
  role: ChapterRole | null,
  filled?: string
) {
  const from = chapters.findIndex((c) => c.id === id);
  const to = usesRoles(doc) ? labelIndex(chapters, id, role) : from;
  const next = chapters.map((c) => {
    if (c.id !== id) return c;
    const { role: was, ...rest } = c;
    // Back to a chapter: the key goes. So does a title the app filled in; one
    // the writer typed stays.
    if (!role) return c.title === filled ? { ...rest, title: "" } : rest;
    const old = roleOf({ role: was });
    const unnamed = !c.title.trim() || (!!old && isRoleTitle(c.title, old));
    return { ...rest, role, ...(unnamed ? { title: ROLE_NAMES[role] } : {}) };
  });
  if (to === from) return { chapters: next, moved: false, from, to };
  const [chapter] = next.splice(from, 1);
  next.splice(to, 0, chapter);
  return { chapters: renumbered(next), moved: true, from, to };
}

/** A Prologue outside the opening, or a Coda or Epilogue outside the closing. */
export function strayEnd(doc: Form, chapters: readonly Chapter[], id: string): "start" | "end" | null {
  const i = chapters.findIndex((c) => c.id === id);
  if (i === -1 || !usesRoles(doc)) return null;
  const role = roleOf(chapters[i]);
  if (role === "prologue") return i >= openingEnd(chapters) ? "start" : null;
  if (role === "coda" || role === "epilogue") return i < trailingStart(chapters, CLOSING) ? "end" : null;
  return null;
}

/** "Move to the start / end", as a drop: before or after which chapter. */
export function strayTarget(doc: Form, chapters: readonly Chapter[], id: string) {
  const chapter = chapters.find((c) => c.id === id)!;
  const rest = chapters.filter((c) => c.id !== id);
  return dropAt(rest, relabel(doc, chapters, id, roleOf(chapter)).to);
}

/** Position `to` in a list, said as the store's reorder says it. */
const dropAt = (rest: readonly Chapter[], to: number) =>
  to < rest.length ? { targetId: rest[to].id, after: false } : { targetId: rest[rest.length - 1].id, after: true };

/**
 * Where a drop really lands. Chapters and Interludes stay in the body; a
 * Prologue, Coda or Epilogue goes exactly where it is dropped, and so does a
 * selection holding one. Null when, on a board with labels, nothing would move.
 */
export function dropPlace(
  doc: Form,
  chapters: readonly Chapter[],
  ids: readonly string[],
  targetId: string,
  after: boolean
): { targetId: string; after: boolean } | null {
  const asked = { targetId, after };
  // A board with no labels asks about any drop, as it always has.
  if (!usesRoles(doc) || !chapters.some((c) => roleOf(c))) return asked;
  const moving = new Set(ids);
  const block = chapters.filter((c) => moving.has(c.id));
  const rest = chapters.filter((c) => !moving.has(c.id));
  let at = rest.findIndex((c) => c.id === targetId);
  if (at === -1) return asked;
  if (after) at += 1;
  let to = at;
  if (block.every((c) => !roleOf(c) || roleOf(c) === "interlude")) {
    const first = openingEnd(chapters);
    const last = rest.length - (chapters.length - trailingStart(chapters, CLOSING));
    to = Math.min(Math.max(at, first), last);
  }
  const result = [...rest.slice(0, to), ...block, ...rest.slice(to)];
  if (result.every((c, i) => c.id === chapters[i].id)) return null;
  return to === at ? asked : dropAt(rest, to);
}

/** One line on why `dropPlace` refused a drop. */
export function dropRefusal(
  doc: Form,
  chapters: readonly Chapter[],
  ids: readonly string[],
  targetId: string,
  after: boolean
): string {
  const moving = new Set(ids);
  const block = chapters.filter((c) => moving.has(c.id));
  const rest = chapters.filter((c) => !moving.has(c.id));
  const target = rest.find((c) => c.id === targetId)!;
  const at = rest.indexOf(target) + (after ? 1 : 0);
  if (block.every((c) => !roleOf(c) || roleOf(c) === "interlude")) {
    const who = block.every((c) => roleOf(c) === "interlude") ? "Interludes" : "Chapters";
    const opening = openingEnd(chapters);
    if (at < opening) return `${who} stay after ${runPhrase(chapters, chapters.slice(0, opening))}.`;
    const closing = chapters.slice(trailingStart(chapters, CLOSING));
    if (at > rest.length - closing.length) return `${who} stay before ${runPhrase(chapters, closing)}.`;
  }
  if (after) return "Already at the end.";
  const role = usesRoles(doc) ? roleOf(target) : null;
  return `Already before ${role ? rolePhrase(chapters, target, role) : `"${target.title || "Untitled chapter"}"`}.`;
}

const a = (role: ChapterRole | null): string =>
  !role ? "a chapter" : `${role === "interlude" || role === "epilogue" ? "an" : "a"} ${ROLE_NAMES[role]}`;

/** Where a relabelled chapter is headed, after the words "move(s) ...". */
function destination(
  chapters: readonly Chapter[],
  next: readonly Chapter[],
  to: number,
  from: number,
  role: ChapterRole | null
): string {
  const after = () => `after ${runPhrase(chapters, next.slice(0, to))}`;
  const before = () => `before ${runPhrase(chapters, next.slice(to + 1))}`;
  if (role === "prologue") return to === 0 ? "to the start" : after();
  if (role === "epilogue") return "to the end";
  if (role === "coda")
    return roleOf(next[to + 1] ?? {}) === "epilogue" ? before() : "to the end";
  // Out of the opening it goes later; out of the closing, earlier.
  return to > from ? after() : before();
}

/** The badge menu's note under a choice that would move the chapter. */
export function relabelHint(doc: Form, chapters: readonly Chapter[], id: string, role: ChapterRole | null): string | null {
  const current = chapters.find((c) => c.id === id);
  if (!current || roleOf(current) === role) return null;
  const { chapters: next, moved, from, to } = relabel(doc, chapters, id, role);
  return moved ? `moves ${destination(chapters, next, to, from, role)}` : null;
}

/** The confirmation for a relabel that moves the chapter; null when it stays. */
export function relabelQuestion(
  doc: Form,
  chapters: readonly Chapter[],
  id: string,
  role: ChapterRole | null
): { message: string; detail: string } | null {
  const chapter = chapters.find((c) => c.id === id);
  if (!chapter || roleOf(chapter) === role) return null;
  const { chapters: next, moved, from, to } = relabel(doc, chapters, id, role);
  if (!moved) return null;
  const old = roleOf(chapter);
  const title = chapter.title.trim();
  const name =
    old && isRoleTitle(title, old) ? capital(rolePhrase(chapters, chapter, old)) : title ? `"${title}"` : "This chapter";
  const was = chapterLabels(doc, chapters);
  const now = chapterLabels(doc, next);
  const numbers = next.some((c) => now.get(c.id)!.n !== was.get(c.id)!.n) ? " Chapter numbers update." : "";
  return {
    message: `Make this ${a(role)}?`,
    detail: `${name} will become ${a(role)} and move ${destination(chapters, next, to, from, role)}.${numbers} The board will re-arrange to match.`,
  };
}

/**
 * What template Replace keeps, grouped as it goes back: Prologues, then the new
 * chapters, then Interludes, Codas and Epilogues. Everything else is removed.
 */
export function splitForReplace(doc: Form, chapters: readonly Chapter[]) {
  const of = (role: ChapterRole) => (usesRoles(doc) ? chapters.filter((c) => roleOf(c) === role) : []);
  const before = of("prologue");
  const after = [...of("interlude"), ...of("coda"), ...of("epilogue")];
  const removed = chapters.filter((c) => !before.includes(c) && !after.includes(c));
  return { before, after, removed };
}

/** "Prologue, Interlude and Epilogue" for the roles present in `kept`. */
function roleList(kept: readonly Chapter[]): string {
  const names = CHAPTER_ROLES.flatMap((role) => {
    const count = kept.filter((c) => roleOf(c) === role).length;
    return count ? [`${ROLE_NAMES[role]}${count > 1 ? "s" : ""}`] : [];
  });
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
}

/** The template Replace confirmation; null when nothing would be removed. */
export function replaceQuestion(
  doc: Form,
  chapters: readonly Chapter[],
  template: string
): { message: string; detail: string } | null {
  const { before, after, removed } = splitForReplace(doc, chapters);
  const n = removed.length;
  if (!n) return null;
  const kept = [...before, ...after];
  const goes = n === 1 ? "Your 1 chapter goes, with its" : `Your ${n} chapters go, with their`;
  const stays = kept.length ? ` The ${roleList(kept)} ${kept.length === 1 ? "stays" : "stay"}.` : "";
  return {
    message: `Replace ${n} ${n === 1 ? "chapter" : "chapters"} with ${template}?`,
    detail: `${goes} scenes and writing.${stays} This can't be undone.`,
  };
}

/** The list as it will be after dropping `ids` before (or after) `targetId`. */
function moved(chapters: readonly Chapter[], ids: ReadonlySet<string>, targetId: string, after: boolean): Chapter[] {
  const rest = chapters.filter((c) => !ids.has(c.id));
  const block = chapters.filter((c) => ids.has(c.id));
  let at = rest.findIndex((c) => c.id === targetId);
  if (at === -1) at = rest.length;
  else if (after) at += 1;
  rest.splice(at, 0, ...block);
  return rest.map((c, i) => ({ ...c, num: i + 1 }));
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** "the Epilogue", or "the second Epilogue" when the board has several. */
function rolePhrase(chapters: readonly Chapter[], c: Chapter, role: ChapterRole): string {
  const same = chapters.filter((x) => roleOf(x) === role);
  if (same.length < 2) return `the ${ROLE_NAMES[role]}`;
  const i = same.findIndex((x) => x.id === c.id);
  return ORDINALS[i] ? `the ${ORDINALS[i]} ${ROLE_NAMES[role]}` : `${ROLE_NAMES[role]} number ${i + 1}`;
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The chapters of `run`'s first role: "the Prologues" when it holds several,
 * else the one, numbered if the board (`chapters`, as it is now) has more.
 */
function runPhrase(chapters: readonly Chapter[], run: readonly Chapter[]): string {
  const role = roleOf(run[0])!;
  const same = run.filter((c) => roleOf(c) === role);
  return same.length > 1 ? `the ${ROLE_NAMES[role]}s` : rolePhrase(chapters, same[0], role);
}

/**
 * The reorder confirmation's text. With no roles on the board it is what it has
 * always been; with them it says what happens to the numbers.
 */
export function reorderDetail(
  doc: Form,
  chapters: readonly Chapter[],
  ids: readonly string[],
  targetId: string,
  after: boolean,
  block: boolean
): string {
  const withRoles = usesRoles(doc) && chapters.some((c) => roleOf(c));
  const name = (c: Chapter, start: boolean) => {
    const role = withRoles ? roleOf(c) : null;
    if (!role) return `"${c.title}"`;
    return start ? capital(rolePhrase(chapters, c, role)) : rolePhrase(chapters, c, role);
  };
  const target = after ? null : chapters.find((c) => c.id === targetId) ?? null;
  const where = target ? `before ${name(target, false)}` : "to the end of the book";
  const dragged = chapters.find((c) => c.id === ids[0])!;

  let numbers = "";
  if (withRoles) {
    const was = chapterLabels(doc, chapters);
    const next = moved(chapters, new Set(ids), targetId, after);
    const now = chapterLabels(doc, next);
    // One ordinary chapter is told its own number; a role or a selection, whether any number moves.
    const own = !block ? now.get(dragged.id)!.n : null;
    if (own) numbers = own === was.get(dragged.id)!.n ? ` It stays Chapter ${own}.` : ` It becomes Chapter ${own}.`;
    else if (next.some((c) => now.get(c.id)!.n !== was.get(c.id)!.n)) numbers = " Chapter numbers follow the new order.";
    else numbers = " No chapter numbers change.";
  }

  return block
    ? `The ${ids.length} selected chapters will move ${where}, keeping the order they're in now.${numbers} The board will re-arrange to match.`
    : numbers
      ? `${name(dragged, true)} will move ${where}.${numbers} The board will re-arrange to match.`
      : `${name(dragged, true)} will move ${where}, and the board will re-arrange to match.`;
}
