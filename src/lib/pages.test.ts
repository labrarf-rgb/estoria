import { describe, expect, it } from "vitest";
import {
  PRESETS,
  bookPages,
  geometry,
  layoutCacheSize,
  layoutChapter,
  markerSlots,
  pageAt,
  pagesBefore,
  pageSetupOf,
  presetById,
  presetSummary,
  readPageSetup,
  shownPage,
  uncountedHeading,
  wordsPerPage,
} from "@/lib/pages";
import { parseBlocks, scanBlocks } from "@/lib/manuscript";
import { inlineTokens } from "@/lib/inline";
import { normalizeDoc as norm, reconcileWords } from "@/store/persistence";
/** Read like a file, with the word counts settled as an import does. */
const normalizeDoc = (raw: unknown) => reconcileWords(norm(raw));

const P = (id: string) => presetById(id);

/** A paragraph of ordinary prose, about 60 words. */
const PARA =
  "She had meant to leave before the light went, but the tide had other ideas, and so she sat on the steps and waited for the water to turn. The boats were pulled up along the wall and the nets hung out to dry, and somewhere behind her a door kept knocking in the wind.";
const prose = (paras: number) => Array.from({ length: paras }, () => PARA).join("\n\n");

describe("formats", () => {
  it("has the 17 formats, ids unique, in two groups", () => {
    expect(PRESETS).toHaveLength(17);
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(17);
    expect(PRESETS.filter((p) => p.group === "ms")).toHaveLength(6);
  });

  it("gives the lines a page NOTES lists for each book format", () => {
    const lpp = (id: string) => geometry(P(id)).lpp;
    expect(lpp("mmpb")).toBe(35);
    expect(lpp("digest")).toBe(35);
    expect(lpp("trade")).toBe(37);
    expect(lpp("hardcover")).toBe(33);
    expect(lpp("textbook")).toBe(40);
    expect(lpp("coffee")).toBe(38);
    expect(lpp("a-format")).toBe(36);
    expect(lpp("b-format")).toBe(36);
    expect(lpp("royal")).toBe(38);
    expect(lpp("a5")).toBe(34);
    expect(lpp("b6")).toBe(34);
  });

  it("lays manuscripts out at double spacing: 23 lines on Letter, 25 on A4", () => {
    expect(geometry(P("ms-ca")).lpp).toBe(23); // 648pt / (12 × 2.3)
    expect(geometry(P("ms-us")).lpp).toBe(23);
    expect(geometry(P("ms-uk")).lpp).toBe(25);
    expect(geometry(P("ms-ca")).widthPt).toBe(468); // 6.5 in
  });

  it("opens a chapter with its heading and an empty line, plus a quarter-page sink on books", () => {
    expect(geometry(P("ms-ca")).headLines).toBe(2);
    expect(geometry(P("trade")).headLines).toBe(2 + Math.round(37 * 0.25));
  });

  it("reads an unknown format as the default", () => {
    expect(presetById("some-future-format").id).toBe("ms-ca");
    expect(presetById(undefined).id).toBe("ms-ca");
  });
});

describe("pageSetup: reading and defaults", () => {
  it("defaults to shown, Standard Manuscript Format (CA), restart each chapter", () => {
    const s = pageSetupOf({});
    expect(s.show).toBe(true);
    expect(s.preset.label).toBe("Standard Manuscript Format (CA)");
    expect(s.numbering).toBe("chapter");
  });

  it("checks known fields, keeps unknown ones as written, and keeps an unknown preset id", () => {
    expect(readPageSetup({ show: false, preset: "trade", numbering: "book", extra: 1 })).toEqual({
      show: false,
      preset: "trade",
      numbering: "book",
      extra: 1,
    });
    expect(readPageSetup({ preset: "future" })).toEqual({ preset: "future" });
    expect(pageSetupOf({ pageSetup: { preset: "future" } }).preset.id).toBe("ms-ca");
    expect(readPageSetup({ numbering: "sideways", show: "yes" })).toBeUndefined();
    // A bad known value goes; a newer field beside it stays.
    expect(readPageSetup({ numbering: "sideways", bleed: 3 })).toEqual({ bleed: 3 });
    expect(readPageSetup(null)).toBeUndefined();
    expect(readPageSetup([1])).toBeUndefined();
  });
});

