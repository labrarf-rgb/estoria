import type { ProofAnchor, ProofFlag, ProofLog, ProofMark, StoryDoc, Chapter } from "@/types";
import { keepPaceHistory, withoutPace } from "@/lib/paceLog";
import { scanBlocks } from "@/lib/manuscript";

/**
 * Proofread marks: where the writer stopped, and passages to come back to, kept
 * in the project file (`StoryDoc.proofread`, shape and merge rule on
 * `ProofLog`). Everything here is pure; the store does the writing.
 *
 * **Every stamp is at least one past what it replaces**, so a removal on a
 * device whose clock runs behind still beats the mark it removes.
 *
 * Nothing is ever deleted: a mark whose chapter, version or book is gone stays
 * in the record and is simply not shown (`proofMarks`).
 */

// ---- reading -------------------------------------------------------------------

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const key = (k: string) => !!k && k !== "__proto__";

function readMark(v: unknown): ProofMark | null {
  if (!obj(v) || !num(v.at) || !obj(v.anchor)) return null;
  const a = v.anchor;
  if (typeof a.ch !== "string" || !a.ch || !num(a.pos) || typeof a.text !== "string" || !num(a.at)) return null;
  return {
    at: v.at,
    anchor: { ch: a.ch, pos: Math.max(0, Math.floor(a.pos)), text: a.text, at: a.at },
    ...(v.gone === true ? { gone: true as const } : {}),
  };
}

function readFlag(v: unknown): ProofFlag | null {
  const m = readMark(v);
  const f = v as Partial<ProofFlag>;
  if (!m || typeof f.book !== "string" || !f.book || typeof f.draft !== "string" || !f.draft) return null;
  return flagOf(m, f.book, f.draft);
}

const flagOf = (m: ProofMark, book: string, draft: string): ProofFlag => ({
  at: m.at,
  anchor: m.anchor,
  ...(m.gone ? { gone: true as const } : {}),
  book,
  draft,
});

/** A record with its empty parts left out, or undefined when there is nothing at all. */
function logOf(view: ProofLog["view"], places: ProofLog["places"], flags: ProofLog["flags"]): ProofLog | undefined {
  const p = places && Object.keys(places).length ? places : undefined;
  const f = flags && Object.keys(flags).length ? flags : undefined;
  if (!view && !p && !f) return undefined;
  return { ...(view ? { view } : {}), ...(p ? { places: p } : {}), ...(f ? { flags: f } : {}) };
}

/**
 * Read `proofread` from a file, keeping every well-formed cell and dropping the
 * rest. **Never throws**: a damaged record costs marks, never the project.
 */
export function readProofread(raw: unknown): ProofLog | undefined {
  try {
    if (!obj(raw)) return undefined;
    const v = raw.view;
    const view = obj(v) && typeof v.on === "boolean" && num(v.at) ? { on: v.on, at: v.at } : undefined;
    const places: NonNullable<ProofLog["places"]> = {};
    if (obj(raw.places)) {
      for (const [book, byDraft] of Object.entries(raw.places)) {
        if (!key(book) || !obj(byDraft)) continue;
        for (const [draft, cell] of Object.entries(byDraft)) {
          const m = key(draft) ? readMark(cell) : null;
          if (m) (places[book] ??= {})[draft] = m;
        }
      }
    }
    const flags: NonNullable<ProofLog["flags"]> = {};
    if (obj(raw.flags)) {
      for (const [id, cell] of Object.entries(raw.flags)) {
        const f = key(id) ? readFlag(cell) : null;
        if (f) flags[id] = f;
      }
    }
    return logOf(view, places, flags);
  } catch {
    return undefined;
  }
}

// ---- merging -------------------------------------------------------------------

