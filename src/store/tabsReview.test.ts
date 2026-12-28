import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeDoc } from "@/store/persistence";
import { Browser, closeAll, type Tab } from "@/test/browser";
import { MemoryDir } from "@/test/memoryDir";
import type { StoryDoc } from "@/types";

let folder = new MemoryDir();
vi.mock("@/lib/backup", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/backup")>();
  return { ...real, getBackupDir: vi.fn(async () => folder.asHandle()), forgetBackupDir: vi.fn(async () => {}) };
});

/** The two faults the review of the tab fixes found (2026-12-27). */

let browser: Browser;
beforeEach(() => {
  browser = new Browser();
  folder = new MemoryDir();
});
afterEach(async () => {
  await closeAll();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const book = () =>
  normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: [
      { id: "c1", title: "Arrival", manuscript: "One." },
      { id: "c2", title: "Departure", manuscript: "Two." },
    ],
  });
const all = (t: Tab): StoryDoc[] => [t.doc(), ...Object.values(t.state().projectStash)];

/** Whether the text is in some chapter of a version or book the project still lists. */
function reachable(d: StoryDoc, text: string): boolean {
  const has = (cs: StoryDoc["chapters"] | undefined) => !!cs?.some((c) => c.manuscript?.includes(text));
  const listed = (drafts: StoryDoc["drafts"], active: string, top: StoryDoc["chapters"], data: StoryDoc["draftData"]) =>
    drafts.some((v) => has(v.id === active ? top : data[v.id]?.chapters));
  return d.books.some((b) => {
    const board = b.id === d.activeBookId ? d : d.bookData[b.id];
    return !!board && listed(board.drafts, board.activeDraftId, board.chapters, board.draftData);
  });
}
/** As another device would read it from the file. */
const asFile = (d: StoryDoc) => normalizeDoc(JSON.parse(JSON.stringify(d)));

async function open(doc: StoryDoc) {
  const a = await browser.openTab();
  a.state().openDoc(doc);
  await a.save();
  return a;
}

/** A has a second version or a second book saved; B is opened on it, inside it. */
async function inside(kind: "version" | "book") {
  const a = await open(book());
  let id: string;
  let home: string;
  if (kind === "version") {
    home = a.doc().activeDraftId;
    a.state().addDraft("Second", { copyProse: true });
    id = a.doc().activeDraftId;
    a.state().setActiveDraft(home);
  } else {
    a.state().makeSeries();
    home = a.doc().activeBookId;
    a.state().addBook();
    id = a.doc().books.find((b) => b.id !== home)!.id;
    a.state().switchBook(id);
    if (!a.doc().chapters.length) a.state().addChapter();
    a.state().switchBook(home);
  }
  await wait(50);
  await a.save();
  const b = await browser.openTab();
  const go = (t: Tab, to: string) => (kind === "version" ? t.state().setActiveDraft(to) : t.state().switchBook(to));
  go(b, id);
  await b.save();
  await a.hear();
  go(a, home);
  await a.save();
  await b.hear();
  const drop = () => (kind === "version" ? a.state().deleteDraft(id) : a.state().deleteBook(id));
  return { a, b, id, home, go, drop };
}

describe.each(["version", "book"] as const)("writing in a %s another tab deleted", (kind) => {
  const TEXT = "Written after it was deleted elsewhere.";

  it("stays listed when the writing tab saves last", async () => {
    const { a, b, home, go, drop } = await inside(kind);
    drop();
    await a.save();
    b.type(b.doc().chapters[0].id, TEXT);
    await b.save();
    expect(reachable(b.doc(), TEXT)).toBe(true);
    go(b, home);
    await b.save();
    expect(reachable(b.doc(), TEXT)).toBe(true);
    b.close();
    const after = await browser.reload();
    const mine = all(after).find((d) => d.id === "p1")!;
    expect(reachable(mine, TEXT)).toBe(true);
    expect(reachable(asFile(mine), TEXT)).toBe(true);
  });

  it("stays reachable when the deleting tab saves last", async () => {
    const { a, b, drop } = await inside(kind);
    b.type(b.doc().chapters[0].id, TEXT);
    await b.save();
    drop();
    await a.save();
    await wait(50);
    a.close();
    b.close();
    const after = await browser.reload();
    expect(all(after).some((d) => reachable(d, TEXT))).toBe(true);
    // Nothing is listed with no board behind it.
    for (const d of all(after)) for (const bk of d.books) if (bk.id !== d.activeBookId) expect(d.bookData[bk.id]).toBeDefined();
  });
});

