import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProofLog, StoryDoc } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import { collapseToPiece } from "@/lib/piece";
import { bringIn, takeOut, toAnthology } from "@/lib/anthology";
import { memoryStorage } from "@/test/memoryDir";
import {
  addFlag,
  findSpot,
  openings,
  proofMarks,
  readProofread,
  refreshAnchors,
  removeFlag,
  removePlace,
  setPlace,
  setProofreadOn,
  spotAt,
  unionProofread,
} from "@/lib/proofread";

vi.stubGlobal("localStorage", memoryStorage());
const { useStore } = await import("@/store/useStore");
const { resetReadOnlyForTests, setReadOnly } = await import("@/lib/readOnly");

const ONE = "The ferry came in late.\n\nNobody was waiting on the quay.\n\nShe walked up alone.";
const TWO = "The ferry came in late.\n\nThis time her brother stood there.";
const BOOK = "book-1";
const MAIN = "main";

function makeDoc(over: Record<string, unknown> = {}): StoryDoc {
  return normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: [
      { id: "c1", num: 1, title: "Arrival", scenes: ["a"], manuscript: ONE },
      { id: "c2", num: 2, title: "Departure", scenes: ["b"], manuscript: TWO },
    ],
    ...over,
  });
}

const spot = (ch: "c1" | "c2", pos: number) => spotAt(ch, ch === "c1" ? ONE : TWO, pos)!;

/** A place in chapter 1 and one flag in chapter 2. */
function marked(doc = makeDoc()): StoryDoc {
  let p = setProofreadOn(undefined, true, 1);
  p = setPlace(p, BOOK, MAIN, spot("c1", 1), 10);
  p = addFlag(p, "f1", BOOK, MAIN, spot("c2", 1), 10);
  return { ...doc, proofread: p };
}

const at = (doc: StoryDoc) => {
  const m = proofMarks(doc);
  return {
    place: m.place && [m.place.anchor.ch, m.place.anchor.pos],
    flags: m.flags.map((f) => [f.anchor.ch, f.anchor.pos]),
  };
};

/** Merge both ways round, insisting they agree. */
function union(a: ProofLog | undefined, b: ProofLog | undefined): ProofLog {
  const ab = unionProofread(a, b)!;
  expect(unionProofread(b, a)).toEqual(ab);
  return ab;
}

describe("merging", () => {
  const base = setPlace(undefined, BOOK, MAIN, spot("c1", 0), 10);

  it("keeps what two devices marked at once", () => {
    const a = addFlag(base, "fa", BOOK, MAIN, spot("c1", 1), 20);
    const b = addFlag(base, "fb", BOOK, MAIN, spot("c2", 1), 20);
    expect(Object.keys(union(a, b).flags!).sort()).toEqual(["fa", "fb"]);
  });

  it("does not bring a removed mark back from an older copy", () => {
    const old = addFlag(base, "f", BOOK, MAIN, spot("c1", 1), 20);
    const gone = removePlace(removeFlag(old, "f", 30), BOOK, MAIN, 30);
    const m = union(old, gone);
    expect(m.flags!.f.gone).toBe(true);
    expect(m.places![BOOK][MAIN].gone).toBe(true);
  });

  it("removes a mark even when the remover's clock is behind", () => {
    const old = addFlag(undefined, "f", BOOK, MAIN, spot("c1", 1), 5000);
    expect(union(old, removeFlag(old, "f", 10)).flags!.f.gone).toBe(true);
  });

  it("takes the newer of two places, and no anchor refresh beats it", () => {
    const newer = setPlace(base, BOOK, MAIN, spot("c2", 1), 20);
    const refreshed = refreshAnchors(base, BOOK, MAIN, "c1", "A new first line.\n\n" + ONE, 900)!;
    expect(refreshed.places![BOOK][MAIN].anchor).toMatchObject({ pos: 1, at: 900 });
    expect(refreshed.places![BOOK][MAIN].at).toBe(10);
    expect(union(refreshed, newer).places![BOOK][MAIN].anchor.ch).toBe("c2");
    // Between two copies of the same mark, the refreshed anchor wins.
    expect(union(refreshed, base).places![BOOK][MAIN].anchor.pos).toBe(1);
  });

  it("settles equal time stamps the same way from both sides", () => {
    const a = setPlace(undefined, BOOK, MAIN, spot("c1", 1), 10);
    const b = setPlace(undefined, BOOK, MAIN, spot("c2", 1), 10);
    union(a, b);
    expect(union({ view: { on: true, at: 5 } }, { view: { on: false, at: 5 } }).view!.on).toBe(true);
    const live = addFlag(undefined, "f", BOOK, MAIN, spot("c1", 1), 10);
    const gone: ProofLog = { flags: { f: { ...live.flags!.f, gone: true } } };
    expect(union(live, gone).flags!.f.gone).toBe(true);
  });
});