/** Key-sorted JSON: a mark compares the same however its keys happen to be ordered. */
function canon(v: unknown): string {
  return JSON.stringify(v ?? null, (_k, x) =>
    obj(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x
  );
}

/**
 * The winner of two copies of one cell. A total order, so both sides reach the
 * same result whichever way round they merge: newer `at`, then removed, then
 * the newer anchor, then the text of the cell.
 */
function winner<T extends ProofMark>(a: T, b: T): T {
  if (a.at !== b.at) return a.at > b.at ? a : b;
  if (!a.gone !== !b.gone) return a.gone ? a : b;
  if (a.anchor.at !== b.anchor.at) return a.anchor.at > b.anchor.at ? a : b;
  return canon(b) > canon(a) ? b : a;
}

function unionCells<T extends ProofMark>(a: Record<string, T> = {}, b: Record<string, T> = {}): Record<string, T> {
  const out = { ...a };
  for (const [id, cell] of Object.entries(b)) out[id] = out[id] ? winner(out[id], cell) : cell;
  return out;
}

/** Cell-by-cell union. A cell missing from one side is never a deletion. */
export function unionProofread(a: ProofLog | undefined, b: ProofLog | undefined): ProofLog | undefined {
  if (!a) return b;
  if (!b) return a;
  const x = a.view;
  const y = b.view;
  // On a tie "on" wins, from either side.
  const view = x && y ? (y.at > x.at || (y.at === x.at && y.on) ? y : x) : (x ?? y);
  const places = { ...(a.places ?? {}) };
  for (const [book, cells] of Object.entries(b.places ?? {})) places[book] = unionCells(places[book], cells);
  return logOf(view, places, unionCells(a.flags, b.flags));
}

export const sameProofread = (a: ProofLog | undefined, b: ProofLog | undefined): boolean => canon(a) === canon(b);

/** `incoming` with `local`'s marks merged in, when they are the same project. */
export function keepProofread(incoming: StoryDoc, local: StoryDoc): StoryDoc {
  if (incoming.id !== local.id || !local.proofread) return incoming;
  const proofread = unionProofread(incoming.proofread, local.proofread);
  return sameProofread(proofread, incoming.proofread) ? incoming : { ...incoming, proofread };
}

export function withoutProofread(doc: StoryDoc): StoryDoc {
  if (!doc.proofread) return doc;
  const { proofread: _p, ...rest } = doc;
  return rest;
}

/**
 * Both records that merge on their own, Pace and proofread. Every path where a
 * document arrives over the one being worked on keeps both.
 */
export const keepRecords = (incoming: StoryDoc, local: StoryDoc): StoryDoc =>
  keepProofread(keepPaceHistory(incoming, local), local);

/** The document without either, for asking whether two copies differ in anything else. */
export const withoutRecords = (doc: StoryDoc): StoryDoc => withoutProofread(withoutPace(doc));

// ---- anchors -------------------------------------------------------------------

const OPENING = 80;
/** How alike two openings must be to be one paragraph, at its old position. */
const CLOSE = 0.5;
/** How alike they must be to be followed somewhere else. */
const SURE = 0.75;

/** Each block's whole source, spacing collapsed. */
function blockTexts(text: string): string[] {
  return scanBlocks(text).map((s) => text.slice(s.start, s.end).replace(/\s+/g, " ").trim());
}

/** Each block's opening, in order: what anchors are made from and matched against. */
export const openings = (text: string): string[] => blockTexts(text).map((t) => t.slice(0, OPENING));

export type ProofSpot = Omit<ProofAnchor, "at">;

/** The spot at block `pos` of a chapter's prose, or null when there is no such block. */
export function spotAt(ch: string, text: string, pos: number): ProofSpot | null {
  const t = openings(text)[pos];
  return t === undefined ? null : { ch, pos, text: t };
}

function pairs(s: string): Map<string, number> {
  const out = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const p = s.slice(i, i + 2);
    out.set(p, (out.get(p) ?? 0) + 1);
  }
  return out;
}

/** Dice coefficient on letter pairs, 0 to 1. */
function alike(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const left = pairs(a);
  let shared = 0;
  for (const [p, n] of pairs(b)) shared += Math.min(n, left.get(p) ?? 0);
  return (2 * shared) / (a.length - 1 + b.length - 1);
}

/**
 * Find a mark with no earlier text to compare with: the exact opening nearest
 * its old position, else the block still there if it reads alike, else a near
 * match elsewhere, else the position. Never a mere look-alike.
 */
