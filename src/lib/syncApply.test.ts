import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryDoc } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import { MemoryDir, memoryStorage } from "@/test/memoryDir";
import { addWords } from "@/lib/paceLog";

/**
 * C1: a Sync waits on the file, and the writer doesn't. Whatever is typed, and
 * whichever project is opened, while it waits must survive. `MemoryDir.onRead`
 * stands in for "meanwhile".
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

const { canonicalFileName, fingerprint, pushCanonicalIfSafe, syncProject } = await import("@/lib/sync");
const { resolveAndApply, restoreAndApply, syncAndApply } = await import("@/lib/syncApply");
const { getLastSynced } = await import("@/lib/syncBaseline");
vi.stubGlobal("localStorage", memoryStorage());
const { useStore } = await import("@/store/useStore");

const LIVE = "my-story.estoria.json";
const canonical = () => canonicalFileName(here());
const dir = () => folder!;
const fileDoc = () => normalizeDoc(dir().json(LIVE));
const here = () => useStore.getState().doc;
const prose = (d: StoryDoc = here()) => d.chapters[0].manuscript;
const type = (text: string) => useStore.getState().setManuscript("c1", text);
const tick = () => vi.setSystemTime(Date.now() + 1000);

const port = {
  getDoc: here,
  applyPulled: (d: StoryDoc) => useStore.getState().replaceDoc(d),
  foldRecords: (d: Pick<StoryDoc, "pace" | "proofread">) => {
    useStore.getState().mergePace(d.pace);
    useStore.getState().mergeProofread(d.proofread);
  },
};

const base = () =>
  normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: [{ id: "c1", title: "Arrival", scenes: ["a"], manuscript: "One." }],
  });

/** Open a synced project; then another device writes `theirs` to the file. */
async function synced(theirs?: string) {
  useStore.setState({ doc: base(), projectStash: {} });
  await syncProject(here());
  tick();
  if (theirs) {
    const d = fileDoc();
    dir().put(LIVE, JSON.stringify({ ...d, chapters: [{ ...d.chapters[0], manuscript: theirs }] }));
  }
}

/** Sync into the conflict dialog, and hand back what it would hold. */
async function conflicted() {
  const run = await syncAndApply(port);
  if (run.kind !== "done" || run.res.kind !== "conflict") throw new Error("expected a conflict");
  return { local: run.compared, remote: run.res.remote, rev: run.res.rev };
}

/** Do `act` once, the first time the live file is read. */
function meanwhile(act: () => void, every = false) {
  let done = false;
  dir().onRead = (name) => {
    if (name !== LIVE || (done && !every)) return;
    done = true;
    act();
  };
}

const other = () =>
  normalizeDoc({ id: "p2", projectTitle: "Other", chapters: [{ id: "c1", title: "B", manuscript: "Bee." }] });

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

