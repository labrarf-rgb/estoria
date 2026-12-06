import type { Chapter, PageNumbering, PageSetup, StoryDoc } from "@/types";
import { markupPrefix, scanBlocks, type BlockSpan } from "@/lib/manuscript";
import { inOrder, isAnthology, pieceLineBreaks } from "@/lib/anthology";
import { inlineTokens } from "@/lib/inline";

/**
 * Pages: the estimate behind every page number in the app, and the page
 * geometry the .docx export lays itself out in (`manuscriptExport.ts`).
 *
 * **One estimator.** The toolbar's page total, the chapter's count, the status
 * bar's "Page 2 of 4", the markers in Edit and View and Page setup's readout
 * all come from `layoutChapter` below, so no two of them can disagree.
 *
 * **No calibration constant** (Ray, round 1). Words a page follow straight from
 * the format: its trim, margins, body size and leading, and the real advance
 * widths of Times (Adobe Times-Roman AFM, metric-compatible with Times New
 * Roman). The font is always Times, the .docx export's font, even for book
 * formats, which is why those run 10 to 20% light against printed books set in
 * wider faces (docs/pagecount/mockup/NOTES.md, "Sanity check").
 *
 * The layout follows what the exporter writes, so the estimate counts the lines
 * the .docx sets: a chapter opens on a new page with its heading and an empty
 * paragraph (plus a quarter-page sink on book formats); paragraphs indent except
 * the first of a chapter or after a heading or rule; quotes and list items are
 * indented paragraphs; a rule is one line; kept line breaks (a poem) set each
 * source line on its own, unindented. Greedy wrapping by measured width, no
 * hyphenation, no widow control.
 */

// ---- formats -------------------------------------------------------------------

export type PresetGroup = "ms" | "book";

export interface PagePreset {
  id: string;
  group: PresetGroup;
  label: string;
  /** The page size as the summary line names it ("US Letter", "6 × 9 in"). */
  paper: string;
  /** Margins as the summary line names them (manuscripts only). */
  marginLabel?: string;
  /** Trim, inches. */
  w: number;
  h: number;
  /** Margins, inches: inside, outside, top, bottom. */
  m: { i: number; o: number; t: number; b: number };
  /** Body size, pt. */
  size: number;
  /** Line pitch as a multiple of the body size. */
  lead: number;
  /** First-line indent, pt. */
  indent: number;
  /** Share of the text block left blank above a chapter opening. */
  sink: number;
}

const MM = 1 / 25.4;

/**
 * Manuscripts: 12pt Times New Roman, double-spaced. Word's double for Times is
 * 2 × its single line, and Times New Roman's single line is 1.15 em (ascent
 * 1825 + descent 443 + gap 87 = 2355 / 2048), hence 2.3. Half-inch indent, no sink.
 */
const ms = (id: string, label: string, a4: boolean): PagePreset => {
  const m = a4 ? 25 * MM : 1;
  return {
    id,
    group: "ms",
    label,
    paper: a4 ? "A4" : "US Letter",
    marginLabel: a4 ? "2.5 cm" : "1 in",
    w: a4 ? 210 * MM : 8.5,
    h: a4 ? 297 * MM : 11,
    m: { i: m, o: m, t: m, b: m },
    size: 12,
    lead: 2.3,
    indent: 36,
    sink: 0,
  };
};

/** Book trims: indent 1.5 em, chapter openings sunk a quarter of the text block. */
const book = (
  id: string,
  label: string,
  paper: string,
  w: number,
  h: number,
  m: [number, number, number, number],
  size: number,
  lead: number,
  unit = 1
): PagePreset => ({
  id,
  group: "book",
  label,
  paper,
  w: w * unit,
  h: h * unit,
  m: { i: m[0] * unit, o: m[1] * unit, t: m[2] * unit, b: m[3] * unit },
  size,
  lead,
  indent: size * 1.5,
  sink: 0.25,
});

/**
 * Every format, in the picker's order. Names and values, with their sources:
 * docs/pagecount/mockup/NOTES.md, "Preset list as built" and "Naming". One
 * manuscript entry per region even where the values match (Ray).
 */
