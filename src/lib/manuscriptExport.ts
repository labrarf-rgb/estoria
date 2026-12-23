import { chapterHeading, chapterLabels } from "@/lib/chapterRoles";
import type { AuthorDetails, Chapter, StoryDoc } from "@/types";
import { bylineOf, contactLines } from "@/lib/author";
import { countWords, parseBlocks, taskItem, type Block } from "@/lib/manuscript";
import { inlineTokens } from "@/lib/inline";
import { zipStore } from "@/lib/zip";
import { isPiece } from "@/lib/piece";
import { inOrder, isAnthology, pieceLineBreaks } from "@/lib/anthology";
import { geometry, pageSetupOf, type PagePreset } from "@/lib/pages";

/**
 * Manuscript export — **a second export with a different purpose** from the one
 * in `markdown.ts`.
 *
 * That one exports the *map*: scenes as bullets, connectors, characters as
 * wikilinks, shaped for an Obsidian vault. This one exports the *prose*, shaped
 * for a person who is going to read the book. They are not variations of each
 * other and must not be merged; the Export modal says which is which.
 *
 * See docs/SPECS.md §4, row "Export | Manuscript (prose)".
 */

/** Chapters that have something written in them, in order. */
export function writtenChapters(doc: StoryDoc): Chapter[] {
  // An anthology's order is its pieces' `num` (the board order), whatever the array says.
  const chs = isAnthology(doc) ? inOrder(doc.chapters) : doc.chapters;
  return chs.filter((c) => c.manuscript && countWords(c.manuscript) > 0);
}

/**
 * An anthology's pieces as the reader meets them: each written piece with the
 * section heading it opens, if any (only the first written piece of a section
 * carries it, so an empty piece never swallows its section's heading).
 */
function anthologyEntries(doc: StoryDoc): { c: Chapter; opens: string | null; keepLines: boolean }[] {
  let last = "";
  return writtenChapters(doc).map((c) => {
    const s = c.section?.trim() ?? "";
    const opens = s && s !== last ? s : null;
    last = s;
    return { c, opens, keepLines: pieceLineBreaks(doc, c) };
  });
}

const pieceTitle = (c: Chapter): string => c.title.trim() || "Untitled";

export const manuscriptWordCount = (doc: StoryDoc): number =>
  doc.chapters.reduce((n, c) => n + (c.manuscript ? countWords(c.manuscript) : 0), 0);

/** Heading for a written chapter, numbered from the whole book, not the written ones. */
function headings(doc: StoryDoc): (c: Chapter) => string {
  const labels = chapterLabels(doc, doc.chapters);
  return (c) => chapterHeading(labels.get(c.id)!, c.title);
}

/**
 * Markdown joins a single line break into the paragraph; a trailing double
 * space is how markdown says "keep this one". Only between two lines that both
 * have text, so blank-line paragraph breaks are left as they are.
 */
const hardBreaks = (text: string): string => text.replace(/([^\n])[ \t]*\n(?=[^\n])/g, "$1  \n");

/**
 * `.md` — concatenation, and nothing to strip. The prose is already markdown and
 * the `***` between scenes is already a thematic break, which is why that
 * marker was chosen over anything the writer would have had to work around.
 */
export function buildManuscriptMarkdown(doc: StoryDoc): string {
  const parts = [`# ${doc.projectTitle}`, ""];
  if (isAnthology(doc)) {
    // Sections are `##`, pieces `###`; with no sections a piece is `##`.
    const entries = anthologyEntries(doc);
    const level = entries.some((e) => e.c.section?.trim()) ? "###" : "##";
    for (const { c, opens, keepLines } of entries) {
      if (opens) parts.push(`## ${opens}`, "");
      const body = (c.manuscript ?? "").trim();
      parts.push(`${level} ${pieceTitle(c)}`, "", keepLines ? hardBreaks(body) : body, "");
    }
    return `${parts.join("\n").replace(/\n{4,}/g, "\n\n\n").trim()}\n`;
  }
  // A single piece is one text under its title: no chapter heading to add.
  const piece = isPiece(doc);
  const heading = headings(doc);
  for (const c of writtenChapters(doc)) {
    const body = (c.manuscript ?? "").trim();
    if (!piece) parts.push(`## ${heading(c)}`, "");
    parts.push(doc.keepLineBreaks ? hardBreaks(body) : body, "");
  }
  return `${parts.join("\n").replace(/\n{4,}/g, "\n\n\n").trim()}\n`;
}