describe("layout", () => {
  it("counts one page for a short chapter and more as it grows", () => {
    expect(layoutChapter("One line.", P("ms-ca"), false).pages).toBe(1);
    const long = layoutChapter(prose(40), P("ms-ca"), false);
    expect(long.pages).toBeGreaterThan(5);
    expect(long.starts).toHaveLength(long.pages - 1);
    // Starts are source offsets, in order.
    expect([...long.starts].sort((a, b) => a - b)).toEqual(long.starts);
  });

  it("puts real-metric word counts on a manuscript page, and more on A4 and big trims", () => {
    const doc = normalizeDoc({ id: "x", projectTitle: "X", chapters: [{ id: "c1", title: "A", scenes: [], manuscript: prose(60) }] });
    const ms = bookPages(doc, P("ms-ca")).wordsPerPage;
    // Real Times metrics fit more than the Courier-era 250. Dense narrative like this runs
    // about 420; the mockup's dialogue-heavy sample, ~320 (checked line for line against it).
    expect(ms).toBeGreaterThan(380);
    expect(ms).toBeLessThan(460);
    expect(bookPages(doc, P("ms-uk")).wordsPerPage).toBeGreaterThan(ms);
    expect(bookPages(doc, P("coffee")).wordsPerPage).toBeGreaterThan(600);
  });

  it("indents body paragraphs but not the first, as the export does", () => {
    // A paragraph that just fits a line unindented wraps once indented.
    const p = P("ms-ca");
    let line = "word";
    while (layoutChapter(`${line} word`, p, false).bodyLines === 1) line += " word";
    expect(layoutChapter(line, p, false).bodyLines).toBe(1);
    expect(layoutChapter(`First.\n\n${line}`, p, false).bodyLines).toBe(3);
    // After a rule the indent goes, like the first paragraph of a chapter.
    expect(layoutChapter(`First.\n\n***\n\n${line}`, p, false).bodyLines).toBe(3);
  });

  it("ignores inline markup when measuring", () => {
    const p = P("ms-ca");
    const plain = layoutChapter(prose(3), p, false).bodyLines;
    expect(layoutChapter(prose(3).replace(/tide/g, "**tide**"), p, false).bodyLines).toBe(plain);
    // Emphasis across words, as the export's tokenizer reads it.
    expect(layoutChapter(prose(3).replace(/the steps and waited/g, "*the steps and waited*"), p, false).bodyLines).toBe(plain);
  });

  it("measures exactly what the export prints, a link as typed", () => {
    const p = P("trade");
    // One long line of words, so a few characters' width shows as a line.
    const filler = Array.from({ length: 120 }, () => "word").join(" ");
    const lines = (t: string) => layoutChapter(t, p, false).bodyLines;
    // Neither the .docx nor View reads links: the tokenizer they share hands
    // `[text](url)` back as plain text, printed as typed. So it measures as
    // that whole string, not as `text` (screen = file).
    const link = "[harbour](https://example.com/page)";
    expect(inlineTokens(link)).toEqual([{ text: link }]);
    const many = (w: string) => Array.from({ length: 60 }, () => w).join(" ");
    expect(lines(many(link))).toBeGreaterThan(lines(many("harbour")));
    // And a snake_case_word loses the underscores the tokenizer reads as italics,
    // as the export does.
    const snake = `${filler} snake_case_word ${filler}`;
    const stripped = `${filler} snakecaseword ${filler}`;
    expect(layoutChapter(snake, p, false).bodyLines).toBe(layoutChapter(stripped, p, false).bodyLines);
  });

  it("sets each kept line on its own (a poem)", () => {
    const poem = "one\ntwo\nthree\n\nfour";
    expect(layoutChapter(poem, P("ms-ca"), true).bodyLines).toBe(4);
    expect(layoutChapter(poem, P("ms-ca"), false).bodyLines).toBe(2);
  });

  it("counts a rule as a line, and each list item as a paragraph", () => {
    expect(layoutChapter("a\n\n***\n\nb", P("ms-ca"), false).bodyLines).toBe(3);
    expect(layoutChapter("- one\n- two\n- three", P("ms-ca"), false).bodyLines).toBe(3);
  });

  it("memoizes per text and format", () => {
    const t = prose(5);
    expect(layoutChapter(t, P("trade"), false)).toBe(layoutChapter(t, P("trade"), false));
    expect(layoutChapter(t, P("trade"), false)).not.toBe(layoutChapter(t, P("digest"), false));
  });

  it("keeps one entry per chapter while it is typed in", () => {
    const base = layoutCacheSize();
    let t = prose(20);
    for (let i = 0; i < 1000; i++) {
      t += i % 7 === 0 ? " word." : "x";
      layoutChapter(t, P("ms-ca"), false, "typing");
    }
    expect(layoutCacheSize()).toBe(base + 1);
    const same = layoutChapter(t, P("ms-ca"), false, "typing");
    expect(layoutChapter(t, P("ms-ca"), false, "typing")).toBe(same);
    expect(layoutChapter(t + " more", P("ms-ca"), false, "typing")).not.toBe(same);
  });

  it("lays out a long chapter quickly", () => {
    const t = prose(200) + "\n\n" + prose(200);
    const words = t.split(/\s+/).length;
    expect(words).toBeGreaterThan(15000);
    const t0 = performance.now();
    layoutChapter(t, P("trade"), false, "long");
    expect(performance.now() - t0).toBeLessThan(150);
  });
});