export const PRESETS: PagePreset[] = [
  ms("ms-ca", "Standard Manuscript Format (CA)", false),
  ms("ms-us", "Standard Manuscript Format (US)", false),
  ms("ms-uk", "Standard Manuscript Format (UK)", true),
  ms("ms-ie", "Standard Manuscript Format (IE)", true),
  ms("ms-eu", "Standard Manuscript Format (EU)", true),
  ms("ms-au", "Standard Manuscript Format (AU/NZ)", true),
  book("mmpb", "Mass Market Paperback", "4.25 × 6.87 in", 4.25, 6.87, [0.5, 0.375, 0.5, 0.5], 10, 1.2),
  book("digest", "Digest", "5.5 × 8.5 in", 5.5, 8.5, [0.75, 0.6, 0.7, 0.7], 11, 1.3),
  book("trade", "Trade Paperback", "6 × 9 in", 6, 9, [0.875, 0.75, 0.8, 0.8], 11, 1.3),
  book("hardcover", "Hardcover (Octavo)", "6 × 9 in", 6, 9, [1, 0.8, 0.85, 0.9], 11.5, 1.35),
  book("textbook", "Textbook / Manual", "7 × 10 in", 7, 10, [0.875, 0.75, 0.85, 0.85], 11, 1.35),
  book("coffee", "Coffee Table Book", "12 × 12 in", 12, 12, [1.5, 1.25, 1.25, 1.25], 12, 1.5),
  book("a-format", "A-format (UK)", "110 × 178 mm", 110, 178, [13, 10, 12, 13], 10, 1.2, MM),
  book("b-format", "B-format (UK)", "129 × 198 mm", 129, 198, [17, 13, 15, 16], 10.5, 1.25, MM),
  book("royal", "Royal (UK)", "156 × 234 mm", 156, 234, [22, 19, 20, 21], 11, 1.3, MM),
  book("a5", "A5 (ISO)", "148 × 210 mm", 148, 210, [20, 16, 18, 19], 11, 1.3, MM),
  book("b6", "B6 (ISO)", "125 × 176 mm", 125, 176, [15, 12, 14, 15], 10, 1.2, MM),
];

/** The picker's two groups, in order. */
export const PRESET_GROUPS: { group: PresetGroup; label: string }[] = [
  { group: "ms", label: "Manuscript submission" },
  { group: "book", label: "Print book trim sizes" },
];

/** Default format (Ray): Canadian standard manuscript, which is exactly the .docx export as it was. */
export const DEFAULT_PRESET = "ms-ca";

const BY_ID = new Map(PRESETS.map((p) => [p.id, p]));

/** A format by id. An id this version doesn't know (a newer app's format) reads as the default. */
export const presetById = (id: string | undefined): PagePreset =>
  (id && BY_ID.get(id)) || BY_ID.get(DEFAULT_PRESET)!;

// ---- the stored setup ------------------------------------------------------------

/** A project's page setup with every default filled in. */
export interface ResolvedPageSetup {
  show: boolean;
  preset: PagePreset;
  numbering: PageNumbering;
}

/**
 * Read `pageSetup` from a file. The three known fields are checked and a bad
 * value is dropped; an unknown preset id is kept as written (see `PageSetup`).
 * Fields this version doesn't know are kept as written too, so a newer app's
 * settings survive a round trip through this one. Nothing at all means no
 * field, so a file without one stays without one.
 */
export function readPageSetup(raw: unknown): PageSetup | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out: PageSetup = {};
  for (const [k, v] of Object.entries(r)) {
    if (k !== "show" && k !== "preset" && k !== "numbering" && v !== undefined) out[k] = v;
  }
  if (typeof r.show === "boolean") out.show = r.show;
  if (typeof r.preset === "string" && r.preset.trim()) out.preset = r.preset;
  if (r.numbering === "chapter" || r.numbering === "book") out.numbering = r.numbering;
  return Object.keys(out).length ? out : undefined;
}

/** The project's setup, defaults filled in: shown, Standard Manuscript Format (CA), restart each chapter. */
export function pageSetupOf(doc: Pick<StoryDoc, "pageSetup">): ResolvedPageSetup {
  const s = doc.pageSetup;
  return {
    show: s?.show !== false,
    preset: presetById(s?.preset),
    numbering: s?.numbering === "book" ? "book" : "chapter",
  };
}

// ---- metrics ---------------------------------------------------------------------

/**
 * Advance widths, 1/1000 em: Adobe Times-Roman AFM (metric-compatible with
 * Times New Roman and Liberation Serif). Anything not listed counts 500.
 */