/** `.txt` — the same prose with the markup taken out and `#` between scenes. */
export function buildManuscriptText(doc: StoryDoc): string {
  const parts = [doc.projectTitle.toUpperCase(), ""];
  const piece = isPiece(doc);
  const anthology = isAnthology(doc);
  const heading = headings(doc);
  const opensAt = new Map(anthology ? anthologyEntries(doc).map((e) => [e.c.id, e.opens]) : []);
  for (const c of writtenChapters(doc)) {
    // Line breaks are per piece in an anthology, the project's anywhere else.
    const keep = anthology ? pieceLineBreaks(doc, c) : !!doc.keepLineBreaks;
    const join = (t: string) => (keep ? t : t.replace(/\n/g, " "));
    if (anthology) {
      const opens = opensAt.get(c.id);
      if (opens) parts.push("", "", opens.toUpperCase(), "");
      parts.push("", pieceTitle(c).toUpperCase(), "");
    } else if (!piece) parts.push("", heading(c).toUpperCase(), "");
    for (const b of parseBlocks(c.manuscript ?? "")) {
      if (b.kind === "hr") parts.push("#", "");
      else if (b.kind === "ul" || b.kind === "ol") parts.push(...b.items.map(plain), "");
      else if (b.kind === "h" || b.kind === "p" || b.kind === "quote")
        parts.push(join(b.text).split("\n").map(plain).join("\n"), "");
    }
  }
  return `${parts.join("\n").replace(/\n{4,}/g, "\n\n\n").trim()}\n`;
}

