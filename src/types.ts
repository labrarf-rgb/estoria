/**
 * Estoria document model.
 *
 * The entire project is one serializable JSON object (`StoryDoc`). It is what we
 * auto-save to browser storage, what the user exports as a project file, and
 * what a future cloud backend would persist. Keep it plain-data and versioned.
 *
 * Multi-book: the active book's board lives at the top level (`chapters`,
 * `links`, `storyNotes`) so the canvas components stay simple; inactive books
 * are stashed in `bookData` and swapped in when you switch books.
 */

export const SCHEMA_VERSION = 9;

/**
 * Story-causality link type - the "but / therefore / and" method.
 *
 * `"none"` (v9) is the opt-out: two scenes are still connected and still
 * ordered, but the seam between them makes no causal claim. It exists because
 * every other value asserts something about the relationship, so before v9 a
 * seam the *app* opened (a reorder, a scene pulled out of a run) had to invent
 * a "therefore" the writer never chose. `"none"` is what those seams get now.
 *
 * **The web app no longer shows or sets these (2026-10-13).** Every seam draws
 * as a plain line, new seams are `"none"`, and markdown neither writes nor
 * reads the tags. The field stays in the document, so labels already in a file
 * survive and the phone, which still reads them, is not broken.
 */
export type ConnType = "therefore" | "but" | "and" | "none";

/**
 * What a pinnable resource *is*. `TODO` arrived in schema v6 — a checklist that
 * lives in the same shared pool as notes and images, so it can be pinned to a
 * chapter or a world entry exactly like they can.
 */
export type RefKind = "IMAGE" | "NOTE" | "TODO";

/** One line of a `TODO` asset's checklist. */
export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
}

/**
 * A pinned reference on a chapter or world entry. Since schema v5 a ref is a
 * pure *link* to a shared `Asset` — it carries no content of its own, so the
 * asset is the single source of truth and can never go stale in a stashed
 * book/version we don't cheaply sweep. Content edits go through `updateAsset`;
 * a ref only records "this asset is pinned here" (`id` is the link's own id,
 * unique within its list, so the same asset can be pinned once per location).
 */
export interface PinnedRef {
  id: string;
  assetId: string;
}

/** A shared, book-level note, image or checklist that can be linked into many chapters. */
export interface Asset {
  id: string;
  kind: RefKind;
  label: string;
  body?: string;
  src?: string;
  /** Checklist lines — `TODO` assets only. */
  items?: TodoItem[];
  /**
   * Archived: retired from the shared library. See the shared archive rule on
   * `Character.archived` — the pins this asset already has are **kept**, and
   * render dimmed wherever they sit.
   *
   * ⚠️ The rule changed in v8. Under v6/v7 archiving unpinned the asset
   * everywhere first, so an archived asset was attached to nothing by
   * construction and readers were told they could assume that. They no longer
   * can: a v8 doc can hold an archived asset with live pins.
   */
  archived?: boolean;
}

/**
 * A named draft / version of the story. Which one is "main" is a movable
 * pointer (`mainDraftId`), not this id — see the note on `MAIN_DRAFT_ID`.
 */
export interface DraftVersion {
  id: string;
  name: string;
}

/**
 * The full board contents of one draft version — a standalone fork. Creating a
 * version deep-copies the active board, so versions diverge freely and edits
 * never leak between them. The active version's content lives at the top level
 * (`chapters`/`links`/`storyNotes`); inactive versions are stashed in
 * `draftData`, mirroring how inactive books are stashed in `bookData`.
 */
export interface VersionData {
  chapters: Chapter[];
  links: ChapterLink[];
  storyNotes: string;
}

export type ChapterStatus = "done" | "draft" | "idea";

/**
 * The shared archive rule (v8), for characters, world entries and assets alike.
 *
 * Archiving retires a record from its roster/library and from every picker, so
 * nothing new can be attached to it — but it leaves everything it is *already*
 * attached to exactly as it was. A chapter still remembers the character it
 * cast, the world entry it referenced, the note it pinned; those attachments
 * just render dimmed and marked "archived". Restoring is therefore always
 * lossless, which is what makes archiving a low-stakes move rather than a soft
 * delete.
 *
 * This is deliberately *not* how it worked before v8 — see `Asset.archived`.
 */