function findIn(list: string[], anchor: ProofSpot): number {
  if (!list.length) return -1;
  const pos = Math.min(anchor.pos, list.length - 1);
  let best = -1;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === anchor.text && (best < 0 || Math.abs(i - anchor.pos) < Math.abs(best - anchor.pos))) best = i;
  }
  if (best >= 0) return best;
  if (alike(list[pos], anchor.text) >= CLOSE) return pos;
  let score = SURE;
  for (let i = 0; i < list.length; i++) {
    const s = alike(list[i], anchor.text);
    if (s > score || (s === score && (best < 0 || Math.abs(i - anchor.pos) < Math.abs(best - anchor.pos)))) {
      best = i;
      score = s;
    }
  }
  return best >= 0 ? best : pos;
}

/**
 * The block a mark is on now, going by the new prose alone. -1 when the chapter
 * has no prose.
 */
export const findSpot = (text: string, anchor: ProofSpot): number => findIn(openings(text), anchor);

/** Which block of `b` each unchanged block of `a` became (longest common subsequence). */
function unchanged(a: string[], b: string[]): Map<number, number> {
  const out = new Map<number, number>();
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    out.set(start, start);
    start++;
  }
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) out.set(--endA, --endB);
  const n = endA - start;
  const m = endB - start;
  // A change this wide is not typing; leave the middle to the gap rules.
  if (!n || !m || n * m > 4_000_000) return out;
  const len = new Uint16Array((n + 1) * (m + 1));
  const w = m + 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      len[i * w + j] =
        a[start + i] === b[start + j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    }
  }
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[start + i] === b[start + j]) out.set(start + i++, start + j++);
    else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
    else j++;
  }
  return out;
}

/**
 * Where block `i` of the old prose is in the new: with its unchanged neighbours
 * as fixed points, so an edited paragraph is looked for only between them.
 */
function follower(a: string[], b: string[]): (i: number) => number {
  const same = unchanged(a, b);
  const taken = new Set(same.values());
  return (i) => {
    const hit = same.get(i);
    if (hit !== undefined) return hit;
    let lo = i - 1;
    while (lo >= 0 && !same.has(lo)) lo--;
    let hi = i + 1;
    while (hi < a.length && !same.has(hi)) hi++;
    const from = lo < 0 ? 0 : same.get(lo)! + 1;
    const to = hi < a.length ? same.get(hi)! : b.length;
    const offset = i - lo - 1;
    // Moved whole, and only one place it can have gone.
    const moved: number[] = [];
    for (let j = 0; j < b.length; j++) if (!taken.has(j) && b[j] === a[i]) moved.push(j);
    if (moved.length === 1) return moved[0];
    if (to <= from) return Math.max(0, Math.min(from, b.length - 1));
    const there = from + Math.min(offset, to - from - 1);
    // Edited in place: as many paragraphs between the fixed points as before.
    if (to - from === hi - lo - 1) return there;
    let best = there;
    let score = 0;
    for (let j = from; j < to; j++) {
      // Split (the old one starts with this) or joined (this one holds the old).
      const s = a[i].startsWith(b[j]) || b[j].includes(a[i]) ? 2 : alike(a[i], b[j]);
      if (s < CLOSE) continue;
      if (s > score || (s === score && Math.abs(j - from - offset) < Math.abs(best - from - offset))) {
        best = j;
        score = s;
      }
    }
    return best;
  };
}

// ---- writing -------------------------------------------------------------------

/** At least one past what it replaces. */
const stamp = (prev: number | undefined, now: number) => Math.max(now, (prev ?? 0) + 1);

const markAt = (spot: ProofSpot, at: number): ProofMark => ({
  at,
  anchor: { ch: spot.ch, pos: spot.pos, text: spot.text, at },
});

export const proofreadOn = (log: ProofLog | undefined): boolean => !!log?.view?.on;

export function setProofreadOn(log: ProofLog | undefined, on: boolean, now: number): ProofLog | undefined {
  if (proofreadOn(log) === on) return log;
  return { ...log, view: { on, at: stamp(log?.view?.at, now) } };
}

function withPlace(log: ProofLog | undefined, book: string, draft: string, cell: ProofMark): ProofLog {
  return { ...log, places: { ...log?.places, [book]: { ...log?.places?.[book], [draft]: cell } } };
}