// ---- Standard manuscript format and book interiors (.docx) --------------------

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * How the .docx is laid out, from the project's Page setup format
 * (`lib/pages.ts`; docs/pagecount/mockup/NOTES.md, "What the .docx export
 * changes"). Lengths are twips (1/20 pt, 1440 an inch).
 *
 * **Manuscript formats** stay standard manuscript format: only the paper and
 * margins change, and the front matter is its own unnumbered section so page 1
 * is the first page of text. **Book formats** set the trim, margins, body size
 * and exact leading, justified, with mirror margins, one section per chapter,
 * a sunk chapter opening, a centred folio and a plain title page. No
 * hyphenation in either: the estimate doesn't model it (later, in both).
 */
interface DocxLayout {
  preset: PagePreset;
  book: boolean;
  /** Page and margins, twips. */
  pageW: number;
  pageH: number;
  top: number;
  bottom: number;
  inside: number;
  outside: number;
  /** Header and footer distance from the edge: no more than half the margin they sit in. */
  header: number;
  footer: number;
  /** Text width: where the title page's right tab stop goes. */
  textW: number;
  textH: number;
  /** First-line indent. */
  indent: number;
  /** Line pitch (books: exact). */
  line: number;
  /** Space above a chapter heading (books: the sink the estimate counts). */
  sink: number;
  /** Book formats only: restart page numbers in each chapter. */
  restart: boolean;
}

const tw = (inches: number): number => Math.round(inches * 1440);

function docxLayout(doc: StoryDoc): DocxLayout {
  const { preset: p, numbering } = pageSetupOf(doc);
  const book = p.group === "book";
  const [pageW, pageH, top, bottom, inside, outside] = [p.w, p.h, p.m.t, p.m.b, p.m.i, p.m.o].map(tw);
  const line = Math.round(p.size * p.lead * 20);
  return {
    preset: p,
    book,
    pageW,
    pageH,
    top,
    bottom,
    inside,
    outside,
    header: Math.min(720, Math.floor(top / 2)),
    footer: Math.min(720, Math.floor(bottom / 2)),
    textW: pageW - inside - outside,
    textH: pageH - top - bottom,
    // Manuscripts: half an inch. Books: 1.5 em.
    indent: book ? Math.round(p.indent * 20) : 720,
    line,
    sink: book ? geometry(p).sinkLines * line : 0,
    // A manuscript always numbers straight through: its header counts the whole manuscript.
    restart: book && numbering === "chapter",
  };
}

/** One `<w:p>`, with the paragraph properties standard format asks for. */
function para(
  runs: string,
  opts: {
    align?: "center" | "right";
    indent?: boolean;
    pageBreakBefore?: boolean;
    /** Single spaced, for the title page's contact block. */
    single?: boolean;
    /** A right-aligned tab stop at the right margin (the text width). */
    rightTab?: boolean;
    /** Justified (book body text). */
    justify?: boolean;
    /** Space above, twips (a book's chapter sink, its title page drop). */
    before?: number;
  } = {},
  L?: DocxLayout
): string {
  const pPr =
    "<w:pPr>" +
    (opts.pageBreakBefore ? "<w:pageBreakBefore/>" : "") +
    (opts.rightTab ? `<w:tabs><w:tab w:val="right" w:pos="${L?.textW ?? 9360}"/></w:tabs>` : "") +
    (opts.single
      ? '<w:spacing w:line="240" w:lineRule="auto"/>'
      : opts.before
        ? `<w:spacing w:before="${opts.before}"/>`
        : "") +
    // Standard format indents every paragraph half an inch *except* the first
    // of a chapter or scene, which is exactly where a reader needs the break to
    // be visible rather than assumed.
    `<w:ind w:firstLine="${opts.indent ? (L?.indent ?? 720) : 0}"/>` +
    // After `ind`: the schema fixes the order of paragraph properties.
    (opts.align ? `<w:jc w:val="${opts.align}"/>` : opts.justify ? '<w:jc w:val="both"/>' : "") +
    "</w:pPr>";
  return `<w:p>${pPr}${runs}</w:p>`;
}

/** One run of literal text, with no markdown read into it. */
const plainRun = (text: string): string => `<w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;

const runsFor = (line: string): string =>
  inlineTokens(line)
    .filter((t) => t.text)
    .map((t) => {
      const marks =
        (t.bold ? "<w:b/>" : "") + (t.italic ? "<w:i/>" : "") + (t.strike ? "<w:strike/>" : "");
      const rPr = marks ? `<w:rPr>${marks}</w:rPr>` : "";
      return `<w:r>${rPr}<w:t xml:space="preserve">${esc(t.text)}</w:t></w:r>`;
    })
    .join("");

/**
 * Turn one chapter's markdown into paragraphs.
 *
 * Blank lines separate paragraphs; a single newline inside one is a soft wrap,
 * exactly as markdown says. A `***` becomes the centred `#` that standard
 * manuscript format uses for a scene break (`* * *` in a book), and the
 * paragraph after it loses its indent — the two together are what make a scene
 * change legible on paper. `lib/pages.ts` lays out the same lines.
 */
function chapterParagraphs(text: string, keepLines: boolean, L: DocxLayout): string[] {
  const out: string[] = [];
  let bodyStarted = false;
  for (const b of parseBlocks(text)) {
    out.push(...docxBlock(b, bodyStarted, keepLines, L));
    if (b.kind === "p") bodyStarted = true;
    // A rule or a heading ends a passage, so the paragraph after it opens one —
    // no indent, the way the first paragraph of a chapter has none.
    if (b.kind === "hr" || b.kind === "h") bodyStarted = false;
  }
  return out;
}

/**
 * One markdown block as Word paragraphs.
 *
 * Uses the *same* parser the reading view does, so a heading is a heading and a
 * rule is a rule in both. Anything less and the file an agent opens quietly
 * disagrees with the screen the author approved it on.
 */
function docxBlock(b: Block, indent: boolean, keepLines: boolean, L: DocxLayout): string[] {
  // Books are set justified; ragged right is the manuscript convention.
  const justify = L.book;
  switch (b.kind) {
    case "hr":
      // The centred `#` standard manuscript format uses for a passage break;
      // `#` is an instruction to a typesetter, so a book prints `* * *`.
      // (Plain, or the tokenizer would read the asterisks as emphasis.)
      return [para(L.book ? plainRun("* * *") : runsFor("#"), { align: "center" }, L)];
    case "h":
      return [para(runsFor(b.text), { align: "center" }, L)];
    case "quote":
      return [para(runsFor(b.text), { indent: true, justify }, L)];
    case "ul":
      return b.items.map((it) => {
        const task = taskItem(it);
        const mark = task ? (task.done ? "☒ " : "☐ ") : BULLET_CHAR + " ";
        return para(runsFor(mark + (task ? task.text : it)), { indent: true, justify }, L);
      });
    case "ol":
      return b.items.map((it, i) => para(runsFor(String(i + 1) + ". " + it), { indent: true, justify }, L));
    default:
      // Kept line breaks are a `<w:br/>` inside the one paragraph, so a stanza
      // stays one block with its lines where the poet put them. Never justified.
      return keepLines
        ? [para(b.text.split("\n").map(runsFor).join("<w:r><w:br/></w:r>"), { indent: false }, L)]
        : [para(runsFor(b.text.replace(/\n/g, " ")), { indent, justify }, L)];
  }
}

/** Markdown taken out, for the plain-text export. */
const plain = (s: string): string => inlineTokens(s).map((t) => t.text).join("");
const BULLET_CHAR = "•";

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
</Types>`;

/** A book interior: a footer (the folio) and settings (mirror margins) instead of the header. */
const BOOK_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
</Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
</Relationships>`;

const BOOK_DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
</Relationships>`;

/**
 * Times New Roman for every format (Ray). Manuscripts: 12pt, double spaced
 * (`w:line="480"` auto). Books: the format's size, and its leading as an exact
 * line pitch, so the export sets the lines the estimate counts (auto would let
 * Word add the font's own spacing).
 */
function styles(L: DocxLayout): string {
  const sz = L.book ? Math.round(L.preset.size * 2) : 24;
  const spacing = L.book
    ? `<w:spacing w:after="0" w:line="${L.line}" w:lineRule="exact"/>`
    : '<w:spacing w:after="0" w:line="480" w:lineRule="auto"/>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr>
<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>
<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>
</w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr>${spacing}</w:pPr></w:pPrDefault>
</w:docDefaults>
</w:styles>`;
}