export interface Character {
  id: string;
  name: string;
  role: string; // Protagonist, Antagonist, Ally, ...
  type: string; // archetype: Hero, Shadow, Trickster, ...
  initials: string;
  color: string; // oklch() string used for the avatar chip
  desc: string;
  bio: string;
  traits: string[];
  goals: string[];
  motivations: string;
  want: string;
  need: string;
  notes: string;
  /** Retired from the roster; existing castings are kept. See the rule above. */
  archived?: boolean;
}

/**
 * How two characters relate (`lib/relationships.ts`). One record per pair, in
 * the series bible beside `characters`, so it is shared by every book and
 * version. The pair is unordered: (a, b) and (b, a) are the same pair, and a
 * second record for it is dropped on read.
 */
export interface Relationship {
  id: string;
  /** Character ids, a !== b. Which is `a` only decides which view is which. */
  a: string;
  b: string;
  /** A `RelationshipKind` id. Missing, or naming no kind, reads as "No kind". */
  kind?: string;
  /** The writer's words for it: "former mentor", "sisters". */
  label?: string;
  /** How a sees b. */
  aView?: string;
  /** How b sees a. */
  bView?: string;
  notes?: string;
}

/**
 * A kind of relationship. The project's own list: it starts as the starter set
 * (`STARTER_KINDS`) and the writer renames, recolors, adds and removes.
 */
export interface RelationshipKind {
  id: string;
  name: string;
  /** One of the ten chart swatches, 1-10 (`--sw-1`... in index.css). */
  color: number;
}

/** Where a character was dragged on the relationship chart: fractions (0-1) of its width and height. */
export interface ChartPos {
  x: number;
  y: number;
}

export type WorldCategory = "Place" | "Faction" | "Lore" | "Event";
export interface WorldEntry {
  id: string;
  cat: WorldCategory;
  name: string;
  desc: string;
  notes: string;
  refs: PinnedRef[];
  /** Retired from the world list; existing chapter references are kept. */
  archived?: boolean;
}

export type BookStatus = "drafting" | "planned" | "idea";

/** A project that is not a plain book. See `StoryDoc.form`. */
export type ProjectForm = "piece" | "anthology";
/** What a single piece is. See `StoryDoc.kind`. */
export type PieceKind = "story" | "essay" | "poem" | "other";
/** What an expanded piece became. See `StoryDoc.grownInto`. */
export type GrownInto = "work" | "collection";
/** The change of form a saved copy was taken before. */
// Lower-case letters only: the reason is written into the saved copy's file
// name, and the Android app matches `-saved-[a-z]+-`.
export type SavedCopyReason = "expand" | "collapse" | "series" | "merge" | "anthology" | "book" | "bringin" | "takeout" | "tabs";
export interface SavedCopyInfo {
  reason: SavedCopyReason;
  /** ISO 8601. */
  savedAt: string;
  /** The project it was copied from, for "saved from …" wording. */
  fromId: string;
  /**
   * The file this copy was also written to in the Estoria folder, once that
   * write succeeded. Only a copy with a file there is ever trimmed from the
   * browser (`savedCopiesToTrim`), so trimming never removes the last copy.
   */
  file?: string;
}

/** Series-level metadata for a book. The board itself lives in BookData. */
export interface BookMeta {
  id: string;
  title: string;
  subtitle: string;
  status: BookStatus;
  /** One-paragraph synopsis. */
  premise: string;
  /** The arc this book carries. */
  arc: string;
  /** Free-form notes shown on the series map card. */
  notes?: string;
  /** Optional cover image (data URL). */
  coverSrc?: string;
  /** Position on the series map canvas. */
  x: number;
  y: number;
}

/**
 * A connector between two books on the series map. Plain (not therefore/but/and);
 * multiple links between the same pair are allowed, each with an optional label.
 */
export interface BookLink {
  id: string;
  fromId: string;
  toId: string;
  label?: string;
}

