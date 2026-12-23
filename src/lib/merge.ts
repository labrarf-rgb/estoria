import type {
  Asset,
  BookData,
  Chapter,
  ChapterLink,
  Character,
  DraftVersion,
  StoryDoc,
  VersionData,
  WorldEntry,
} from "@/types";
import { MAIN_DRAFT_ID } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import { STARTER_KINDS } from "@/lib/relationships";
import { inOrder, isAnthology, renumber } from "@/lib/anthology";
import type { DiffItem, DocDiff, Side } from "@/lib/sync";

/**
 * Per-entity conflict merge — the "later evolution" the Cross-app Sync contract
 * left open (docs/SPECS.md §8, "Conflicts (v1)").
 *
 * A merge is the local copy with individual units swapped for the file's. Every
 * unit is one entry in the `DocDiff` the conflict dialog is already showing, so
 * a choice is `{ [addressKey]: "mine" | "theirs" }` and an absent key means
 * "mine". Choosing nothing therefore reproduces keep-mine exactly, which is what
 * makes the merge safe to default into.
 *
 * Two rules do the real work:
 *
 * 1. **Boards are addressed by book, not by slot.** The active book's board sits
 *    at the top level and every other book's is stashed in `bookData` — and the
 *    two copies can disagree about which book is active. So a merge pulls both
 *    documents apart into per-book boards, applies the choices there, and only
 *    then decides which book ends up on top.
 * 2. **References are closed over.** Keep a chapter from the file and it may cast
 *    a character this copy has never seen. Rather than write a dangling id (the
 *    bug class SPECS §9 item 5 records), the record it points at is brought in
 *    too, and `MergeResult.carried` names every one so the user is told before
 *    they commit rather than after.
 */

// ---- Per-book boards ----------------------------------------------------------------

interface BookVersions {
  drafts: DraftVersion[];
  mainDraftId: string;
  draftData: Record<string, VersionData>;
}

interface Boards {
  chapters: Map<string, Chapter[]>;
  links: Map<string, ChapterLink[]>;
  notes: Map<string, string>;
  versions: Map<string, BookVersions>;
  activeDraftId: Map<string, string>;
}

/** An untouched board for a book that arrived without one. */
function emptyBoard(): BookData {
  return {
    chapters: [],
    links: [],
    storyNotes: "",
    drafts: [{ id: MAIN_DRAFT_ID, name: "Main draft" }],
    activeDraftId: MAIN_DRAFT_ID,
    mainDraftId: MAIN_DRAFT_ID,
    draftData: {},
  };
}

/** Pull a document apart into one board per book, wherever that board lived. */
function boardsOf(doc: StoryDoc): Boards {
  const b: Boards = {
    chapters: new Map(),
    links: new Map(),
    notes: new Map(),
    versions: new Map(),
    activeDraftId: new Map(),
  };
  const put = (id: string, board: Omit<BookData, "activeDraftId"> & { activeDraftId: string }) => {
    if (b.chapters.has(id)) return; // the active book wins over a stale stash
    b.chapters.set(id, board.chapters);
    b.links.set(id, board.links);
    b.notes.set(id, board.storyNotes);
    b.versions.set(id, {
      drafts: board.drafts,
      mainDraftId: board.mainDraftId,
      draftData: board.draftData,
    });
    b.activeDraftId.set(id, board.activeDraftId);
  };
  put(doc.activeBookId, {
    chapters: doc.chapters,
    links: doc.links,
    storyNotes: doc.storyNotes,
    drafts: doc.drafts,
    activeDraftId: doc.activeDraftId,
    mainDraftId: doc.mainDraftId,
    draftData: doc.draftData,
  });
  for (const [id, bk] of Object.entries(doc.bookData)) put(id, bk);
  return b;
}

