import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { normalizeDoc, reconcileWords } from "@/store/persistence";
import { bookPages, pagesBefore, presetById } from "@/lib/pages";
import { buildDocx } from "@/lib/manuscriptExport";
import { zipStore } from "@/lib/zip";
import type { AuthorDetails, PageSetup, StoryDoc } from "@/types";

/**
 * The .docx follows Page setup (docs/pagecount/mockup/NOTES.md, "What the
 * .docx export changes"). The manuscript formats for the US and Canada
 * produce the file this app wrote before Page setup existed, with one
 * deliberate change (2026-12-05 review): the front matter is its own section,
 * unnumbered, and the text is numbered from 1 on its first page, as standard
 * manuscript format counts it. `LEGACY` hashes are the pre-Page-setup files
 * (captured with the clock fixed; the zip stamps the time); a test undoes
 * exactly that change and gets them back. `GOLDEN` pins today's files.
 */

const PROSE =
  "It was raining.\n\nThe second paragraph has **bold** and *italic* words.\n\n***\n\nAfter the break.\n\n# A heading\n\n> a quote\n\n- one\n- two";

const FIXTURES: Record<string, (pageSetup?: PageSetup) => StoryDoc> = {
  book: (pageSetup) =>
    normalizeDoc({
      id: "g1",
      projectTitle: "Golden",
      pageSetup,
      chapters: [
        { id: "c1", title: "One", scenes: [], manuscript: PROSE },
        { id: "c2", title: "Two", scenes: [], manuscript: "Short one." },
        { id: "c3", title: "Three", scenes: [] },
      ],
    }),
  poem: (pageSetup) =>
    normalizeDoc({
      id: "g2",
      projectTitle: "Poem",
      form: "piece",
      kind: "poem",
      keepLineBreaks: true,
      pageSetup,
      chapters: [{ id: "c1", title: "P", scenes: [], manuscript: "line one\nline two\n\nline three" }],
    }),
  story: (pageSetup) =>
    normalizeDoc({
      id: "g3",
      projectTitle: "A Story",
      form: "piece",
      pageSetup,
      chapters: [{ id: "c1", title: "S", scenes: [], manuscript: PROSE }],
    }),
  anthology: (pageSetup) =>
    normalizeDoc({
      id: "g4",
      projectTitle: "Collected",
      form: "anthology",
      pageSetup,
      chapters: [
        { id: "c1", num: 1, title: "First", section: "Part One", scenes: [], manuscript: "Alpha beta." },
        { id: "c2", num: 2, title: "Second", section: "Part One", scenes: [], manuscript: "Gamma." },
        { id: "c3", num: 3, title: "Third", section: "Part Two", kind: "poem", keepLineBreaks: true, scenes: [], manuscript: "a\nb" },
      ],
    }),
};

const AUTHORS: Record<string, AuthorDetails> = {
  full: { byline: "R. L. Hart", legalName: "Rae Hart", address: "1 Main St\nTown", email: "r@x.com" },
  none: {},
  bylineOnly: { byline: "R. L. Hart" },
};

/** Captured from the pre-Page-setup exporter (see the note at the top). */
const LEGACY: Record<string, string> = {
  "book/full": "8375e76e5d9d1163fbd2e71e2efc183a0662af76b0b05c7008203e3fb36d5185",
  "book/none": "77abb8d26f31f162e26426e475cfbf4b730a527c549f3045221476a46209d859",
  "book/bylineOnly": "620f4fcb33bda8790b257dd55a7a089fa744c3961ed221e115aa6982fa14d94d",
  "poem/full": "ed76cdf17215031ee38567471495e38724779bdd7e10b8f61972685339574f63",
  "poem/none": "aa0b2c94c172e855157f2f36ee83c390d5996eb1f60384a7bdf2a84cfc2f5a4f",
  "poem/bylineOnly": "341b9a2d7ab9e1d78d748d33382f967d566f77aa6e4d920924824f7c912c0af6",
  "story/full": "9123a5a3b9d8a542d77dcb4d7accf309ce7017ca00931a56fba1580076f6bb63",
  "story/none": "fa2b83613fe659a80b1c1fccba6913380aa2f14db2eea7dff5671bd2e63978bc",
  "story/bylineOnly": "9083ae16ef81c8a824c5ef4c7dca53846fd2d43295f8d62906fdb4f31496ad57",
  "anthology/full": "1776ba52097968f3c0bbbef162e9ea2a6e3a18c623ea9772592d9cd2a311a8b9",
  "anthology/none": "34ebdb8fa5342860a34e8d223102960dc6f63d74e4639b68a855a5a68d9b3dc9",
  "anthology/bylineOnly": "fcc3124ab767f078fee01b38ff3ec227e57dd18ed87fec6e28de47cf444c5608",
};