/** The editable board contents of a single book. Drafts/versions are per book. */
export interface BookData {
  chapters: Chapter[];
  links: ChapterLink[];
  storyNotes: string;
  drafts: DraftVersion[];
  activeDraftId: string;
  /** Which version this book treats as canonical. Movable; see `MAIN_DRAFT_ID`. */
  mainDraftId: string;
  /** Stashed boards for this book's inactive versions, keyed by draft id. */
  draftData: Record<string, VersionData>;
}

/** A free position on a canvas. */
export interface Vec2 {
  x: number;
  y: number;
}

/** A chapter that shows its name instead of a number (`lib/chapterRoles.ts`). */
export type ChapterRole = "prologue" | "interlude" | "coda" | "epilogue";

export interface Chapter {
  id: string;
  num: number;
  act: number;
  status: ChapterStatus;
  title: string;
  /**
   * Absent means an ordinary, numbered chapter. A value this build doesn't know
   * is kept and shown as a chapter. No `SCHEMA_VERSION` bump: the Android app
   * carries it through as an unknown key.
   */
  role?: ChapterRole;
  summary?: string;
  /** Chapter-level notes (separate from pinned references). */
  notes?: string;
  /**
   * Words in this chapter. Historically hand-typed and meaning *planned*; once
   * the chapter has prose it is a **cache of the real count**, recomputed from
   * `manuscript` and written back. Deliberately still a stored field — eight
   * places read it (board, rail, toolbar, series map, export header, markdown
   * export, importer), and deriving at those call sites instead would put a
   * manuscript scan inside every render.
   */
  words: number;
  /**
   * The hand-set goal for this chapter, kept apart from `words` because that
   * field used to mean *planned* — the AI import prompt literally says "estimate
   * from scene length" — and auto-updating it would silently redefine it as
   * *actual*. The gap between the two is the most motivating number a planning
   * tool can show, so it is worth the extra field. Absent until set; the first
   * time a manuscript appears, an existing hand-typed `words` is promoted here
   * (`withManuscript`) — on that transition only, never on a later recount.
   */
  target?: number;
  /** Board position. */
  x: number;
  y: number;
  /** Slight rotation applied by auto-arrange for a hand-laid feel. */
  rot?: number;
  /** Character ids appearing in this chapter. */
  chars: string[];
  /** World-entry ids referenced in this chapter. */
  worldRefs?: string[];
  /**
   * The chapter's prose, as markdown — one string, **not divided by the
   * scenes**. An earlier design separated them with `***` thematic breaks and
   * kept prose and beats in step; it was dropped, because the app *seeded*
   * those breaks and a fresh nine-scene chapter opened on eight rows of `***`
   * with nothing between them. So a `***` here is a plain thematic break
   * meaning nothing more than it says, a chapter may hold any number of them or
   * none, and adding, deleting or reordering a beat leaves every word where it
   * is. See docs/SPECS.md §4 ("The beats are a guide, not a structure") — and
   * do not reintroduce the coupling without reading it first.
   *
   * Absent until the chapter is written in. Optional on purpose: that is what
   * every existing document already has, so this field needs no
   * `SCHEMA_VERSION` bump and is not a cross-app event — it rides through the
   * Android app's unknown-key passthrough untouched (SPECS.md §6).
   */
  manuscript?: string;
  /**
   * **Anthology pieces only** (`StoryDoc.form === "anthology"`; see
   * `lib/piece.ts`). This piece's kind, read instead of the project's. Absent
   * means the project's `kind`. Ignored in an ordinary book, so a book's
   * chapters never carry it.
   */
  kind?: PieceKind;
  /** Anthology pieces only: this piece's line breaks. Absent means the project's. */
  keepLineBreaks?: boolean;
  /**
   * Anthology pieces only: the section this piece sits in ("One: Harbor"). Set
   * on **every** piece of the section, so moving a piece never changes another
   * piece's section. A section is a run of consecutive pieces sharing the name;
   * absent means no section. Lives on the chapter, not on `VersionData`, because
   * the phone only passes new board-level keys through after an update.
   */
  section?: string;
  /** Scene beats, in order. */
  scenes: string[];
  /**
   * Link type between scene i and i+1 (length = scenes.length - 1).
   *
   * Positional: a link is the *gap* between two adjacent scenes, never a
   * property of either scene, so moving a scene never carries its links along.
   * A missing entry reads as `"none"` — an unlabeled seam, not a causal one.
   */
  sceneLinks: ConnType[];
  /**
   * Scene-node positions inside the detail canvas, for the **expanded** scene
   * flow. The canvas has two sizes, and each remembers its own layout — see
   * `scenePosCompact`.
   */
  scenePos?: Vec2[];
  /**
   * Scene-node positions for the **collapsed** scene flow (v6). The two modes
   * fit different column counts, so one shared layout meant toggling had to
   * re-arrange, which threw away how the scenes had been laid out. Keeping a
   * layout per mode is what makes the arrangement survive a toggle.
   *
   * The web dropped the collapsed size on 2026-11-26 but still writes this
   * (estimated for the old 980px canvas) so the file format is unchanged: the
   * phone carries it and older web builds read it. See `scenePosBoth`.
   */
  scenePosCompact?: Vec2[];
  refs: PinnedRef[];
}

