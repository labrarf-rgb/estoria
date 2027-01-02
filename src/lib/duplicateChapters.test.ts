import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Chapter, ChapterRole, StoryDoc } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import { mergeProse, splitProse } from "@/store/prose";
import { useStore } from "@/store/useStore";
import { resetReadOnlyForTests, setReadOnly } from "@/lib/readOnly";
import { chapterHeading, chapterLabels } from "@/lib/chapterRoles";
import { forgetFilledTitles } from "@/lib/filledTitles";
import { autoArrange, bestColumns, CARD_H, CARD_W } from "@/lib/layout";
import { memoryStorage } from "@/test/memoryDir";

/** Duplicate on a chapter selection (docs/SPECS.md, "Multi-select chapters"). */

type Spec = [id: string, extra?: Partial<Chapter>];

function makeDoc(specs: Spec[], over: Record<string, unknown> = {}): StoryDoc {
  return normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: specs.map(([id, extra], i) => ({
      id,
      num: i + 1,
      title: id.toUpperCase(),
      x: 60 + i * 300,
      y: 90,
      scenes: ["A beat.", "Another."],
      sceneLinks: ["but"],
      manuscript: `Text of ${id}.`,
      ...extra,
    })),
    links: specs.slice(1).map(([id], i) => ({ fromId: specs[i][0], toId: id, type: "therefore" })),
    ...over,
  });
}

const state = () => useStore.getState();
const chapters = () => state().doc.chapters;
const load = (doc: StoryDoc) => useStore.setState({ doc, confirm: null, openCh: null });
const dup = (...ids: string[]) => state().duplicateChapters(ids);
/** Originals by id, copies as the id they copy plus "'". */
const order = () => chapters().map((c) => (c.title.endsWith(" (copy)") ? `${c.title[0].toLowerCase()}'` : c.id));
const copyOf = (title: string) => chapters().find((c) => c.title === `${title} (copy)`)!;
const byId = (id: string) => chapters().find((c) => c.id === id)!;

/** Loading a file names a blank chapter, so blank it afterwards, as a new chapter is. */
const blank = (doc: StoryDoc, id: string): StoryDoc => ({
  ...doc,
  chapters: doc.chapters.map((c) => (c.id === id ? { ...c, title: "" } : c)),
});

const FIVE: Spec[] = [["a"], ["b"], ["c"], ["d"], ["e"]];

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  resetReadOnlyForTests();
  forgetFilledTitles();
  load(makeDoc(FIVE));
});
afterEach(() => vi.unstubAllGlobals());

