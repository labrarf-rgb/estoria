import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryDoc } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import { MemoryDir, memoryStorage } from "@/test/memoryDir";
import { addWords, dayTotals } from "@/lib/paceLog";
import { addFlag, proofMarks, withoutRecords } from "@/lib/proofread";

/**
 * C2: writing on one side and only marks or Pace on the other needs no dialog.
 * The second baseline (the fingerprint without those records) says which side
 * is which; without one that belongs to the last agreed copy, the dialog.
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

const { pushCanonicalIfSafe, resolveConflict, syncProject } = await import("@/lib/sync");
const { lastBareKey, lastSyncedKey } = await import("@/lib/syncBaseline");

const LIVE = "my-story.estoria.json";
const dir = () => folder!;
const fileDoc = () => normalizeDoc(dir().json(LIVE));
const put = (d: StoryDoc) => dir().put(LIVE, JSON.stringify(d));
const tick = () => vi.setSystemTime(Date.now() + 1000);

const base = () =>
  normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: [{ id: "c1", title: "Arrival", scenes: ["a"], manuscript: "One.\n\nTwo." }],
  });
const written = (d: StoryDoc, text = "One.\n\nTwo, rewritten."): StoryDoc => ({
  ...d,
  chapters: [{ ...d.chapters[0], manuscript: text }],
});
const marked = (d: StoryDoc, id: string): StoryDoc => ({
  ...d,
  proofread: addFlag(d.proofread, id, "book-1", "main", { ch: "c1", pos: 0, text: "One." }, Date.now()),
});
const paced = (d: StoryDoc, device: string): StoryDoc => ({
  ...d,
  pace: addWords(d.pace, device, "2026-10-11", 90, Date.now()),
});
const prose = (d: StoryDoc) => d.chapters[0].manuscript;
const flags = (d: StoryDoc) => proofMarks(d).flags.map((f) => f.id);
const words = (d: StoryDoc) => dayTotals(d.pace).get("2026-10-11");

/** Both sides start agreed. */
async function agreed() {
  const d = base();
  await syncProject(d);
  tick();
  return d;
}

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

for (const [name, record, has] of [
  ["marks", (d: StoryDoc) => marked(d, "f"), (d: StoryDoc) => flags(d).includes("f")],
  ["the word log", (d: StoryDoc) => paced(d, "android-b"), (d: StoryDoc) => words(d) === 90],
] as const) {
  describe(`writing on one side, ${name} on the other`, () => {
    it("pushes what was written here, with the file's records folded in", async () => {
      const d = await agreed();
      put(record(d));
      const mine = written(d);
      const res = await syncProject(mine);
      expect(res).toMatchObject({ kind: "pulled", recordsOnly: true });
      expect(prose(fileDoc())).toBe(prose(mine));
      expect(has(fileDoc())).toBe(true);
      expect(res.kind === "pulled" && has(res.doc)).toBe(true);
    });

    it("pulls what was written in the file, with this copy's records folded in", async () => {
      const d = await agreed();
      put(written(d));
      const res = await syncProject(record(d));
      expect(res.kind).toBe("pulled");
      if (res.kind !== "pulled") return;
      expect(res.recordsOnly).toBeUndefined();
      expect(prose(res.doc)).toBe(prose(written(d)));
      expect(has(res.doc)).toBe(true);
      expect(dir().names().some((n) => n.includes("before-pull"))).toBe(true);
      res.commit();
      tick();
      expect((await syncProject(res.doc)).kind).toBe("pushed");
      expect(has(fileDoc())).toBe(true);
    });
  });
}

describe("when the dialog is still right", () => {
  it("opens it when both sides' writing changed", async () => {
    const d = await agreed();
    put(marked(written(d, "Theirs."), "f"));
    expect((await syncProject(written(d))).kind).toBe("conflict");
  });

  it("opens it with no second baseline, as after the update", async () => {
    const d = await agreed();
    localStorage.removeItem(lastBareKey("folder", "p1"));
    put(marked(d, "f"));
    expect((await syncProject(written(d))).kind).toBe("conflict");
  });

  it("opens it when an older build has moved the last agreed copy on its own", async () => {
    const d = await agreed();
    // It writes the one key it knows about, leaving the pair behind.
    localStorage.setItem(lastSyncedKey("folder", "p1"), "written-by-an-older-build");
    put(marked(d, "f"));
    expect((await syncProject(written(d))).kind).toBe("conflict");
  });

  it("puts the marks back when an older app rewrote the file without them", async () => {
    let d = base();
    d = marked(d, "f");
    await syncProject(d);
    tick();
    put(withoutRecords(d));
    const res = await syncProject(written(d));
    expect(res.kind).toBe("pushed");
    expect(flags(fileDoc())).toEqual(["f"]);
    expect(prose(fileDoc())).toBe(prose(written(d)));
  });

  it("keeps the pair right after a conflict is resolved", async () => {
    const d = await agreed();
    put(written(d, "Theirs."));
    const res = await syncProject(written(d));
    if (res.kind !== "conflict") throw new Error(res.kind);
    const receipt = await resolveConflict(written(d), res.remote, "theirs", res.rev);
    receipt.commit();
    tick();
    put(marked(receipt.applied!, "f"));
    expect(await syncProject(written(receipt.applied!, "Next."))).toMatchObject({ recordsOnly: true });
  });
});

describe("the automatic push", () => {
  it("writes, and hands the file's records back to be folded in", async () => {
    const d = await agreed();
    put(marked(d, "f"));
    const fold = vi.fn(() => true);
    expect(await pushCanonicalIfSafe(written(d), fold)).toBe("updated");
    expect(flags(fileDoc())).toEqual(["f"]);
    expect(prose(fileDoc())).toBe(prose(written(d)));
    expect(fold).toHaveBeenCalledOnce();
  });

  it("leaves the file alone when nothing can take the records", async () => {
    const d = await agreed();
    put(marked(d, "f"));
    expect(await pushCanonicalIfSafe(written(d))).toBe("behind");
    expect(prose(fileDoc())).toBe(prose(d));
  });

  it("never pulls: writing in the file is left for the Sync button", async () => {
    const d = await agreed();
    put(written(d, "Theirs."));
    expect(await pushCanonicalIfSafe(marked(d, "f"), () => true)).toBe("behind");
  });

  it("records nothing when the fold could not happen, so the next Sync merges again", async () => {
    const d = await agreed();
    put(marked(d, "f"));
    await pushCanonicalIfSafe(written(d), () => false);
    tick();
    const res = await syncProject(written(d));
    expect(res).toMatchObject({ kind: "pulled", recordsOnly: true });
    expect(flags(fileDoc())).toEqual(["f"]);
  });
});
