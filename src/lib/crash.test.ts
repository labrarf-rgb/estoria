import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeDoc } from "@/store/persistence";
import { MemoryDir } from "@/test/memoryDir";
import { Browser, closeAll, type Tab } from "@/test/browser";

/**
 * T2: a crash between a Sync's steps must not bring older text back. Every
 * change to what is saved is a place to crash; each is reloaded and synced.
 * Also a Sync in a tab another tab has moved on from.
 */

let folder = new MemoryDir();
vi.mock("@/lib/backup", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/backup")>();
  return { ...real, getBackupDir: vi.fn(async () => folder.asHandle()), forgetBackupDir: vi.fn(async () => {}) };
});

const LIVE = "my-story.estoria.json";
const inFile = () => normalizeDoc(folder.json(LIVE)).chapters[0].manuscript;

let browser: Browser;
beforeEach(() => {
  browser = new Browser();
  folder = new MemoryDir();
});
afterEach(async () => {
  await closeAll();
  vi.unstubAllGlobals();
});

const book = () =>
  normalizeDoc({ id: "p1", projectTitle: "My Story", chapters: [{ id: "c1", title: "Arrival", manuscript: "One." }] });

async function syncedTab() {
  const a = await browser.openTab();
  a.state().openDoc(book());
  await a.save();
  await a.syncApply.syncAndApply(a.port);
  return a;
}

/** Another device writes the live file. */
function elsewhere(text: string) {
  const d = normalizeDoc(folder.json(LIVE));
  folder.put(LIVE, JSON.stringify({ ...d, chapters: [{ ...d.chapters[0], manuscript: text }] }));
}

/** Run `act`, keeping what a crash after each saved change would leave. */
async function everyCrash(act: () => Promise<unknown>) {
  const states: { browser: ReturnType<Browser["capture"]>; files: MemoryDir["files"] }[] = [];
  const snap = () => states.push({ browser: browser.capture(), files: new Map(folder.files) });
  snap();
  browser.onChange = snap;
  const files = folder.files;
  files.set = (k, v) => {
    Map.prototype.set.call(files, k, v);
    snap();
    return files;
  };
  await act();
  await new Promise((r) => setTimeout(r, 50));
  browser.onChange = null;
  return states;
}

/** Reload after the crash and Sync, as the person would. */
async function restart(state: Awaited<ReturnType<typeof everyCrash>>[number]): Promise<Tab> {
  browser = Browser.restore(state.browser);
  folder = new MemoryDir();
  folder.files = new Map(state.files);
  const t = await browser.openTab();
  await t.syncApply.syncAndApply(t.port);
  return t;
}

describe("a crash during a Sync", () => {
  it("after a pull, never writes the older copy back over the file", async () => {
    const a = await syncedTab();
    elsewhere("Newer, from the phone.");
    const states = await everyCrash(() => a.syncApply.syncAndApply(a.port));
    expect(states.length).toBeGreaterThan(2);
    for (const [i, s] of states.entries()) {
      const t = await restart(s);
      expect([inFile(), t.prose("c1")], `crash point ${i}`).toEqual([
        "Newer, from the phone.",
        "Newer, from the phone.",
      ]);
      t.close();
    }
  });

  it("after a push made straight after typing, never writes the older copy back", async () => {
    const a = await syncedTab();
    a.type("c1", "Typed, then Sync pressed at once.");
    const states = await everyCrash(() => a.syncApply.syncAndApply(a.port));
    let written = 0;
    for (const [i, s] of states.entries()) {
      const reached = s.files.get(LIVE)!.text.includes("Typed, then");
      const t = await restart(s);
      // Words the file never got may be gone with the crash; words it got stay.
      if (reached) {
        written++;
        expect([inFile(), t.prose("c1")], `crash point ${i}`).toEqual([
          "Typed, then Sync pressed at once.",
          "Typed, then Sync pressed at once.",
        ]);
      } else expect(inFile(), `crash point ${i}`).toBe(t.prose("c1"));
      t.close();
    }
    expect(written).toBeGreaterThan(0);
  });

  it("records nothing when the pulled copy can't be saved", async () => {
    const a = await syncedTab();
    const before = a.baseline.getLastSynced("folder", "p1");
    elsewhere("Newer.");
    browser.db.failWrites = true;
    await a.syncApply.syncAndApply(a.port);
    expect(a.prose("c1")).toBe("Newer.");
    expect(a.baseline.getLastSynced("folder", "p1")).toBe(before);
  });

  it("a background push queued while a pull is being saved leaves the record right", async () => {
    const a = await syncedTab();
    elsewhere("Newer.");
    let queued: Promise<string> | null = null;
    const port = {
      ...a.port,
      applyPulled: (d: ReturnType<typeof book>) => {
        a.port.applyPulled(d);
        queued = a.sync.pushCanonicalIfSafe(() => a.doc());
        a.type("c1", "Newer. And typed on.");
      },
    };
    await a.syncApply.syncAndApply(port);
    await queued;
    expect(await a.sync.pushCanonicalIfSafe(() => a.doc())).toMatch(/updated|in-sync/);
    expect(inFile()).toBe("Newer. And typed on.");
  });
});

describe("Sync in an older tab", () => {
  it("never writes over what another tab saved and synced since", async () => {
    const a = await syncedTab();
    const b = await browser.openTab();
    a.type("c1", "From A, synced.");
    await a.syncApply.syncAndApply(a.port);
    await b.syncApply.syncAndApply(b.port);
    expect(inFile()).toBe("From A, synced.");
    expect(b.prose("c1")).toBe("From A, synced.");
  });

  it("also in the background push", async () => {
    const a = await syncedTab();
    const b = await browser.openTab();
    a.type("c1", "From A.");
    await a.syncApply.syncAndApply(a.port);
    await b.sync.pushCanonicalIfSafe(() => b.doc());
    expect(inFile()).toBe("From A.");
  });

  it("leaves a tab that was mid-word with its word while another syncs", async () => {
    const a = await syncedTab();
    const b = await browser.openTab();
    b.type("c1", "B is typing.");
    a.type("c1", "A syncs.");
    await a.syncApply.syncAndApply(a.port);
    await b.save();
    const after = await browser.reload();
    const all = [after.doc(), ...Object.values(after.state().projectStash)].map((d) => d.chapters[0].manuscript);
    expect(all).toContain("A syncs.");
    expect(all).toContain("B is typing.");
  });
});