describe("reading", () => {
  it.each([undefined, null, 7, "x", [], {}, { places: 3, flags: "no", view: { on: "yes" } }, { flags: { a: null } }])(
    "reads %j as no record, without throwing",
    (raw) => {
      expect(readProofread(raw)).toBeUndefined();
      expect(() => makeDoc({ proofread: raw })).not.toThrow();
    }
  );

  it("keeps the good cells of a damaged record", () => {
    const good = marked().proofread!;
    const raw = { ...good, flags: { ...good.flags, bad: { at: "no" }, half: { at: 1, anchor: {} } } };
    expect(readProofread(raw)).toEqual(good);
    expect(makeDoc({ proofread: good }).proofread).toEqual(good);
  });

  it("leaves a project without marks byte-identical", () => {
    const doc = makeDoc();
    expect("proofread" in doc).toBe(false);
    expect(JSON.stringify(normalizeDoc(JSON.parse(JSON.stringify(doc))))).toBe(JSON.stringify(doc));
    expect("proofread" in collapseToPiece(doc, "story", "break")).toBe(false);
  });
});

describe("anchors", () => {
  const anchor = spot("c1", 1);

  it("finds the block by text, then closest text, then position", () => {
    expect(findSpot("New.\n\nMore.\n\n" + ONE, anchor)).toBe(3);
    expect(findSpot(ONE.replace("Nobody was waiting", "Nobody at all was waiting"), anchor)).toBe(1);
    expect(findSpot("Zzz.\n\nQqq.", anchor)).toBe(1);
    expect(findSpot("", anchor)).toBe(-1);
    expect(openings(ONE)).toHaveLength(3);
  });

  it("changes nothing when nothing moved, or the prose is emptied", () => {
    const log = marked().proofread!;
    expect(refreshAnchors(log, BOOK, MAIN, "c1", ONE, 99)).toBe(log);
    expect(refreshAnchors(log, BOOK, MAIN, "c1", "", 99)).toBe(log);
  });

  it("hides marks whose chapter is gone", () => {
    const doc = marked();
    expect(at({ ...doc, chapters: doc.chapters.slice(0, 1) })).toEqual({ place: ["c1", 1], flags: [] });
  });
});

