import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Chapter, ChapterRole, ConnType, StoryDoc } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import { useStore } from "@/store/useStore";
import { resetReadOnlyForTests, setReadOnly } from "@/lib/readOnly";
import { diffDocs } from "@/lib/sync";
import { mergeDocs, type MergeChoices } from "@/lib/merge";
import { countAllAssetLinks, findAssetPins } from "@/lib/refs";
import { collapseVersion } from "@/lib/piece";
import { layoutChapters } from "@/lib/tempArrange";
import { buildMarkdown, parseImportMarkdown } from "@/lib/markdown";
import { buildDocx, buildManuscriptMarkdown, buildManuscriptText } from "@/lib/manuscriptExport";
import {
  appendIndex,
  dropPlace,
  dropRefusal,
  relabelQuestion,
  strayEnd,
  strayTarget,
  chapterLabels,
  numberedCount,
  reorderDetail,
  replaceQuestion,
} from "@/lib/chapterRoles";
import { keepRoleTitle } from "@/components/ui/RoleBadge";
import { forgetFilledTitles } from "@/lib/filledTitles";
import { memoryStorage } from "@/test/memoryDir";

/** Prologue, Interlude, Coda, Epilogue (docs/SPECS.md, "Chapter roles"). */

type Spec = [id: string, role?: ChapterRole | string, title?: string];

function makeDoc(specs: Spec[], over: Record<string, unknown> = {}): StoryDoc {
  return normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: specs.map(([id, role, title], i) => ({
      id,
      num: i + 1,
      title: title ?? id,
      scenes: ["A beat."],
      manuscript: `Text of ${id}.`,
      ...(role ? { role } : {}),
    })),
    links: specs.slice(1).map(([id], i) => ({ fromId: specs[i][0], toId: id, type: "therefore" })),
    ...over,
  });
}

/** Prologue, two chapters, Interlude, a chapter, Epilogue. */
const BOOK: Spec[] = [
  ["p", "prologue", "Before"],
  ["a"],
  ["b"],
  ["i", "interlude", "Interlude"],
  ["c"],
  ["e", "epilogue", "Epilogue"],
];

const state = () => useStore.getState();
const chapters = () => state().doc.chapters;
const order = () => chapters().map((c) => c.id);
const shown = (doc: StoryDoc = state().doc) => {
  const labels = chapterLabels(doc, doc.chapters);
  return doc.chapters.map((c) => labels.get(c.id)!.badge);
};
const roles = () => Object.fromEntries(chapters().map((c) => [c.id, c.role]));
const byId = (id: string) => chapters().find((c) => c.id === id)!;
const load = (doc: StoryDoc) => useStore.setState({ doc, confirm: null, openCh: null });

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  resetReadOnlyForTests();
  forgetFilledTitles();
  load(makeDoc(BOOK));
});
afterEach(() => vi.unstubAllGlobals());