const TIMES: Record<string, number> = (() => {
  const w: Record<string, number> = {};
  const upper = [722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611];
  const lower = [444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444];
  "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").forEach((c, i) => (w[c] = upper[i]));
  "abcdefghijklmnopqrstuvwxyz".split("").forEach((c, i) => (w[c] = lower[i]));
  "0123456789".split("").forEach((c) => (w[c] = 500));
  Object.assign(w, {
    " ": 250, "!": 333, '"': 408, "#": 500, $: 500, "%": 833, "&": 778, "'": 180, "(": 333, ")": 333,
    "*": 500, "+": 564, ",": 250, "-": 333, ".": 250, "/": 278, ":": 278, ";": 278, "<": 564, "=": 564,
    ">": 564, "?": 444, "@": 921, "[": 333, "\\": 278, "]": 333, "^": 469, _: 500, "`": 333, "{": 480,
    "|": 200, "}": 480, "~": 541, "‘": 333, "’": 333, "“": 444, "”": 444,
    "—": 1000, "–": 500, "…": 1000, "•": 350,
  });
  return w;
})();
const glyph = (ch: string): number => TIMES[ch] ?? 500;

/** What one format means for a page: text block, lines a page, and the chapter opening. */
export interface PageGeometry {
  /** Text block, pt. */
  widthPt: number;
  heightPt: number;
  /** Lines a page. */
  lpp: number;
  indentPt: number;
  size: number;
  /** Lines a chapter opening takes before its text: heading, the empty paragraph after it, and the sink. */
  headLines: number;
  /** Lines of sink alone (0 for manuscripts). */
  sinkLines: number;
}

export function geometry(p: PagePreset): PageGeometry {
  const widthPt = (p.w - p.m.i - p.m.o) * 72;
  const heightPt = (p.h - p.m.t - p.m.b) * 72;
  const lpp = Math.max(1, Math.floor(heightPt / (p.size * p.lead)));
  const sinkLines = Math.round(lpp * p.sink);
  return { widthPt, heightPt, lpp, indentPt: p.indent, size: p.size, headLines: 2 + sinkLines, sinkLines };
}

function widthPt(s: string, size: number): number {
  let u = 0;
  for (const ch of s) u += glyph(ch);
  return (u * size) / 1000;
}

/**
 * Which characters of a source line print: the export's own tokenizer
 * (`inlineTokens`, as `.docx` `runsFor` and View use it) decides, so the
 * emphasis marks it strips take no room and everything it prints does, a
 * `[link](url)` included (neither the export nor View reads links; they print
 * as typed). 1 = printed, by UTF-16 index.
 */
function printedMask(line: string): Uint8Array {
  const mask = new Uint8Array(line.length).fill(1);
  let at = 0;
  for (const t of inlineTokens(line)) {
    const marked = t.bold || t.italic || t.strike || t.code;
    if (!marked) {
      at += t.text.length;
      continue;
    }
    const d = t.code ? 1 : t.bold && t.italic ? 3 : t.bold || t.strike ? 2 : 1;
    mask.fill(0, at, at + d);
    mask.fill(0, at + d + t.text.length, at + 2 * d + t.text.length);
    at += 2 * d + t.text.length;
  }
  return mask;
}

/** Width of `line[from, to)`, counting only what prints. */
function printedWidth(line: string, from: number, to: number, mask: Uint8Array, size: number): number {
  let u = 0;
  for (let i = from; i < to; i++) {
    if (!mask[i]) continue;
    const code = line.charCodeAt(i);
    // A surrogate pair is one glyph: measure it once, at its first half.
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    u += glyph(line[i]);
  }
  return (u * size) / 1000;
}

// ---- layout ----------------------------------------------------------------------

export interface ChapterLayout {
  /** Every printed line, the chapter opening included. */
  lines: number;
  /** Lines of text alone (`lines` less the opening). */
  bodyLines: number;
  /** Pages, at least 1: each chapter starts a new page. */
  pages: number;
  /** Source offset where page 2, 3, ... starts. */
  starts: number[];
  /** Source offset each printed line starts at (the opening's lines at 0). */
  lineStarts: number[];
  /** Lines a page on the format laid out. */
  lpp: number;
}

/**
 * Lay one chapter's markdown out on a format: the source offset each printed
 * line starts at. Line 0 onward are the opening's lines (offset 0).
 */