describe("following an edit", () => {
  /** Mark block `pos` of `before`, edit to `after`, and say which block it is on. */
  const follow = (before: string[], pos: number, after: string[]) => {
    const a = before.join("\n\n");
    const b = after.join("\n\n");
    const log = addFlag(undefined, "f", BOOK, MAIN, spotAt("c1", a, pos)!, 1);
    return refreshAnchors(log, BOOK, MAIN, "c1", b, 2, a)!.flags!.f.anchor.pos;
  };
  const he = '"No," he said.';
  const she = '"No," she said.';
  const long = "The harbour had been empty all winter and nobody expected that to change.";

  it("stays on an extended line, not its look-alike", () => {
    expect(follow(["A.", he, she, "Z."], 1, ["A.", '"No," he said, and turned away from the window.', she, "Z."])).toBe(1);
    expect(follow(["A.", she, he], 2, ["A.", she, '"No," he said, much later than that.'])).toBe(2);
  });

  it("tells exact repeats apart", () => {
    const list = ["Yes.", "One.", "Yes.", "Two.", "Yes."];
    expect(follow(list, 2, ["Yes.", "One.", "Yes, she said.", "Two.", "Yes."])).toBe(2);
    expect(follow(list, 4, ["New.", ...list])).toBe(5);
    expect(follow(list, 0, ["Yes.", "Added.", ...list.slice(1)])).toBe(0);
  });

  it("follows a split, a join and a deletion", () => {
    expect(follow(["A.", long, "Z."], 1, ["A.", long.slice(0, 40), long.slice(41), "Z."])).toBe(1);
    expect(follow(["A.", he, long, "Z."], 2, ["A.", `${he} ${long}`, "Z."])).toBe(1);
    expect(follow(["A.", he, long, "Z."], 1, ["A.", `${he} ${long}`, "Z."])).toBe(1);
    expect(follow(["A.", long, she, "Z."], 1, ["A.", she, "Z."])).toBe(1);
    expect(follow(["A.", long, "Z."], 2, ["A.", "Z."])).toBe(1);
  });

  it("keeps the position when nothing matches with confidence", () => {
    expect(follow([he, long, she], 1, [he, "Qqq xxx vvv.", she])).toBe(1);
    expect(findSpot([he, "Something else.", she].join("\n\n"), { ch: "c1", pos: 1, text: long })).toBe(1);
  });

  it("follows a paragraph moved elsewhere", () => {
    expect(follow(["A.", long, "B.", "C."], 1, ["A.", "B.", "C.", long])).toBe(3);
  });

  it("is what typing in the store does", () => {
    useStore.setState({ doc: marked() });
    const s = () => useStore.getState();
    s().setManuscript("c1", "New.\n\n" + ONE);
    s().setManuscript("c1", "New.\n\n" + ONE.replace("Nobody was waiting on the quay.", "Everyone was there."));
    s().recomputeWords("c1");
    expect(at(s().doc).place).toEqual(["c1", 2]);
  });
});

describe("merging a book into a series", () => {
  it("carries each version's marks to the book's new id", () => {
    useStore.setState({ doc: { ...marked(), id: "src" }, projectStash: {} });
    useStore.getState().addDraft("Two");
    const target = normalizeDoc({ id: "dst", projectTitle: "Series", chapters: [] });
    useStore.setState({ projectStash: { dst: target } });
    useStore.getState().mergeProjectIntoSeries("src", "dst");
    const out = useStore.getState().doc;
    const book = out.books[out.books.length - 1].id;
    const want = { place: ["c1", 1], flags: [["c2", 1]] };
    const inBook = (d: StoryDoc) => {
      const m = proofMarks(d, book);
      return {
        place: m.place && [m.place.anchor.ch, m.place.anchor.pos],
        flags: m.flags.map((f) => [f.anchor.ch, f.anchor.pos]),
      };
    };
    expect(inBook(out)).toEqual(want);
    expect(Object.keys(out.proofread!.places![book])).toHaveLength(2);
    expect(out.proofread!.view!.on).toBe(true);
  });
});