/** Put the boards back together, with `activeBookId` deciding what sits on top. */
function recompose(
  shell: StoryDoc,
  boards: Boards,
  activeBookId: string,
  stashed: Record<string, BookData>
): StoryDoc {
  // Starts from the board already stashed for this book, so a BookData field
  // this function doesn't name rides through instead of being dropped.
  const board = (id: string): BookData => ({
    ...stashed[id],
    chapters: boards.chapters.get(id) ?? [],
    links: boards.links.get(id) ?? [],
    storyNotes: boards.notes.get(id) ?? "",
    ...(boards.versions.get(id) ?? {
      drafts: emptyBoard().drafts,
      mainDraftId: MAIN_DRAFT_ID,
      draftData: {},
    }),
    activeDraftId: boards.activeDraftId.get(id) ?? MAIN_DRAFT_ID,
  });

  const active = board(activeBookId);
  const bookData: Record<string, BookData> = {};
  // Every book that isn't on top keeps its board stashed. Boards whose book
  // record was dropped are kept too: they are inert without a `BookMeta`, and
  // discarding them would silently delete chapters along with a checkbox.
  for (const id of boards.chapters.keys()) {
    if (id === activeBookId) continue;
    bookData[id] = board(id);
  }

  return {
    ...shell,
    activeBookId,
    chapters: active.chapters,
    links: active.links,
    storyNotes: active.storyNotes,
    drafts: active.drafts,
    activeDraftId: active.activeDraftId,
    mainDraftId: active.mainDraftId,
    draftData: active.draftData,
    bookData,
  };
}

// ---- Choices -------------------------------------------------------------------------

/** Which side each addressable difference is taken from. Absent = `"mine"`. */
export type MergeChoices = Record<string, Side>;

/** A record brought in so a kept entity's reference doesn't dangle. */
export interface CarriedRef {
  kind: "character" | "world entry" | "shared asset" | "relationship kind";
  name: string;
}

export interface MergeResult {
  doc: StoryDoc;
  /** Records pulled in to keep references whole. */
  carried: CarriedRef[];
  /** How many units the user took from the file. */
  fromFile: number;
}

const sideOf = (choices: MergeChoices, item: DiffItem): Side => choices[item.key] ?? "mine";

/** Replace or append `rec` in a list matched by id, preserving existing order. */
function upsert<T extends { id: string }>(list: T[], rec: T): T[] {
  const i = list.findIndex((x) => x.id === rec.id);
  if (i === -1) return [...list, rec];
  const out = list.slice();
  out[i] = rec;
  return out;
}

/**
 * Put the records `ref` also has into `ref`'s order. They fill the slots they
 * already hold, so a record only this list has stays exactly where it is.
 * Returns the same array when nothing moves.
 */