describe("placement", () => {
  it("puts one copy directly after its chapter", () => {
    dup("b");
    expect(order()).toEqual(["a", "b", "b'", "c", "d", "e"]);
  });

  it("puts several together after the last, in story order however they were picked", () => {
    dup("c", "b");
    expect(order()).toEqual(["a", "b", "c", "b'", "c'", "d", "e"]);
  });

  it("keeps the block after the last one across a gap", () => {
    dup("d", "b");
    expect(order()).toEqual(["a", "b", "c", "d", "b'", "d'", "e"]);
  });

  it("works on the last chapter", () => {
    dup("e");
    expect(order()).toEqual(["a", "b", "c", "d", "e", "e'"]);
  });

  it("renumbers, chains the board and covers no card", () => {
    dup("b", "d");
    const cs = chapters();
    expect(cs.map((c) => c.num)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(state().doc.links.map((l) => [l.fromId, l.toId])).toEqual(cs.slice(1).map((c, i) => [cs[i].id, c.id]));
    for (const a of cs)
      for (const b of cs)
        if (a !== b) expect(Math.abs(a.x - b.x) < CARD_W && Math.abs(a.y - b.y) < CARD_H).toBe(false);
  });

  it("gives copies the act of the chapter they follow", () => {
    load(makeDoc([["a", { act: 1 }], ["b", { act: 2 }], ["c", { act: 3 }]]));
    dup("a", "b");
    expect(chapters().map((c) => c.act)).toEqual([1, 2, 2, 2, 3]);
  });

  it("does nothing for ids that aren't there", () => {
    const was = state().doc;
    dup("zz");
    dup();
    expect(state().doc).toBe(was);
  });
});

describe("the board afterwards", () => {
  const place = (cs: Chapter[]) => cs.map((c) => [c.id, c.x, c.y, c.rot]);

  for (const [name, picked, expected] of [
    ["one copy", ["b"], ["a", "b", "b'", "c", "d", "e"]],
    ["several copies", ["b", "c"], ["a", "b", "c", "b'", "c'", "d", "e"]],
    ["a selection with gaps", ["b", "d"], ["a", "b", "c", "d", "b'", "d'", "e"]],
  ] as const) {
    it(`is auto-arranged with ${name} in story order, in one update`, () => {
      useStore.setState({ arrangeN: 0, boardW: 1200, boardH: 800 });
      let updates = 0;
      const stop = useStore.subscribe(() => updates++);
      dup(...picked);
      stop();
      expect(updates).toBe(1);
      expect(order()).toEqual([...expected]);
      expect(chapters().map((c) => c.num)).toEqual(expected.map((_, i) => i + 1));
      const cols = bestColumns(expected.length, 1200, 800);
      expect(place(chapters())).toEqual(place(autoArrange(chapters(), 0, cols).chapters));
      expect(state().arrangeN).toBe(1);
    });
  }

  it("moves hand-placed cards, as the Auto-arrange button does", () => {
    load(makeDoc([["a", { x: 900, y: 700 }], ["b"]]));
    dup("b");
    expect([byId("a").x, byId("a").y]).not.toEqual([900, 700]);
  });

  it("leaves an anthology's card positions alone", () => {
    load(makeDoc([["a"], ["b"]], { form: "anthology" }));
    useStore.setState({ arrangeN: 0 });
    const was = place(chapters());
    dup("a");
    expect(place([byId("a"), byId("b")])).toEqual(was);
    expect(state().arrangeN).toBe(0);
  });
});

const RICH: Partial<Chapter> = {
  status: "done",
  summary: "Sum",
  notes: "My notes",
  words: 3,
  target: 900,
  rot: 1,
  chars: ["k1"],
  worldRefs: ["w1"],
  scenePos: [{ x: 1, y: 2 }, { x: 3, y: 4 }],
  scenePosCompact: [{ x: 5, y: 6 }, { x: 7, y: 8 }],
  refs: [{ id: "r1", assetId: "as1" }],
};

describe("what a copy holds", () => {
  const extra = { fromNewerApp: { n: 1 } } as Partial<Chapter>;
  const library = { assets: [{ id: "as1", kind: "NOTE", label: "Pinned" }] };
  beforeEach(() => load(makeDoc([["a", { ...RICH, ...extra }], ["b"]], library)));

  it("copies everything but ids, place, tilt and title", () => {
    dup("a");
    const { id, num, x, y, rot: _r, title, refs, ...rest } = copyOf("A");
    const { id: id0, num: _n, x: _x, y: _y, title: _t, rot: _r0, refs: refs0, ...was } = byId("a");
    expect(rest).toEqual(was);
    expect(id).not.toBe(id0);
    expect(num).toBe(2);
    expect({ x, y }).not.toEqual({ x: byId("a").x, y: byId("a").y });
    expect(title).toBe("A (copy)");
    expect(refs.map((r) => r.assetId)).toEqual(["as1"]);
    expect(refs[0].id).not.toBe(refs0[0].id);
    expect(copyOf("A").status).toBe("done");
  });

  it("shares nothing with the original", () => {
    dup("a");
    const a = byId("a") as unknown as Record<string, unknown>;
    const b = copyOf("A") as unknown as Record<string, unknown>;
    for (const key of Object.keys(a)) if (a[key] && typeof a[key] === "object") expect(b[key]).not.toBe(a[key]);
    for (const key of ["scenePos", "scenePosCompact", "refs"] as const)
      expect((b[key] as object[])[0]).not.toBe((a[key] as object[])[0]);
  });

  it("keeps edits on their own side, both ways", () => {
    dup("a");
    const copy = copyOf("A").id;
    const original = structuredClone(byId("a"));
    state().setManuscript(copy, "Changed copy.");
    state().updateScene(copy, 0, "New beat");
    state().patchChapter(copy, { notes: "Other", chars: [] });
    expect(byId("a")).toEqual(original);
    const was = structuredClone(byId(copy));
    state().setManuscript("a", "Changed original.");
    state().updateScene("a", 1, "Newer beat");
    expect(byId(copy)).toEqual(was);
  });

  it("saves the two texts under separate keys", () => {
    dup("a");
    const copy = copyOf("A").id;
    state().setManuscript(copy, "Only the copy.");
    const { doc, prose } = splitProse(state().doc);
    const back = mergeProse(doc, prose);
    expect(back.chapters.find((c) => c.id === "a")!.manuscript).toBe("Text of a.");
    expect(back.chapters.find((c) => c.id === copy)!.manuscript).toBe("Only the copy.");
  });

  it("leaves proofread marks and the Pace log with the original", () => {
    const anchor = { ch: "a", pos: 0, text: "Text", at: 1 };
    const book = state().doc.activeBookId;
    const draft = state().doc.activeDraftId;
    load({
      ...state().doc,
      proofread: { places: { [book]: { [draft]: { at: 1, anchor } } }, flags: { f: { at: 1, anchor, book, draft } } },
    });
    const { proofread, pace } = state().doc;
    dup("a");
    expect(state().doc.proofread).toBe(proofread);
    expect(state().doc.pace).toBe(pace);
    expect(JSON.stringify(state().doc.proofread)).not.toContain(copyOf("A").id);
  });
});

describe("titles and roles", () => {
  const role = (r: ChapterRole, title: string): Partial<Chapter> => ({ role: r, title });

  it("leaves an empty title empty", () => {
    load(blank(makeDoc([["a"], ["b"]]), "a"));
    dup("a");
    expect(chapters().map((c) => c.title)).toEqual(["", "", "B"]);
  });

  it("keeps a title that only names the role, and marks a written one", () => {
    load(makeDoc([["p", role("prologue", "Before")], ["a"], ["e", role("epilogue", "Epilogue")]]));
    dup("p", "e");
    expect(chapters().map((c) => [c.role, c.title])).toEqual([
      ["prologue", "Before"],
      [undefined, "A"],
      ["epilogue", "Epilogue"],
      ["prologue", "Before (copy)"],
      ["epilogue", "Epilogue"],
    ]);
    const labels = chapterLabels(state().doc, chapters());
    const last = chapters()[4];
    expect(chapterHeading(labels.get(last.id)!, last.title)).toBe("Epilogue");
    expect(chapterLabels(state().doc, chapters()).get("a")!.n).toBe(1);
  });

  it("clears an app-filled title on the copy when it goes back to a chapter", () => {
    load(blank(makeDoc([["a"], ["b"]]), "a"));
    state().setChapterRole("a", "prologue");
    dup("a");
    const copy = chapters()[1].id;
    state().setChapterRole(copy, null);
    expect(byId(copy).title).toBe("");
  });
});

describe("new ids", () => {
  const NOW = 1_800_000_000_000;
  /** The id `uid` makes at NOW when Math.random returns `r`. */
  const idFor = (prefix: string, r: number) => `${prefix}${NOW.toString(36)}${r.toString(36).slice(2, 6)}`;
  /** Make `uid` draw these in turn, then never repeat. */
  const draws = (...first: number[]) => {
    let n = 0;
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    vi.spyOn(Math, "random").mockImplementation(() => first[n++] ?? 0.5 + n / 1000);
  };
  afterEach(() => vi.restoreAllMocks());

  const library = { assets: [{ id: "as1", kind: "NOTE", label: "Pinned" }] };
  const pinned: Partial<Chapter> = { refs: [{ id: "r1", assetId: "as1" }] };

  for (const form of ["book", "anthology"]) {
    it(`never gives two copies in a ${form} one id, and keeps both texts`, () => {
      const over = form === "anthology" ? { ...library, form } : library;
      load(makeDoc([["a", pinned], ["b", pinned]], over));
      // a: chapter, pin. b draws a's chapter and pin again first.
      draws(0.1, 0.2, 0.1, 0.3, 0.2, 0.4);
      dup("a", "b");
      const [a2, b2] = [copyOf("A"), copyOf("B")];
      expect(new Set(chapters().map((c) => c.id)).size).toBe(4);
      expect(a2.refs[0].id).not.toBe(b2.refs[0].id);
      const { doc, prose } = splitProse(state().doc);
      const back = mergeProse(doc, prose).chapters;
      expect(back.find((c) => c.id === a2.id)!.manuscript).toBe("Text of a.");
      expect(back.find((c) => c.id === b2.id)!.manuscript).toBe("Text of b.");
    });
  }

  it("never reuses an id the project already holds, in any version or book", () => {
    load(makeDoc([["a", pinned]], library));
    const held = (id: string) => ({ ...byId("a"), id, refs: [] });
    const doc = state().doc;
    load({
      ...doc,
      draftData: { d2: { chapters: [held(idFor("c", 0.1))], links: [], storyNotes: "" } },
      bookData: {
        b2: {
          chapters: [{ ...held(idFor("c", 0.2)), refs: [{ id: idFor("r", 0.4), assetId: "as1" }] }],
          links: [],
          storyNotes: "",
          drafts: [],
          activeDraftId: "main",
          mainDraftId: "main",
          draftData: {},
        },
      },
    });
    draws(0.1, 0.2, 0.3, 0.4, 0.6);
    dup("a");
    expect(copyOf("A").id).toBe(idFor("c", 0.3));
    expect(copyOf("A").refs[0].id).toBe(idFor("r", 0.6));
  });
});

describe("other forms and modes", () => {
  it("puts anthology copies in the section they land in, so none is split", () => {
    load(makeDoc([["a", { section: "One" }], ["b", { section: "One" }], ["c", { section: "Two" }], ["d"]], {
      form: "anthology",
    }));
    dup("a", "c");
    expect(chapters().map((c) => c.section)).toEqual(["One", "One", "Two", "Two", "Two", undefined]);
    load(makeDoc([["a", { section: "One" }], ["b"]], { form: "anthology" }));
    dup("a", "b");
    expect(chapters().map((c) => c.section)).toEqual(["One", undefined, undefined, undefined]);
    expect("section" in chapters()[2]).toBe(false);
  });

  it("does nothing on a single piece", () => {
    load(makeDoc([["a"]], { form: "piece" }));
    const was = state().doc;
    dup("a");
    expect(state().doc).toBe(was);
  });

  it("changes nothing in Read only", () => {
    setReadOnly(true);
    const was = state().doc;
    dup("a");
    expect(state().doc).toBe(was);
  });
});