/** Today's files: LEGACY plus the front matter section (see the note at the top). */
const GOLDEN: Record<string, string> = {
  "book/full": "2675c5aeb49a542b88dac133d5d292d3b414bfc3964dea095830b65629ef5bd0",
  "book/none": "24dca2b1cb6e759efed99d39287ee6eb30921224e3b798dcc27dde79ef00d63c",
  "book/bylineOnly": "fa712406ac37b690d6d7d07a84e1b77ae7d77cef3f8b1aaba054d41806a960bf",
  "poem/full": "d9356210d42b726eb848196082c37f116a9a007a205dae75d95acdf05701b88a",
  "poem/none": "d5abb3edef807619a3a49689c880249a373f6c8a996f344fc4f97ef7e4d2fe6c",
  "poem/bylineOnly": "02d4b0e0316ba1e246d6f6cdca05598da2a462acfafad86d847118ff4191c449",
  "story/full": "fea88828fb7aacf7297d0a87909e4219f655c34192aa47291b1a40b4dc1afcf8",
  "story/none": "7f50de3fb0c02a1d2dd3c78ede06781a8e6c529b818ccf9b327ebce113605058",
  "story/bylineOnly": "1a4cd9e87bcba53f13ecef819cdb720512698a3604e9e6acacbac136546eab43",
  "anthology/full": "68fcb65fa6db10682620cf067e97fd24dfdf310ea95909d94781917ef5928f4d",
  "anthology/none": "3af8f612667d0961bcc4f95a5e80a604ad086a475d343c538cee9740af0470e0",
  "anthology/bylineOnly": "60f9e779a5022d428ec54c2a3454e4d76a6b3d98f75abb268ca9497a67147f2a",
};

const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** The front matter's own sectPr, as the manuscript export writes it (US Letter). */
const FRONT_SECT =
  '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';

/** Undo the front matter section: one section, numbered from the title page. */
function legacyDocument(xml: string): string {
  const at = xml.indexOf(FRONT_SECT);
  if (at < 0) return xml;
  let out = xml.slice(0, at) + xml.slice(at + FRONT_SECT.length);
  const next = out.indexOf("<w:p><w:pPr>", at) + "<w:p><w:pPr>".length;
  out = out.slice(0, next) + "<w:pageBreakBefore/>" + out.slice(next);
  return out.replace('<w:pgNumType w:start="1"/>', '<w:titlePg w:val="true"/>');
}

/** The parts of a stored (not deflated) zip, by name. */
function parts(zip: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const dec = new TextDecoder();
  let at = 0;
  while (at + 30 <= zip.length && view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true);
    const nameLen = view.getUint16(at + 26, true);
    const extra = view.getUint16(at + 28, true);
    const name = dec.decode(zip.subarray(at + 30, at + 30 + nameLen));
    const start = at + 30 + nameLen + extra;
    out[name] = dec.decode(zip.subarray(start, start + size));
    at = start + size;
  }
  return out;
}

describe(".docx: manuscript formats keep today's file", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 5, 12, 0, 0));
  });
  afterEach(() => vi.useRealTimers());

  for (const setup of [undefined, { preset: "ms-ca" }, { preset: "ms-us" }, { preset: "ms-us", numbering: "chapter" as const, show: false }]) {
    it(`is byte for byte today's file with ${setup ? JSON.stringify(setup) : "no pageSetup"}`, () => {
      for (const [f, mk] of Object.entries(FIXTURES))
        for (const [a, au] of Object.entries(AUTHORS))
          expect(hash(buildDocx(mk(setup), au)), `${f}/${a}`).toBe(GOLDEN[`${f}/${a}`]);
    });
  }

  it("differs from the pre-Page-setup file only by the front matter section", () => {
    for (const [f, mk] of Object.entries(FIXTURES))
      for (const [a, au] of Object.entries(AUTHORS)) {
        const p = parts(buildDocx(mk({ preset: "ms-us" }), au));
        p["word/document.xml"] = legacyDocument(p["word/document.xml"]);
        const enc = new TextEncoder();
        const zip = zipStore(Object.entries(p).map(([name, text]) => ({ name, data: enc.encode(text) })));
        expect(hash(zip), `${f}/${a}`).toBe(LEGACY[`${f}/${a}`]);
      }
  });

  it("numbers a manuscript straight through from the first page of text, even when the screen restarts", () => {
    const xml = parts(buildDocx(FIXTURES.book({ preset: "ms-ca", numbering: "chapter" }), AUTHORS.full))["word/document.xml"];
    // The front matter's section, then the text's: numbered once, from 1.
    expect(xml.match(/<w:sectPr>/g)).toHaveLength(2);
    expect(xml.match(/pgNumType/g)).toHaveLength(1);
    expect(xml).toContain('<w:pgNumType w:start="1"/>');
  });

  it("agrees with the screen: Continuous numbering puts the first chapter, and an anthology's first piece, where the file does", () => {
    for (const [name, preset] of [["book", "ms-us"], ["story", "ms-ca"], ["anthology", "ms-uk"]] as const) {
      const doc = reconcileWords(FIXTURES[name]({ preset, numbering: "book" }));
      const xml = parts(buildDocx(doc, AUTHORS.full))["word/document.xml"];
      // The front matter: everything up to its sectPr. No header there, so no number.
      const frontEnd = xml.indexOf("</w:sectPr>");
      const front = xml.slice(0, frontEnd);
      expect(front).not.toContain("headerReference");
      // The text: numbered from 1, under the header.
      const text = xml.slice(frontEnd);
      expect(text).toContain('<w:headerReference w:type="default" r:id="rId2"/>');
      expect(text).toContain('<w:pgNumType w:start="1"/>');
      expect(text).not.toContain("titlePg");
      // Pages ahead of the first chapter in the text: one per page break before
      // its title (an anthology's section heading page). The screen's count of
      // pages before it must be the same, so its p. 1 is the file's.
      const first = doc.chapters.find((c) => c.manuscript)!;
      const firstTitle = name === "anthology" ? first.title : name === "story" ? doc.projectTitle : `Chapter 1. ${first.title}`;
      const upTo = text.slice(0, text.indexOf(`>${firstTitle}<`));
      const filePagesBefore = (upTo.match(/<w:pageBreakBefore\/>/g) ?? []).length;
      const book = bookPages(doc, presetById(preset));
      expect(pagesBefore(doc, book, first.id), name).toBe(filePagesBefore);
    }
  });
});

