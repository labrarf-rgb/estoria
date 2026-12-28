import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryDoc } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import { MemoryDir, memoryStorage } from "@/test/memoryDir";
import { addWords, dayTotals } from "@/lib/paceLog";
import { addFlag, proofMarks, removeFlag, setPlace } from "@/lib/proofread";

/**
 * Sync and the proofread record. Same in-memory folder as paceSync.test.ts.
 * A difference that is only marks (and Pace) never opens the conflict dialog,
 * and whatever a conflict keeps, both sides' marks survive.
 */

let folder: MemoryDir | null = null;

vi.mock("@/lib/backup", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/backup")>();
  return {
    ...real,
    getBackupDir: vi.fn(async () => folder?.asHandle() ?? null),
    forgetBackupDir: vi.fn(async () => {
      folder = null;
    }),
  };
});

const { fingerprint, resolveConflict, syncProject } = await import("@/lib/sync");
const { getLastSynced } = await import("@/lib/syncBaseline");
const { mergeDocs } = await import("@/lib/merge");
vi.stubGlobal("localStorage", memoryStorage());
const { useStore } = await import("@/store/useStore");

const LIVE = "my-story.estoria.json";
const dir = () => folder!;
const fileDoc = () => normalizeDoc(dir().json(LIVE));
const tick = () => vi.setSystemTime(Date.now() + 1000);

const doc = () =>
  normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: [{ id: "c1", title: "Arrival", scenes: ["a"], manuscript: "One.\n\nTwo." }],
  });

const flag = (d: StoryDoc, id: string, pos: number, at = Date.now()): StoryDoc => ({
  ...d,
  proofread: addFlag(d.proofread, id, "book-1", "main", { ch: "c1", pos, text: pos ? "Two." : "One." }, at),
});
const retitle = (d: StoryDoc, title: string): StoryDoc => ({
  ...d,
  chapters: d.chapters.map((c) => ({ ...c, title })),
});
const ids = (d: StoryDoc) => proofMarks(d).flags.map((f) => f.id).sort();

beforeEach(() => {
  folder = new MemoryDir();
  vi.stubGlobal("localStorage", memoryStorage());
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 11, 9, 0, 0));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("a difference that is only marks", () => {
  it("merges two devices marking at once, with no dialog", async () => {
    const base = doc();
    await syncProject(base);
    tick();
    dir().put(LIVE, JSON.stringify(flag(base, "phone", 1)));
    const res = await syncProject(flag(base, "here", 0));
    expect(res.kind).toBe("pulled");
    if (res.kind !== "pulled") return;
    expect(ids(res.doc)).toEqual(["here", "phone"]);
    expect(ids(fileDoc())).toEqual(["here", "phone"]);
    expect((await syncProject(res.doc)).kind).toBe("in-sync");
  });

  it("merges a difference in both Pace and marks without a dialog", async () => {
    const base = doc();
    await syncProject(base);
    tick();
    dir().put(LIVE, JSON.stringify({ ...base, pace: addWords(undefined, "android-b", "2026-10-11", 90, 2) }));
    const res = await syncProject(flag(base, "here", 0));
    expect(res.kind).toBe("pulled");
    expect(ids(fileDoc())).toEqual(["here"]);
    expect(dayTotals(fileDoc().pace).get("2026-10-11")).toBe(90);
  });

  it("keeps a removal against a file that still has the mark", async () => {
    const base = flag(doc(), "f", 0);
    await syncProject(base);
    tick();
    const place = { ch: "c1", pos: 1, text: "Two." };
    dir().put(
      LIVE,
      JSON.stringify({ ...base, proofread: setPlace(base.proofread, "book-1", "main", place, Date.now()) })
    );
    const res = await syncProject({ ...base, proofread: removeFlag(base.proofread, "f", Date.now()) });
    expect(res.kind).toBe("pulled");
    expect(ids(fileDoc())).toEqual([]);
    expect(proofMarks(fileDoc()).place).not.toBeNull();
  });

  it("keeps marks when a file from an older build comes in without them", async () => {
    const mine = flag(doc(), "f", 0);
    await syncProject(mine);
    tick();
    dir().put(LIVE, JSON.stringify(retitle(doc(), "Phone")));
    const res = await syncProject(mine);
    expect(res.kind).toBe("pulled");
    if (res.kind !== "pulled") return;
    expect(ids(res.doc)).toEqual(["f"]);
    expect(res.doc.chapters[0].title).toBe("Phone");
  });
});