/** Page numbers that start again at 1 in each chapter, or run on through the book. */
export type PageNumbering = "chapter" | "book";

/**
 * A project's page setup, as stored (`StoryDoc.pageSetup`). Every field is
 * optional; `pageSetupOf` in `lib/pages.ts` fills in the defaults. `preset` is
 * kept as written even when this app does not know it (a format added by a
 * newer version), and read as the default.
 */
export interface PageSetup {
  /** Show page counts and markers. Absent means shown. */
  show?: boolean;
  /** A format id from `PRESETS` in `lib/pages.ts`. */
  preset?: string;
  numbering?: PageNumbering;
  /** Fields a newer app writes, kept as written so a round trip doesn't lose them. */
  [extra: string]: unknown;
}

/**
 * What standard manuscript format puts at the top left of a title page. Every
 * field is optional; a missing one is simply left off the page.
 */
export interface AuthorContact {
  /** The name contracts and cheques go to, when it differs from the byline. */
  legalName?: string;
  /** Postal address, one line per line. */
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
}

/**
 * The byline and the contact block together: the shape the author editor and
 * the saved default both use. On a project it is split across `author` and
 * `authorContact`, so `author` keeps meaning what it always has.
 */
export interface AuthorDetails extends AuthorContact {
  byline?: string;
}

/** A connector between two chapters on the board. */
export interface ChapterLink {
  fromId: string;
  toId: string;
  type: ConnType;
}

export interface StoryDoc {
  schemaVersion: number;
  id: string;
  projectTitle: string;
  /**
   * Who wrote it: the name on the byline, a pen name if the writer uses one.
   * Used by the standard-manuscript-format export for the byline and the
   * running header, and no name is invented when it is absent. Optional, so
   * every existing document already has the shape; no `SCHEMA_VERSION` bump.
   *
   * Each project carries its own copy. New projects are seeded from the
   * writer's saved default (`authorDefault` in the store, this browser only),
   * which is what lets one project use a different pen name.
   */
  author?: string;
  /**
   * The contact block for the manuscript's title page. Optional and
   * field-by-field optional, like `author`, and passed through untouched by the
   * Android app's unknown-key handling, so no schema bump. See `lib/author.ts`.
   */
  authorContact?: AuthorContact;
  seriesMode: boolean;