describe("carried through a change of shape", () => {
  it.each([
    ["break", 5],
    ["heading", 6],
    ["none", 4],
  ] as const)("turn into single piece (%s) puts each mark on its own paragraph", (join, flagPos) => {
    const out = collapseToPiece(marked(), "story", join);
    const text = out.chapters[0].manuscript!;
    const placePos = join === "heading" ? 2 : 1;
    expect(at(out)).toEqual({ place: ["c1", placePos], flags: [["c1", flagPos]] });
    expect(openings(text)[flagPos]).toBe("This time her brother stood there.");
    expect(openings(text)[placePos]).toBe("Nobody was waiting on the quay.");
  });

  const piece = () =>
    marked(
      makeDoc({
        id: "p2",
        form: "piece",
        chapters: [{ id: "c1", title: "Solo", scenes: ["a"], manuscript: ONE }],
      })
    );

  it("bring in puts them on the new piece, and take out brings them back", () => {
    const anth = toAnthology(makeDoc());
    const source = piece();
    const into = bringIn(anth, source, "", 50);
    const added = into.chapters.find((c) => c.title === "My Story")!;
    expect(at(into)).toEqual({ place: [added.id, 1], flags: [] });

    const out = takeOut({ ...into, proofread: addFlag(into.proofread, "g", BOOK, MAIN, { ...spot("c1", 2), ch: added.id }, 60) }, added.id)!;
    expect(at(out)).toEqual({ place: [added.id, 1], flags: [[added.id, 2]] });
  });

  const flagged = () => {
    const source = piece();
    return { ...source, proofread: addFlag(source.proofread, "s1", BOOK, MAIN, spot("c1", 2), 20) };
  };

  it("bring in carries flags, and the same source twice keeps both sets", () => {
    const source = flagged();
    const once = bringIn(toAnthology(makeDoc()), source, "", 50);
    const twice = bringIn(once, source, "", 60);
    const added = twice.chapters.filter((c) => c.title === "My Story").map((c) => c.id);
    expect(added).toHaveLength(2);
    expect(at(twice).flags).toEqual(added.map((id) => [id, 2]));
  });

  it("bring in puts the marks into every version of the anthology", () => {
    const anth = toAnthology(makeDoc());
    const two: StoryDoc = {
      ...anth,
      drafts: [...anth.drafts, { id: "d2", name: "Two" }],
      draftData: { d2: { chapters: anth.chapters, links: [], storyNotes: "" } },
    };
    const into = bringIn(two, flagged(), "", 50);
    expect(at(into).flags).toHaveLength(1);
    expect(at({ ...into, activeDraftId: "d2", chapters: into.draftData.d2.chapters })).toEqual(at(into));
  });

  it("turn into single piece finds a stale mark in its own chapter", () => {
    const doc = marked();
    const stale = {
      ...doc,
      chapters: doc.chapters.map((c) => (c.id === "c2" ? { ...c, manuscript: "New opening.\n\n" + TWO } : c)),
    };
    const out = collapseToPiece(stale, "story", "none");
    expect(openings(out.chapters[0].manuscript!)[at(out).flags[0][1] as number]).toBe(
      "This time her brother stood there."
    );
  });

  it("bring in leaves a place the anthology already has", () => {
    const into = bringIn({ ...toAnthology(marked()) }, piece(), "", 50);
    expect(at(into).place).toEqual(["c1", 1]);
  });
});

describe("in the store", () => {
  beforeEach(() => {
    resetReadOnlyForTests();
    useStore.setState({ doc: marked() });
  });

  const s = () => useStore.getState();

  it("sets and removes marks on the version being viewed", () => {
    s().setProofPlace("c2", 0);
    s().addProofFlag("c1", 2);
    expect(at(s().doc)).toEqual({ place: ["c2", 0], flags: [["c1", 2], ["c2", 1]] });
    s().removeProofPlace();
    s().removeProofFlag("f1");
    expect(at(s().doc)).toEqual({ place: null, flags: [["c1", 2]] });
  });

  it("copies marks into a new version with its prose, and they part ways", () => {
    s().addDraft("Two");
    const draft = s().doc.activeDraftId;
    expect(at(s().doc)).toEqual({ place: ["c1", 1], flags: [["c2", 1]] });
    s().removeProofPlace();
    s().setActiveDraft(MAIN);
    expect(at(s().doc).place).toEqual(["c1", 1]);
    expect(s().doc.proofread!.places![BOOK][draft].gone).toBe(true);
  });

  it("leaves them behind when the new version has no prose", () => {
    s().addDraft("Bare", { copyProse: false });
    expect(at(s().doc)).toEqual({ place: null, flags: [] });
  });

  it("turns on at Draft done, and reopening leaves it", () => {
    useStore.setState({ doc: makeDoc() });
    s().markDraftDone();
    expect(s().doc.proofread!.view!.on).toBe(true);
    s().reopenDraft();
    expect(s().doc.proofread!.view!.on).toBe(true);
  });

  it("changes nothing in Read only", () => {
    const before = s().doc;
    setReadOnly(true);
    s().setProofreadOn(false);
    s().setProofPlace("c2", 0);
    s().removeProofPlace();
    s().addProofFlag("c1", 2);
    s().removeProofFlag("f1");
    s().refreshProofAnchors("c1");
    s().mergeProofread({ view: { on: false, at: 1e15 } });
    expect(s().doc).toBe(before);
    setReadOnly(false);
  });
});