const withFlag = (log: ProofLog | undefined, id: string, cell: ProofFlag): ProofLog => ({
  ...log,
  flags: { ...log?.flags, [id]: cell },
});

export function setPlace(
  log: ProofLog | undefined,
  book: string,
  draft: string,
  spot: ProofSpot,
  now: number
): ProofLog {
  return withPlace(log, book, draft, markAt(spot, stamp(log?.places?.[book]?.[draft]?.at, now)));
}

export function removePlace(
  log: ProofLog | undefined,
  book: string,
  draft: string,
  now: number
): ProofLog | undefined {
  const cell = log?.places?.[book]?.[draft];
  if (!cell || cell.gone) return log;
  return withPlace(log, book, draft, { at: stamp(cell.at, now), anchor: cell.anchor, gone: true });
}

export function addFlag(
  log: ProofLog | undefined,
  id: string,
  book: string,
  draft: string,
  spot: ProofSpot,
  now: number
): ProofLog {
  return withFlag(log, id, flagOf(markAt(spot, stamp(log?.flags?.[id]?.at, now)), book, draft));
}

export function removeFlag(log: ProofLog | undefined, id: string, now: number): ProofLog | undefined {
  const cell = log?.flags?.[id];
  if (!cell || cell.gone) return log;
  return withFlag(log, id, { ...cell, at: stamp(cell.at, now), gone: true });
}

/** The cell with its anchor moved to `spot`, or the same cell when it is already there. */
function moved<T extends ProofMark>(cell: T, spot: ProofSpot, now: number): T {
  const a = cell.anchor;
  if (a.ch === spot.ch && a.pos === spot.pos && a.text === spot.text) return cell;
  return { ...cell, anchor: { ch: spot.ch, pos: spot.pos, text: spot.text, at: stamp(a.at, now) } };
}

/** Run every live mark of one book and version through `fn`. The same record when nothing moved. */
function mapMarks(
  log: ProofLog | undefined,
  book: string,
  draft: string,
  fn: <T extends ProofMark>(cell: T) => T
): ProofLog | undefined {
  let out = log;
  const place = log?.places?.[book]?.[draft];
  if (place && !place.gone) {
    const next = fn(place);
    if (next !== place) out = withPlace(out, book, draft, next);
  }
  for (const [id, f] of Object.entries(log?.flags ?? {})) {
    if (f.gone || f.book !== book || f.draft !== draft) continue;
    const next = fn(f);
    if (next !== f) out = withFlag(out, id, next);
  }
  return out;
}

/**
 * Typing has settled in a chapter: re-anchor its marks to the prose as it now
 * reads. `before` is the prose as it stood when the typing began, which is what
 * lets a mark follow the paragraphs around an edit. Moves anchors only, never a
 * mark's own `at`. A chapter emptied of prose leaves its marks as they were.
 */
export function refreshAnchors(
  log: ProofLog | undefined,
  book: string,
  draft: string,
  ch: string,
  text: string,
  now: number,
  before?: string
): ProofLog | undefined {
  let list: string[] | null = null;
  let was: string[] = [];
  let follow: ((i: number) => number) | null = null;
  return mapMarks(log, book, draft, (cell) => {
    if (cell.anchor.ch !== ch) return cell;
    if (!list) {
      const full = blockTexts(text);
      list = full.map((t) => t.slice(0, OPENING));
      if (before !== undefined && before !== text) {
        const old = blockTexts(before);
        was = old.map((t) => t.slice(0, OPENING));
        if (old.length) follow = follower(old, full);
      }
    }
    if (!list.length) return cell;
    const pos = follow ? follow(findIn(was, cell.anchor)) : findIn(list, cell.anchor);
    return moved(cell, { ch, pos, text: list[pos] }, now);
  });
}

// ---- typing bursts -------------------------------------------------------------

/** Each chapter's prose as it stood when its current burst of typing began. */
const bursts = new Map<string, string>();
const burstKey = (doc: StoryDoc, ch: string) => `${doc.id}|${doc.activeBookId}|${doc.activeDraftId}|${ch}`;