export function followOrder<T extends { id: string }>(list: T[], ref: Array<{ id: string }>): T[] {
  const rank = new Map(ref.map((x, i) => [x.id, i]));
  const shared = list.filter((x) => rank.has(x.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  let k = 0;
  const next = list.map((x) => (rank.has(x.id) ? shared[k++] : x));
  return next.every((x, i) => x === list[i]) ? list : next;
}

const removeById = <T extends { id: string }>(list: T[], id: string): T[] =>
  list.filter((x) => x.id !== id);

// ---- The merge -----------------------------------------------------------------------

/**
 * Build the merged project from a set of per-unit side choices.
 *
 * Pure and cheap enough to run on every toggle, so the dialog can show the real
 * consequences (including `carried`) before anything is written. The result is
 * put through `normalizeDoc`, so a merge can never produce a document the app
 * wouldn't accept from a file.
 */
export function mergeDocs(
  mine: StoryDoc,
  theirs: StoryDoc,
  diff: DocDiff,
  choices: MergeChoices
): MergeResult {
  const mineBoards = boardsOf(mine);
  const theirsBoards = boardsOf(theirs);

  // Start as a copy of the local document, then swap in what was chosen.
  const boards: Boards = {
    chapters: new Map(mineBoards.chapters),
    links: new Map(mineBoards.links),
    notes: new Map(mineBoards.notes),
    versions: new Map(mineBoards.versions),
    activeDraftId: new Map(mineBoards.activeDraftId),
  };
  let characters = mine.characters;
  let world = mine.world;
  let assets = mine.assets;
  let books = mine.books;
  let projectTitle = mine.projectTitle;
  let author = mine.author;
  let authorContact = mine.authorContact;
  let bookLinks = mine.bookLinks;
  let seriesMode = mine.seriesMode;
  let activeBookId = mine.activeBookId;
  let form: Pick<StoryDoc, "form" | "kind" | "grownInto" | "savedCopy"> = {
    form: mine.form,
    kind: mine.kind,
    grownInto: mine.grownInto,
    savedCopy: mine.savedCopy,
  };
  let keepLineBreaks = mine.keepLineBreaks;
  let pageSetup = mine.pageSetup;
  let relationships = mine.relationships ?? [];
  let relationshipKinds = mine.relationshipKinds;
  let relationshipLayout = mine.relationshipLayout;
  // Order units are applied last, once every record taken or carried in is in
  // the lists, so the file's order can place those too.
  const takeOrder = { characters: false, world: false, assets: false, pieces: false };
  let fromFile = 0;

  // A piece and a book can't be merged part by part (a book's chapters taken
  // into a piece would make a piece with N chapters). The dialog offers
  // keep-one only in that case; this is the backstop.
  if (diff.mergeBlocked) throw new Error(diff.mergeBlocked);

  for (const section of diff.sections) {
    for (const item of section.items) {
      if (sideOf(choices, item) !== "theirs") continue;
      fromFile++;
      const a = item.addr;

      if (a.kind === "chapter") {
        const from = theirsBoards.chapters.get(a.bookId) ?? [];
        const into = boards.chapters.get(a.bookId) ?? [];
        const incoming = from.find((c) => c.id === a.id);
        boards.chapters.set(
          a.bookId,
          incoming ? upsert(into, incoming) : removeById(into, a.id)
        );
        continue;
      }

      if (a.kind === "relationship") {
        const incoming = (theirs.relationships ?? []).find((r) => r.id === a.id);
        relationships = incoming ? upsert(relationships, incoming) : removeById(relationships, a.id);
        continue;
      }

      if (a.kind === "character" || a.kind === "world" || a.kind === "asset" || a.kind === "book") {
        const pools = {
          character: [theirs.characters, characters] as const,
          world: [theirs.world, world] as const,
          asset: [theirs.assets, assets] as const,
          book: [theirs.books, books] as const,
        };
        const [source, current] = pools[a.kind];
        const incoming = (source as Array<{ id: string }>).find((x) => x.id === a.id);
        const next = incoming
          ? upsert(current as Array<{ id: string }>, incoming)
          : removeById(current as Array<{ id: string }>, a.id);
        if (a.kind === "character") characters = next as Character[];
        else if (a.kind === "world") world = next as WorldEntry[];
        else if (a.kind === "asset") assets = next as Asset[];
        else books = next as StoryDoc["books"];
        continue;
      }

      switch (a.unit) {
        case "title":
          projectTitle = theirs.projectTitle;
          break;
        case "author":
          author = theirs.author;
          authorContact = theirs.authorContact;
          break;
        case "storyNotes":
          for (const [id, text] of theirsBoards.notes) boards.notes.set(id, text);
          break;
        case "connections":
          for (const [id, links] of theirsBoards.links) boards.links.set(id, links);
          break;
        case "versions":
          for (const [id, v] of theirsBoards.versions) boards.versions.set(id, v);
          break;
        case "seriesMap":
          bookLinks = theirs.bookLinks;
          break;
        case "view":
          seriesMode = theirs.seriesMode;
          activeBookId = theirs.activeBookId;
          for (const [id, draftId] of theirsBoards.activeDraftId) {
            boards.activeDraftId.set(id, draftId);
          }
          break;
        case "form":
          form = {
            form: theirs.form,
            kind: theirs.kind,
            grownInto: theirs.grownInto,
            savedCopy: theirs.savedCopy,
          };
          break;
        case "lineBreaks":
          keepLineBreaks = theirs.keepLineBreaks;
          break;
        case "pageSetup":
          pageSetup = theirs.pageSetup;
          break;
        case "charOrder":
          takeOrder.characters = true;
          break;
        case "worldOrder":
          takeOrder.world = true;
          break;
        case "libraryOrder":
          takeOrder.assets = true;
          break;
        case "pieceOrder":
          takeOrder.pieces = true;
          break;
        case "relKinds":
          relationshipKinds = theirs.relationshipKinds;
          break;
        case "relLayout":
          relationshipLayout = theirs.relationshipLayout;
          break;
      }
    }
  }

  // A board only exists for books one side had; make sure every kept book has one.
  for (const b of books) {
    if (boards.chapters.has(b.id)) continue;
    const seed = emptyBoard();
    boards.chapters.set(b.id, seed.chapters);
    boards.links.set(b.id, seed.links);
    boards.notes.set(b.id, seed.storyNotes);
    boards.versions.set(b.id, {
      drafts: seed.drafts,
      mainDraftId: seed.mainDraftId,
      draftData: seed.draftData,
    });
    boards.activeDraftId.set(b.id, seed.activeDraftId);
  }
  // The book on top must be one the merge actually kept.
  if (!books.some((b) => b.id === activeBookId)) {
    activeBookId = books[0]?.id ?? mine.activeBookId;
  }

  // ---- Close over references -------------------------------------------------------
  const carried: CarriedRef[] = [];
  /** First pool that has the record wins — this copy's version is preferred. */
  const pickFrom = <T extends { id: string }>(id: string, ...pools: T[][]): T | undefined => {
    for (const pool of pools) {
      const found = pool.find((r) => r.id === id);
      if (found) return found;
    }
    return undefined;
  };

  const needChar = new Set<string>();
  const needWorld = new Set<string>();
  const needAsset = new Set<string>();
  const chapters: Chapter[] = [
    ...[...boards.chapters.values()].flat(),
    ...[...boards.versions.values()].flatMap((v) =>
      Object.values(v.draftData).flatMap((d) => d.chapters)
    ),
  ];
  for (const c of chapters) {
    for (const id of c.chars) needChar.add(id);
    for (const id of c.worldRefs ?? []) needWorld.add(id);
    for (const r of c.refs) needAsset.add(r.assetId);
  }
  for (const w of world) for (const r of w.refs) needAsset.add(r.assetId);
  // A kept relationship needs both its characters, whichever copy it came from.
  for (const r of relationships) {
    needChar.add(r.a);
    needChar.add(r.b);
  }

  for (const id of needChar) {
    if (characters.some((c) => c.id === id)) continue;
    const rec = pickFrom(id, mine.characters, theirs.characters);
    if (!rec) continue; // the id points at nothing on either side; normalize drops it
    characters = [...characters, rec];
    carried.push({ kind: "character", name: rec.name || "Unnamed" });
  }
  for (const id of needWorld) {
    if (world.some((w) => w.id === id)) continue;
    const rec = pickFrom(id, mine.world, theirs.world);
    if (!rec) continue;
    world = [...world, rec];
    carried.push({ kind: "world entry", name: rec.name || "Untitled" });
  }
  // World entries brought in above can themselves pin assets.
  for (const w of world) for (const r of w.refs) needAsset.add(r.assetId);
  for (const id of needAsset) {
    if (assets.some((a) => a.id === id)) continue;
    const rec = pickFrom(id, mine.assets, theirs.assets);
    if (!rec) continue;
    assets = [...assets, rec];
    carried.push({ kind: "shared asset", name: rec.label || "Untitled" });
  }

  // ...and its kind. A kind only the other copy has is brought into the kept list
  // rather than leaving the tie pointing at nothing (normalize would clear it).
  for (const r of relationships) {
    if (!r.kind) continue;
    const kept = relationshipKinds ?? STARTER_KINDS;
    if (kept.some((k) => k.id === r.kind)) continue;
    const rec = pickFrom(r.kind, mine.relationshipKinds ?? STARTER_KINDS, theirs.relationshipKinds ?? STARTER_KINDS);
    if (!rec) continue;
    relationshipKinds = [...kept, rec];
    carried.push({ kind: "relationship kind", name: rec.name || "Unnamed kind" });
  }

  // Two anthologies: a piece taken from the file brings its content, not its
  // place. Every piece both copies have sits where the chosen side has it
  // (this copy's, unless "Piece order and sections" was taken), and the board
  // is renumbered, so no two pieces ever share a number and no section is
  // split in two (review S5).
  if (isAnthology(mine) && isAnthology(theirs)) {
    for (const [bookId, list] of boards.chapters) {
      const ref = new Map(
        ((takeOrder.pieces ? theirsBoards : mineBoards).chapters.get(bookId) ?? []).map((c) => [c.id, c])
      );
      const placed = list.map((c) => {
        const r = ref.get(c.id);
        if (!r) return c;
        const { section: _s, ...rest } = c;
        return { ...rest, num: r.num, ...(r.section ? { section: r.section } : {}) };
      });
      boards.chapters.set(bookId, renumber(inOrder(placed)));
    }
  }

  // A book: a chapter only the file has goes after the one it follows there
  // (a Prologue goes first), and a board that took any chapter is renumbered.
  if (!isAnthology(mine)) {
    for (const [bookId, list] of boards.chapters) {
      const own = mineBoards.chapters.get(bookId) ?? [];
      const theirsList = theirsBoards.chapters.get(bookId) ?? [];
      if (!own.length || (list.length === own.length && list.every((c, i) => c === own[i]))) continue;
      const had = new Set(own.map((c) => c.id));
      const out = list.filter((c) => had.has(c.id));
      theirsList.forEach((t, i) => {
        const c = had.has(t.id) ? undefined : list.find((x) => x.id === t.id);
        if (!c) return;
        let at = 0;
        for (let k = i - 1; k >= 0; k--) {
          const j = out.findIndex((x) => x.id === theirsList[k].id);
          if (j !== -1) { at = j + 1; break; }
        }
        out.splice(at, 0, c);
      });
      // Every chapter both copies have now carries the file's place: use the file's order.
      const place = new Map(theirsList.map((c) => [c.id, c.num]));
      const fileOrder = out.every((c) => !place.has(c.id) || place.get(c.id) === c.num);
      boards.chapters.set(bookId, renumber(fileOrder ? followOrder(out, theirsList) : out));
    }
  }

  if (takeOrder.characters) characters = followOrder(characters, theirs.characters);
  if (takeOrder.world) world = followOrder(world, theirs.world);
  if (takeOrder.assets) assets = followOrder(assets, theirs.assets);

  const shell: StoryDoc = {
    ...mine,
    projectTitle,
    ...(author ? { author } : {}),
    ...(authorContact ? { authorContact } : {}),
    seriesMode,
    characters,
    world,
    assets,
    books,
    bookLinks,
    ...form,
    keepLineBreaks,
    pageSetup,
    relationships,
    relationshipKinds,
    relationshipLayout,
  };
  if (!author) delete shell.author;
  if (!authorContact) delete shell.authorContact;
  // Optional fields: absent on the chosen side means absent in the merge.
  for (const k of [
    "form",
    "kind",
    "grownInto",
    "savedCopy",
    "keepLineBreaks",
    "pageSetup",
    "relationships",
    "relationshipKinds",
    "relationshipLayout",
  ] as const) {
    if (shell[k] === undefined) delete shell[k];
  }

  return { doc: normalizeDoc(
      // This copy's stash wins where both have one, like every other unit.
      recompose(shell, boards, activeBookId, { ...theirs.bookData, ...mine.bookData })
    ), carried, fromFile };
}