describe("typing while a Sync waits", () => {
  it("is not replaced by a pull: both versions end up in the conflict dialog", async () => {
    await synced("Theirs.");
    meanwhile(() => type("One. Typed."));
    const r = await syncAndApply(port);
    expect(prose()).toBe("One. Typed.");
    expect(r).toMatchObject({ kind: "done", res: { kind: "conflict" } });
    expect(prose(fileDoc())).toBe("Theirs.");
  });

  it("survives a merge of the word log alone, and is still pushed after", async () => {
    await synced();
    dir().put(LIVE, JSON.stringify({ ...fileDoc(), pace: addWords(undefined, "android-b", "2026-10-11", 9, 2) }));
    useStore.setState({ doc: { ...here(), pace: addWords(undefined, "web-a", "2026-10-11", 4, 3) } });
    meanwhile(() => type("One. Typed."));
    await syncAndApply(port);
    expect(prose()).toBe("One. Typed.");
    expect(await syncAndApply(port)).toMatchObject({ res: { kind: "pushed" } });
    expect(prose(fileDoc())).toBe("One. Typed.");
  });

  it("records no baseline for a pull that was not applied", async () => {
    await synced("Theirs.");
    const last = getLastSynced("folder", "p1");
    let n = 0;
    meanwhile(() => type(`Typed ${++n}`), true);
    await syncAndApply(port);
    expect(getLastSynced("folder", "p1")).toBe(last);
    expect(prose(fileDoc())).toBe("Theirs.");
  });

  it("gives up with a message when the project keeps changing", async () => {
    await synced("Theirs.");
    // Each try takes a clean copy, then finds it typed in by the time the pull arrives.
    let dirty = false;
    dir().onRead = (name) => {
      if (name === LIVE) dirty = true;
    };
    const restless = {
      ...port,
      getDoc: () => {
        if (!dirty) return here();
        dirty = false;
        return { ...here(), projectTitle: "My Story, typed" };
      },
    };
    const r = await syncAndApply(restless);
    expect(r.kind).toBe("still-changing");
    expect(prose()).toBe("One.");
    expect(prose(fileDoc())).toBe("Theirs.");
  });

  it("is kept when typed while a conflict resolves to the file's copy", async () => {
    await synced("Theirs.");
    type("Mine.");
    const c = await conflicted();
    const p = resolveAndApply(port, c, "theirs");
    type("Mine. More.");
    const r = await p;
    expect(prose()).toBe("Mine. More.");
    expect(r.kind).toBe("changed-after");
    expect(prose(fileDoc())).toBe("Theirs.");
    expect(await syncAndApply(port)).toMatchObject({ res: { kind: "conflict" } });
  });

  it("is not merged away: a merge built on older text writes nothing", async () => {
    await synced("Theirs.");
    type("Mine.");
    const c = await conflicted();
    type("Mine. More.");
    const r = await resolveAndApply(port, c, { merged: c.remote });
    expect(r.kind).toBe("changed");
    expect(prose()).toBe("Mine. More.");
    expect(prose(fileDoc())).toBe("Theirs.");
  });

  it("is backed up before a restore replaces it", async () => {
    await synced();
    dir().put("copy.estoria.json", JSON.stringify({ ...base(), projectTitle: "My Story" }));
    dir().onRead = (name) => {
      if (name === "copy.estoria.json") type("One. Typed.");
    };
    const r = await restoreAndApply(port, "copy.estoria.json");
    expect(r.kind).toBe("done");
    expect(prose(normalizeDoc(dir().json((r as { backedUpAs: string }).backedUpAs)))).toBe("One. Typed.");
  });
});

describe("switching project while a Sync waits", () => {
  const open = () => useStore.getState().openDoc(other());

  it("does not load the pull into the other project, or record it", async () => {
    await synced("Theirs.");
    const last = getLastSynced("folder", "p1");
    meanwhile(open);
    const r = await syncAndApply(port);
    expect(r.kind).toBe("switched");
    expect(prose()).toBe("Bee.");
    expect(getLastSynced("folder", "p1")).toBe(last);
  });

  it("does not fold another project's records in", async () => {
    await synced();
    dir().put(LIVE, JSON.stringify({ ...fileDoc(), pace: addWords(undefined, "android-b", "2026-10-11", 9, 2) }));
    useStore.setState({ doc: { ...here(), pace: addWords(undefined, "web-a", "2026-10-11", 4, 3) } });
    meanwhile(open);
    await syncAndApply(port);
    expect(here().pace).toBeUndefined();
  });

  it("does not resolve one project's conflict with another", async () => {
    await synced("Theirs.");
    type("Mine.");
    const c = await conflicted();
    open();
    const r = await resolveAndApply(port, c, "theirs");
    expect(r.kind).toBe("switched");
    expect(prose()).toBe("Bee.");
    expect(prose(fileDoc())).toBe("Theirs.");
  });

  it("does not restore into the other project", async () => {
    await synced();
    dir().put("copy.estoria.json", JSON.stringify(base()));
    dir().onRead = (name) => {
      if (name === "copy.estoria.json") open();
    };
    const r = await restoreAndApply(port, "copy.estoria.json");
    expect(r.kind).toBe("switched");
    expect(prose()).toBe("Bee.");
  });
});