describe(".docx: A4 manuscript formats change only paper and margins", () => {
  for (const id of ["ms-uk", "ms-ie", "ms-eu", "ms-au"]) {
    it(`${id}: A4, 2.5 cm margins, and otherwise the US file`, () => {
      for (const mk of Object.values(FIXTURES)) {
        const us = parts(buildDocx(mk({ preset: "ms-us" }), AUTHORS.full));
        const a4 = parts(buildDocx(mk({ preset: id }), AUTHORS.full));
        expect(a4["word/document.xml"]).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
        expect(a4["word/document.xml"]).not.toContain('w:w="12240"');
        expect(a4["word/document.xml"]).toContain(
          '<w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/>'
        );
        // Map the geometry back and the file is the US one: nothing else moved.
        const back = a4["word/document.xml"]
          .replaceAll('<w:pgSz w:w="11906" w:h="16838"/>', '<w:pgSz w:w="12240" w:h="15840"/>')
          .replaceAll(
            '<w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/>',
            '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>'
          )
          .replace('w:pos="9072"', 'w:pos="9360"');
        expect(back).toBe(us["word/document.xml"]);
        for (const name of Object.keys(us)) if (name !== "word/document.xml") expect(a4[name]).toBe(us[name]);
      }
    });
  }
});

describe(".docx: book formats", () => {
  const trade = (numbering?: "chapter" | "book") =>
    parts(buildDocx(FIXTURES.book({ preset: "trade", ...(numbering ? { numbering } : {}) }), AUTHORS.full));

  it("sets the trim, mirror margins, size and exact leading", () => {
    const p = trade();
    const xml = p["word/document.xml"];
    // 6 × 9 in; inside 0.875, outside 0.75, top and bottom 0.8 in.
    expect(xml).toContain('<w:pgSz w:w="8640" w:h="12960"/>');
    expect(xml).toContain(
      '<w:pgMar w:top="1152" w:right="1080" w:bottom="1152" w:left="1260" w:header="576" w:footer="576" w:gutter="0"/>'
    );
    expect(p["word/styles.xml"]).toContain('<w:sz w:val="22"/>');
    // 11/14.3 pt = 286 twips, exact.
    expect(p["word/styles.xml"]).toContain('w:line="286" w:lineRule="exact"');
    expect(p["word/styles.xml"]).toContain("Times New Roman");
    expect(p["word/settings.xml"]).toContain("<w:mirrorMargins/>");
    // No hyphenation: the estimate doesn't model it, and the file sets what the screen counted.
    expect(p["word/settings.xml"]).not.toContain("Hyphenation");
    expect(p["[Content_Types].xml"]).toContain("/word/settings.xml");
    expect(p["[Content_Types].xml"]).toContain("/word/footer1.xml");
  });

  it("justifies body text, indents 1.5 em, and prints * * * for a scene break", () => {
    const xml = trade()["word/document.xml"];
    expect(xml).toContain('<w:jc w:val="both"/>');
    expect(xml).toContain('<w:ind w:firstLine="330"/>');
    expect(xml).toContain("* * *");
    expect(xml).not.toContain(">#<");
  });

  it("puts each chapter in its own section with a centred folio and no manuscript header", () => {
    const p = trade();
    const xml = p["word/document.xml"];
    // Title page + two written chapters.
    expect(xml.match(/<w:sectPr>/g)).toHaveLength(3);
    expect(xml.match(/footerReference/g)).toHaveLength(2);
    expect(xml).not.toContain("headerReference");
    expect(p["word/header1.xml"]).toBeUndefined();
    expect(p["word/footer1.xml"]).toContain('<w:jc w:val="center"/>');
    expect(p["word/footer1.xml"]).toContain(" PAGE ");
    // Chapters start on a new page by their section, not a page break.
    expect(xml).not.toContain("pageBreakBefore");
    // Chapter openings sink a quarter of the text block: 9 lines of 286.
    expect(xml).toContain(`<w:spacing w:before="${9 * 286}"/>`);
  });

  it("restarts page numbers per chapter only when asked, and always starts at 1 with chapter one", () => {
    expect(trade("chapter")["word/document.xml"].match(/pgNumType w:start="1"/g)).toHaveLength(2);
    expect(trade("book")["word/document.xml"].match(/pgNumType w:start="1"/g)).toHaveLength(1);
  });

  it("gives a plain title page: title and byline, no contact block or word count", () => {
    const xml = trade()["word/document.xml"];
    expect(xml).toContain("Golden");
    expect(xml).toContain("R. L. Hart");
    expect(xml).not.toContain("Rae Hart");
    expect(xml).not.toContain("1 Main St");
    expect(xml).not.toContain("words</w:t>");
  });

  it("lays out every book format at its own trim and type size", () => {
    for (const [id, w, h, sz] of [
      ["mmpb", 6120, 9893, 20],
      ["coffee", 17280, 17280, 24],
      ["a5", 8391, 11906, 22],
      ["b-format", 7313, 11225, 21],
    ] as const) {
      const p = parts(buildDocx(FIXTURES.story({ preset: id }), AUTHORS.none));
      expect(p["word/document.xml"]).toContain(`<w:pgSz w:w="${w}" w:h="${h}"/>`);
      expect(p["word/styles.xml"]).toContain(`<w:sz w:val="${sz}"/>`);
    }
  });

  it("keeps a poem's lines unjustified", () => {
    const xml = parts(buildDocx(FIXTURES.poem({ preset: "a5" }), AUTHORS.none))["word/document.xml"];
    const stanza = xml.slice(xml.indexOf("line one") - 200, xml.indexOf("line one"));
    expect(stanza).not.toContain('w:val="both"');
    expect(xml).toContain("<w:br/>");
  });

  it("writes an anthology with its contents page and a section per piece", () => {
    const xml = parts(buildDocx(FIXTURES.anthology({ preset: "royal" }), AUTHORS.none))["word/document.xml"];
    expect(xml).toContain("Contents");
    // Title page, then Part One, First, Second, Part Two, Third: a section each.
    expect(xml.match(/<w:sectPr>/g)).toHaveLength(6);
  });

  it("gives a section heading its own page and leaves the folio off the piece opening after it", () => {
    const doc = reconcileWords(FIXTURES.anthology({ preset: "royal", numbering: "book" }));
    const xml = parts(buildDocx(doc, AUTHORS.none))["word/document.xml"];
    // Split into sections: each ends with the paragraph that carries its sectPr.
    const secs: string[] = [];
    let from = 0;
    for (let at = xml.indexOf("</w:sectPr>"); at >= 0; at = xml.indexOf("</w:sectPr>", at + 1)) {
      const end = xml.indexOf("</w:p>", at);
      const to = end < 0 ? xml.length : end + 6;
      secs.push(xml.slice(from, to));
      from = to;
    }
    const heading = secs[1];
    expect(heading).toContain("Part One");
    expect(heading).not.toContain("First");
    expect(heading.match(/<w:p>|<w:p /g) ?? [heading]).toHaveLength(1);
    const opener = secs[2];
    expect(opener).toContain("First");
    expect(opener).toContain('<w:titlePg w:val="true"/>');
    // Its own section opens the page, so no page break is needed.
    expect(opener).not.toContain("<w:pageBreakBefore/>");
    // The estimate counts both heading pages.
    const book = bookPages(doc, presetById("royal"));
    const pieces = [...book.chapters.values()].reduce((n, c) => n + c.pages, 0);
    expect(book.total).toBe(pieces + 2);
    expect(book.chapters.get("c1")!.before).toBe(1);
    expect(book.chapters.get("c2")!.before).toBe(2);
    expect(book.chapters.get("c3")!.before).toBe(4);
    expect(pagesBefore(doc, book, "c3")).toBe(4);
  });
});