describe("typing while a marks-only sync runs", () => {
  it("survives, and is still unsynced afterwards", async () => {
    const base = doc();
    await syncProject(base);
    tick();
    dir().put(LIVE, JSON.stringify(flag(base, "phone", 1)));
    const mine = flag(base, "here", 0);
    useStore.setState({ doc: mine });

    const running = syncProject(useStore.getState().doc);
    useStore.getState().setManuscript("c1", "One.\n\nTwo, and typed during the sync.");
    const res = await running;
    if (res.kind !== "pulled" || !res.recordsOnly) throw new Error(res.kind);
    // As the footer does it.
    useStore.getState().mergePace(res.doc.pace);
    useStore.getState().mergeProofread(res.doc.proofread);
    await res.commit();

    const here = useStore.getState().doc;
    expect(here.chapters[0].manuscript).toContain("typed during the sync");
    expect(ids(here)).toEqual(["here", "phone"]);
    // Recorded as agreed: what was written, not what is here now.
    expect(getLastSynced("folder", "p1")).toBe(await fingerprint(fileDoc()));
    tick();
    expect((await syncProject(here)).kind).toBe("pushed");
    expect(fileDoc().chapters[0].manuscript).toContain("typed during the sync");
    expect(ids(fileDoc())).toEqual(["here", "phone"]);
  });
});

describe("writing on both sides, marks on one", () => {
  async function clash() {
    const base = doc();
    await syncProject(base);
    tick();
    const file = retitle(base, "Written elsewhere");
    dir().put(LIVE, JSON.stringify(file));
    const mine = flag(retitle(base, "Written here"), "here", 0);
    const res = await syncProject(mine);
    // Both sides wrote, so it asks. (One side writing is in syncBare.test.ts.)
    if (res.kind !== "conflict") throw new Error(res.kind);
    return { mine, res };
  }

  it("keeping this copy still leaves the file's marks here and in the file", async () => {
    const { mine, res } = await clash();
    const theirs = flag(res.remote, "phone", 1);
    dir().put(LIVE, JSON.stringify(theirs)); // a folder choice is refused unless the file holds this
    const out = await resolveConflict(mine, theirs, "mine");
    expect(out.applied).toBeNull();
    expect(Object.keys(out.proofread!.flags!).sort()).toEqual(["here", "phone"]);
    expect(ids(fileDoc())).toEqual(["here", "phone"]);

    // As the footer does it: fold into the store, then the next push.
    useStore.setState({ doc: mine });
    useStore.getState().mergeProofread(out.proofread);
    expect(ids(useStore.getState().doc)).toEqual(["here", "phone"]);
    tick();
    expect((await syncProject(useStore.getState().doc)).kind).toBe("in-sync");
    expect(ids(fileDoc())).toEqual(["here", "phone"]);
  });

  it("keeping the file's copy keeps this one's marks", async () => {
    const { mine, res } = await clash();
    const out = await resolveConflict(mine, res.remote, "theirs");
    expect(ids(out.applied!)).toEqual(["here"]);
    expect(out.applied!.chapters[0].title).toBe("Written elsewhere");
  });

  it("a part-by-part merge keeps them", async () => {
    const { mine, res } = await clash();
    const merged = mergeDocs(mine, res.remote, res.diff, {}).doc;
    expect(ids(merged)).toEqual(["here"]);
  });
});
