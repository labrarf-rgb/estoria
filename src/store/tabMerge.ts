/**
 * Two tabs of one browser saving one project: a three-way merge of what this
 * tab last saw saved (`base`), what it holds (`mine`) and what the browser holds
 * now (`theirs`). Whatever only one side changed is taken; records with ids
 * merge one by one and field by field; Pace and proofread marks merge as in
 * Sync. Where both changed the same words, this tab's stay and `clashes` names
 * them, so the caller can keep the other copy whole.
 */
import { renumber } from "@/lib/anthology";
import { makeSavedCopy } from "@/lib/piece";
import { keepRecords } from "@/lib/proofread";
import type { StoryDoc } from "@/types";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Deep equality as JSON sees it: a missing key and `undefined` are the same. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) return false;
  return true;
}

/** Fields that are a tab's arrangement or derived: both changing them is no clash. */
const QUIET = new Set([
  "words", "num", "x", "y", "rot", "scenePos", "scenePosCompact", "modifiedAt",
  "activeBookId", "activeDraftId",
]);
/** Merged separately by `keepRecords`. */
const RECORDS = new Set(["pace", "proofread"]);
/** Beats and the joins between them are read by position, so they move as one. */
const BEATS = ["scenes", "sceneLinks", "scenePos", "scenePosCompact"];

interface Ctx {
  clashes: string[];
}

const byIds = (v: unknown): v is Obj[] => Array.isArray(v) && v.every((x) => isObj(x) && typeof x.id === "string");
const unique = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string") && new Set(v).size === v.length;

function mergeList(base: Obj[], mine: Obj[], theirs: Obj[], ctx: Ctx, name: string): Obj[] {
  const b = new Map(base.map((x) => [x.id as string, x]));
  const m = new Map(mine.map((x) => [x.id as string, x]));
  const t = new Map(theirs.map((x) => [x.id as string, x]));
  const out = new Map<string, Obj>();
  for (const id of new Set([...m.keys(), ...t.keys()])) {
    const was = b.get(id);
    const x = m.get(id);
    const y = t.get(id);
    if (x && y) out.set(id, merge3(was, x, y, ctx, String(x.title || x.name || name)) as Obj);
    // Gone from one side: it stays only if the other side added or edited it.
    else if (!was || !same(was, x ?? y)) out.set(id, (x ?? y)!);
  }
  // The order is this tab's unless only the other one moved things.
  const order = (list: Obj[], ref: Obj[]) => {
    const had = new Set(ref.map((x) => x.id));
    const kept = new Set(list.map((x) => x.id));
    return [list.filter((x) => had.has(x.id)).map((x) => x.id), ref.filter((x) => kept.has(x.id)).map((x) => x.id)];
  };
  const [now, then] = order(mine, base);
  const [lead, follow] = same(now, then) ? [theirs, mine] : [mine, theirs];
  const ids = lead.map((x) => x.id as string).filter((id) => out.has(id));
  follow.forEach((x, i) => {
    const id = x.id as string;
    if (!out.has(id) || ids.includes(id)) return;
    let at = 0;
    for (let k = i - 1; k >= 0; k--) {
      const j = ids.indexOf(follow[k].id as string);
      if (j !== -1) {
        at = j + 1;
        break;
      }
    }
    ids.splice(at, 0, id);
  });
  return ids.map((id) => out.get(id)!);
}