describe.each(["version", "book"] as const)("a %s renamed in one tab and deleted in the other", (kind) => {
  it.each([
    ["the renaming tab saves last", false],
    ["the deleting tab saves last", true],
  ])("stays, under its new name (%s)", async (_n, deleterLast) => {
    const { a, b, id, drop } = await inside(kind);
    const rename = () =>
      kind === "version" ? b.state().renameDraft(id, "Kept name") : b.state().updateBook(id, { title: "Kept name" });
    const steps = [
      async () => {
        drop();
        await a.save();
      },
      async () => {
        rename();
        await b.save();
      },
    ];
    if (deleterLast) steps.reverse();
    for (const step of steps) await step();
    await wait(50);
    a.close();
    b.close();
    const after = await browser.reload();
    const d = all(after).find((x) => x.id === "p1")!;
    const list = kind === "version" ? d.drafts : d.books;
    expect(list.map((x) => ("name" in x ? x.name : x.title))).toContain("Kept name");
    if (kind === "version") expect(id === d.activeDraftId || !!d.draftData[id]).toBe(true);
    else expect(id === d.activeBookId || !!d.bookData[id]).toBe(true);
  });
});

it("keeps a version one tab made main while the other deleted it", async () => {
  const { a, b, id, drop } = await inside("version");
  b.state().setMainDraft(id);
  await b.save();
  drop();
  await a.save();
  await wait(50);
  a.close();
  b.close();
  const after = await browser.reload();
  const d = all(after).find((x) => x.id === "p1")!;
  expect(d.drafts.map((v) => v.id)).toContain(d.mainDraftId);
});

describe.each(["version", "book"] as const)("a listed %s that has no stored board", (kind) => {
  /** As a hand-made or older file can have it: listed, never opened. */
  const bare = () => {
    const d = book();
    return kind === "book"
      ? { ...d, books: [...d.books, { ...d.books[0], id: "bare", title: "Never opened", premise: "Its premise." }] }
      : { ...d, drafts: [...d.drafts, { ...d.drafts[0], id: "bare", name: "Never opened" }] };
  };
  const list = (d: StoryDoc) => (kind === "book" ? d.books : d.drafts).map((x) => x.id);

  async function tabs() {
    const a = await open(bare());
    const b = await browser.openTab();
    expect(list(b.doc())).toContain("bare");
    a.type("c1", "A's edit.");
    await a.save();
    return { a, b };
  }

  it("stays when the other tab's edit meets a save", async () => {
    const { b } = await tabs();
    b.type("c2", "B's edit.");
    await b.save();
    expect(list(b.doc())).toContain("bare");
    const after = await browser.reload();
    expect(list(after.doc())).toContain("bare");
    if (kind === "book") expect(after.doc().books.find((x) => x.id === "bare")?.premise).toBe("Its premise.");
  });

  it("stays when an idle tab picks changes up", async () => {
    const { b } = await tabs();
    await b.hear();
    expect(b.prose("c1")).toBe("A's edit.");
    expect(list(b.doc())).toContain("bare");
  });

  it("still goes when it is deleted in one tab", async () => {
    const { a, b } = await tabs();
    await b.hear();
    if (kind === "book") a.state().deleteBook("bare");
    else a.state().deleteDraft("bare");
    await a.save();
    await b.hear();
    b.type("c2", "B's edit.");
    await b.save();
    const after = await browser.reload();
    expect(list(b.doc())).not.toContain("bare");
    expect(list(after.doc())).not.toContain("bare");
  });
});