describe("caret page and markers", () => {
  it("reads the page a caret is on", () => {
    expect(pageAt([100, 200], 0)).toBe(1);
    expect(pageAt([100, 200], 100)).toBe(2);
    expect(pageAt([100, 200], 250)).toBe(3);
  });

  it("puts each marker at a paragraph edge when one is near, one per page", () => {
    const t = prose(40);
    const l = layoutChapter(t, P("ms-ca"), false);
    const slots = markerSlots(t, l);
    const marks = [...slots.values()].flat();
    expect(marks.map((m) => m.page).sort((a, b) => a - b)).toEqual(l.starts.map((_, i) => i + 2));
    // Short paragraphs (about 5 lines): every break is within reach of an edge.
    expect(marks.every((m) => !m.inside)).toBe(true);
    // Every slot is a block View draws (the same parser), and never the first.
    const n = parseBlocks(t).length;
    for (const k of slots.keys()) {
      expect(k).toBeLessThan(n);
      expect(k).toBeGreaterThan(0);
    }
  });

  it("marks every break inside one long paragraph, at its line", () => {
    const t = Array.from({ length: 60 }, () => PARA).join(" ");
    const l = layoutChapter(t, P("ms-ca"), false);
    expect(l.pages).toBeGreaterThan(4);
    const slots = markerSlots(t, l);
    expect([...slots.keys()]).toEqual([0]);
    const marks = slots.get(0)!;
    expect(marks.map((m) => m.page)).toEqual(l.starts.map((_, i) => i + 2));
    expect(marks.every((m) => m.inside)).toBe(true);
    expect(marks.map((m) => m.offset)).toEqual(l.starts);
    // In order down the paragraph, none at its very top.
    marks.forEach((m, i) => {
      expect(m.frac).toBeGreaterThan(0);
      expect(m.frac).toBeLessThan(1);
      if (i) expect(m.frac).toBeGreaterThan(marks[i - 1].frac);
    });
  });

  it("never puts page 2 above the first paragraph", () => {
    // A first paragraph that runs just past page 1, then short ones.
    const g = geometry(P("ms-ca"));
    const words = Array.from({ length: 400 }, () => "word").join(" ");
    const t = `${words}\n\n${prose(3)}`;
    const l = layoutChapter(t, P("ms-ca"), false);
    expect(l.lines).toBeGreaterThan(g.lpp);
    const slots = markerSlots(t, l);
    expect(slots.has(0) ? slots.get(0)!.every((m) => m.inside) : true).toBe(true);
    expect([...slots.values()].flat()[0].page).toBe(2);
  });

  it("scans the same blocks parseBlocks returns, with offsets into the source", () => {
    const t = "# Head\n\nOne\ntwo\n\n> q1\n> q2\n- a\n- b\n\n***\n\nlast";
    const spans = scanBlocks(t);
    expect(spans.map((s) => s.block)).toEqual(parseBlocks(t));
    expect(t.slice(spans[1].start, spans[1].end)).toBe("One\ntwo");
    expect(t.slice(spans[2].start, spans[2].end)).toBe("> q1\n> q2");
    expect(spans[3].lines.map((o) => t[o])).toEqual(["-", "-"]);
    expect(t.slice(spans[5].start, spans[5].end)).toBe("last");
  });
});