function lineOffsets(text: string, p: PagePreset, keepLines: boolean, spans: BlockSpan[]): number[] {
  const g = geometry(p);
  const out: number[] = [];
  for (let i = 0; i < g.headLines; i++) out.push(0);
  const space = widthPt(" ", g.size);
  // Where the pen is on the current line; -1 at the start of a new line.
  let x = -1;
  const word = /\S+/g;
  /** Set one source line's words, carrying on from `x` (a paragraph's soft-wrapped lines run together). */
  const run = (line: string, base: number, firstIndent: number) => {
    const mask = printedMask(line);
    word.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = word.exec(line))) {
      const w = printedWidth(line, m.index, m.index + m[0].length, mask, g.size);
      if (x < 0) {
        out.push(base + m.index);
        x = firstIndent + w;
      } else if (x + space + w > g.widthPt) {
        out.push(base + m.index);
        x = w;
      } else x += space + w;
    }
  };
  const lineOf = (s: BlockSpan, k: number): [string, number] => {
    const from = s.lines[k];
    const to = k + 1 < s.lines.length ? s.lines[k + 1] - 1 : s.end;
    const raw = text.slice(from, to);
    const skip = markupPrefix(s.block.kind, raw);
    return [raw.slice(skip), from + skip];
  };
  /** One paragraph as the export writes it: a new line, an optional prefix, then its words. */
  const paragraph = (parts: [string, number][], indent: number, prefix = "") => {
    x = -1;
    if (prefix) {
      out.push(parts[0]?.[1] ?? 0);
      x = indent + widthPt(prefix, g.size) - space;
    }
    parts.forEach(([s, base], k) => run(s, base, k === 0 ? indent : 0));
    if (x < 0) out.push(parts[0]?.[1] ?? 0);
  };

  let bodyStarted = false;
  for (const s of spans) {
    const b = s.block;
    const parts = s.lines.map((_, k) => lineOf(s, k));
    if (b.kind === "hr") {
      out.push(s.start);
      bodyStarted = false;
    } else if (b.kind === "h") {
      paragraph(parts, 0);
      bodyStarted = false;
    } else if (b.kind === "quote") {
      paragraph(parts, g.indentPt);
    } else if (b.kind === "ul" || b.kind === "ol") {
      parts.forEach((part, k) => paragraph([part], g.indentPt, b.kind === "ul" ? "• " : `${k + 1}. `));
    } else if (keepLines) {
      // Each kept line on its own, unindented, as the export's line breaks set it.
      for (const part of parts) paragraph([part], 0);
      bodyStarted = true;
    } else {
      paragraph(parts, bodyStarted ? g.indentPt : 0);
      bodyStarted = true;
    }
  }
  return out;
}

/**
 * Laid-out chapters, by chapter (or, without an id, by text), then by format
 * and line-break setting. Keyed by chapter so typing replaces that chapter's
 * one entry rather than keeping a copy of every keystroke's text.
 */
const cache = new Map<string, Map<string, { text: string; layout: ChapterLayout }>>();
const CACHE_MAX = 600;

/** How many entries the cache holds (tests). */
export const layoutCacheSize = (): number => [...cache.values()].reduce((n, m) => n + m.size, 0);

/**
 * One chapter's pages on a format. Memoized on (chapter, format, line breaks)
 * and the text: the toolbar adds up every chapter on each render, and only the
 * one being typed in has changed. `id` is the chapter's; without one the text
 * itself is the key.
 */
export function layoutChapter(text: string, p: PagePreset, keepLines: boolean, id?: string): ChapterLayout {
  const key = `${p.id}|${keepLines ? 1 : 0}`;
  const slot = id !== undefined ? `id:${id}` : `text:${text}`;
  const hit = cache.get(slot)?.get(key);
  if (hit && hit.text === text) return hit.layout;
  const g = geometry(p);
  const offsets = lineOffsets(text, p, keepLines, scanBlocks(text));
  const starts: number[] = [];
  for (let i = g.lpp; i < offsets.length; i += g.lpp) starts.push(offsets[i]);
  const result: ChapterLayout = {
    lines: offsets.length,
    bodyLines: offsets.length - g.headLines,
    pages: Math.max(1, Math.ceil(offsets.length / g.lpp)),
    starts,
    lineStarts: offsets,
    lpp: g.lpp,
  };
  let byKey = cache.get(slot);
  if (!byKey) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
    byKey = new Map();
    cache.set(slot, byKey);
  }
  byKey.set(key, { text, layout: result });
  return result;
}

/** Page of the chapter a source offset is on (1-based). */
export function pageAt(starts: number[], offset: number): number {
  let n = 1;
  for (const s of starts) if (offset >= s) n++;
  return n;
}

/** One estimated page break, as drawn. */
export interface PageMark {
  /** Page within the chapter that starts here (2, 3, ...). */
  page: number;
  /**
   * False: in the gap before the block. True: inside the block, `frac` of the
   * way down its lines, at source offset `offset` (a line start).
   */
  inside: boolean;
  frac: number;
  offset: number;
}