describe("numbering", () => {
  it("skips roles, and counts only numbered chapters", () => {
    expect(shown()).toEqual(["Prologue", "01", "02", "Interlude", "03", "Epilogue"]);
    expect(numberedCount(state().doc, chapters())).toBe(3);
    expect(chapters().map((c) => c.num)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("keeps an unknown role in the file and shows it as a chapter", () => {
    load(makeDoc([["a", "foreword"], ["b"]]));
    expect(shown()).toEqual(["01", "02"]);
    expect(byId("a").role).toBe("foreword");
  });

  it("ignores roles in an anthology, and keeps them", () => {
    const doc = makeDoc([["p", "prologue"], ["a"]], { form: "anthology" });
    expect(shown(doc)).toEqual(["01", "02"]);
    expect(doc.chapters[0].role).toBe("prologue");
  });

  it("gives a blank title its role, or its shown number, on load", () => {
    const doc = makeDoc([["p", "prologue", ""], ["a", undefined, ""], ["e", "epilogue", ""], ["b", undefined, ""]]);
    expect(doc.chapters.map((c) => c.title)).toEqual(["Prologue", "Chapter 1", "Epilogue", "Chapter 2"]);
  });

  it("numbers each board on its own for pinned references", () => {
    const doc = makeDoc(BOOK);
    const pinned = {
      ...doc,
      assets: [{ id: "n1", kind: "NOTE" as const, label: "Note", body: "" }],
      chapters: doc.chapters.map((c) => (c.id === "c" || c.id === "p" ? { ...c, refs: [{ id: `r${c.id}`, assetId: "n1" }] } : c)),
    } as StoryDoc;
    expect(countAllAssetLinks(pinned).get("n1")).toBe(2);
    expect(findAssetPins(pinned, "n1").map((p) => p.target === "chapter" && p.chapterLabel)).toEqual(["Prologue", "Ch 3"]);
  });

  it("names a role difference in Compare & merge", () => {
    const mine = makeDoc([["a"], ["b"]]);
    const theirs = makeDoc([["a", "prologue"], ["b"]]);
    const item = diffDocs(mine, theirs).sections.flatMap((s) => s.items)[0];
    expect(item.detail).toContainEqual({ label: "role", mine: "ordinary chapter", theirs: "Prologue" });
  });
});

describe("kept as it was", () => {
  it("renders a character's part in Compare & merge as before", () => {
    const who = (role: string) => ({ id: "h", name: "Ada", initials: "A", color: "#888", role, type: "", desc: "", bio: "", traits: [], goals: [], motivations: "", want: "", need: "", notes: "" });
    const mine = makeDoc([["a"]], { characters: [who("Protagonist")] });
    const theirs = makeDoc([["a"]], { characters: [who("")] });
    const item = diffDocs(mine, theirs).sections.flatMap((s) => s.items)[0];
    expect(item.detail).toContainEqual({ label: "role", mine: "\u201cProtagonist\u201d", theirs: "empty" });
  });

  it("keeps an unknown role when Chapter is picked", () => {
    load(makeDoc([["a", "foreword"]]));
    const doc = state().doc;
    state().setChapterRole("a", null);
    expect(state().doc).toBe(doc);
    expect(byId("a").role).toBe("foreword");
  });

  it("counts every chapter in the import summary", () => {
    expect(parseImportMarkdown("# T\n\n## Act I\n\n### Prologue\n1. Beat\n").summary.chapters).toBe(1);
  });
});

describe("adding", () => {
  it("puts each kind in its place", () => {
    load(makeDoc([["a"], ["b"]]));
    state().addChapter("epilogue");
    state().addChapter("prologue");
    state().addChapter("interlude");
    state().addChapter();
    expect(chapters().map((c) => c.role ?? "chapter")).toEqual([
      "prologue", "chapter", "chapter", "interlude", "chapter", "epilogue",
    ]);
    expect(chapters().map((c) => c.num)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(chapters()[0].title).toBe("Prologue");
    state().addChapter("coda");
    expect(chapters().slice(-2).map((c) => c.role)).toEqual(["coda", "epilogue"]);
  });

  it("adds a Coda where relabelling would put one", () => {
    load(makeDoc([["a"], ["e", "epilogue"], ["k", "coda"]]));
    state().addChapter("coda");
    expect(chapters().map((c) => c.role ?? "chapter")).toEqual(["chapter", "coda", "epilogue", "coda"]);
  });

  it("chains the links in the new order and keeps the types that were there", () => {
    load({ ...makeDoc([["a"], ["b"], ["e", "epilogue"]]), links: [
      { fromId: "a", toId: "b", type: "but" },
      { fromId: "b", toId: "e", type: "and" },
    ] });
    state().addChapter();
    const added = order()[2];
    expect(state().doc.links).toEqual([
      { fromId: "a", toId: "b", type: "but" },
      { fromId: "b", toId: added, type: "therefore" },
      { fromId: added, toId: "e", type: "therefore" },
    ]);
  });

  it("does not put a mid-book card on top of another", () => {
    const grid = makeDoc(BOOK);
    load(grid);
    state().addChapter();
    state().addChapter("prologue");
    const cards = chapters();
    for (const x of cards)
      for (const y of cards)
        if (x !== y) expect(Math.abs(x.x - y.x) < 244 && Math.abs(x.y - y.y) < 142).toBe(false);
  });

  it("appends as before when the book has no roles", () => {
    load(makeDoc([["a"], ["b"]]));
    const last = chapters()[1];
    state().addChapter();
    const nc = chapters()[2];
    expect(nc).toMatchObject({ num: 3, title: "", x: last.x + 316, y: last.y });
    expect("role" in nc).toBe(false);
  });
});

describe("marking", () => {
  it("keeps the chapter's work, and turns back where it stands", () => {
    state().setChapterRole("b", "interlude");
    expect(order()).toEqual(["p", "a", "b", "i", "c", "e"]);
    expect(byId("b")).toMatchObject({ role: "interlude", title: "b", manuscript: "Text of b." });
    state().setChapterRole("b", null);
    expect("role" in byId("b")).toBe(false);
    expect(byId("b").title).toBe("b");
  });

  it("renames a title that was only the old role", () => {
    state().setChapterRole("i", "coda");
    expect(byId("i").title).toBe("Coda");
    state().setChapterRole("p", "interlude");
    expect(byId("p").title).toBe("Before");
  });

  it("restores a blank role title when the chapter closes", () => {
    state().openChapter("i");
    state().editChapterText("i", { title: "" });
    state().closeChapter();
    expect(byId("i").title).toBe("Interlude");
  });
});

describe("rearranging", () => {
  const before = () => roles();

  it("a chapter dropped on the Prologue becomes first in the body", () => {
    const was = before();
    state().reorderChapter("c", "p", false);
    expect(order()).toEqual(["p", "c", "a", "b", "i", "e"]);
    expect(shown()).toEqual(["Prologue", "01", "02", "03", "Interlude", "Epilogue"]);
    expect(roles()).toEqual(was);
  });

  it("dropped on the Epilogue or on End of book, it is last in the body", () => {
    for (const after of [false, true]) {
      load(makeDoc(BOOK));
      state().reorderChapter("a", "e", after);
      expect(order()).toEqual(["p", "b", "i", "c", "a", "e"]);
    }
  });

  it("a drop that keeping to the body turns into no move does nothing", () => {
    const doc = state().doc;
    state().reorderChapter("a", "p", false);
    state().reorderChapter("c", "e", true);
    state().reorderChapters(["a", "b"], "p", false);
    expect(state().doc).toBe(doc);
    expect(dropPlace(doc, doc.chapters, ["a"], "p", false)).toBeNull();
  });

  it("a Prologue dragged to the middle stays a Prologue", () => {
    state().reorderChapter("p", "c", false);
    expect(order()).toEqual(["a", "b", "i", "p", "c", "e"]);
    expect(shown()).toEqual(["01", "02", "Interlude", "Prologue", "03", "Epilogue"]);
  });

  it("a selection of chapters and Interludes keeps to the body", () => {
    for (const [ids, target, after, result] of [
      [["i", "c"], "p", false, ["p", "i", "c", "a", "b", "e"]],
      [["a", "i"], "e", false, ["p", "b", "c", "a", "i", "e"]],
      [["a", "i"], "e", true, ["p", "b", "c", "a", "i", "e"]],
    ] as const) {
      load(makeDoc(BOOK));
      const was = roles();
      state().reorderChapters([...ids], target, after);
      expect(order()).toEqual(result);
      expect(roles()).toEqual(was);
    }
  });

  it("a selection holding a Prologue or Epilogue goes exactly where dropped", () => {
    state().reorderChapters(["a", "e"], "p", false);
    expect(order()).toEqual(["a", "e", "p", "b", "i", "c"]);
    load(makeDoc(BOOK));
    state().reorderChapters(["p", "a"], "e", true);
    expect(order()).toEqual(["b", "i", "c", "e", "p", "a"]);
  });

  it("a Prologue, Coda or Epilogue dragged itself goes exactly where dropped", () => {
    state().reorderChapter("e", "p", false);
    expect(order()).toEqual(["e", "p", "a", "b", "i", "c"]);
    load(makeDoc(BOOK));
    state().reorderChapter("p", "e", true);
    expect(order()).toEqual(["a", "b", "i", "c", "e", "p"]);
  });

  it("asks nothing about a drop that changes nothing, once the board has a label", () => {
    const place = (ids: string[], target: string, after = false) =>
      dropPlace(state().doc, chapters(), ids, target, after);
    expect(place(["c"], "e")).toBeNull();
    expect(place(["a"], "b")).toBeNull();
    expect(place(["p"], "a")).toBeNull();
    expect(place(["a", "b"], "i")).toBeNull();
    load(makeDoc([["a"], ["b"]]));
    expect(place(["a"], "b")).toEqual({ targetId: "b", after: false });
  });

  it("says why a drop was refused", () => {
    const why = (ids: string[], target: string, after = false) =>
      dropRefusal(state().doc, chapters(), ids, target, after);
    expect(why(["a"], "p")).toBe("Chapters stay after the Prologue.");
    expect(why(["c"], "e", true)).toBe("Chapters stay before the Epilogue.");
    expect(why(["a"], "b")).toBe('Already before "b".');
    expect(why(["c"], "e")).toBe("Already before the Epilogue.");
    load(makeDoc([["p", "prologue"], ["q", "prologue"], ["i", "interlude"], ["k", "coda"], ["e", "epilogue"], ["f", "epilogue"]]));
    expect(why(["i"], "q")).toBe("Interludes stay after the Prologues.");
    expect(why(["i"], "f", true)).toBe("Interludes stay before the Coda.");
    expect(why(["p"], "q")).toBe("Already before the second Prologue.");
    expect(why(["f"], "e", true)).toBe("Already at the end.");
  });

  it("treats a Prologue or Epilogue mid-book as an ordinary drop target", () => {
    load(makeDoc([["a"], ["b"], ["p", "prologue"], ["e", "epilogue"], ["c"], ["d"]]));
    state().reorderChapter("d", "p", false);
    expect(order()).toEqual(["a", "b", "d", "p", "e", "c"]);
    state().reorderChapter("a", "e", false);
    expect(order()).toEqual(["b", "d", "p", "a", "e", "c"]);
  });

  it("reads the closing as it stands, not after lifting the card out", () => {
    load(makeDoc([["p", "prologue"], ["a"], ["q", "prologue"], ["b"]]));
    state().reorderChapter("a", "p", false);
    expect(order()).toEqual(["p", "a", "q", "b"]);
    state().reorderChapter("b", "p", false);
    expect(order()).toEqual(["p", "b", "a", "q"]);
  });

  it("leaves a book with no labels, and an anthology, as before", () => {
    load(makeDoc([["a"], ["b"], ["c"]]));
    state().reorderChapter("c", "a", false);
    expect(order()).toEqual(["c", "a", "b"]);
    load(makeDoc([["p", "prologue"], ["a"], ["b"]], { form: "anthology" }));
    state().reorderChapter("b", "p", false);
    expect(order()).toEqual(["b", "p", "a"]);
  });

  it("treats therefore / but links exactly as it does without roles", () => {
    const types: ConnType[] = ["but", "and", "none", "but", "and"];
    const typed = (doc: StoryDoc): StoryDoc => ({ ...doc, links: doc.links.map((l, i) => ({ ...l, type: types[i] })) });
    const plain: Spec[] = BOOK.map(([id, , title]) => [id, undefined, title]);
    const moves: (() => void)[] = [
      () => state().reorderChapter("p", "c", false),
      () => state().reorderChapter("e", "a", false),
      () => state().reorderChapters(["p", "c"], "b", false),
      () => state().deleteChapter("i"),
      () => state().deleteChapters(["a", "b"]),
    ];
    for (const move of moves) {
      load(typed(makeDoc(plain)));
      move();
      const expected = state().doc.links;
      load(typed(makeDoc(BOOK)));
      move();
      expect(state().doc.links).toEqual(expected);
    }
  });

  it("auto-arrange tidies the layout only", () => {
    state().reorderChapter("p", "c", false);
    const was = { order: order(), roles: roles(), links: state().doc.links };
    state().autoArrangeBoard();
    expect({ order: order(), roles: roles(), links: state().doc.links }).toEqual(was);
  });

  it("neither does the Read only window's temporary one", () => {
    const doc = state().doc;
    const out = layoutChapters(doc.chapters, { kind: "board", n: 1, cols: 4, docId: "p1", bookId: doc.activeBookId }, "p1", doc.activeBookId);
    const strip = (l: Chapter[]) => l.map(({ x: _x, y: _y, rot: _r, ...rest }) => rest);
    expect(strip(out)).toEqual(strip(doc.chapters));
    expect(state().doc).toBe(doc);
  });
});

describe("changing a label", () => {
  const change = (specs: Spec[], id: string, role: ChapterRole | null) => {
    load(makeDoc(specs));
    state().setChapterRole(id, role);
    return order().join(" ");
  };
  const plain: Spec[] = [["a"], ["b"], ["c"]];

  it("sends a Prologue to the start, after the opening's other Prologues", () => {
    expect(change(plain, "c", "prologue")).toBe("c a b");
    expect(change([["p", "prologue"], ["a"], ["b"]], "b", "prologue")).toBe("p b a");
    expect(change([["p", "prologue"], ["q", "prologue"], ["a"], ["b"]], "b", "prologue")).toBe("p q b a");
    // Already first, or straight after the opening: only the label changes.
    expect(change(plain, "a", "prologue")).toBe("a b c");
    expect(change([["p", "prologue"], ["a"], ["b"]], "a", "prologue")).toBe("p a b");
    // A Prologue further down is not part of the opening.
    expect(change([["a"], ["p", "prologue"], ["b"]], "b", "prologue")).toBe("b a p");
  });

  it("sends an Epilogue to the very end", () => {
    expect(change(plain, "a", "epilogue")).toBe("b c a");
    expect(change([["a"], ["b"], ["e", "epilogue"]], "a", "epilogue")).toBe("b e a");
    expect(change([["a"], ["e", "epilogue"], ["f", "epilogue"]], "a", "epilogue")).toBe("e f a");
    expect(change(plain, "c", "epilogue")).toBe("a b c");
  });

  it("sends a Coda to the end, before a closing Epilogue", () => {
    expect(change(plain, "a", "coda")).toBe("b c a");
    expect(change([["a"], ["b"], ["e", "epilogue"]], "a", "coda")).toBe("b a e");
    expect(change([["a"], ["b"], ["e", "epilogue"], ["f", "epilogue"]], "a", "coda")).toBe("b a e f");
    expect(change([["a"], ["b"], ["k", "coda"]], "a", "coda")).toBe("b k a");
    // Already closing the book ahead of the Epilogue.
    expect(change([["a"], ["b"], ["e", "epilogue"]], "b", "coda")).toBe("a b e");
    expect(change([["a"], ["b"], ["k", "coda"]], "b", "coda")).toBe("a b k");
    // Behind an Epilogue it moves ahead of it.
    expect(change([["a"], ["e", "epilogue"], ["f", "epilogue"]], "f", "coda")).toBe("a f e");
    expect(change([["a"], ["e", "epilogue"]], "e", "coda")).toBe("a e");
  });

  it("leaves a last chapter after a mid-book Epilogue at the end when made a Coda", () => {
    expect(change([["a"], ["e", "epilogue"], ["b"]], "b", "coda")).toBe("a e b");
    expect(relabelQuestion(makeDoc([["a"], ["e", "epilogue"], ["b"]]), makeDoc([["a"], ["e", "epilogue"], ["b"]]).chapters, "b", "coda")).toBeNull();
    // With more than one chapter after it, the same.
    expect(change([["a"], ["e", "epilogue"], ["b"], ["c"]], "b", "coda")).toBe("a e c b");
  });

  it("names which one when there are several Prologues or Epilogues", () => {
    load(makeDoc([["p", "prologue", "Prologue"], ["a"], ["q", "prologue", "Prologue"], ["e", "epilogue"], ["f", "epilogue"]]));
    expect(reorderDetail(state().doc, chapters(), ["q"], "p", false, false)).toContain(
      "The second Prologue will move before the first Prologue."
    );
    expect(relabelQuestion(state().doc, chapters(), "a", "coda")?.detail).toContain("move before the Epilogues.");
    load(makeDoc([["p", "prologue"], ["q", "prologue"], ["r", "prologue"], ["a"]]));
    expect(relabelQuestion(state().doc, chapters(), "p", null)?.detail).toContain("move after the Prologues.");
  });

  it("says which Epilogue when another is mid-book", () => {
    load(makeDoc([["a"], ["m", "epilogue"], ["b"], ["c"], ["e", "epilogue"]]));
    expect(relabelQuestion(state().doc, chapters(), "b", "coda")?.detail).toContain("move before the second Epilogue.");
    expect(dropRefusal(state().doc, chapters(), ["c"], "e", true)).toBe("Chapters stay before the second Epilogue.");
  });

  it("keeps a Chapter or Interlude where it is, unless it was opening or closing the book", () => {
    for (const role of [null, "interlude"] as const) {
      const at = (specs: Spec[], id: string) => {
        load(makeDoc(specs));
        // Start from another label, so there is something to change.
        const from = role === null && !byId(id).role ? "interlude" : null;
        if (from) load(makeDoc(specs.map((s) => (s[0] === id ? [id, from] : s) as Spec)));
        state().setChapterRole(id, role);
        return order().join(" ");
      };
      expect(at([["a"], ["b"], ["c"]], "b")).toBe("a b c");
      // Out of the opening: just after the Prologues that remain.
      expect(at([["p", "prologue"], ["q", "prologue"], ["a"]], "p")).toBe("q p a");
      expect(at([["p", "prologue"], ["q", "prologue"], ["r", "prologue"], ["a"]], "p")).toBe("q r p a");
      expect(at([["p", "prologue"], ["q", "prologue"], ["a"]], "q")).toBe("p q a");
      // Out of the closing: just before what remains of it.
      expect(at([["a"], ["k", "coda"], ["e", "epilogue"]], "e")).toBe("a e k");
      expect(at([["a"], ["k", "coda"], ["e", "epilogue"]], "k")).toBe("a k e");
      expect(at([["a"], ["e", "epilogue"]], "e")).toBe("a e");
      // Mid-book it is in neither.
      expect(at([["a"], ["p", "prologue"], ["b"]], "p")).toBe("a p b");
    }
  });

  it("never moves the only chapter", () => {
    for (const role of ["prologue", "interlude", "coda", "epilogue"] as const) {
      expect(change([["a"]], "a", role)).toBe("a");
      expect(relabelQuestion(state().doc, chapters(), "a", role)).toBeNull();
    }
  });

  it("moves label, order, numbers and links in one step, and keeps the writing", () => {
    load({ ...makeDoc(plain), links: [{ fromId: "a", toId: "b", type: "but" }, { fromId: "b", toId: "c", type: "and" }] });
    state().openChapter("c");
    const seen: string[] = [];
    const off = useStore.subscribe((s) => seen.push(s.doc.chapters.map((c) => `${c.id}:${c.role ?? "-"}`).join(" ")));
    state().setChapterRole("c", "prologue");
    off();
    expect(seen).toEqual(["c:prologue a:- b:-"]);
    expect(chapters().map((c) => c.num)).toEqual([1, 2, 3]);
    expect(state().doc.links).toEqual([{ fromId: "c", toId: "a", type: "therefore" }, { fromId: "a", toId: "b", type: "but" }]);
    expect(byId("c")).toMatchObject({ title: "c", manuscript: "Text of c.", scenes: ["A beat."] });
    expect(state().openCh).toBe("c");
  });

  it("says where it will go, only when it would move", () => {
    load(makeDoc([["a"], ["b"], ["e", "epilogue"]]));
    const where = (id: string, role: ChapterRole | null) =>
      relabelQuestion(state().doc, chapters(), id, role)?.detail.match(/ and move (.*?)\./)?.[1] ?? null;
    expect(where("b", "prologue")).toBe("to the start");
    expect(where("a", "coda")).toBe("before the Epilogue");
    expect(where("a", "epilogue")).toBe("to the end");
    expect(where("a", "interlude")).toBeNull();
    expect(where("e", "epilogue")).toBeNull();
    expect(relabelQuestion(state().doc, chapters(), "b", "prologue")).toEqual({
      message: "Make this a Prologue?",
      detail: '"b" will become a Prologue and move to the start. Chapter numbers update. The board will re-arrange to match.',
    });
    load(makeDoc([["p", "prologue"], ["a"], ["b"]]));
    expect(where("b", "prologue")).toBe("after the Prologue");
    load(makeDoc([["p", "prologue"], ["q", "prologue"], ["a"], ["b"]]));
    expect(where("b", "prologue")).toBe("after the Prologues");
    load(makeDoc([["p", "prologue"], ["q", "prologue"], ["a"]]));
    expect(where("p", null)).toBe("after the second Prologue");
    load(makeDoc([["a"], ["k", "coda"], ["e", "epilogue", "Epilogue"]]));
    expect(relabelQuestion(state().doc, chapters(), "e", null)?.detail).toBe(
      "The Epilogue will become a chapter and move before the Coda. Chapter numbers update. The board will re-arrange to match."
    );
  });

  it("offers to move a stray Prologue, Coda or Epilogue", () => {
    load(makeDoc([["p", "prologue"], ["q", "prologue"], ["a"], ["r", "prologue"], ["k", "coda"], ["f", "epilogue"], ["b"], ["e", "epilogue"]]));
    const stray = (id: string) => strayEnd(state().doc, chapters(), id);
    expect([stray("p"), stray("q"), stray("r"), stray("k"), stray("f"), stray("e"), stray("a")]).toEqual(
      [null, null, "start", "end", "end", null, null]
    );
    const go = (id: string) => {
      const { targetId, after } = strayTarget(state().doc, chapters(), id);
      state().reorderChapter(id, targetId, after);
    };
    go("r");
    expect(order()).toEqual(["p", "q", "r", "a", "k", "f", "b", "e"]);
    go("k");
    expect(order()).toEqual(["p", "q", "r", "a", "f", "b", "k", "e"]);
    go("f");
    expect(order()).toEqual(["p", "q", "r", "a", "b", "k", "e", "f"]);
  });

  it("changes only the label in an anthology", () => {
    load(makeDoc([["a"], ["b"]], { form: "anthology" }));
    state().setChapterRole("b", "prologue");
    expect(order()).toEqual(["a", "b"]);
  });
});

describe("a title filled in from the label", () => {
  const blank = () => load(makeDoc([["a", undefined, "x"]]));
  const title = () => byId("a").title;
  const untitle = () => state().editChapterText("a", { title: "" });
  const mark = (role: ChapterRole | null) => state().setChapterRole("a", role);

  it("goes when the chapter turns back, and the project is as it was", () => {
    blank();
    untitle();
    const was = JSON.stringify(state().doc);
    mark("epilogue");
    expect(title()).toBe("Epilogue");
    expect(Object.keys(byId("a")).sort()).toEqual([...Object.keys(JSON.parse(was).chapters[0]), "role"].sort());
    expect(Object.keys(state().doc).sort()).toEqual(Object.keys(JSON.parse(was)).sort());
    mark(null);
    expect(JSON.stringify(state().doc)).toBe(was);
  });

  it("follows the chapter through other labels", () => {
    blank();
    untitle();
    mark("interlude");
    mark("coda");
    expect(title()).toBe("Coda");
    mark(null);
    expect(title()).toBe("");
  });

  it("covers a section added from the arrow, and a blank one restored", () => {
    state().addChapter("coda");
    const added = chapters().find((c) => c.role === "coda")!.id;
    state().setChapterRole(added, null);
    expect(byId(added).title).toBe("");

    for (const restore of [() => keepRoleTitle("a"), () => state().closeChapter()]) {
      load(makeDoc([["a", "epilogue", "Ashes"]]));
      state().openChapter("a");
      untitle();
      restore();
      expect(title()).toBe("Epilogue");
      mark(null);
      expect(title()).toBe("");
    }
  });

  it("never touches a typed title, even the label's own word", () => {
    blank();
    mark("epilogue");
    mark(null);
    expect(title()).toBe("x");
    untitle();
    mark("epilogue");
    state().editChapterText("a", { title: "Epilogue" });
    mark(null);
    expect(title()).toBe("Epilogue");
    // Typed, then renamed by a switch of label: not the app's to clear.
    mark("interlude");
    state().editChapterText("a", { title: "Interlude" });
    mark("coda");
    mark(null);
    expect(title()).toBe("Coda");
  });

  it("is forgotten on a project switch and on a pulled document", () => {
    for (const forget of [
      () => {
        const doc = state().doc;
        useStore.setState({ doc: makeDoc([["z"]], { id: "p2" }) });
        useStore.setState({ doc });
      },
      () => state().replaceDoc(state().doc),
    ]) {
      blank();
      untitle();
      mark("epilogue");
      forget();
      mark(null);
      expect(title()).toBe("Epilogue");
    }
  });
});

describe("nothing moves on its own", () => {
  it("leaves an out-of-place order alone on load, import and merge", () => {
    const specs: Spec[] = [["e", "epilogue"], ["a"], ["p", "prologue"]];
    const doc = makeDoc(specs);
    expect(doc.chapters.map((c) => c.id)).toEqual(["e", "a", "p"]);
    const imported = parseImportMarkdown(buildMarkdown(doc)).doc;
    expect(imported.chapters.map((c) => c.role ?? "-")).toEqual(["epilogue", "-", "prologue"]);
    const merged = mergeDocs(doc, doc, diffDocs(doc, doc), {}).doc;
    expect(merged.chapters.map((c) => c.id)).toEqual(["e", "a", "p"]);
  });
});

describe("the reorder confirmation", () => {
  const ask = (ids: string[], target: string, after = false, block = false) =>
    reorderDetail(state().doc, chapters(), ids, target, after, block);

  it("says what happens to the numbers", () => {
    expect(ask(["a"], "p")).toBe('"a" will move before the Prologue. It stays Chapter 1. The board will re-arrange to match.');
    expect(ask(["i"], "c")).toBe("The Interlude will move before \"c\". No chapter numbers change. The board will re-arrange to match.");
    expect(ask(["c"], "a")).toBe('"c" will move before "a". It becomes Chapter 1. The board will re-arrange to match.');
    expect(ask(["p"], "e", true)).toBe("The Prologue will move to the end of the book. No chapter numbers change. The board will re-arrange to match.");
    expect(ask(["b", "c"], "a", false, true)).toBe(
      "The 2 selected chapters will move before \"a\", keeping the order they're in now. Chapter numbers follow the new order. The board will re-arrange to match."
    );
  });

  it("reads as it always has with no roles", () => {
    load(makeDoc([["a"], ["b"], ["c"]]));
    expect(ask(["c"], "a")).toBe('"c" will move before "a", and the board will re-arrange to match.');
    expect(ask(["a"], "c", true)).toBe('"a" will move to the end of the book, and the board will re-arrange to match.');
    expect(ask(["b", "c"], "a", false, true)).toBe(
      "The 2 selected chapters will move before \"a\", keeping the order they're in now. The board will re-arrange to match."
    );
  });
});

describe("templates", () => {
  const FULL: Spec[] = [
    ["e", "epilogue"], ["a"], ["k", "coda"], ["p", "prologue"], ["i1", "interlude"],
    ["x", "foreword"], ["i2", "interlude"], ["p2", "prologue"],
  ];

  it("Insert adds before a closing Coda or Epilogue", () => {
    load(makeDoc([["p", "prologue"], ["a"], ["k", "coda"], ["e", "epilogue"]]));
    state().applyTemplate("three-act", "insert");
    const ids = order();
    expect(ids.slice(0, 2)).toEqual(["p", "a"]);
    expect(ids.slice(-2)).toEqual(["k", "e"]);
    expect(ids.length).toBeGreaterThan(4);
    expect(chapters().map((c) => c.num)).toEqual(ids.map((_, i) => i + 1));
    expect(state().doc.links.map((l) => l.toId)).toEqual(ids.slice(1));
    const cards = chapters().slice(2);
    expect(new Set(cards.map((c) => `${c.x},${c.y}`)).size).toBe(cards.length);
  });

  it("Replace keeps the four, grouped around the new chapters, and removes the rest", () => {
    load(makeDoc(FULL));
    const kept = byId("e").manuscript;
    state().applyTemplate("blank", "replace");
    const ids = order();
    expect(ids.slice(0, 2)).toEqual(["p", "p2"]);
    expect(ids.slice(3)).toEqual(["i1", "i2", "k", "e"]);
    expect(chapters()[2].title).toBe("Untitled Chapter");
    expect(byId("e").manuscript).toBe(kept);
    expect(chapters().map((c) => c.num)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(chapters().map((c) => `${c.x},${c.y}`)).size).toBe(7);
  });

  it("asks before Replace, and changes nothing until confirmed", () => {
    load(makeDoc(BOOK));
    const doc = state().doc;
    state().chooseTemplate("three-act", "replace");
    expect(state().doc).toBe(doc);
    expect(state().confirm).toMatchObject({
      message: "Replace 3 chapters with Three-Act Structure?",
      detail: "Your 3 chapters go, with their scenes and writing. The Prologue, Interlude and Epilogue stay. This can't be undone.",
      confirmLabel: "Replace",
    });
    state().confirm!.onConfirm();
    expect(order()).not.toContain("a");
    expect(order()).toContain("p");
  });

  it("does not ask for Insert, or when Replace removes nothing", () => {
    state().chooseTemplate("blank", "insert");
    expect(state().confirm).toBeNull();
    load(makeDoc([["p", "prologue"]]));
    state().chooseTemplate("blank", "replace");
    expect(state().confirm).toBeNull();
    expect(chapters()).toHaveLength(2);
  });

  it("asks in a book with no roles too", () => {
    const doc = makeDoc([["a"]]);
    expect(replaceQuestion(doc, doc.chapters, "X")).toEqual({
      message: "Replace 1 chapter with X?",
      detail: "Your 1 chapter goes, with its scenes and writing. This can't be undone.",
    });
  });
});

describe("Read only", () => {
  it("blocks adding, marking, moving and templates", () => {
    const doc = state().doc;
    setReadOnly(true);
    state().addChapter("prologue");
    state().setChapterRole("a", "coda");
    // A question already on screen when the switch is turned on.
    state().askConfirm({ message: "Make this a Coda?", onConfirm: () => state().setChapterRole("a", "coda") });
    state().confirm!.onConfirm();
    state().closeConfirm();
    state().reorderChapter("p", "c", false);
    state().applyTemplate("blank", "replace");
    state().chooseTemplate("blank", "replace");
    state().chooseTemplate("blank", "insert");
    expect(state().doc).toBe(doc);
    expect(state().confirm).toBeNull();
    setReadOnly(false);
  });
});

describe("export", () => {
  const written: Spec[] = [
    ["p", "prologue", "Before the Flood"],
    ["a", undefined, "The Map"],
    ["gap", undefined, "Unwritten"],
    ["b", undefined, "The Door"],
    ["e", "epilogue", "Epilogue"],
  ];
  const doc = () => {
    const d = makeDoc(written);
    return { ...d, chapters: d.chapters.map((c) => (c.id === "gap" ? { ...c, manuscript: "" } : c)) };
  };
  const headings = ["Prologue. Before the Flood", "Chapter 1. The Map", "Chapter 3. The Door", "Epilogue"];

  it("heads .md, .txt and .docx by role, numbered from the whole book", () => {
    expect(buildManuscriptMarkdown(doc()).match(/^## .*/gm)).toEqual(headings.map((h) => `## ${h}`));
    const txt = buildManuscriptText(doc());
    for (const h of headings) expect(txt).toContain(h.toUpperCase());
    expect(txt).not.toContain("CHAPTER 4");
    const docx = new TextDecoder().decode(buildDocx(doc(), {}));
    for (const h of headings) expect(docx).toContain(h);
    expect(docx).not.toContain("Chapter 4");
  });

  it("leaves a book with no roles as it was", () => {
    const plain = makeDoc([["a", undefined, "The Map"], ["b", undefined, ""]]);
    expect(buildManuscriptMarkdown(plain)).toBe(
      "# My Story\n\n## Chapter 1. The Map\n\nText of a.\n\n## Chapter 2. Chapter 2\n\nText of b.\n"
    );
    expect(buildMarkdown(plain)).toContain("### 1. The Map  ·");
    expect(plain.chapters.some((c) => "role" in c)).toBe(false);
  });

  it("round-trips roles through the markdown map", () => {
    const md = buildMarkdown(makeDoc(written));
    expect(md).toContain("### Prologue. Before the Flood  ·");
    expect(md).toContain("### 1. The Map  ·");
    expect(md).toContain("### Epilogue  ·");
    expect(md).toContain("across 3 chapters");
    const back = parseImportMarkdown(md).doc.chapters;
    expect(back.map((c) => [c.role, c.title])).toEqual([
      ["prologue", "Before the Flood"],
      [undefined, "The Map"],
      [undefined, "Unwritten"],
      [undefined, "The Door"],
      ["epilogue", "Epilogue"],
    ]);
  });

  it("imports a numbered chapter called Prologue as a chapter", () => {
    const [c] = parseImportMarkdown("# T\n\n## Act I\n\n### 1. Prologue\n1. Beat\n").doc.chapters;
    expect(c.role).toBeUndefined();
    expect(c.title).toBe("Prologue");
  });

  it("joins a book into one piece without carrying a role", () => {
    const d = makeDoc([["p", "prologue", ""], ["a", undefined, ""]]);
    const [merged] = collapseVersion({ chapters: d.chapters, links: d.links, storyNotes: "" }, "One", "heading").chapters;
    expect(merged.role).toBeUndefined();
    expect(merged.manuscript).toContain("## Prologue");
    expect(merged.manuscript).toContain("## Chapter 1");
  });

  it("appendIndex stops before a closing run only", () => {
    const d = makeDoc([["e", "epilogue"], ["a"], ["k", "coda"], ["e2", "epilogue"]]);
    expect(appendIndex(d, d.chapters)).toBe(2);
  });
});

describe("Compare & merge keeps a book in order", () => {
  const rows = (mine: StoryDoc, theirs: StoryDoc) => diffDocs(mine, theirs).sections.flatMap((s) => s.items);
  /** Take the rows whose key passes; all of them is "All from the file". */
  const take = (mine: StoryDoc, theirs: StoryDoc, pick: (key: string) => boolean = () => true) => {
    const choices: MergeChoices = Object.fromEntries(rows(mine, theirs).filter((i) => pick(i.key)).map((i) => [i.key, "theirs"]));
    return mergeDocs(mine, theirs, diffDocs(mine, theirs), choices).doc;
  };
  const ids = (d: StoryDoc) => d.chapters.map((c) => c.id);

  it("puts a new Prologue from the file first", () => {
    const mine = makeDoc([["a"], ["b"]]);
    const theirs = makeDoc([["p", "prologue"], ["a"], ["b"]]);
    for (const merged of [take(mine, theirs), take(mine, theirs, (k) => k.endsWith(":p"))]) {
      expect(ids(merged)).toEqual(["p", "a", "b"]);
      expect(shown(merged)).toEqual(["Prologue", "01", "02"]);
      expect(merged.chapters.map((c) => c.num)).toEqual([1, 2, 3]);
    }
  });

  it("follows a Prologue moved to the start in the file", () => {
    const mine = makeDoc([["a"], ["b"], ["c"]]);
    const theirs = makeDoc([["c", "prologue"], ["a"], ["b"]]);
    const merged = take(mine, theirs);
    expect(ids(merged)).toEqual(["c", "a", "b"]);
    expect(shown(merged)).toEqual(["Prologue", "01", "02"]);
  });

  it("numbers a phone-edited Chapter 1 as 1, not 0", () => {
    const mine = makeDoc([["p", "prologue"], ["a"], ["b"]]);
    const theirs = makeDoc([["a", undefined, "Edited on the phone"], ["b"]]);
    const merged = take(mine, theirs, (k) => k.endsWith(":a"));
    expect(ids(merged)).toEqual(["p", "a", "b"]);
    expect(shown(merged)).toEqual(["Prologue", "01", "02"]);
    expect(merged.chapters[1].title).toBe("Edited on the phone");
  });

  it("calls a chapter's num its position", () => {
    const item = rows(makeDoc([["a"], ["b"]]), makeDoc([["b"], ["a"]])).find((i) => i.addr.kind === "chapter")!;
    expect(item.detail.map((d) => d.label)).toContain("position");
    expect(item.detail.map((d) => d.label)).not.toContain("num");
  });
});

describe("the markdown map keeps board order", () => {
  const trip = () => parseImportMarkdown(buildMarkdown(state().doc)).doc.chapters.map((c) => [c.title, c.role, c.act]);
  const board = () => chapters().map((c) => [c.title, c.role, c.act]);

  it("after Replace and after Insert, leaving acts alone", () => {
    for (const mode of ["replace", "insert"] as const) {
      load(makeDoc([["a"], ["b"], ["e", "epilogue", "Epilogue"]]));
      state().applyTemplate("three-act", mode);
      expect(byId("e").act).toBe(1);
      expect(trip()).toEqual(board());
    }
  });

  it("after a drag between acts", () => {
    const doc = makeDoc([["a"], ["b"], ["c"]]);
    load({ ...doc, chapters: doc.chapters.map((c) => (c.id === "c" ? { ...c, act: 2 } : c)) });
    state().reorderChapter("a", "c", true);
    expect(order()).toEqual(["b", "c", "a"]);
    expect(trip()).toEqual(board());
    expect(buildMarkdown(state().doc).match(/^## Act .*/gm)).toEqual(["## Act I", "## Act II", "## Act I"]);
  });
});

describe("titles that already name their role", () => {
  it("prints the name once", () => {
    const heading = (title: string) =>
      buildManuscriptMarkdown(makeDoc([["p", "prologue", title]])).match(/^## (.*)/m)![1];
    for (const t of ["Prologue: Before the Flood", "Prologue - Before the Flood", "PROLOGUE. Before", "Prologue — Before"])
      expect(heading(t)).toBe(t);
    expect(heading("Prologue-shaped")).toBe("Prologue. Prologue-shaped");
  });

  it("imports a colon or dash heading as a role", () => {
    const md = "# T\n\n## Act I\n\n### Prologue: Before\n1. b\n\n### Interlude — Tides · 3 words\n1. b\n\n### Epilogue - After\n1. b\n\n### Coda-driven\n1. b\n\n### 1. Prologue: Numbered\n1. b\n";
    expect(parseImportMarkdown(md).doc.chapters.map((c) => [c.role, c.title])).toEqual([
      ["prologue", "Before"],
      ["interlude", "Tides"],
      ["epilogue", "After"],
      [undefined, "Coda-driven"],
      [undefined, "Prologue: Numbered"],
    ]);
  });
});
