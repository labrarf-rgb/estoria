import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryDoc } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import { MemoryDir, memoryStorage } from "@/test/memoryDir";
import { addFlag, proofMarks } from "@/lib/proofread";
import type { Resolution } from "@/lib/sync";

/**
 * The Stage C review's three findings: a conflict choice over a file that has
 * moved since, a second tab trusting the first tab's agreement, and a queued
 * push writing the project as it was when it was asked for.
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

vi.stubGlobal("localStorage", memoryStorage());

/** One tab: its own copy of every module, sharing localStorage and the folder. */
async function openTab() {
  vi.resetModules();
  const sync = await import("@/lib/sync");
  const apply = await import("@/lib/syncApply");
  const { useStore } = await import("@/store/useStore");
  const drive = await import("@/lib/driveProjects");
  const readOnlyMode = await import("@/lib/readOnlyMode");
  const readOnly = await import("@/lib/readOnly");
  const here = () => useStore.getState().doc;
  const port = {
    getDoc: here,
    applyPulled: (d: StoryDoc) => useStore.getState().replaceDoc(d),
    foldRecords: (d: Pick<StoryDoc, "pace" | "proofread">) => {
      useStore.getState().mergePace(d.pace);
      useStore.getState().mergeProofread(d.proofread);
    },
  };
  const fold = (d: Pick<StoryDoc, "pace" | "proofread">) => (port.foldRecords(d), true);
  const open = (d: StoryDoc) => useStore.setState({ doc: d, projectStash: {} });
  return { ...sync, ...apply, ...drive, ...readOnlyMode, ...readOnly, useStore, here, port, fold, open };
}

const LIVE = "my-story.estoria.json";
const dir = () => folder!;
const fileDoc = () => normalizeDoc(dir().json(LIVE));
const put = (d: StoryDoc) => dir().put(LIVE, JSON.stringify(d));
const tick = () => vi.setSystemTime(Date.now() + 1000);
const copies = () => dir().names().filter((n) => n.includes("-conflict-"));

const base = () =>
  normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: [{ id: "c1", title: "Arrival", scenes: ["a"], manuscript: "One." }],
  });
const written = (d: StoryDoc, text: string): StoryDoc => ({
  ...d,
  chapters: [{ ...d.chapters[0], manuscript: text }],
});
const marked = (d: StoryDoc, id: string): StoryDoc => ({
  ...d,
  proofread: addFlag(d.proofread, id, "book-1", "main", { ch: "c1", pos: 0, text: "One." }, Date.now()),
});
const prose = (d: StoryDoc) => d.chapters[0].manuscript;
const flags = (d: StoryDoc) => proofMarks(d).flags.map((f) => f.id);