/** A break this many lines or fewer from a paragraph edge is drawn at the edge. */
const SNAP_LINES = 3;

/**
 * Where each page's marker goes, shared by Edit and View so the two agree.
 * Block index -> the marks drawn at or in that block. A break near a paragraph
 * edge sits in the gap at that edge; one deep inside a long paragraph or
 * stanza, or a second break in the same block, sits inside it at the line the
 * estimate puts it on. Never above the chapter's first block: page 1 holds
 * the opening and at least some text.
 */
export function markerSlots(text: string, layout: ChapterLayout): Map<number, PageMark[]> {
  const spans = scanBlocks(text);
  const { lineStarts: ls, lpp } = layout;
  const slots = new Map<number, PageMark[]>();
  if (!spans.length) return slots;
  const edgeTaken = new Set<number>();
  const add = (k: number, m: PageMark) => {
    const list = slots.get(k);
    if (list) list.push(m);
    else slots.set(k, [m]);
  };
  const head = ls.length - layout.bodyLines;
  let k = 0;
  for (let i = 0, L = lpp; L < ls.length; i++, L += lpp) {
    const off = ls[L];
    while (k < spans.length - 1 && off > spans[k].end) k++;
    // The block's printed lines: [a, b).
    let a = L;
    while (a > head && ls[a - 1] >= spans[k].start) a--;
    let b = L + 1;
    while (b < ls.length && ls[b] <= spans[k].end) b++;
    const above = L - a;
    const below = b - L;
    const edge = above <= below ? k : k + 1;
    if (Math.min(above, below) <= SNAP_LINES && edge > 0 && edge < spans.length && !edgeTaken.has(edge)) {
      edgeTaken.add(edge);
      add(edge, { page: i + 2, inside: false, frac: 0, offset: spans[edge].start });
    } else {
      add(k, { page: i + 2, inside: true, frac: above / Math.max(1, b - a), offset: off });
    }
  }
  return slots;
}

// ---- the book ---------------------------------------------------------------------

/**
 * Does this chapter count towards pages? Only written ones: a hand-typed
 * planned count is not prose (PROJECT.md default). Read off the `words` cache,
 * which is `countWords` of the manuscript whenever there is one, so this never
 * sweeps the text.
 */
export const countsForPages = (c: Pick<Chapter, "manuscript" | "words">): boolean =>
  c.manuscript !== undefined && c.manuscript !== "" && c.words > 0;

export interface BookPages {
  /** Pages of every written chapter, no title page. */
  total: number;
  /**
   * Per chapter id: its pages, the pages before it (written chapters and an
   * anthology's section heading pages), and `opens`, the heading page ahead
   * of it (1 when it opens a section, else 0).
   */
  chapters: Map<string, { pages: number; before: number; opens: number; layout: ChapterLayout }>;
  /** Words a page across the written chapters (`NaN` when nothing is written). */
  wordsPerPage: number;
}

/** The chapters in reading order: an anthology's board order, a book's array order. */
const reading = (doc: Pick<StoryDoc, "form" | "chapters">): Chapter[] =>
  isAnthology(doc) ? inOrder(doc.chapters) : doc.chapters;

export function bookPages(
  doc: Pick<StoryDoc, "form" | "chapters" | "keepLineBreaks">,
  preset: PagePreset
): BookPages {
  const g = geometry(preset);
  const chapters = new Map<string, { pages: number; before: number; opens: number; layout: ChapterLayout }>();
  const anth = isAnthology(doc);
  let total = 0;
  let words = 0;
  let body = 0;
  let section = "";
  for (const c of reading(doc)) {
    if (!countsForPages(c)) continue;
    const layout = layoutChapter(c.manuscript!, preset, pieceLineBreaks(doc, c), c.id);
    // An anthology's section heading takes a page of its own, as the export sets it.
    const s = anth ? (c.section?.trim() ?? "") : "";
    const opens = s && s !== section ? 1 : 0;
    section = s;
    total += opens;
    chapters.set(c.id, { pages: layout.pages, before: total, opens, layout });
    total += layout.pages;
    words += c.words;
    body += layout.bodyLines;
  }
  return { total, chapters, wordsPerPage: body > 0 ? words / (body / g.lpp) : NaN };
}

/**
 * Pages of the written chapters ahead of this one in reading order: where its
 * page 1 sits with Continuous numbering. Works for a chapter not yet counted
 * (its first words typed, the `words` cache not caught up).
 */