/**
 * Mirror margins (inside and outside swap on verso pages), for a book. No
 * hyphenation: the estimate (lib/pages) doesn't hyphenate, and the file sets
 * what the screen counted. Hyphenation is for later, in both at once.
 */
const BOOK_SETTINGS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:mirrorMargins/>
</w:settings>`;

/** A book's folio: the page number, centred at the foot. */
const BOOK_FOOTER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:p><w:pPr><w:spacing w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>
<w:r><w:fldChar w:fldCharType="begin"/></w:r>
<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>
<w:r><w:fldChar w:fldCharType="separate"/></w:r>
<w:r><w:t>1</w:t></w:r>
<w:r><w:fldChar w:fldCharType="end"/></w:r>
</w:p></w:ftr>`;

/** Surname / Title / page, top right of every page of the text (not the front matter). */
function header(surname: string, title: string): string {
  const label = esc(`${surname ? `${surname} / ` : ""}${title} / `);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:p><w:pPr><w:spacing w:line="240" w:lineRule="auto"/><w:jc w:val="right"/></w:pPr>
<w:r><w:t xml:space="preserve">${label}</w:t></w:r>
<w:r><w:fldChar w:fldCharType="begin"/></w:r>
<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>
<w:r><w:fldChar w:fldCharType="separate"/></w:r>
<w:r><w:t>1</w:t></w:r>
<w:r><w:fldChar w:fldCharType="end"/></w:r>
</w:p></w:hdr>`;
}

/** The page size and margins. With mirror margins (books), left is the inside. */
const pageGeometry = (L: DocxLayout): string =>
  `<w:pgSz w:w="${L.pageW}" w:h="${L.pageH}"/>` +
  `<w:pgMar w:top="${L.top}" w:right="${L.outside}" w:bottom="${L.bottom}" w:left="${L.inside}" w:header="${L.header}" w:footer="${L.footer}" w:gutter="0"/>`;

/**
 * The .docx, laid out in the project's Page setup format.
 *
 * Manuscript formats: standard manuscript format, 12pt Times, double spaced,
 * the format's paper and margins, half-inch paragraph indents, `#` for scene
 * breaks, a title block, and a running header. This is the export agents and
 * beta readers expect, and the one thing an Obsidian vault cannot produce.
 *
 * Book formats: a book interior (see `bookBody`).
 */
export function buildDocx(doc: StoryDoc, author: AuthorDetails): Uint8Array {
  const L = docxLayout(doc);
  const title = doc.projectTitle || "Untitled";
  const byline = bylineOf(author);
  const enc = new TextEncoder();
  const wrap = (body: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>${body}</w:body></w:document>`;

  if (L.book) {
    return zipStore([
      { name: "[Content_Types].xml", data: enc.encode(BOOK_CONTENT_TYPES) },
      { name: "_rels/.rels", data: enc.encode(ROOT_RELS) },
      { name: "word/document.xml", data: enc.encode(wrap(bookBody(doc, title, byline, L))) },
      { name: "word/_rels/document.xml.rels", data: enc.encode(BOOK_DOC_RELS) },
      { name: "word/styles.xml", data: enc.encode(styles(L)) },
      { name: "word/settings.xml", data: enc.encode(BOOK_SETTINGS) },
      { name: "word/footer1.xml", data: enc.encode(BOOK_FOOTER) },
    ]);
  }

  const surname = byline.split(/\s+/).slice(-1)[0] ?? "";
  const words = manuscriptWordCount(doc);
  // Submissions round the count; an exact figure reads as a word processor's
  // opinion rather than an author's.
  const rounded = words >= 1000 ? `${Math.round(words / 1000)},000` : String(words);

  const body: string[] = [];

  // Title page: contact block top left, single spaced, with the word count
  // level with its first line at the right margin (a right tab stop, which is
  // how Word puts two things on one line); title a third of the way down. No
  // author name is invented when none was given. Contact lines are written as
  // plain text, so an underscore in an email address stays an underscore.
  const count = `about ${rounded} words`;
  const [first, ...rest] = contactLines(author);
  if (first) {
    body.push(para(plainRun(first) + "<w:r><w:tab/></w:r>" + plainRun(count), { single: true, rightTab: true }, L));
    for (const line of rest) body.push(para(plainRun(line), { single: true }, L));
  } else {
    body.push(para(plainRun(count), { align: "right", single: true }, L));
  }
  for (let i = 0; i < 6; i++) body.push(para("", {}, L));
  body.push(para(runsFor(title), { align: "center" }, L));
  if (byline) body.push(para(plainRun(`by ${byline}`), { align: "center" }, L));

  const piece = isPiece(doc);
  // Where the front matter (title page, an anthology's contents) ends and the
  // text begins.
  let frontEnd = body.length;
  if (isAnthology(doc)) {
    // An anthology: a contents page, a page for each section heading, and each
    // piece on a new page under its own title, with its own line breaks.
    const entries = anthologyEntries(doc);
    body.push(para(plainRun("Contents"), { align: "center", pageBreakBefore: true }, L));
    body.push(para("", {}, L));
    for (const { c, opens } of entries) {
      if (opens) body.push(para(runsFor(opens), {}, L));
      body.push(para(runsFor(pieceTitle(c)), { indent: !!c.section?.trim() }, L));
    }
    frontEnd = body.length;
    for (const { c, opens, keepLines } of entries) {
      if (opens) body.push(para(runsFor(opens), { align: "center", pageBreakBefore: true }, L));
      body.push(para(runsFor(pieceTitle(c)), { align: "center", pageBreakBefore: true }, L));
      body.push(para("", {}, L));
      body.push(...chapterParagraphs(c.manuscript ?? "", keepLines, L));
    }
  } else {
    const heading = headings(doc);
    for (const c of writtenChapters(doc)) {
      // A piece starts its text under its own title rather than a chapter heading.
      body.push(para(runsFor(piece ? title : heading(c)), { align: "center", pageBreakBefore: true }, L));
      body.push(para("", {}, L));
      body.push(...chapterParagraphs(c.manuscript ?? "", !!doc.keepLineBreaks, L));
    }
  }

  // Two sections. The front matter has no header and no number; the text is
  // numbered from 1 on its first page, under Surname / Title / page, and
  // straight through from there, as standard manuscript format counts it
  // ("Page numbering begins with 1 on the second page of the manuscript (the
  // first page of actual text)": shunn.net/format/novel.html). lib/pages
  // `pagesBefore` counts the same way, so Continuous numbering on screen and
  // the file agree. With nothing written there is only the title page.
  const text = body.length > frontEnd;
  if (text) {
    const last = body[frontEnd - 1];
    const at = last.lastIndexOf("</w:pPr>");
    body[frontEnd - 1] = last.slice(0, at) + "<w:sectPr>" + pageGeometry(L) + "</w:sectPr>" + last.slice(at);
    // The section break starts the page; a page break as well would leave one blank.
    body[frontEnd] = body[frontEnd].replace("<w:pageBreakBefore/>", "");
  }
  const sectPr =
    "<w:sectPr>" +
    '<w:headerReference w:type="default" r:id="rId2"/>' +
    pageGeometry(L) +
    (text ? '<w:pgNumType w:start="1"/>' : '<w:titlePg w:val="true"/>') +
    "</w:sectPr>";

  return zipStore([
    { name: "[Content_Types].xml", data: enc.encode(CONTENT_TYPES) },
    { name: "_rels/.rels", data: enc.encode(ROOT_RELS) },
    { name: "word/document.xml", data: enc.encode(wrap(`${body.join("")}${sectPr}`)) },
    { name: "word/_rels/document.xml.rels", data: enc.encode(DOC_RELS) },
    { name: "word/styles.xml", data: enc.encode(styles(L)) },
    { name: "word/header1.xml", data: enc.encode(header(surname, title)) },
  ]);
}

/**
 * A book interior's body, as sections: the title page (title and byline only,
 * a third of the way down; no contact block or word count, which are submission
 * furniture), an anthology's contents, then one section per chapter or piece.
 * Each chapter section starts a new page, shows no folio on its opening page
 * (`titlePg`, as books do), and sinks its heading a quarter of the text block.
 * Page numbers start at 1 with the first chapter, and again with each one when
 * the format restarts them.
 *
 * Later (NOTES "Now or later"): odd-page chapter starts, running heads, front
 * matter, ornaments.
 */
function bookBody(doc: StoryDoc, title: string, byline: string, L: DocxLayout): string {
  const sections: string[][] = [];
  const titlePage: string[] = [para(runsFor(title), { align: "center", before: Math.round(L.textH / 3) }, L)];
  if (byline) titlePage.push(para(plainRun(byline), { align: "center" }, L));
  sections.push(titlePage);

  const opening = (heading: string): string[] => [
    para(runsFor(heading), { align: "center", ...(L.sink ? { before: L.sink } : {}) }, L),
    para("", {}, L),
  ];

  const piece = isPiece(doc);
  if (isAnthology(doc)) {
    const entries = anthologyEntries(doc);
    titlePage.push(para(plainRun("Contents"), { align: "center", pageBreakBefore: true }, L));
    titlePage.push(para("", {}, L));
    for (const { c, opens } of entries) {
      if (opens) titlePage.push(para(runsFor(opens), {}, L));
      titlePage.push(para(runsFor(pieceTitle(c)), { indent: !!c.section?.trim() }, L));
    }
    for (const { c, opens, keepLines } of entries) {
      // A section heading is a page of its own, and a section of its own, so
      // the piece after it opens a new section too: no folio on either opening
      // page, as books set a part title and the chapter that follows it. The
      // page is counted (lib/pages `bookPages` adds it to the estimate).
      if (opens) sections.push([para(runsFor(opens), { align: "center", ...(L.sink ? { before: L.sink } : {}) }, L)]);
      sections.push([...opening(pieceTitle(c)), ...chapterParagraphs(c.manuscript ?? "", keepLines, L)]);
    }
  } else {
    const heading = headings(doc);
    for (const c of writtenChapters(doc)) {
      sections.push([
        ...opening(piece ? title : heading(c)),
        ...chapterParagraphs(c.manuscript ?? "", !!doc.keepLineBreaks, L),
      ]);
    }
  }

  const sectPr = (i: number): string =>
    "<w:sectPr>" +
    (i > 0 ? '<w:footerReference w:type="default" r:id="rId4"/>' : "") +
    pageGeometry(L) +
    (i === 1 || (i > 1 && L.restart) ? '<w:pgNumType w:start="1"/>' : "") +
    '<w:titlePg w:val="true"/>' +
    "</w:sectPr>";

  // A section ends with its properties in its last paragraph; the last one's
  // go at the end of the body.
  return (
    sections
      .map((paras, i) => {
        if (i === sections.length - 1) return paras.join("") + sectPr(i);
        const last = paras[paras.length - 1];
        const at = last.lastIndexOf("</w:pPr>");
        return paras.slice(0, -1).join("") + last.slice(0, at) + sectPr(i) + last.slice(at);
      })
      .join("")
  );
}