async function agreedTab() {
  const tab = await openTab();
  tab.open(base());
  await tab.syncProject(tab.here());
  tick();
  return tab;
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

describe("finding 1: the file moves while the conflict dialog is open", () => {
  async function dialog() {
    const tab = await agreedTab();
    put(written(base(), "Theirs."));
    tab.useStore.getState().setManuscript("c1", "Mine.");
    const run = await tab.syncAndApply(tab.port);
    if (run.kind !== "done" || run.res.kind !== "conflict") throw new Error("expected a conflict");
    return { tab, conflict: { local: run.compared, remote: run.res.remote, rev: run.res.rev } };
  }
  const merged: Resolution = { merged: written(base(), "Mine and theirs.") };

  for (const [name, keep, expected] of [
    ["Keep mine", "mine", "Mine."],
    ["Keep theirs", "theirs", "Theirs, saved later."],
    ["a merge", merged, "Mine and theirs."],
  ] as const) {
    it(`${name}: writes nothing, and a fresh dialog holds the newer copy`, async () => {
      const { tab, conflict } = await dialog();
      put(written(base(), "Theirs, saved later."));
      const run = await tab.resolveAndApply(tab.port, conflict, keep);
      expect(prose(fileDoc())).toBe("Theirs, saved later.");
      expect(prose(tab.here())).toBe("Mine.");
      expect(copies()).toEqual([]);
      if (run.kind !== "file-changed") throw new Error(run.kind);
      const again = run.again;
      if (again.kind !== "done" || again.res.kind !== "conflict") throw new Error("expected a fresh dialog");
      expect(prose(again.res.remote)).toBe("Theirs, saved later.");

      tick();
      const fresh = { local: again.compared, remote: again.res.remote, rev: again.res.rev };
      expect((await tab.resolveAndApply(tab.port, fresh, keep)).kind).toBe("done");
      expect(prose(fileDoc())).toBe(expected);
    });
  }

  it("still honors the choice when the file has gone, keeping a copy of the other side", async () => {
    const { tab, conflict } = await dialog();
    await dir().removeEntry(LIVE);
    expect((await tab.resolveAndApply(tab.port, conflict, "theirs")).kind).toBe("done");
    expect(prose(fileDoc())).toBe("Theirs.");
    expect(prose(tab.here())).toBe("Theirs.");
    expect(copies()).toHaveLength(1);
  });

  it("says how the second comparison ended when there is nothing left to choose", async () => {
    const { tab, conflict } = await dialog();
    put(tab.here());
    const run = await tab.resolveAndApply(tab.port, conflict, "mine");
    expect(run).toMatchObject({ kind: "file-changed", again: { kind: "done", res: { kind: "in-sync" } } });
  });
});

describe("finding 2: a second tab of the same browser", () => {
  /** Tab 1 saves new writing; the phone adds a mark; tab 2 still holds the old text. */
  async function twoTabs() {
    const one = await agreedTab();
    const two = await openTab();
    two.open(one.here());
    await two.holdsAgreed(two.here()); // as the app does on load: its ownership then goes stale
    one.useStore.getState().setManuscript("c1", "Tab one's writing.");
    await one.pushCanonicalIfSafe(one.here(), one.fold);
    tick();
    put(marked(fileDoc(), "phone"));
    return two;
  }

  it("does not push its old text over the first tab's", async () => {
    const two = await twoTabs();
    expect(await two.pushCanonicalIfSafe(two.here(), two.fold)).toBe("behind");
    expect(prose(fileDoc())).toBe("Tab one's writing.");
  });

  it("is asked when it syncs", async () => {
    const two = await twoTabs();
    expect((await two.syncProject(two.here())).kind).toBe("conflict");
    expect(prose(fileDoc())).toBe("Tab one's writing.");
  });
});

describe("finding 2: one tab, reloaded", () => {
  async function reloaded(saved?: (d: StoryDoc) => StoryDoc) {
    const before = await agreedTab();
    const tab = await openTab();
    tab.open(saved ? saved(before.here()) : before.here());
    return tab;
  }

  it("merges as before once it has seen that it holds the agreed text", async () => {
    const tab = await reloaded();
    await tab.holdsAgreed(tab.here());
    tab.useStore.getState().setManuscript("c1", "Written after the reload.");
    put(marked(fileDoc(), "phone"));
    expect(await tab.pushCanonicalIfSafe(tab.here(), tab.fold)).toBe("updated");
    expect(prose(fileDoc())).toBe("Written after the reload.");
    expect(flags(fileDoc())).toEqual(["phone"]);
  });

  it("asks when its writing was never synced, since that can't be told apart", async () => {
    const tab = await reloaded((d) => written(d, "Not synced before the reload."));
    await tab.holdsAgreed(tab.here());
    put(marked(base(), "phone"));
    expect((await tab.syncProject(tab.here())).kind).toBe("conflict");
  });

  it("still takes the file's writing when only its own marks moved", async () => {
    const tab = await reloaded((d) => marked(d, "here"));
    put(written(base(), "Theirs."));
    const run = await tab.syncAndApply(tab.port);
    expect(run).toMatchObject({ kind: "done", res: { kind: "pulled" } });
    expect(prose(tab.here())).toBe("Theirs.");
    expect(flags(tab.here())).toEqual(["here"]);
  });
});

describe("finding 3: a push queued behind a pulling Sync", () => {
  async function ready() {
    const tab = await agreedTab();
    put(written(base(), "Theirs."));
    return tab;
  }

  it("Back up all leaves the pulled writing in the file", async () => {
    const tab = await ready();
    const linked = { isLinked: () => true } as never;
    await Promise.all([tab.syncAndApply(tab.port), tab.backUpAll(linked, () => {})]);
    expect(prose(fileDoc())).toBe("Theirs.");
    expect(prose(tab.here())).toBe("Theirs.");
  });

  it("Read only turned on from another tab leaves it too", async () => {
    const tab = await ready();
    // Not agreed by itself, so entering has to push first.
    tab.useStore.getState().setProofreadOn(true);
    const docPort = { getDoc: tab.here, applyRemote: tab.port.applyPulled };
    const [, entered] = await Promise.all([tab.syncAndApply(tab.port), tab.enterReadOnly(docPort)]);
    expect(entered).toEqual({ ok: true });
    expect(prose(tab.here())).toBe("Theirs.");
    expect(prose(fileDoc())).toBe("Theirs.");
  });
});