/** A keystroke is about to change `ch`: keep the prose from before the burst. */
export function noteProofBurst(doc: StoryDoc, ch: string, before: string): void {
  if (!doc.proofread) return;
  const k = burstKey(doc, ch);
  if (!bursts.has(k)) bursts.set(k, before);
}

/** The prose before the open burst, if there is one. */
export const proofBurst = (doc: StoryDoc, ch: string): string | undefined => bursts.get(burstKey(doc, ch));

export const endProofBurst = (doc: StoryDoc, ch: string): void => void bursts.delete(burstKey(doc, ch));

/** Prose changed by something other than typing: no open burst can be trusted. */
export const dropProofBursts = (): void => bursts.clear();

// ---- carrying marks through a change of shape ------------------------------------

/**
 * Chapters joined into one (Turn into single piece): each mark moves to the
 * joined chapter, `shift` blocks further down.
 */
export function joinMarks(
  log: ProofLog | undefined,
  book: string,
  draft: string,
  into: string,
  shift: Map<string, number>,
  now: number
): ProofLog | undefined {
  return mapMarks(log, book, draft, (cell) => {
    const by = shift.get(cell.anchor.ch);
    return by === undefined ? cell : moved(cell, { ch: into, pos: cell.anchor.pos + by, text: cell.anchor.text }, now);
  });
}

export interface ProofScope {
  book: string;
  draft: string;
}

/**
 * Copy the live marks of one book and version into another, in `into` (which
 * may be the same record or another project's). `chapter` maps a chapter id to
 * its id over there, or null to leave that mark behind. A place already showing
 * there is kept (`keep` says whether it still shows). Flags get new ids built
 * from the old one, since the original stays where it was.
 */
export function copyMarks(
  from: ProofLog | undefined,
  src: ProofScope,
  into: ProofLog | undefined,
  dst: ProofScope,
  now: number,
  chapter: (ch: string) => string | null = (ch) => ch,
  keep: (place: ProofMark) => boolean = () => true
): ProofLog | undefined {
  let out = into;
  const there = (m: ProofMark): ProofSpot | null => {
    const ch = m.gone ? null : chapter(m.anchor.ch);
    return ch === null ? null : { ch, pos: m.anchor.pos, text: m.anchor.text };
  };
  const place = from?.places?.[src.book]?.[src.draft];
  const spot = place ? there(place) : null;
  const held = into?.places?.[dst.book]?.[dst.draft];
  if (spot && !(held && !held.gone && keep(held))) out = setPlace(out, dst.book, dst.draft, spot, now);
  for (const [id, f] of Object.entries(from?.flags ?? {})) {
    if (f.book !== src.book || f.draft !== src.draft) continue;
    const s = there(f);
    if (s) out = addFlag(out, `${id}.${dst.book}.${dst.draft}.${s.ch}`, dst.book, dst.draft, s, now);
  }
  return out;
}

// ---- what shows ------------------------------------------------------------------

export interface ProofMarks {
  place: ProofMark | null;
  /** In reading order. */
  flags: (ProofFlag & { id: string })[];
}

/**
 * The marks to show for a book: those of its active version whose chapter is
 * still there. Marks for a gone book, version or chapter are not counted.
 */
export function proofMarks(doc: StoryDoc, bookId: string = doc.activeBookId): ProofMarks {
  const active = bookId === doc.activeBookId;
  const data = active ? doc : doc.bookData[bookId];
  if (!data || !doc.books.some((b) => b.id === bookId)) return { place: null, flags: [] };
  const draft = data.activeDraftId;
  const order = new Map<string, number>(data.chapters.map((c: Chapter) => [c.id, c.num]));
  const shows = (m: ProofMark) => !m.gone && order.has(m.anchor.ch);
  const place = doc.proofread?.places?.[bookId]?.[draft];
  return {
    place: place && shows(place) ? place : null,
    flags: Object.entries(doc.proofread?.flags ?? {})
      .filter(([, f]) => f.book === bookId && f.draft === draft && shows(f))
      .map(([id, f]) => ({ ...f, id }))
      .sort(
        (a, b) =>
          order.get(a.anchor.ch)! - order.get(b.anchor.ch)! || a.anchor.pos - b.anchor.pos || (a.id < b.id ? -1 : 1)
      ),
  };
}