  /**
   * The project's form, when it is not a book. `"piece"` is a **single piece**:
   * one work with no chapters (a short story, an essay, a poem). Absent means a
   * book, or a series when `seriesMode` is on — which is every document written
   * before single pieces existed, so the field is optional and needs no
   * `SCHEMA_VERSION` bump. The Android app keeps it through its top-level
   * unknown-key passthrough, and shows a piece as a book with one chapter.
   *
   * **A piece is still one chapter underneath.** Its scenes, prose, cast, pins
   * and versions live on `chapters[0]` exactly as a chapter's do, so every
   * feature a chapter has, a piece has, and turning one into the other moves
   * nothing. See `lib/piece.ts`.
   */
  form?: ProjectForm;
  /**
   * What kind of writing this is. A label: it changes what the parts are
   * called (scenes, sections, stanzas) and a few defaults, never which
   * features exist. Kept when a piece is expanded into a book, so a poem that
   * grows keeps calling its parts stanzas. Absent means a story.
   */
  kind?: PieceKind;
  /**
   * What an expanded piece grew into, asked when it expands: one longer work
   * (a novel, a long poem) or a collection. A label only, read by `formLabel`.
   */
  grownInto?: GrownInto;
  /**
   * Keep single line breaks in the prose as typed, instead of joining them into
   * the paragraph the way markdown does. On by default for a poem. Applies to
   * the reading view and every manuscript export.
   */
  keepLineBreaks?: boolean;
  /**
   * Page setup: the format the project's pages are estimated in and the .docx
   * is laid out in (`lib/pages.ts`). Optional and written only once the writer
   * changes something, so a file without it reads as the defaults (Standard
   * Manuscript Format (CA), restart each chapter, page details shown) and an
   * old file is byte-for-byte unchanged until then. Top level, so the Android
   * app keeps it through its unknown-key passthrough.
   */
  pageSetup?: PageSetup;
  /**
   * Set only on a **saved copy**: the project as it was just before it changed
   * form, kept so the change can be walked back by opening the copy. A saved
   * copy lives in the projects library like any project, but is listed apart
   * and is never the one being worked on. Opening it clears this field.
   */
  savedCopy?: SavedCopyInfo;

  /**
   * ISO 8601 stamp of the last *file* write (export/backup/sync), shared with
   * the Android app. Display only — cross-app conflict detection uses content
   * fingerprints, never clocks (see docs/SPECS.md §8 "Cross-app Sync").
   * Absent on docs that have never been written to a file.
   */
  modifiedAt?: string;

  /**
   * The Pace word log and its settings (`lib/paceLog.ts`). Optional, so a file
   * without it is a project nobody has written in since it arrived. Lives in the
   * file so the history travels wherever the project does: Drive, every
   * browser, the phone. **Grow-only**: see `PaceLog`.
   */
  pace?: PaceLog;

  /**
   * Proofread marks and the File switch (`lib/proofread.ts`). Optional, so a
   * project never proofread is byte-for-byte unchanged. Top level, so it merges
   * mark by mark and never makes a chapter differ. See `ProofLog`.
   */
  proofread?: ProofLog;

  // Drafts / versions (per book; these describe the active book, like
  // `chapters` below). Each version is a standalone fork of the board.
  drafts: DraftVersion[];
  activeDraftId: string;
  /** Which version the active book treats as canonical (movable). */
  mainDraftId: string;

  // Series bible, shared across all books.
  characters: Character[];
  world: WorldEntry[];
  assets: Asset[];

  /**
   * Character relationships and their chart (`lib/relationships.ts`). All
   * optional, no schema bump: a file without them has no relationships, the
   * starter kinds and nobody moved on the chart. The Android app carries them
   * untouched (top-level extras) without showing them.
   */
  relationships?: Relationship[];
  /** Absent means the starter kinds; an empty list means no kinds at all. */
  relationshipKinds?: RelationshipKind[];
  /** Character id to where it was dragged. Only moved characters have one; the rest sit on the ring. */
  relationshipLayout?: Record<string, ChartPos>;

  // Books.
  books: BookMeta[];
  bookLinks: BookLink[];
  activeBookId: string;

  // Active book + active version working set (top-level for simple canvas
  // components).
  chapters: Chapter[];
  links: ChapterLink[];
  storyNotes: string;

  // Stashed boards for the active book's inactive versions, keyed by draft id.
  draftData: Record<string, VersionData>;

  // Stashed boards for inactive books, keyed by book id.
  bookData: Record<string, BookData>;
}

/**
 * One device's net words on one day, and when it last changed (epoch ms).
 * `at` is what lets two copies of the file be merged without asking: the newer
 * cell wins. It is never used to order anything else.
 */