it.each(["version", "book"] as const)("a %s with a board, deleted and untouched elsewhere, still goes", async (kind) => {
  const { a, b, id, drop } = await inside(kind);
  drop();
  await a.save();
  b.state().setProjectTitle("Renamed in B");
  await b.save();
  const d = (await browser.reload()).doc();
  expect((kind === "book" ? d.books : d.drafts).map((x) => x.id)).not.toContain(id);
});

describe("a crash after a clash", () => {
  const THEIRS = "A wrote this.";

  /** Every state the saved storage passes through while B, which never heard of A, types. */
  async function crashStates(pauses: number[], script?: (a: Tab, b: Tab) => Promise<void>) {
    const a = await open(book());
    const b = await browser.openTab();
    a.type("c1", THEIRS);
    await a.save();
    a.close();
    const states: ReturnType<Browser["capture"]>[] = [browser.capture()];
    browser.onChange = () => states.push(browser.capture());
    let text = "";
    for (const [i, ms] of pauses.entries()) {
      text += `B${i}.`;
      b.type("c1", text);
      await wait(ms);
    }
    await script?.(a, b);
    await wait(900);
    browser.onChange = null;
    const notices = b.notices.length;
    await closeAll();
    return { states, notices };
  }

  async function survivors(state: ReturnType<Browser["capture"]>): Promise<boolean> {
    const again = Browser.restore(state);
    const t = await again.openTab();
    await wait(60);
    const found = all(t).some((d) => d.chapters.some((c) => c.manuscript === THEIRS));
    await closeAll();
    return found;
  }

  it.each([
    ["300 ms pauses", [300, 300, 300, 300]],
    ["typing without a pause", [50, 50, 50, 50, 50, 50, 50, 50]],
    ["long pauses", [700, 700]],
  ])("keeps the other tab's text at every write (%s)", async (_name, pauses) => {
    const { states } = await crashStates(pauses);
    const lost: number[] = [];
    for (const [i, s] of states.entries()) if (!(await survivors(s))) lost.push(i);
    expect({ of: states.length, lost }).toEqual({ of: states.length, lost: [] });
  }, 60_000);

  it("overwrites nothing while the copy can't be saved, and makes one when it can", async () => {
    const a = await open(book());
    const b = await browser.openTab();
    a.type("c1", THEIRS);
    await a.save();
    const stored = () => [...browser.db.data.get("manuscripts")!.values()];
    browser.db.failWrites = true;
    for (let i = 0; i < 4; i++) {
      b.type("c1", `B${i}`);
      await wait(300);
    }
    expect(await b.save()).toBe(false);
    expect(stored()).toContain(THEIRS);
    expect(Object.values(b.state().projectStash).filter((d) => d.savedCopy)).toHaveLength(0);
    browser.db.failWrites = false;
    expect(await b.save()).toBe(true);
    const after = await browser.reload();
    expect(after.prose("c1")).toBe("B3");
    const copies = all(after).filter((d) => d.savedCopy?.reason === "tabs");
    expect(copies.map((d) => after.prose("c1", d))).toEqual([THEIRS]);
  });

  it("keeps each version when the other tab saves again while the first copy is being made", async () => {
    const a = await open(book());
    const b = await browser.openTab();
    a.type("c1", THEIRS);
    await a.save();
    let again = false;
    browser.db.onCommit = () => {
      // The first commit from B is the copy: A writes on straight after it.
      if (again) return;
      again = true;
      a.type("c1", "A wrote more.");
      void a.save();
    };
    b.type("c1", "B wrote that.");
    await b.save();
    await wait(600);
    await b.save();
    const after = await browser.reload();
    const texts = all(after).map((d) => after.prose("c1", d));
    expect(texts).toContain("A wrote more.");
    expect(texts).toContain("B wrote that.");
  });

  it("finds the copy after a crash that kept the database and lost the list's newest change", async () => {
    const a = await open(book());
    const b = await browser.openTab();
    a.type("c1", THEIRS);
    await a.save();
    a.close();
    const before = browser.capture().ls;
    b.type("c1", "B wrote that.");
    await b.save();
    const state = { ls: before, db: browser.capture().db };
    await closeAll();
    const again = Browser.restore(state);
    for (let load = 0; load < 2; load++) {
      const t = await again.openTab();
      await wait(60);
      expect(all(t).map((d) => t.prose("c1", d))).toContain(THEIRS);
      await t.save();
      await t.hear();
      expect(all(t).map((d) => t.prose("c1", d))).toContain(THEIRS);
      t.close();
    }
  });

  it("stores one copy however often only the list can't be written", async () => {
    const a = await open(book());
    const b = await browser.openTab();
    a.type("c1", THEIRS);
    await a.save();
    const set = browser.storage.setItem;
    let full = true;
    browser.storage.setItem = (k, v) => {
      if (full && k === "estoria:shell:v2") throw new Error("QuotaExceededError");
      set(k, v);
    };
    const stored = () => [...browser.db.data.get("projects")!.values()].filter((v) => v.includes('"reason":"tabs"'));
    b.type("c1", "B wrote that.");
    for (let i = 0; i < 4; i++) expect(await b.save()).toBe(false);
    expect([...browser.db.data.get("manuscripts")!.values()]).toContain(THEIRS);
    expect(stored()).toHaveLength(1);
    full = false;
    expect(await b.save()).toBe(true);
    expect(stored()).toHaveLength(1);
    expect(all(b).filter((d) => d.savedCopy)).toHaveLength(1);
  });

  it("keeps a closed tab's padded words through a clash, at every write", async () => {
    const a = await open(book());
    const b = await browser.openTab();
    const c = await browser.openTab();
    a.type("c1", THEIRS);
    await a.save();
    c.type("c1", "C never saved this.");
    c.close();
    const states = [browser.capture()];
    browser.onChange = () => states.push(browser.capture());
    for (let i = 0; i < 4; i++) {
      b.type("c1", `B${i}`);
      await wait(300);
    }
    await wait(900);
    browser.onChange = null;
    await closeAll();
    const lost: string[] = [];
    for (const [i, s] of states.entries()) {
      const again = Browser.restore(s);
      const t = await again.openTab();
      await wait(80);
      const texts = all(t).map((d) => t.prose("c1", d));
      for (const want of [THEIRS, "C never saved this."]) if (!texts.includes(want)) lost.push(`${i}: ${want}`);
      await closeAll();
    }
    expect(lost).toEqual([]);
  }, 60_000);

  it("makes one saved copy however long the typing goes on", async () => {
    const a = await open(book());
    const b = await browser.openTab();
    a.type("c1", THEIRS);
    await a.save();
    for (let i = 0; i < 12; i++) {
      b.type("c1", "B".repeat(i + 1));
      await wait(i % 3 === 0 ? 300 : 80);
    }
    await b.save();
    await wait(300);
    const after = await browser.reload();
    expect(all(after).filter((d) => d.savedCopy?.reason === "tabs")).toHaveLength(1);
    expect(b.notices).toHaveLength(1);
  });
});

it("fails a Sync cleanly while the other tab's version can't be saved, and syncs afterwards", async () => {
  const a = await open(book());
  await a.syncApply.syncAndApply(a.port);
  const b = await browser.openTab();
  a.type("c1", "A wrote this.");
  await a.save();
  b.type("c1", "B wrote that.");
  const files = () => JSON.stringify([...folder.files]);
  const [before, agreed] = [files(), b.baseline.getLastSynced("folder", "p1")];
  browser.db.failWrites = true;
  await expect(b.syncApply.syncAndApply(b.port)).rejects.toThrow("couldn't be saved");
  expect(await b.sync.pushCanonicalIfSafe(() => b.doc())).toBe("unavailable");
  expect([files(), b.baseline.getLastSynced("folder", "p1")]).toEqual([before, agreed]);
  browser.db.failWrites = false;
  await b.syncApply.syncAndApply(b.port);
  expect(files()).toContain("B wrote that.");
});