export function pagesBefore(doc: Pick<StoryDoc, "form" | "chapters">, book: BookPages, chapterId: string): number {
  const known = book.chapters.get(chapterId);
  if (known) return known.before;
  let n = 0;
  for (const c of reading(doc)) {
    if (c.id === chapterId) break;
    const e = book.chapters.get(c.id);
    n += e ? e.opens + e.pages : 0;
  }
  return n + uncountedHeading(doc, book, chapterId).before;
}

/**
 * The section heading page of an anthology piece the count hasn't reached yet
 * (its first words typed, the `words` cache not caught up): `before` is 1 when
 * the heading would open ahead of it, `adds` is 1 when that page is not
 * already in the total (no counted piece after it in the same section holds
 * the heading now). 0 and 0 for a counted chapter, or outside an anthology.
 */
export function uncountedHeading(
  doc: Pick<StoryDoc, "form" | "chapters">,
  book: BookPages,
  chapterId: string
): { before: number; adds: number } {
  if (!isAnthology(doc) || book.chapters.has(chapterId)) return { before: 0, adds: 0 };
  const order = reading(doc);
  const k = order.findIndex((c) => c.id === chapterId);
  const s = order[k]?.section?.trim() ?? "";
  if (!s) return { before: 0, adds: 0 };
  let prev = "";
  for (let i = k - 1; i >= 0; i--) {
    if (book.chapters.has(order[i].id)) {
      prev = order[i].section?.trim() ?? "";
      break;
    }
  }
  if (prev === s) return { before: 0, adds: 0 };
  const next = order.slice(k + 1).find((c) => book.chapters.has(c.id));
  const held = !!next && (next.section?.trim() ?? "") === s;
  return { before: 1, adds: held ? 0 : 1 };
}

/**
 * A page number as shown: within the chapter, or through the book with
 * Continuous numbering (`before` is the pages of the written chapters ahead).
 */
export const shownPage = (n: number, before: number, numbering: PageNumbering): number =>
  numbering === "book" ? before + n : n;

// ---- readouts ---------------------------------------------------------------------

/**
 * A neutral passage for words a page when a project has nothing written yet,
 * so Page setup's readout still says something true about the format.
 */
const REFERENCE = [
  "The harbour was quiet when she came down to it, the boats pulled up and the nets hung out to dry along the wall. She had meant to leave before the light went, but the tide had other ideas, and so she sat on the steps and waited.",
  "“You’re late,” said the man at the end of the pier. He did not look up from the rope he was splicing.",
  "“The road was longer than I remembered.”",
  "He laughed at that, a short dry sound, and pointed her towards the last boat in the row. It was smaller than she had hoped and older than she had feared, and it would have to do.",
  "By the time the water came back in, the sky had gone the colour of slate. She stowed her bag under the seat, checked the map one more time, and pushed off into the dark.",
].join("\n\n");

/** Words a page for a format: the project's own when it has prose, the reference passage's otherwise. */
export function wordsPerPage(doc: Pick<StoryDoc, "form" | "chapters" | "keepLineBreaks">, preset: PagePreset): number {
  const own = bookPages(doc, preset).wordsPerPage;
  if (Number.isFinite(own)) return own;
  const l = layoutChapter(REFERENCE, preset, false);
  const words = (REFERENCE.match(/\S+/g) ?? []).length;
  return words / (l.bodyLines / geometry(preset).lpp);
}

/** About how many characters fit a line of the format, from the reference passage's average width. */
export function charsPerLine(p: PagePreset): number {
  const flat = REFERENCE.replace(/\s+/g, " ");
  return Math.round(geometry(p).widthPt / (widthPt(flat, p.size) / flat.length));
}

/** The quiet line under the format picker: the format's values, not editable. */
export function presetSummary(p: PagePreset, wpp: number): string {
  const words = `~${Math.round(wpp)} words per page`;
  // A non-breaking hyphen (U+2011): "double-spaced" never splits across lines.
  if (p.group === "ms")
    return `${p.paper} · ${p.marginLabel} margins · 12pt Times New Roman · double‑spaced · ${words}`;
  // Size on leading, as typesetters write it ("11 on 14.3").
  return `${p.paper} · ${p.size}/${+(p.size * p.lead).toFixed(1)} pt · ${words}`;
}

/** `~1,204 pages` / `~1 page`, the estimate's shape wherever a count is shown. */
export const pagesLabel = (n: number): string => `~${n.toLocaleString()} ${n === 1 ? "page" : "pages"}`;