describe("the automatic push and the button overlapping", () => {
  const fold = (d: Pick<StoryDoc, "pace" | "proofread">) => {
    port.foldRecords(d);
    return true;
  };
  const autoPush = () => pushCanonicalIfSafe(here, fold);

  it("a push queued behind a pull does not write the old text back", async () => {
    await synced("Theirs.");
    useStore.getState().setProofreadOn(true);
    await Promise.all([syncAndApply(port), autoPush()]);
    expect(prose(fileDoc())).toBe("Theirs.");
    expect(prose()).toBe("Theirs.");
  });

  it("a Sync queued behind a folding push keeps the file's marks", async () => {
    await synced();
    const d = fileDoc();
    useStore.getState().setProofreadOn(true);
    useStore.getState().addProofFlag("c1", 0);
    dir().put(LIVE, JSON.stringify(here()));
    useStore.setState({ doc: d });
    type("Mine.");
    await Promise.all([autoPush(), syncAndApply(port)]);
    expect(Object.keys(fileDoc().proofread?.flags ?? {})).toHaveLength(1);
    expect(Object.keys(here().proofread?.flags ?? {})).toHaveLength(1);
    expect(prose(fileDoc())).toBe("Mine.");
  });
});

describe("a name still being typed", () => {
  it("is committed before the pull is judged, so it is not lost", async () => {
    await synced("Theirs.");
    // A rename field holds its text until it is left.
    let held: string | null = null;
    const field = {
      ...port,
      flush: () => {
        if (held !== null) useStore.getState().setProjectTitle(held);
        held = null;
      },
    };
    meanwhile(() => (held = "Renamed mid-sync"));
    await syncAndApply(field);
    expect(here().projectTitle).toBe("Renamed mid-sync");
    expect(prose()).toBe("One.");
  });
});

describe("switching project at the last moment", () => {
  /** Opens another project the moment the caller checks the one it has, mid-comparison. */
  function switchingPort() {
    let armed = false;
    return {
      port: {
        ...port,
        getDoc: () => {
          const d = here();
          if (!armed) return d;
          armed = false;
          // A changed copy now, so it gets hashed; the switch lands during that.
          queueMicrotask(() => useStore.getState().openDoc(other()));
          return { ...d, projectTitle: "My Story, typed" };
        },
      },
      arm: () => (armed = true),
    };
  }

  it("does not restore one project into another", async () => {
    await synced();
    dir().put("copy.estoria.json", JSON.stringify(base()));
    const s = switchingPort();
    dir().onRead = (name) => {
      if (name === "copy.estoria.json") s.arm();
    };
    expect((await restoreAndApply(s.port, "copy.estoria.json")).kind).toBe("switched");
    expect(prose()).toBe("Bee.");
  });

  it("does not go on to sync the other project", async () => {
    await synced("Theirs.");
    const s = switchingPort();
    meanwhile(s.arm);
    expect((await syncAndApply(s.port)).kind).toBe("switched");
    expect(prose()).toBe("Bee.");
    expect(dir().names().filter((n) => n.startsWith("other"))).toEqual([]);
  });
});

describe("switching book while a Sync waits", () => {
  it("loads nothing into the other book, and ends in the dialog", async () => {
    useStore.setState({ doc: base(), projectStash: {} });
    useStore.getState().makeSeries();
    useStore.getState().addBook();
    const [one, two] = here().books.map((b) => b.id);
    useStore.getState().switchBook(one);
    await syncProject(here());
    tick();
    const d = normalizeDoc(dir().json(canonical()));
    dir().put(canonical(), JSON.stringify({ ...d, chapters: [{ ...d.chapters[0], manuscript: "Theirs." }] }));
    let done = false;
    dir().onRead = (name) => {
      if (name !== canonical() || done) return;
      done = true;
      useStore.getState().switchBook(two);
    };
    const r = await syncAndApply(port);
    expect(r).toMatchObject({ kind: "done", res: { kind: "conflict" } });
    expect(here().activeBookId).toBe(two);
    expect(here().chapters).toEqual([]);
    expect(here().bookData[one].chapters[0].manuscript).toBe("One.");
    expect(normalizeDoc(dir().json(canonical())).chapters[0].manuscript).toBe("Theirs.");
  });
});

// Keeps the helper honest: the baseline after a clean pull is the file's.
describe("a pull nobody interrupted", () => {
  it("is applied and recorded", async () => {
    await synced("Theirs.");
    await syncAndApply(port);
    expect(prose()).toBe("Theirs.");
    expect(getLastSynced("folder", "p1")).toBe(await fingerprint(fileDoc()));
  });
});