/** `name` is what a clash below is called; `key` is the field it sits in. */
function merge3(base: unknown, mine: unknown, theirs: unknown, ctx: Ctx, name: string, key = ""): unknown {
  if (same(mine, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (same(base, theirs)) return mine;
  // Chapter joins have no ids of their own: the two ends are what they are.
  if (key === "links" && Array.isArray(mine) && Array.isArray(theirs)) {
    const keyed = (v: unknown) =>
      (Array.isArray(v) ? (v as Obj[]) : []).map((l) => ({ ...l, id: `${l.fromId}>${l.toId}` }));
    return mergeList(keyed(base), keyed(mine), keyed(theirs), ctx, name).map(({ id: _id, ...l }) => l);
  }
  if (byIds(mine) && byIds(theirs)) return mergeList(byIds(base) ? base : [], mine, theirs, ctx, name);
  if (unique(mine) && unique(theirs) && (key === "chars" || key === "worldRefs")) {
    const was = unique(base) ? base : [];
    const gone = new Set(was.filter((x) => !mine.includes(x) || !theirs.includes(x)));
    return [...new Set([...mine, ...theirs])].filter((x) => !gone.has(x));
  }
  if (isObj(mine) && isObj(theirs)) return mergeObj(isObj(base) ? base : {}, mine, theirs, ctx, name);
  // Writing, a list or a group of settings: one side would be dropped, so say so.
  const holds = (v: unknown) => typeof v === "string" || (typeof v === "object" && v !== null);
  if (!QUIET.has(key) && (holds(mine) || holds(theirs))) ctx.clashes.push(name);
  return mine;
}

function mergeObj(base: Obj, mine: Obj, theirs: Obj, ctx: Ctx, name: string): Obj {
  const out: Obj = {};
  const beats = Array.isArray(mine.scenes) && Array.isArray(theirs.scenes);
  if (beats) {
    const pick = (o: Obj) => BEATS.map((k) => o[k]);
    const words = (o: Obj) => [o.scenes, o.sceneLinks];
    const take = same(pick(base), pick(mine)) ? theirs : mine;
    if (!same(words(base), words(mine)) && !same(words(base), words(theirs)) && !same(words(mine), words(theirs)))
      ctx.clashes.push(name);
    const from = !same(words(base), words(mine)) ? mine : !same(words(base), words(theirs)) ? theirs : take;
    for (const k of BEATS) if (from[k] !== undefined) out[k] = from[k];
  }
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    if (RECORDS.has(k) || (beats && BEATS.includes(k))) continue;
    const v = merge3(base[k], mine[k], theirs[k], ctx, name, k);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

// ---- A project's boards, whichever book and version is on top -------------

const TOP = ["activeBookId", "activeDraftId", "chapters", "links", "storyNotes", "drafts", "mainDraftId", "draftData", "bookData"];

interface Board {
  drafts: unknown;
  mainDraftId: unknown;
  activeDraftId: string;
  versions: Record<string, unknown>;
}

function boardOf(b: Obj): Board {
  const { drafts, mainDraftId, activeDraftId, draftData, chapters, links, storyNotes, ...more } = b;
  return {
    ...more,
    drafts,
    mainDraftId,
    activeDraftId: activeDraftId as string,
    versions: { ...((draftData as Obj) ?? {}), [activeDraftId as string]: { chapters, links, storyNotes } },
  };
}

/** Every book and version by id, so two copies line up whatever each was looking at. */
function laidOut(doc: StoryDoc): Obj & { boards: Record<string, Board> } {
  const d = doc as unknown as Obj;
  const shell = Object.fromEntries(Object.entries(d).filter(([k]) => !TOP.includes(k)));
  const boards: Record<string, Board> = {};
  for (const [id, b] of Object.entries(doc.bookData ?? {})) boards[id] = boardOf(b as unknown as Obj);
  boards[doc.activeBookId] = boardOf(pickTop(d));
  return { ...shell, boards };
}

const pickTop = (d: Obj): Obj => ({
  drafts: d.drafts,
  mainDraftId: d.mainDraftId,
  activeDraftId: d.activeDraftId,
  draftData: d.draftData,
  chapters: d.chapters,
  links: d.links,
  storyNotes: d.storyNotes,
});

/** Back into a `StoryDoc`, showing the book and versions `view` was showing. */
function raised(laid: Obj & { boards: Record<string, Board> }, view: StoryDoc): StoryDoc {
  const { boards, ...shell } = laid;
  const down = (id: string): Obj => {
    const { versions, activeDraftId, ...rest } = boards[id];
    const wanted = id === view.activeBookId ? view.activeDraftId : view.bookData?.[id]?.activeDraftId;
    const draft = [wanted, activeDraftId, ...Object.keys(versions)].find((v) => v && versions[v]) as string;
    const { [draft]: top, ...draftData } = versions;
    return { ...rest, ...(top as Obj), activeDraftId: draft, draftData };
  };
  const activeBookId = boards[view.activeBookId] ? view.activeBookId : Object.keys(boards)[0];
  const bookData: Record<string, unknown> = {};
  for (const id of Object.keys(boards)) if (id !== activeBookId) bookData[id] = down(id);
  return { ...shell, ...down(activeBookId), activeBookId, bookData } as unknown as StoryDoc;
}

/** Two chapters can't share a number: renumber a board that took one from each side. */
function numbered(doc: StoryDoc): StoryDoc {
  const fix = <T extends { chapters: StoryDoc["chapters"] }>(b: T): T => {
    const nums = b.chapters.map((c) => c.num);
    return new Set(nums).size === nums.length ? b : { ...b, chapters: renumber(b.chapters) };
  };
  const each = <T extends { chapters: StoryDoc["chapters"] }>(all: Record<string, T> | undefined) =>
    Object.fromEntries(Object.entries(all ?? {}).map(([id, b]) => [id, fix(b)]));
  const top = fix(doc);
  return {
    ...top,
    draftData: each(top.draftData),
    bookData: Object.fromEntries(
      Object.entries(each(top.bookData)).map(([id, b]) => [id, { ...b, draftData: each(b.draftData) }])
    ),
  };
}

/**
 * A version or book is listed exactly when its board is there. The lists and the
 * boards merge on their own, so one deleted in one tab and changed in the other
 * could lose its entry and keep its writing (out of reach), or the reverse.
 * Editing beats deleting: an entry that was renamed or otherwise changed, or a
 * version marked main, brings its board back.
 */
function listed(
  merged: Obj & { boards: Record<string, Board> },
  sides: (Obj & { boards?: Record<string, Board> })[],
  base: (Obj & { boards?: Record<string, Board> }) | undefined
): void {
  const entries = (list: unknown) => (list as Obj[] | undefined) ?? [];
  /** What someone did to an entry, leaving out what a tab rearranges or derives. */
  const said = (e: Obj) => Object.fromEntries(Object.entries(e).filter(([k]) => !QUIET.has(k)));
  const edited = (list: unknown, was: unknown) =>
    entries(list).flatMap((e) => {
      const old = entries(was).find((x) => x.id === e.id);
      return old && !same(said(old), said(e)) ? [e.id as string] : [];
    });
  const bring = <T>(into: Record<string, T>, ids: string[], from: (Record<string, T> | undefined)[]) => {
    for (const id of ids) {
      const found = from.find((f) => f?.[id])?.[id];
      if (!into[id] && found) into[id] = found;
    }
  };
  // Only a board some side had can have been deleted: an entry that never had one
  // (a hand-made or older file) is left as the lists merged it.
  const fit = (list: unknown, have: string[], had: (id: string) => unknown, from: unknown[]): Obj[] => {
    const out = entries(list).filter((x) => have.includes(x.id as string) || !had(x.id as string));
    for (const id of have) {
      if (out.some((x) => x.id === id)) continue;
      const entry = from.flatMap(entries).find((x) => x.id === id);
      if (entry) out.push(entry);
    }
    return out;
  };
  bring(merged.boards, edited(merged.books, base?.books), sides.map((s) => s.boards));
  merged.books = fit(
    merged.books,
    Object.keys(merged.boards),
    (id) => sides.some((s) => s.boards?.[id]),
    sides.map((s) => s.books)
  );
  for (const [id, board] of Object.entries(merged.boards)) {
    const boards = sides.map((s) => s.boards?.[id]);
    const wanted = [...edited(board.drafts, base?.boards?.[id]?.drafts), board.mainDraftId as string];
    bring(board.versions, wanted, boards.map((b) => b?.versions));
    board.drafts = fit(
      board.drafts,
      Object.keys(board.versions),
      (v) => boards.some((b) => b?.versions[v]),
      boards.map((b) => b?.drafts)
    );
  }
}

export interface DocMerge {
  doc: StoryDoc;
  /** What both tabs wrote differently (a chapter or record name). Empty: nothing was lost. */
  clashes: string[];
}

/** `doc` is shown as `mine` showed it. `base` is absent when this tab never saw the project saved. */
export function mergeTabs(base: StoryDoc | undefined, mine: StoryDoc, theirs: StoryDoc): DocMerge {
  const ctx: Ctx = { clashes: [] };
  const a = laidOut(mine);
  const b = laidOut(theirs);
  const was = base ? laidOut(base) : undefined;
  const merged = mergeObj(was ?? {}, a, b, ctx, mine.projectTitle) as Obj & {
    boards: Record<string, Board>;
  };
  listed(merged, was ? [a, b, was] : [a, b], was);
  const doc = keepRecords(keepRecords(numbered(raised(merged, mine)), theirs), mine);
  return { doc, clashes: [...new Set(ctx.clashes)] };
}

export interface Library {
  docs: Map<string, StoryDoc>;
  /** The open project, which stays open. */
  activeId: string;
  /** Whether it differs from what the store held. */
  changed: boolean;
  /** Projects that now say something the saved copy doesn't. */
  dirty: Set<string>;
  /** Titles of the copies made of the other tab's writing. */
  copies: string[];
  /** Those copies, each with the saved version of the project it holds. */
  made: { of: StoryDoc; copy: StoryDoc }[];
  clashes: string[];
}

/** The part of a document two tabs can differ in without either having changed anything. */
const content = (d: StoryDoc) => {
  const { modifiedAt: _m, pace, proofread, ...rest } = laidOut(d) as Obj;
  const bare = JSON.parse(
    JSON.stringify({ ...rest, activeBookId: 0 }, (k, v) => (k === "activeDraftId" || k === "words" ? undefined : v))
  ) as unknown;
  return { bare, pace, proofread };
};
const alike = (a: StoryDoc, b: StoryDoc) => same(content(a), content(b));

/**
 * Every project: `base` as this tab last saw them saved, `mine` as the store
 * holds them, `theirs` as they are saved now.
 */
export function mergeLibrary(
  base: Map<string, StoryDoc>,
  mine: Map<string, StoryDoc>,
  theirs: Map<string, StoryDoc>,
  activeId: string
): Library {
  const out: Library = { docs: new Map(), activeId, changed: false, dirty: new Set(), copies: [], made: [], clashes: [] };
  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const was = base.get(id);
    const m = mine.get(id);
    const t = theirs.get(id);
    if (m && t) {
      if (alike(m, t)) {
        out.docs.set(id, m);
        continue;
      }
      const { doc, clashes } = mergeTabs(was, m, t);
      const next = alike(doc, m) ? m : doc;
      out.docs.set(id, next);
      if (next !== m) out.changed = true;
      if (!alike(next, t)) out.dirty.add(id);
      if (clashes.length) {
        const copy = makeSavedCopy(t, "tabs");
        out.docs.set(copy.id, copy);
        out.dirty.add(copy.id);
        out.changed = true;
        out.copies.push(copy.projectTitle);
        out.made.push({ of: t, copy });
        out.clashes.push(...clashes);
      }
    } else if (m) {
      // Deleted in another tab: gone, unless it is open here or was changed here.
      if (was && id !== activeId && alike(was, m)) out.changed = true;
      else {
        out.docs.set(id, m);
        out.dirty.add(id);
      }
    } else if (t) {
      // Added in another tab, or deleted here (which stands unless they changed it).
      if (was && alike(was, t)) out.dirty.add(id);
      else {
        out.docs.set(id, t);
        out.changed = true;
      }
    }
  }
  return out;
}