export interface PaceCell {
  n: number;
  at: number;
}

/**
 * How the writer means to get there. The target is not stored: it is the sum
 * of the chapters' targets (`projectTarget` in `lib/paceLog.ts`), so changing
 * a chapter's target moves the dates.
 */
export interface PaceSettings {
  /** `YYYY-MM-DD`, local. Tracking since, the start of the measured window. */
  startDate: string;
  /** `YYYY-MM-DD`, local. Optional due date. */
  deadline?: string;
  goal: { sessionsPerWeek: number; perSession: number };
  /** Where the what-if lever is parked, in days a week. */
  whatIf?: number;
  /** Last change, epoch ms. The newer settings win a merge. */
  at: number;
}

/**
 * The Pace word log, stored in the project file (`StoryDoc.pace`).
 *
 * `days[day][device]`: each device writes only its own cell for a day, so two
 * devices writing on the same day never touch the same cell, and a day's words
 * are the sum of its cells. Device keys are `web-…` and `android-…` (one per
 * browser or phone), and `pace` for days brought in from a Pace backup.
 *
 * **Grow-only.** Every document that arrives (a pull, a conflict choice, a
 * restore, opening from Drive) is merged cell by cell with the one already here,
 * newer `at` winning, and a cell missing from one side is never a deletion. So
 * an older app that drops this field, or an old backup, can never erase history.
 * A correction is a newer cell, never a removal.
 */
export interface PaceLog {
  settings?: PaceSettings;
  days: Record<string, Record<string, PaceCell>>;
  draft?: PaceDraft;
}

/**
 * Whether the writer has declared the draft finished (`lib/paceLog.ts`). The
 * block is replaced whole and the newer `at` wins a merge, like settings. It is
 * never removed: reopening writes a newer block without `doneOn`, because a
 * removal would be undone by any older copy that still had "done".
 */
export interface PaceDraft {
  /** `YYYY-MM-DD`, local. The day the draft was marked done; absent means open. */
  doneOn?: string;
  /**
   * `YYYY-MM-DD`, local. When the goal pace would have reached the target,
   * counted from the start date, frozen at done because revisions afterwards
   * move both the book's total and its target.
   */
  goalOn?: string;
  /** Last change, epoch ms. The newer block wins a merge. */
  at: number;
}

/**
 * Where a mark points: a chapter and one of its blocks (`scanBlocks`, so "Keep
 * line breaks" moves nothing). `text` is the block's opening, which finds it
 * again after the prose has moved; `pos` is its index when last seen.
 */
export interface ProofAnchor {
  ch: string;
  pos: number;
  text: string;
  /** Last time the anchor itself was written, epoch ms. A refresh moves only this. */
  at: number;
}

/**
 * One place or flag. `at` is when the writer set or removed it, and the newer
 * one wins a merge; only between equal `at` does the newer anchor count, so
 * editing near a mark never beats a newer mark. Removal is a newer cell with
 * `gone`, never a deletion.
 */
export interface ProofMark {
  at: number;
  anchor: ProofAnchor;
  gone?: true;
}

/** A "come back to this" flag. It names its book and version: chapter ids survive a version fork. */
export interface ProofFlag extends ProofMark {
  book: string;
  draft: string;
}

/**
 * The proofread record (`StoryDoc.proofread`), merged cell by cell like
 * `PaceLog`: the switch, one place per book and version, any number of flags.
 */
export interface ProofLog {
  view?: { on: boolean; at: number };
  /** `places[bookId][draftId]`. */
  places?: Record<string, Record<string, ProofMark>>;
  /** By flag id. */
  flags?: Record<string, ProofFlag>;
}

/**
 * The id every book's first version is seeded with, and the default value of
 * `mainDraftId` for documents written before the pointer existed. It is only a
 * seed: which version is *main* is whatever `mainDraftId` points at, so never
 * compare against this constant to answer "is this the main version?" — read
 * the pointer (or `resolveMainDraftId` when the data may be untrusted).
 */
export const MAIN_DRAFT_ID = "main";