describe("the book", () => {
  const doc = normalizeDoc({
    id: "b",
    projectTitle: "B",
    chapters: [
      { id: "c1", title: "One", scenes: [], manuscript: prose(40) },
      { id: "c2", title: "Planned", scenes: [], words: 3000 },
      { id: "c3", title: "Three", scenes: [], manuscript: prose(10) },
    ],
  });

  it("counts only chapters with prose", () => {
    const b = bookPages(doc, P("ms-ca"));
    expect(b.chapters.has("c2")).toBe(false);
    expect(b.total).toBe(b.chapters.get("c1")!.pages + b.chapters.get("c3")!.pages);
  });

  it("numbers through the book with Continuous, per chapter otherwise", () => {
    const b = bookPages(doc, P("ms-ca"));
    const c3 = b.chapters.get("c3")!;
    expect(c3.before).toBe(b.chapters.get("c1")!.pages);
    expect(shownPage(1, c3.before, "chapter")).toBe(1);
    expect(shownPage(1, c3.before, "book")).toBe(c3.before + 1);
  });

  it("puts a not-yet-counted piece after the heading page its new section opens", () => {
    const anth = normalizeDoc({
      id: "a",
      projectTitle: "A",
      form: "anthology",
      chapters: [
        { id: "p1", num: 1, title: "One", section: "Part One", scenes: [], manuscript: prose(10) },
        // Typed into, not yet counted (words 0): opens Part Two, which nobody holds yet.
        { id: "p2", num: 2, title: "Two", section: "Part Two", scenes: [], manuscript: "Just begun." },
        { id: "p3", num: 3, title: "Three", section: "Part Three", scenes: [], manuscript: prose(4) },
      ],
    });
    anth.chapters[1].words = 0;
    const b = bookPages(anth, P("ms-ca"));
    expect(b.chapters.has("p2")).toBe(false);
    const p1 = b.chapters.get("p1")!;
    // Part One's heading, p1's pages, then Part Two's heading.
    expect(pagesBefore(anth, b, "p2")).toBe(1 + p1.pages + 1);
    expect(uncountedHeading(anth, b, "p2")).toEqual({ before: 1, adds: 1 });
    // A counted piece, or one whose section heading a later counted piece holds.
    expect(uncountedHeading(anth, b, "p1")).toEqual({ before: 0, adds: 0 });
    const held = normalizeDoc({
      ...anth,
      chapters: anth.chapters.map((c) => (c.id === "p3" ? { ...c, section: "Part Two" } : c)),
    });
    held.chapters[1].words = 0;
    const hb = bookPages(held, P("ms-ca"));
    expect(uncountedHeading(held, hb, "p2")).toEqual({ before: 1, adds: 0 });
  });

  it("still gives words per page for a project with nothing written", () => {
    const empty = normalizeDoc({ id: "e", projectTitle: "E", chapters: [{ id: "c1", title: "A", scenes: [] }] });
    expect(Number.isFinite(wordsPerPage(empty, P("ms-ca")))).toBe(true);
  });

  it("summarises a format in one quiet line", () => {
    expect(presetSummary(P("ms-ca"), 322.4)).toBe(
      "US Letter · 1 in margins · 12pt Times New Roman · double‑spaced · ~322 words per page"
    );
    expect(presetSummary(P("trade"), 412)).toBe("6 × 9 in · 11/14.3 pt · ~412 words per page");
  });
});
