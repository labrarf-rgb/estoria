import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeDoc } from "@/store/persistence";
import { padHash as hash } from "@/store/pads";
import { Browser, closeAll, type Tab } from "@/test/browser";
import { SCHEMA_VERSION, type StoryDoc } from "@/types";

/** Saving during unbroken typing, projects that will not load, and a dropped database connection. */

let browser: Browser;
beforeEach(() => {
  browser = new Browser();
});
afterEach(async () => {
  await closeAll();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const project = (id: string, title = id) =>
  normalizeDoc({
    id,
    projectTitle: title,
    chapters: [
      { id: "c1", title: "Arrival", manuscript: `${title} one.` },
      { id: "c2", title: "Departure", manuscript: `${title} two.` },
    ],
  });
const all = (t: Tab): StoryDoc[] => [t.doc(), ...Object.values(t.state().projectStash)];
const ids = (t: Tab) => all(t).map((d) => d.id).sort();
const copies = (t: Tab) => all(t).filter((d) => d.savedCopy);
const table = (name: string) => browser.db.data.get(name)!;
const proseOf = (id: string) => [...table("manuscripts")].filter(([k]) => (JSON.parse(k) as string[])[0] === id);

describe("typing without a pause", () => {
  /** A key every 80 ms for `ms`; returns the last thing typed. */
  async function typeFor(t: Tab, ms: number) {
    let text = "";
    for (const end = Date.now() + ms; Date.now() < end; ) {
      text += "x";
      t.type("c1", text);
      await wait(80);
    }
    return text;
  }

  it("is saved about every two seconds, so a crash costs no more than that", async () => {
    const a = await browser.openTab();
    a.state().openDoc(project("p1"));
    await a.save();
    const text = await typeFor(a, 3000);
    a.kill();
    const after = await browser.reload();
    const kept = after.prose("c1")!;
    expect(kept).toMatch(/^x+$/);
    // 2 s of 80 ms keys, and some room for a slow machine.
    expect(text.length - kept.length).toBeLessThan(32);
    expect(copies(after)).toHaveLength(0);
  }, 15000);

  it("saves the map about every five seconds", async () => {
    const a = await browser.openTab();
    a.state().openDoc(project("p1"));
    await a.save();
    a.state().setProjectTitle("Renamed, then typed on");
    await typeFor(a, 5800);
    expect(JSON.parse(table("projects").get("p1")!).projectTitle).toBe("Renamed, then typed on");
  }, 15000);

  it("still waits for the pause when there is one", async () => {
    const a = await browser.openTab();
    a.state().openDoc(project("p1"));
    await a.save();
    const before = browser.db.writes;
    a.type("c1", "One word.");
    await wait(120);
    expect(browser.db.writes).toBe(before);
    await wait(900);
    expect(browser.db.writes).toBeGreaterThan(before);
    expect(a.persistence.getSaveStatus().state).toBe("saved");
  });

  it("leaves no copy behind when a key lands between the pad and the write", async () => {
    const a = await browser.openTab();
    a.state().openDoc(project("p1"));
    await a.save();
    a.type("c1", "First.");
    a.state().moveChapter("c1", 700, 10);
    a.persistence.flushNow();
    a.type("c1", "First. Second.");
    a.state().moveChapter("c1", 800, 10);
    // The write takes the newer text. The browser dies before the next flush.
    await vi.waitFor(() => expect(proseOf("p1").some(([, v]) => v === "First. Second.")).toBe(true));
    a.kill();
    const after = await browser.reload();
    await wait(100);
    expect(after.prose("c1")).toBe("First. Second.");
    expect(copies(after)).toHaveLength(0);
  });
});

describe("a project that will not load", () => {
  /** Three projects saved, `bad` damaged, `open` the one last open. */
  async function library(open: string, bad: Record<string, (d: Record<string, unknown>) => unknown>, version = SCHEMA_VERSION) {
    const a = await browser.openTab();
    for (const id of ["p1", "p2", "p3"]) a.state().openDoc(project(id));
    for (const d of all(a)) if (!["p1", "p2", "p3"].includes(d.id)) a.state().deleteProject(d.id);
    a.state().switchProject(open);
    await a.save();
    a.kill();
    for (const [id, damage] of Object.entries(bad)) {
      const rec = JSON.parse(table("projects").get(id)!) as Record<string, unknown>;
      const out = damage(rec);
      table("projects").set(id, typeof out === "string" ? out : JSON.stringify(out));
    }
    const shell = JSON.parse(browser.storage.getItem("estoria:shell:v2")!);
    browser.storage.setItem("estoria:shell:v2", JSON.stringify({ ...shell, version }));
  }
  const OLD = SCHEMA_VERSION - 1;
  const emptyDraft = (d: Record<string, unknown>) => ({ ...d, drafts: [null] });
  const tooNew = (d: Record<string, unknown>) => ({ ...d, schemaVersion: SCHEMA_VERSION + 1 });
  const without = (key: string) => (d: Record<string, unknown>) => ({ ...d, [key]: undefined });
  const emptyBook = (d: Record<string, unknown>) => ({ ...d, books: [null] });

  /** p1 is set aside, untouched; the others are there, before and after saves. */
  async function expectSetAside(damagedRecord: string) {
    const t = await browser.reload();
    expect(t.persistence.getLoadState().kind).toBe("ready");
    expect(ids(t)).toEqual(["p2", "p3"]);
    expect(t.persistence.getQuarantined().map((q) => q.id)).toEqual(["p1"]);
    t.type("c1", "Written after.");
    const wroteIn = t.doc().id;
    await t.save();
    await wait(700);
    expect(table("projects").get("p1")).toBe(damagedRecord);
    expect(proseOf("p1").map(([, v]) => v).sort()).toEqual(["p1 one.", "p1 two."]);
    expect(await t.persistence.readQuarantinedRaw(t.persistence.getQuarantined()[0])).toBe(damagedRecord);
    t.kill();

    const again = await browser.reload();
    expect(ids(again)).toEqual(["p2", "p3"]);
    expect(again.persistence.getQuarantined()).toHaveLength(1);
    expect(again.prose("c1", all(again).find((d) => d.id === wroteIn))).toBe("Written after.");
  }

  describe.each([
    ["open", "p1"],
    ["not open", "p2"],
  ])("while it is %s", (_name, open) => {
    it.each([
      ["with an empty draft, after an update", emptyDraft, OLD],
      ["from a newer app, after an update", tooNew, OLD],
      ["without its books", without("books"), SCHEMA_VERSION],
      ["without its resources", without("assets"), SCHEMA_VERSION],
      ["without its chapters", without("chapters"), SCHEMA_VERSION],
      ["with an empty book", emptyBook, SCHEMA_VERSION],
      ["cut off part way", (d: Record<string, unknown>) => JSON.stringify(d).slice(0, 80), SCHEMA_VERSION],
    ])("%s, is set aside and nothing else is touched", async (_what, damage, version) => {
      await library(open, { p1: damage }, version);
      await expectSetAside(table("projects").get("p1")!);
    });
  });

  it("converts the healthy ones after an update, and saves them", async () => {
    await library("p1", {}, OLD);
    const t = await browser.reload();
    await wait(700);
    expect(ids(t)).toEqual(["p1", "p2", "p3"]);
    expect(t.doc().id).toBe("p1");
    expect(t.prose("c1")).toBe("p1 one.");
    expect(JSON.parse(browser.storage.getItem("estoria:shell:v2")!).version).toBe(SCHEMA_VERSION);
  });

  it.each([
    ["after an update", emptyDraft, OLD],
    ["on the current schema", emptyBook, SCHEMA_VERSION],
  ])("shows the recovery screen when none load, %s, and saves nothing", async (_what, damage, version) => {
    await library("p1", { p1: damage, p2: damage, p3: damage }, version);
    const shell = browser.storage.getItem("estoria:shell:v2");
    const was = ["p1", "p2", "p3"].map((id) => table("projects").get(id));
    for (let i = 0; i < 2; i++) {
      const t = await browser.reload();
      expect(t.persistence.getLoadState()).toEqual({
        kind: "failed",
        failure: { code: "projects-unreadable", count: 3 },
      });
      expect(t.persistence.writesLocked()).toBe(true);
      // The download on that screen still works on a later visit.
      const offered = t.persistence.getQuarantined();
      expect(await Promise.all(offered.map((q) => t.persistence.readQuarantinedRaw(q)))).toEqual(was);
      t.state().setProjectTitle("The sample, changed");
      t.persistence.flushNow();
      await t.save();
      await wait(700);
      t.close();
    }
    expect(browser.storage.getItem("estoria:shell:v2")).toBe(shell);
    expect(["p1", "p2", "p3"].map((id) => table("projects").get(id))).toEqual(was);
    // One copy of each, however often the screen is met.
    expect([...table("projects").keys()].filter((k) => k.startsWith("__unreadable:"))).toHaveLength(3);
  });

  it("keeps every damaged project when the writer starts over", async () => {
    await library("p1", { p1: emptyDraft, p2: emptyDraft, p3: emptyDraft }, OLD);
    const three = ["p1", "p2", "p3"];
    const was = three.map((id) => table("projects").get(id));
    const t = await browser.reload();
    t.persistence.armWrites();
    t.state().startFresh();
    await t.save();
    await wait(700);
    t.kill();
    const again = await browser.reload();
    expect(again.persistence.getLoadState().kind).toBe("ready");
    expect(again.persistence.getQuarantined().map((q) => q.id).sort()).toEqual(three);
    expect(three.map((id) => table("projects").get(id))).toEqual(was);
    for (const id of three) expect(proseOf(id)).toHaveLength(2);
  });

  it("does not come back when another tab saves, and is not deleted by it", async () => {
    await library("p2", { p1: emptyDraft }, OLD);
    const bad = table("projects").get("p1");
    const a = await browser.openTab();
    await a.save();
    const b = await browser.openTab();
    b.type("c1", "B types.");
    await b.save();
    await a.hear();
    a.type("c2", "A types.");
    await a.save();
    await b.hear();
    expect(ids(a)).toEqual(["p2", "p3"]);
    expect(ids(b)).toEqual(["p2", "p3"]);
    expect(table("projects").get("p1")).toBe(bad);
    expect(proseOf("p1")).toHaveLength(2);
  });

  it("falls back to the saved record when only the crash pad's is damaged", async () => {
    await library("p1", {});
    browser.storage.setItem("estoria:map-pad:v1", JSON.stringify({ p1: JSON.stringify({ id: "p1", chapters: [null] }) }));
    const t = await browser.reload();
    expect(ids(t)).toEqual(["p1", "p2", "p3"]);
    expect(t.persistence.getQuarantined()).toEqual([]);
  });

  it("says so when a listed project is not there at all", async () => {
    await library("p2", {});
    table("projects").delete("p1");
    for (const [k] of proseOf("p1")) table("manuscripts").delete(k);
    const t = await browser.reload();
    expect(ids(t)).toEqual(["p2", "p3"]);
    expect(t.persistence.getQuarantined()).toMatchObject([{ id: "p1", reason: "missing", key: null }]);
  });

  it("stops at the recovery screen in the old single-string layout, which cannot keep one apart", async () => {
    const blob = JSON.stringify({
      state: { doc: { ...project("p1"), drafts: [null] }, projectStash: { p2: project("p2") }, onboarded: true },
      version: OLD,
    });
    browser.storage.setItem("estoria:store:v1", blob);
    for (let i = 0; i < 3; i++) {
      const t = await browser.reload();
      expect(t.persistence.getLoadState()).toMatchObject({ kind: "failed", failure: { code: "unreadable" } });
      // One rescue copy, however often the screen is met.
      expect(t.persistence.readUnreadableBackups().map((b) => b.raw)).toEqual([blob]);
      expect(t.persistence.getLoadState()).toMatchObject({
        failure: { savedAs: t.persistence.readUnreadableBackups()[0].key },
      });
      t.persistence.flushNow();
      await wait(700);
      t.close();
    }
    expect(browser.storage.getItem("estoria:store:v1")).toBe(blob);
  });
});

describe("something changing while the projects are still loading", () => {
  it.each([
    ["the tab is hidden", false, (t: Tab) => { t.view.visibilityState = "hidden"; t.fire("visibilitychange"); }],
    ["the tab is closed", false, (t: Tab) => t.fire("beforeunload")],
    ["the tab is hidden, with a project set aside", true, (t: Tab) => { t.view.visibilityState = "hidden"; t.fire("visibilitychange"); }],
  ] as [string, boolean, (t: Tab) => void][])("deletes nothing when %s before the first edit", async (_when, bad, leave) => {
    const a = await browser.openTab();
    for (const id of ["p1", "p2", "p3"]) a.state().openDoc(project(id));
    await a.save();
    const was = ids(a);
    a.kill();
    if (bad) table("projects").set("p1", table("projects").get("p1")!.slice(0, 80));
    const records = new Map([...table("projects")].filter(([k]) => !k.startsWith("__")));
    const text = new Map(table("manuscripts"));
    const t = await browser.openTab((store) => store.setState({ boardW: 700 }));
    leave(t);
    await wait(700);
    expect(new Map([...table("projects")].filter(([k]) => !k.startsWith("__")))).toEqual(records);
    expect(new Map(table("manuscripts"))).toEqual(text);
    t.kill();
    expect(ids(await browser.reload())).toEqual(bad ? was.filter((id) => id !== "p1") : was);
  });
});

describe("a backup opened in place of a project set aside", () => {
  const older = () => normalizeDoc({ id: "p1", projectTitle: "p1", chapters: [{ id: "c1", title: "Arrival", manuscript: "Older one." }] });
  const damages: [string, (id: string) => void][] = [
    ["cut off", (id) => table("projects").set(id, table("projects").get(id)!.slice(0, 80))],
    ["without its books", (id) => table("projects").set(id, JSON.stringify({ ...JSON.parse(table("projects").get(id)!), books: undefined }))],
    [
      "with an empty draft, after an update",
      (id) => {
        table("projects").set(id, JSON.stringify({ ...JSON.parse(table("projects").get(id)!), drafts: [null] }));
        const shell = JSON.parse(browser.storage.getItem("estoria:shell:v2")!);
        browser.storage.setItem("estoria:shell:v2", JSON.stringify({ ...shell, version: SCHEMA_VERSION - 1 }));
      },
    ],
  ];
  /** p1 (newer writing) damaged, p2 open. */
  async function setAside(damage: (id: string) => void) {
    const a = await browser.openTab();
    for (const id of ["p1", "p2"]) a.state().openDoc(project(id));
    await a.save();
    a.kill();
    damage("p1");
    const t = await browser.reload();
    expect(t.persistence.getQuarantined().map((q) => q.id)).toEqual(["p1"]);
    return t;
  }
  const file = async (t: Tab) => (await t.persistence.readQuarantinedFile(t.persistence.getQuarantined()[0]))!;

  it.each(damages)("keeps the newer writing, and is there after a reload: %s", async (_what, damage) => {
    const t = await setAside(damage);
    t.state().openDoc(older());
    t.type("c1", "Older one, worked on.");
    expect(await t.save()).toBe(true);
    t.kill();
    for (let i = 0; i < 2; i++) {
      const r = await browser.reload();
      expect(ids(r)).toContain("p1");
      expect(r.prose("c1", all(r).find((d) => d.id === "p1"))).toBe("Older one, worked on.");
      expect(r.persistence.getQuarantined()).toHaveLength(1);
      const kept = await file(r);
      expect(kept).toContain("p1 one.");
      expect(kept).toContain("p1 two.");
      r.state().setProjectTitle(`Saved ${i}`);
      await r.save();
      r.kill();
    }
  });

  it("is not harmed by Remove, which takes only the damaged one", async () => {
    const t = await setAside(damages[0][1]);
    t.state().openDoc(older());
    await t.save();
    t.kill();
    const r = await browser.reload();
    await r.persistence.discardQuarantined(r.persistence.getQuarantined()[0]);
    await r.save();
    r.kill();
    const again = await browser.reload();
    expect(again.prose("c1", all(again).find((d) => d.id === "p1"))).toBe("Older one.");
    expect(again.persistence.getQuarantined()).toEqual([]);
    expect([...table("projects").keys()].filter((k) => k.startsWith("__unreadable"))).toEqual([]);
  });

  it("can be deleted, and the damaged one is still listed", async () => {
    const t = await setAside(damages[0][1]);
    t.state().openDoc(older());
    await t.save();
    t.state().deleteProject("p1");
    await t.save();
    t.kill();
    const r = await browser.reload();
    expect(ids(r)).not.toContain("p1");
    expect(await file(r)).toContain("p1 two.");
  });

  it("downloads as a project that opens, where the record can be read", async () => {
    const t = await setAside(damages[2][1]);
    const doc = JSON.parse(await file(t)) as StoryDoc;
    expect(doc.chapters.map((c) => c.manuscript)).toEqual(["p1 one.", "p1 two."]);
  });

  it("copies the writing of one set aside by an earlier build", async () => {
    const t = await setAside(damages[0][1]);
    await t.state().setProjectTitle("Listed");
    await t.save();
    t.kill();
    for (const k of [...table("projects").keys()]) if (k.startsWith("__unreadable-text:")) table("projects").delete(k);
    const r = await browser.reload();
    expect(r.persistence.getQuarantined()).toHaveLength(1);
    expect(await file(r)).toContain("p1 two.");
  });

  it("writes nothing under the id while the damaged one could not be copied", async () => {
    const a = await browser.openTab();
    for (const id of ["p1", "p2"]) a.state().openDoc(project(id));
    await a.save();
    a.kill();
    damages[0][1]("p1");
    browser.db.failWrites = true;
    const t = await browser.reload();
    browser.db.failWrites = false;
    const bad = table("projects").get("p1");
    t.state().openDoc(older());
    expect(await t.save()).toBe(false);
    expect(table("projects").get("p1")).toBe(bad);
    expect(proseOf("p1").map(([, v]) => v).sort()).toEqual(["p1 one.", "p1 two."]);
  });

  it("comes back by itself once its record reads again", async () => {
    const a = await browser.openTab();
    for (const id of ["p1", "p2"]) a.state().openDoc(project(id));
    await a.save();
    a.kill();
    const good = table("projects").get("p1")!;
    table("projects").delete("p1");
    const t = await browser.reload();
    expect(t.persistence.getQuarantined()).toMatchObject([{ id: "p1", reason: "missing" }]);
    t.state().setProjectTitle("Listed");
    await t.save();
    t.kill();
    table("projects").set("p1", good);
    const r = await browser.reload();
    expect(ids(r)).toContain("p1");
    expect(r.persistence.getQuarantined()).toEqual([]);
  });

  it("stays listed when a tab that never saw it damaged saves", async () => {
    const early = await browser.openTab();
    for (const id of ["p1", "p2"]) early.state().openDoc(project(id));
    await early.save();
    damages[0][1]("p1");
    const t = await browser.openTab();
    t.state().setProjectTitle("Listed");
    await t.save();
    await early.hear();
    early.state().setProjectTitle("Early");
    await early.save();
    expect(JSON.parse(browser.storage.getItem("estoria:shell:v2")!).quarantined).toHaveLength(1);
  });
});

describe("a dropped database connection", () => {
  async function ready() {
    const a = await browser.openTab();
    a.state().openDoc(project("p1"));
    await a.save();
    return a;
  }

  it.each([
    ["and says so", true],
    ["without a word", false],
  ])("is reopened when the browser closes it %s", async (_how, tell) => {
    const a = await ready();
    const opens = a.conn.opens;
    a.drop(tell);
    a.type("c1", "After the drop.");
    expect(await a.save()).toBe(true);
    expect(a.conn.opens).toBe(opens + 1);
    expect(a.persistence.getSaveStatus().state).toBe("saved");
    a.kill();
    expect((await browser.reload()).prose("c1")).toBe("After the drop.");
  });

  it("is reopened when it goes in the middle of a write", async () => {
    const a = await ready();
    const opens = a.conn.opens;
    a.conn.dropNextWrite = true;
    a.type("c1", "Mid-write.");
    expect(await a.save()).toBe(true);
    expect(a.conn.opens).toBe(opens + 1);
    a.kill();
    expect((await browser.reload()).prose("c1")).toBe("Mid-write.");
  });

  it("is tried once more and no further, and the next save tries again", async () => {
    const a = await ready();
    const opens = a.conn.opens;
    a.conn.refuseAll = true;
    a.type("c1", "Refused.");
    expect(await a.save()).toBe(false);
    expect(a.conn.opens).toBe(opens + 1);
    expect(a.persistence.getSaveStatus()).toMatchObject({ state: "error" });
    await wait(800);
    expect(a.conn.opens).toBeLessThanOrEqual(opens + 1);
    a.conn.refuseAll = false;
    expect(await a.save()).toBe(true);
    expect(a.prose("c1")).toBe("Refused.");
  });

  it("does not keep a failed reopen", async () => {
    const a = await ready();
    a.drop(true);
    a.conn.failOpens = true;
    a.type("c1", "While it can't be opened.");
    expect(await a.save()).toBe(false);
    a.conn.failOpens = false;
    expect(await a.save()).toBe(true);
    a.kill();
    expect((await browser.reload()).prose("c1")).toBe("While it can't be opened.");
  });

  it("does not repeat a write that was refused for another reason", async () => {
    const a = await ready();
    const opens = a.conn.opens;
    browser.db.failWrites = true;
    a.type("c1", "No room.");
    expect(await a.save()).toBe(false);
    expect(a.conn.opens).toBe(opens);
  });

  it("still checks what another tab saved before writing after a reopen", async () => {
    const a = await ready();
    const b = await browser.openTab();
    a.type("c1", "A's words.");
    await a.save();
    b.drop(false);
    b.type("c2", "B's words.");
    expect(await b.save()).toBe(true);
    const after = await browser.reload();
    expect([after.prose("c1"), after.prose("c2")]).toEqual(["A's words.", "B's words."]);
    expect(copies(after)).toHaveLength(0);
  });

  it.each([true, false])("keeps every project on screen when the database is gone (list gone too: %s)", async (listToo) => {
    const a = await ready();
    a.state().openDoc(project("p2"));
    await a.save();
    const held = ids(a);
    browser.db.data.clear();
    if (listToo) for (const k of ["estoria:shell:v2", "estoria:save-token"]) browser.storage.removeItem(k);
    a.drop(true);
    a.type("c1", "Still typing.");
    expect(await a.save()).toBe(false);
    a.persistence.otherTabSaved();
    await wait(300);
    expect(ids(a)).toEqual(held);
    expect(a.prose("c1")).toBe("Still typing.");
    expect(a.persistence.getSaveStatus().state).toBe("error");
    expect(browser.db.data.size).toBe(0);
  });
});

describe("the check inside a write", () => {
  it("refuses to replace what landed between the failed try and the retry", async () => {
    const t = await browser.openTab();
    await t.save();
    const { writeIfUnmoved } = await import("@/store/idb");
    const projects = table("projects");
    projects.set("k", "base");
    // Another tab saves the moment the first try is cut off.
    const db = browser.db as unknown as { transaction: (...a: unknown[]) => unknown };
    const real = db.transaction.bind(db);
    db.transaction = (...a) => {
      if (!t.conn.dropNextWrite) projects.set("k", "theirs");
      return real(...a);
    };
    const opens = t.conn.opens;
    t.conn.dropNextWrite = true;
    expect(await writeIfUnmoved([{ store: "projects", key: "k", was: "base", next: "mine" }])).toBe(false);
    expect(projects.get("k")).toBe("theirs");
    expect(t.conn.opens).toBe(opens + 1);
  });
});

describe("storage cleared while two tabs are open", () => {
  const ID = "__database-id";
  /** Tabs A and B on the same library; `also` is what it holds besides p1, which A has open. */
  async function pair(also: string[]) {
    const a = await browser.openTab();
    for (const id of [...also, "p1"]) a.state().openDoc(project(id));
    for (const d of all(a)) if (![...also, "p1"].includes(d.id)) a.state().deleteProject(d.id);
    await a.save();
    const b = await browser.openTab();
    expect(ids(b)).toEqual([...also, "p1"].sort());
    return { a, b };
  }
  const clear = {
    "the database": () => browser.db.data.clear(),
    "all site data": () => {
      browser.db.data.clear();
      browser.storage.clear();
    },
  };

  describe.each(["the database", "all site data"] as const)("%s", (what) => {
    it.each([
      ["is told", true],
      ["is not told", false],
    ])("keeps every project when another tab has made a new database, and it %s", async (_how, tell) => {
      const { a, b } = await pair(["p2", "p3"]);
      clear[what]();
      a.drop(tell);
      b.kill();
      const again = await browser.reload();
      again.state().setProjectTitle("Something new here");
      await again.save();
      const there = new Map(table("projects"));

      for (const text of ["Typed after.", "And typed on."]) {
        a.type("c1", text);
        expect(await a.save()).toBe(false);
        expect(a.persistence.getSaveStatus().state).toBe("error");
        a.persistence.otherTabSaved();
        await a.persistence.settle().catch(() => {});
        expect(ids(a)).toEqual(["p1", "p2", "p3"]);
        expect(a.prose("c1")).toBe(text);
      }
      // And nothing of the new library was written over.
      expect(new Map(table("projects"))).toEqual(there);
    });
  });

  it("keeps every project when the database is emptied under an open connection", async () => {
    const { a } = await pair(["p2", "p3"]);
    for (const t of browser.db.data.values()) t.clear();
    a.type("c1", "Typed after.");
    expect(await a.save()).toBe(false);
    expect(ids(a)).toEqual(["p1", "p2", "p3"]);
    expect(a.persistence.getSaveStatus().state).toBe("error");
  });

  it.each([
    ["one of several", ["p2", "p3"]],
    ["the only other one", ["p2"]],
  ])("still lets go of %s when another tab really deletes it", async (_what, also) => {
    const { a, b } = await pair(also);
    b.state().deleteProject("p2");
    await b.save();
    a.drop(true);
    a.type("c1", "Typed after.");
    expect(await a.save()).toBe(true);
    expect(ids(a)).toEqual(["p1", ...also.filter((id) => id !== "p2")]);
    expect(ids(await browser.reload())).toEqual(ids(a));
  });

  it("still takes in another tab's work when that tab deleted all this one knew but the open project", async () => {
    const { a, b } = await pair(["p2"]);
    b.state().openDoc(project("p4"));
    b.state().deleteProject("p1");
    b.state().deleteProject("p2");
    await b.save();
    a.drop(true);
    a.type("c1", "Kept, being written in.");
    expect(await a.save()).toBe(true);
    expect(ids(a)).toEqual(["p1", "p4"]);
  });

  it("gives a library from before ids one, without calling it a change", async () => {
    const { a, b } = await pair(["p2"]);
    a.kill();
    b.kill();
    table("projects").delete(ID);
    const [c, d] = [await browser.openTab(), await browser.openTab()];
    const id = table("projects").get(ID);
    expect(id).toBeTruthy();
    c.drop(true);
    c.type("c1", "From C.");
    expect(await c.save()).toBe(true);
    d.drop(false);
    d.type("c2", "From D.");
    expect(await d.save()).toBe(true);
    expect(table("projects").get(ID)).toBe(id);
    const after = await browser.reload();
    expect([after.prose("c1"), after.prose("c2")]).toEqual(["From C.", "From D."]);
    expect(ids(after)).toEqual(["p1", "p2"]);
    expect(after.persistence.getQuarantined()).toEqual([]);
  });

  it("opens and saves when there is no room to store an id", async () => {
    const { a, b } = await pair(["p2"]);
    a.kill();
    b.kill();
    table("projects").delete(ID);
    browser.db.failWrites = true;
    const c = await browser.openTab();
    browser.db.failWrites = false;
    expect(ids(c)).toEqual(["p1", "p2"]);
    c.type("c1", "Room again.");
    expect(await c.save()).toBe(true);
  });
});

describe("a project set aside: Remove, download, crash text and trying again", () => {
  const SHELL = "estoria:shell:v2";
  const PROSE_PAD = "estoria:prose-pad:v1";
  const shellNow = () => JSON.parse(browser.storage.getItem(SHELL)!) as { projectIds: string[]; quarantined?: { id: string }[] };
  const older = (text = "Older one.") =>
    normalizeDoc({ id: "p1", projectTitle: "p1", chapters: [{ id: "c1", title: "Arrival", manuscript: text }] });
  const key = (ch: string) => [...table("manuscripts").keys()].find((k) => k.includes('"p1"') && k.includes(`"${ch}"`))!;
  const cut = () => table("projects").set("p1", table("projects").get("p1")!.slice(0, 80));
  const lose = () => table("projects").delete("p1");
  const entry = (t: Tab) => t.persistence.getQuarantined()[0];
  const p1 = (t: Tab) => all(t).find((d) => d.id === "p1");
  const texts = () => proseOf("p1").map(([, v]) => v).sort();

  /** p1 and p2 saved, and nothing else. The good record of p1 is returned. */
  async function saved(damage: () => void) {
    const a = await browser.openTab();
    for (const id of ["p1", "p2"]) a.state().openDoc(project(id));
    for (const d of all(a)) if (!["p1", "p2"].includes(d.id)) a.state().deleteProject(d.id);
    await a.save();
    a.kill();
    const good = table("projects").get("p1")!;
    damage();
    return good;
  }
  /** A tab that has it on the list, saved. */
  async function listing() {
    const t = await browser.openTab();
    expect(t.persistence.getQuarantined().map((q) => q.id)).toEqual(["p1"]);
    t.state().setProjectTitle("Listed");
    expect(await t.save()).toBe(true);
    return t;
  }

  it.each([["cut off", cut], ["not found", lose]])("stays gone after Remove: %s", async (_what, damage) => {
    await saved(damage);
    const t = await listing();
    await t.persistence.discardQuarantined(entry(t));
    t.state().setProjectTitle("Saved after");
    await t.save();
    t.kill();
    for (let i = 0; i < 2; i++) {
      const r = await browser.reload();
      expect(r.persistence.getQuarantined()).toEqual([]);
      expect(ids(r)).toEqual(["p2"]);
      await r.save();
      r.kill();
    }
    expect([...table("projects").keys()].filter((k) => k.startsWith("__unreadable"))).toEqual([]);
  });

  it("stays gone when a second tab that still lists it saves", async () => {
    await saved(cut);
    const a = await listing();
    const b = await browser.openTab();
    expect(b.persistence.getQuarantined()).toHaveLength(1);
    await a.persistence.discardQuarantined(entry(a));
    b.state().setProjectTitle("From B");
    expect(await b.save()).toBe(true);
    expect(b.persistence.getQuarantined()).toEqual([]);
    expect(shellNow().quarantined).toBeUndefined();
    a.kill();
    b.kill();
    const r = await browser.reload();
    expect(r.persistence.getQuarantined()).toEqual([]);
    expect(ids(r)).toEqual(["p2"]);
  });

  it("stays gone when an older build puts it back on the list", async () => {
    await saved(cut);
    const t = await listing();
    const was = shellNow().quarantined;
    await t.persistence.discardQuarantined(entry(t));
    t.kill();
    browser.storage.setItem(SHELL, JSON.stringify({ ...shellNow(), quarantined: was }));
    expect((await browser.reload()).persistence.getQuarantined()).toEqual([]);
  });

  it("Remove leaves a project another tab restored under its id", async () => {
    await saved(cut);
    const a = await listing();
    const b = await browser.openTab();
    b.state().openDoc(older());
    expect(await b.save()).toBe(true);
    await a.persistence.discardQuarantined(entry(a));
    a.kill();
    b.kill();
    const r = await browser.reload();
    expect(r.prose("c1", p1(r))).toBe("Older one.");
    expect(r.persistence.getQuarantined()).toEqual([]);
  });

  it.each([["cut off", cut], ["not found", lose]])("Remove in a tab that couldn't copy it leaves what another tab restored: %s", async (_what, damage) => {
    await saved(damage);
    browser.db.failWrites = true;
    const a = await browser.openTab();
    browser.db.failWrites = false;
    const b = await listing();
    b.state().openDoc(older());
    await b.save();
    await b.persistence.discardQuarantined(entry(b));
    await a.persistence.discardQuarantined(entry(a));
    a.kill();
    b.kill();
    const r = await browser.reload();
    expect(r.prose("c1", p1(r))).toBe("Older one.");
  });

  it("Remove leaves a project restored here and still being saved", async () => {
    await saved(cut);
    const t = await listing();
    t.state().openDoc(older());
    const saving = t.save();
    const removing = t.persistence.discardQuarantined(entry(t));
    await Promise.all([saving, removing]);
    await t.save();
    t.kill();
    const r = await browser.reload();
    expect(r.prose("c1", p1(r))).toBe("Older one.");
  });

  it("Remove before the restore is saved leaves it too", async () => {
    await saved(cut);
    const t = await listing();
    t.state().openDoc(older());
    await t.persistence.discardQuarantined(entry(t));
    // Its id is in use: nothing under it goes, and it stays on the list.
    expect(texts()).toEqual(["p1 one.", "p1 two."]);
    expect(shellNow().projectIds).toContain("p1");
    expect(await t.save()).toBe(true);
    t.kill();
    const r = await browser.reload();
    expect(r.prose("c1", p1(r))).toBe("Older one.");
    expect(r.persistence.getQuarantined()).toEqual([]);
  });

  it("Remove keeps a project another tab has just added on the list", async () => {
    await saved(cut);
    const a = await listing();
    const b = await browser.openTab();
    b.state().openDoc(project("p9"));
    await b.save();
    await a.persistence.discardQuarantined(entry(a));
    expect(shellNow().projectIds).toContain("p9");
  });

  it("Remove leaves writing that is not in the download", async () => {
    await saved(cut);
    const t = await listing();
    table("manuscripts").set(key("c2"), "Newer than the copy.");
    await t.persistence.discardQuarantined(entry(t));
    expect(texts()).toEqual(["Newer than the copy."]);
  });

  it("offers the manuscripts of one that couldn't be found, and Remove leaves them stored", async () => {
    await saved(lose);
    const t = await listing();
    expect(entry(t)).toMatchObject({ id: "p1", reason: "missing" });
    expect(entry(t).key).toBeTruthy();
    const file = (await t.persistence.readQuarantinedFile(entry(t)))!;
    expect(file).toContain("p1 one.");
    expect(file).toContain("p1 two.");
    await t.persistence.discardQuarantined(entry(t));
    expect(texts()).toEqual(["p1 one.", "p1 two."]);
  });

  it("keeps the manuscripts of one that couldn't be found when a backup is opened", async () => {
    await saved(lose);
    const t = await listing();
    t.state().openDoc(older());
    expect(await t.save()).toBe(true);
    t.kill();
    const r = await browser.reload();
    expect(r.prose("c1", p1(r))).toBe("Older one.");
    expect(await r.persistence.readQuarantinedFile(entry(r))).toContain("p1 two.");
  });

  it.each([["cut off", cut], ["not found", lose]])("%s, with no room for a copy: refuses the overwrite, and the download is whole", async (_what, damage) => {
    await saved(damage);
    const record = table("projects").get("p1");
    browser.db.failWrites = true;
    const t = await browser.openTab();
    browser.db.failWrites = false;
    expect(await t.persistence.readQuarantinedFile(entry(t))).toContain("p1 two.");
    t.state().openDoc(older());
    expect(await t.save()).toBe(false);
    expect(t.persistence.getSaveStatus()).toMatchObject({ state: "error" });
    expect(texts()).toEqual(["p1 one.", "p1 two."]);
    expect(table("projects").get("p1")).toBe(record);
    t.kill();
    // Room again: copied, and then a backup can be opened.
    const r = await browser.reload();
    r.state().openDoc(older());
    expect(await r.save()).toBe(true);
    expect(await r.persistence.readQuarantinedFile(entry(r))).toContain("p1 two.");
  });

  it("a backup opened twice, before and after a reload, never replaces what was done since", async () => {
    await saved(cut);
    const t = await listing();
    t.state().openDoc(older());
    t.type("c1", "Worked on.");
    await t.save();
    t.state().openDoc(older());
    await t.save();
    t.kill();
    const r = await browser.reload();
    r.state().openDoc(older());
    await r.save();
    r.kill();
    const last = await browser.reload();
    expect(last.prose("c1", p1(last))).toBe("Worked on.");
    expect(all(last).filter((d) => d.id !== "p2")).toHaveLength(3);
    expect(await last.persistence.readQuarantinedFile(entry(last))).toContain("p1 two.");
  });

  it("a restore reaches a second tab that has it set aside, and both can go on saving", async () => {
    await saved(cut);
    const a = await listing();
    const b = await browser.openTab();
    a.state().openDoc(older());
    await a.save();
    await b.hear();
    expect(b.prose("c1", p1(b))).toBe("Older one.");
    b.state().switchProject("p1");
    b.type("c1", "On from B.");
    expect(await b.save()).toBe(true);
    a.kill();
    b.kill();
    const r = await browser.reload();
    expect(r.prose("c1", p1(r))).toBe("On from B.");
    expect(await r.persistence.readQuarantinedFile(entry(r))).toContain("p1 two.");
  });

  it("a tab that couldn't copy it can save it once another tab has restored it", async () => {
    await saved(cut);
    browser.db.failWrites = true;
    const b = await browser.openTab();
    browser.db.failWrites = false;
    const a = await listing();
    a.state().openDoc(older());
    await a.save();
    await b.hear();
    b.state().switchProject("p1");
    b.type("c1", "On from B.");
    expect(await b.save()).toBe(true);
  });

  /** Text a crash left behind: in the pad, or moved aside, and by a build that says whose or not. */
  const crash = (where: string, owned: boolean, over = "p1 one.") => {
    const owner = owned ? { tab: "gone", bases: [hash(over)] } : undefined;
    if (where === "pad") {
      browser.storage.setItem(PROSE_PAD, JSON.stringify({ [key("c1")]: "Crash text." }));
      if (owner) browser.storage.setItem("estoria:pad-owner:v1", JSON.stringify({ [key("c1")]: owner }));
    } else browser.storage.setItem("estoria:pad-spill:v1", JSON.stringify([{ key: key("c1"), value: "Crash text.", ...(owner ? { owner } : {}) }]));
  };
  const crashes: [string, boolean][] = [["pad", true], ["pad", false], ["aside", true], ["aside", false]];

  it.each(crashes)("crash text (%s, owner %s) waits for its project, and comes back with it", async (where, owned) => {
    const good = await saved(lose);
    crash(where, owned);
    const t = await listing();
    expect(await t.persistence.readQuarantinedFile(entry(t))).toContain("Crash text.");
    const b = await browser.openTab();
    b.state().setProjectTitle("From B");
    await b.save();
    await t.hear();
    t.state().setProjectTitle("Again");
    await t.save();
    t.kill();
    b.kill();
    table("projects").set("p1", good);
    const r = await browser.reload();
    expect(r.prose("c1", p1(r))).toBe("Crash text.");
    expect(r.persistence.getQuarantined()).toEqual([]);
    expect(await r.save()).toBe(true);
    expect(texts()).toEqual(["Crash text.", "p1 two."]);
  });

  it.each(crashes)("crash text (%s, owner %s) never replaces a backup opened since", async (where, owned) => {
    await saved(cut);
    crash(where, owned);
    const t = await listing();
    t.state().openDoc(older());
    await t.save();
    t.kill();
    const r = await browser.reload();
    expect(r.prose("c1", p1(r))).toBe("Older one.");
    await wait(700);
    await r.save();
    expect(copies(r).map((d) => r.prose("c1", d))).toEqual(["Crash text."]);
    r.kill();
    const again = await browser.reload();
    expect(again.prose("c1", p1(again))).toBe("Older one.");
    await wait(300);
    expect(copies(again)).toHaveLength(1);
  });

  it("crash text comes back with a record that was cut off, too", async () => {
    const good = await saved(cut);
    crash("pad", true);
    const t = await listing();
    t.kill();
    table("projects").set("p1", good);
    const r = await browser.reload();
    expect(r.prose("c1", p1(r))).toBe("Crash text.");
    // Not the record that was copied, so it could be a backup's: both stay.
    expect(r.persistence.getQuarantined()).toHaveLength(1);
  });

  it("does not make a tab look again and again for crash text it is leaving alone", async () => {
    await saved(cut);
    crash("pad", true);
    const t = await listing();
    expect(t.persistence.movedElsewhere()).toBe(false);
  });

  it("comes off the list, manuscripts and all, once a lost record is back", async () => {
    const good = await saved(lose);
    const t = await listing();
    t.kill();
    table("projects").set("p1", good);
    const r = await browser.reload();
    expect(r.prose("c2", p1(r))).toBe("p1 two.");
    expect(r.persistence.getQuarantined()).toEqual([]);
  });

  it("keeps both when an older backup is what loads in its place", async () => {
    const good = await saved(cut);
    const t = await listing();
    t.state().openDoc(older());
    await t.save();
    t.kill();
    for (let i = 0; i < 3; i++) {
      const r = await browser.reload();
      expect(r.prose("c1", p1(r))).toBe("Older one.");
      expect(r.persistence.getQuarantined()).toHaveLength(1);
      expect(table("projects").get("p1")).not.toBe(good);
      await r.save();
      r.kill();
    }
  });

  it("downloads the manuscripts from the recovery screen", async () => {
    const a = await browser.openTab();
    a.state().openDoc(project("p1"));
    for (const d of all(a)) if (d.id !== "p1") a.state().deleteProject(d.id);
    await a.save();
    a.kill();
    cut();
    const t = await browser.reload();
    expect(t.persistence.getLoadState().kind).toBe("failed");
    expect(await t.persistence.readQuarantinedFile(entry(t))).toContain("p1 two.");
  });
});

describe("what a save, a load and a merge do with damaged projects", () => {
  const SHELL = "estoria:shell:v2";
  const shellNow = () => JSON.parse(browser.storage.getItem(SHELL)!) as { projectIds: string[]; quarantined?: unknown[] };
  const backup = () =>
    normalizeDoc({ id: "p1", projectTitle: "p1", chapters: [{ id: "c1", title: "Arrival", manuscript: "Older one." }] });
  const cut = () => void table("projects").set("p1", table("projects").get("p1")!.slice(0, 80));
  const lose = () => void table("projects").delete("p1");
  const damages: [string, () => void][] = [["cut off", cut], ["not found", lose]];
  const edit = (fn: (d: Record<string, unknown>) => void) => () => {
    const d = JSON.parse(table("projects").get("p1")!) as Record<string, unknown>;
    fn(d);
    table("projects").set("p1", JSON.stringify(d));
  };
  const p1 = (t: Tab) => all(t).find((d) => d.id === "p1");
  const list = (t: Tab) => t.persistence.getQuarantined();
  const kept = async (t: Tab) => (await Promise.all(list(t).map((q) => t.persistence.readQuarantinedFile(q)))).join("\n");
  const copyKeys = () => [...table("projects").keys()].filter((k) => k.startsWith("__unreadable:"));
  const picture = (d: StoryDoc, src: string): StoryDoc => ({
    ...d,
    assets: [{ id: "a1", kind: "IMAGE", label: "Map", src }],
  });

  /** p1, p2 and p3 saved, `open` showing. */
  async function library(open = "p1", first: StoryDoc = project("p1")) {
    const a = await browser.openTab();
    for (const d of [first, project("p2"), project("p3")]) a.state().openDoc(d);
    for (const d of all(a)) if (!["p1", "p2", "p3"].includes(d.id)) a.state().deleteProject(d.id);
    a.state().switchProject(open);
    await a.save();
    return a;
  }

  describe("opening a backup", () => {
    it.each(damages)("keeps what another tab saved after the copy was made: %s", async (_what, damage) => {
      const a = await library();
      damage();
      const b = await browser.openTab();
      a.type("c1", "Written in A since.");
      a.persistence.flushNow();
      await vi.waitFor(() => expect(proseOf("p1").some(([, v]) => v === "Written in A since.")).toBe(true));
      a.kill();
      // Damaged again, or for the first time as far as B can tell.
      if (table("projects").has("p1")) damage();
      b.state().openDoc(backup());
      expect(await b.save()).toBe(true);
      expect(b.prose("c1", p1(b))).toBe("Older one.");
      expect(await kept(b)).toContain("Written in A since.");
      expect(await kept(b)).toContain("p1 one.");
      b.kill();
      const r = await browser.reload();
      expect(r.prose("c1", p1(r))).toBe("Older one.");
      expect(await kept(r)).toContain("Written in A since.");
      expect(await kept(r)).toContain("p1 one.");
    });

    it("keeps a picture changed after the copy was made", async () => {
      const a = await library("p1", picture(project("p1"), "data:old"));
      a.kill();
      cut();
      const b = await browser.openTab();
      for (const k of table("images").keys()) table("images").set(k, "data:new");
      b.state().openDoc(picture(backup(), "data:backup"));
      expect(await b.save()).toBe(true);
      expect([...table("images").values()]).toEqual(["data:backup"]);
      expect(await kept(b)).toContain("data:new");
      expect(await kept(b)).toContain("data:old");
    });

    it("makes no more copies while the restored project is worked on", async () => {
      (await library("p2")).kill();
      cut();
      const t = await browser.openTab();
      t.state().openDoc(backup());
      for (const text of ["One.", "One. Two.", "One. Two. Three."]) {
        t.type("c1", text);
        t.persistence.flushNow();
        expect(await t.save()).toBe(true);
      }
      expect(copyKeys()).toHaveLength(1);
      t.kill();
      const r = await browser.reload();
      r.state().switchProject("p1");
      r.type("c1", "And on.");
      await r.save();
      expect(copyKeys()).toHaveLength(1);
      expect(list(r)).toHaveLength(1);
    });

    it.each(damages)("is refused, and the other projects still save, when there is no room for a new copy: %s", async (_what, damage) => {
      (await library("p2")).kill();
      damage();
      const t = await browser.openTab();
      const key = proseOf("p1")[0][0];
      table("manuscripts").set(key, "Newer than the copy.");
      const record = table("projects").get("p1");
      // Room for everything but another copy.
      browser.db.refuse = (_store, k) => k.startsWith("__unreadable");
      t.type("c1", "p2 goes on.");
      const wrote = t.doc().id;
      t.state().openDoc(backup());
      expect(await t.save()).toBe(false);
      expect(t.persistence.getSaveStatus()).toMatchObject({ state: "error", reason: "map" });
      expect(table("manuscripts").get(key)).toBe("Newer than the copy.");
      expect(table("projects").get("p1")).toBe(record);
      expect(proseOf(wrote).some(([, v]) => v === "p2 goes on.")).toBe(true);
      // Taking the backup out again must not take what is stored with it.
      t.state().deleteProject("p1");
      expect(await t.save()).toBe(true);
      expect(table("manuscripts").get(key)).toBe("Newer than the copy.");
      browser.db.refuse = null;
      t.state().openDoc(backup());
      expect(await t.save()).toBe(true);
      expect(await kept(t)).toContain("Newer than the copy.");
    });

    it("writes none of it before its story map, even where the damaged record names the chapter", async () => {
      const two = picture(project("p1"), "data:old");
      // One picture the backup has too, and one it doesn't.
      two.assets.push({ id: "a2", kind: "IMAGE", label: "Second", src: "data:second" });
      (await library("p2", two)).kill();
      edit((d) => delete d.books)();
      const t = await browser.openTab();
      const b = await browser.openTab();
      b.state().setProjectTitle("From B");
      await b.save();
      await t.hear();
      const before = [new Map(table("manuscripts")), new Map(table("images"))];
      const writes = browser.db.writes;
      const other = b.doc().id;
      t.type("c2", "Lands first.");
      t.state().openDoc(picture(backup(), "data:backup"));
      // The manuscripts' own save comes before the map's.
      await vi.waitFor(() => expect(browser.db.writes).toBeGreaterThan(writes), { interval: 5 });
      expect(proseOf(other).some(([, v]) => v === "Lands first.")).toBe(true);
      expect(table("projects").get("p1")).not.toContain("backup");
      expect(proseOf("p1")).toEqual([...before[0]].filter(([k]) => k.includes('"p1"')));
      expect(new Map(table("images"))).toEqual(before[1]);
      expect(await t.save()).toBe(true);
      expect([...table("images").values()]).toEqual(["data:backup"]);
      expect(copyKeys()).toHaveLength(1);
    });

    it("keeps newer writing when a crash comes before the backup is saved", async () => {
      (await library("p2")).kill();
      cut();
      const t = await browser.openTab();
      const c2 = proseOf("p1").find(([, v]) => v === "p1 two.")![0];
      table("manuscripts").set(c2, "Newer than the copy.");
      t.state().openDoc(backup());
      t.persistence.flushNow();
      t.kill();
      const r = await browser.reload();
      expect(r.prose("c1", p1(r))).toBe("Older one.");
      expect(await r.save()).toBe(true);
      expect(await kept(r)).toContain("Newer than the copy.");
      expect(await kept(r)).toContain("p1 two.");
    });

    it.each([true, false])("Remove never lets it replace writing there was no room to copy (still no room: %s)", async (full) => {
      (await library("p2")).kill();
      lose();
      browser.db.refuse = (_store, k) => k.startsWith("__unreadable");
      const t = await browser.openTab();
      const q = list(t)[0];
      expect(q.key).toBe("p1");
      t.state().openDoc(backup());
      expect(await t.save()).toBe(false);
      expect(await t.persistence.readQuarantinedFile(list(t)[0])).toContain("p1 two.");
      if (!full) browser.db.refuse = null;
      await t.persistence.discardQuarantined(list(t)[0]).catch(() => {});
      await t.save();
      browser.db.refuse = null;
      const left = [...table("manuscripts").values(), ...table("projects").values()].join("\n");
      expect(left).toContain("p1 one.");
      expect(left).toContain("p1 two.");
    });

    it.each([true, false])("Remove on a notice with nothing kept spares writing that turned up since (backup saved first: %s)", async (saved) => {
      (await library("p2")).kill();
      const [key] = proseOf("p1")[0];
      lose();
      for (const [k] of proseOf("p1")) table("manuscripts").delete(k);
      const t = await browser.openTab();
      const q = list(t)[0];
      expect(q.key).toBeNull();
      table("manuscripts").set(key, "Turned up since.");
      t.state().openDoc(backup());
      if (saved) await t.save();
      await t.persistence.discardQuarantined(q).catch(() => {});
      expect(await t.save()).toBe(true);
      expect([...table("manuscripts").values(), ...table("projects").values()].join("\n")).toContain("Turned up since.");
      expect(await kept(t)).toContain("Turned up since.");
    });

    it("does not bring back a copy removed just before the backup is saved", async () => {
      (await library("p2")).kill();
      lose();
      const t = await browser.openTab();
      t.state().openDoc(backup());
      await t.persistence.discardQuarantined(list(t)[0]);
      expect(await t.save()).toBe(true);
      expect(copyKeys()).toEqual([]);
      expect(list(t)).toEqual([]);
    });
  });

  describe("a kept copy missing from the list", () => {
    it.each(damages)("is listed again when an older build saved the list without it: %s", async (_what, damage) => {
      (await library("p2")).kill();
      damage();
      const t = await browser.openTab();
      t.state().openDoc(backup());
      await t.save();
      t.kill();
      browser.storage.setItem(SHELL, JSON.stringify({ ...shellNow(), quarantined: undefined }));
      for (let i = 0; i < 2; i++) {
        const r = await browser.reload();
        expect(r.prose("c1", p1(r))).toBe("Older one.");
        expect(list(r)).toHaveLength(1);
        expect(await kept(r)).toContain("p1 two.");
        r.state().setProjectTitle(`Saved ${i}`);
        await r.save();
        r.kill();
      }
      expect(shellNow().quarantined).toHaveLength(1);
    });

    it.each(damages)("is listed again after a crash just after a backup is opened, and a second try replaces nothing: %s", async (_what, damage) => {
      (await library("p2")).kill();
      damage();
      const t = await browser.openTab();
      t.state().openDoc(backup());
      // Its text is in the pads, and the list has not been saved.
      await vi.waitFor(() => expect(browser.storage.getItem("estoria:prose-pad:v1") ?? "").toContain("Older one."));
      expect(shellNow().quarantined).toBeUndefined();
      t.kill();
      const r = await browser.reload();
      expect(await kept(r)).toContain("p1 one.");
      r.state().openDoc(backup());
      await r.save();
      r.kill();
      const last = await browser.reload();
      expect(last.prose("c1", p1(last))).toBe("Older one.");
      expect(await kept(last)).toContain("p1 one.");
      expect(await kept(last)).toContain("p1 two.");
    });

    it("is deleted once the project opens again with the same writing and pictures", async () => {
      (await library("p2", picture(project("p1"), "data:old"))).kill();
      const good = table("projects").get("p1")!;
      lose();
      (await browser.openTab()).kill();
      expect(copyKeys()).toHaveLength(1);
      table("projects").set("p1", good);
      const r = await browser.reload();
      expect(list(r)).toEqual([]);
      expect([...table("projects").keys()].filter((k) => k.startsWith("__unreadable"))).toEqual([]);
      expect(proseOf("p1")).toHaveLength(2);
      expect(table("images").size).toBe(1);
    });

    it.each<[string, () => void]>([
      ["a chapter reads differently", () => table("manuscripts").set(proseOf("p1")[1][0], "Changed.")],
      ["a chapter is gone", () => table("manuscripts").delete(proseOf("p1")[1][0])],
      ["a picture is different", () => table("images").set([...table("images").keys()][0], "data:new")],
      [
        "a chapter is stored but not in the project",
        edit((d) => (d.chapters = (d.chapters as unknown[]).slice(0, 1))),
      ],
    ])("stays when %s", async (_what, change) => {
      (await library("p2", picture(project("p1"), "data:old"))).kill();
      const good = table("projects").get("p1")!;
      lose();
      (await browser.openTab()).kill();
      table("projects").set("p1", good);
      change();
      const r = await browser.reload();
      expect(ids(r)).toContain("p1");
      expect(list(r)).toHaveLength(1);
      expect(await kept(r)).toContain("p1 two.");
    });

    it.each(damages)("stays removed when an older build's Remove took only half of it: %s", async (_what, damage) => {
      (await library("p2")).kill();
      damage();
      const t = await browser.openTab();
      t.state().setProjectTitle("Listed");
      await t.save();
      t.kill();
      // As that build does it: the copy's own key, the record, and the project's text.
      table("projects").delete(copyKeys()[0]);
      lose();
      for (const [k] of proseOf("p1")) table("manuscripts").delete(k);
      const { projectIds, ...rest } = shellNow();
      browser.storage.setItem(SHELL, JSON.stringify({ ...rest, projectIds: projectIds.filter((id) => id !== "p1"), quarantined: undefined }));
      expect(list(await browser.reload())).toEqual([]);
    });

    it("stays removed that way when another tab puts it back on the list", async () => {
      (await library("p2")).kill();
      cut();
      const t = await browser.openTab();
      t.state().setProjectTitle("Listed");
      await t.save();
      t.kill();
      table("projects").delete(copyKeys()[0]);
      lose();
      for (const [k] of proseOf("p1")) table("manuscripts").delete(k);
      browser.storage.setItem(SHELL, JSON.stringify({ ...shellNow(), projectIds: ["p2", "p3"] }));
      expect(list(await browser.reload())).toEqual([]);
    });

    it.each(damages)("stays removed when there is another copy of the same project: %s", async (_what, damage) => {
      (await library("p2")).kill();
      damage();
      (await browser.openTab()).kill();
      table("manuscripts").set(proseOf("p1")[0][0], "Newer than the copy.");
      await wait(5);
      const t = await browser.openTab();
      expect(list(t)).toHaveLength(2);
      const files = await Promise.all(list(t).map((q) => t.persistence.readQuarantinedFile(q)));
      await t.persistence.discardQuarantined(list(t)[files.findIndex((f) => f!.includes("Newer than the copy."))]);
      t.kill();
      const r = await browser.reload();
      expect(list(r)).toHaveLength(1);
      expect(await kept(r)).toContain("p1 one.");
      expect(await kept(r)).not.toContain("Newer than the copy.");
    });
  });

  it.each([["cut off", cut], ["without chapters", edit((d) => delete d.chapters)]] as [string, () => void][])(
    "a hidden tab with an older map never saves it over a damaged record: %s",
    async (_what, damage) => {
      const a = await library();
      const b = await browser.openTab();
      b.state().switchProject("p2");
      await b.save();
      // B is hidden: it hears none of this.
      a.state().replaceDoc({
        ...a.doc(),
        chapters: a.doc().chapters.map((c) => (c.id === "c1" ? { ...c, title: "Newer title", summary: "Newer summary" } : c)),
      });
      await a.save();
      damage();
      const record = table("projects").get("p1");
      await b.hear().catch(() => {});
      b.type("c1", "B typed.");
      await b.save();
      expect(table("projects").get("p1")).toBe(record);
      await a.hear().catch(() => {});
      const c1 = p1(a)!.chapters[0];
      expect([c1.title, c1.summary]).toEqual(["Newer title", "Newer summary"]);
    }
  );

  it("a backup opened in a tab that dropped the damaged project leaves a copy of what it replaces", async () => {
    const a = await library();
    const b = await browser.openTab();
    b.state().switchProject("p2");
    await b.save();
    a.type("c1", "Newer, from A.");
    await a.save();
    a.kill();
    cut();
    const record = table("projects").get("p1")!;
    await b.hear();
    expect(ids(b)).not.toContain("p1");
    b.state().openDoc(backup());
    expect(await b.save()).toBe(true);
    expect(await kept(b)).toContain("Newer, from A.");
    expect(copyKeys().map((k) => table("projects").get(k))).toEqual([record]);
  });

  describe("a kept copy that is damaged itself", () => {
    const textKeys = () => [...table("projects").keys()].filter((k) => k.startsWith("__unreadable-text:"));
    it.each<[string, (v: string) => string]>([
      ["cut off", (v) => v.slice(0, 20)],
      ["not a copy", () => "{}"],
    ])("counts as holding nothing: %s", async (_what, harm) => {
      (await library("p2")).kill();
      cut();
      const t = await browser.openTab();
      const [bad] = copyKeys();
      const [badText] = textKeys();
      const harmed = harm(table("projects").get(badText)!);
      table("projects").set(badText, harmed);
      t.state().openDoc(backup());
      expect(await t.save()).toBe(true);
      t.state().switchProject("p2");
      t.type("c1", "p2 goes on.");
      expect(await t.save()).toBe(true);
      // A new copy has what the backup replaced, and the damaged one is still there.
      expect(copyKeys()).toHaveLength(2);
      expect(table("projects").get(badText)).toBe(harmed);
      t.kill();

      const r = await browser.reload();
      expect(r.prose("c1", p1(r))).toBe("Older one.");
      expect(r.prose("c1", all(r).find((d) => d.id === "p2"))).toBe("p2 goes on.");
      r.state().switchProject("p3");
      r.type("c1", "p3 goes on.");
      expect(await r.save()).toBe(true);
      expect(copyKeys()).toHaveLength(2);
      const q = list(r).find((x) => x.key === bad)!;
      // The download has both parts of it as they are, since Remove deletes both.
      const file = JSON.parse((await r.persistence.readQuarantinedFile(q))!) as Record<string, string>;
      expect(file).toEqual({ record: table("projects").get(bad), manuscriptsAndPictures: harmed });
      expect(await r.persistence.readQuarantinedFile(list(r).find((x) => x.key !== bad)!)).toContain("p1 two.");

      await r.persistence.discardQuarantined(q);
      expect(table("projects").has(bad) || table("projects").has(badText)).toBe(false);
      r.kill();
      const last = await browser.reload();
      expect(last.prose("c1", p1(last))).toBe("Older one.");
      expect(list(last)).toHaveLength(1);
      expect(await kept(last)).toContain("p1 two.");
    });

    it.each<[string, () => void, string]>([
      ["record and part of the text", cut, '{"prose":[["'],
      ["no record, part of the text", lose, '{"prose":[["'],
      ["record, nothing of the text", cut, ""],
      ["a manuscript under a damaged name", cut, '{"prose":[["[\\"p1","Lost words."]],"images":[]}'],
      ["a manuscript under no name", cut, '{"prose":[["null","Lost words."]],"images":[]}'],
    ])("the download holds everything Remove deletes: %s", async (_what, damage, harmed) => {
      (await library("p2")).kill();
      damage();
      const t = await browser.openTab();
      const q = list(t)[0];
      table("projects").set(textKeys()[0], harmed);
      const file = (await t.persistence.readQuarantinedFile(q))!;
      const before = new Map([...table("projects"), ...table("manuscripts"), ...table("images")]);
      await t.persistence.discardQuarantined(q);
      const after = new Map([...table("projects"), ...table("manuscripts"), ...table("images")]);
      const deleted = [...before].filter(([k, v]) => v && !after.has(k)).map(([, v]) => v);
      expect(deleted.length).toBeGreaterThan(0);
      for (const v of deleted)
        if (v.includes("Lost words.")) expect(file).toContain("Lost words.");
        // As it is, whether the file is the record itself or lists it.
        else expect(file === v || Object.values(JSON.parse(file) as object).includes(v)).toBe(true);
    });

    it("has nothing to download only when nothing of it is stored", async () => {
      (await library("p2")).kill();
      lose();
      const t = await browser.openTab();
      table("projects").set(textKeys()[0], "");
      expect(await t.persistence.readQuarantinedFile(list(t)[0])).toBeUndefined();
    });

    it("stays when the project opens again, and doesn't stop the load", async () => {
      (await library("p2")).kill();
      const good = table("projects").get("p1")!;
      cut();
      (await browser.openTab()).kill();
      const [badText] = textKeys();
      table("projects").set(badText, "{");
      table("projects").set("p1", good);
      const r = await browser.reload();
      expect(ids(r)).toContain("p1");
      expect(list(r)).toHaveLength(1);
      expect(table("projects").get(badText)).toBe("{");
    });
  });

  describe("a listed project with no record", () => {
    /** The database goes while Estoria is open, and typing goes on. */
    async function cleared(rename: boolean) {
      const a = await library();
      a.baseline.setLastSynced("drive", "p1", "h", "b");
      browser.db.data.clear();
      a.drop(true);
      a.type("c1", "Typed after.");
      if (rename) a.state().setProjectTitle("Renamed after");
      expect(await a.save()).toBe(false);
      a.close();
      const b = await browser.openTab();
      return b;
    }

    it("offers the crash pad's text, and Remove then takes it", async () => {
      const a = await library();
      a.type("c1", "Typed after.");
      a.close();
      browser.storage.removeItem("estoria:map-pad:v1");
      lose();
      for (const [k] of proseOf("p1")) table("manuscripts").delete(k);
      const t = await browser.reload();
      expect(list(t)).toMatchObject([{ id: "p1", reason: "missing" }]);
      expect(list(t)[0].key).not.toBeNull();
      expect(await kept(t)).toContain("Typed after.");
      await t.persistence.discardQuarantined(list(t)[0]);
      t.kill();
      const r = await browser.reload();
      expect(list(r)).toEqual([]);
      expect(browser.storage.getItem("estoria:prose-pad:v1")).toBeNull();
    });

    it("offers both when what is stored is not what the pad was written over", async () => {
      const a = await library();
      a.type("c1", "Typed after.");
      a.close();
      browser.storage.removeItem("estoria:map-pad:v1");
      lose();
      table("manuscripts").set(proseOf("p1")[0][0], "Saved by another tab.");
      const t = await browser.reload();
      expect(await kept(t)).toContain("Typed after.");
      expect(await kept(t)).toContain("Saved by another tab.");
    });

    it("opens from a whole map in the pad, saves it, and makes Sync ask", async () => {
      const t = await cleared(true);
      expect(t.persistence.getLoadState().kind).toBe("ready");
      expect(p1(t)!.projectTitle).toBe("Renamed after");
      expect(t.prose("c1", p1(t))).toBe("Typed after.");
      expect(copies(t)).toEqual([]);
      expect(list(t).map((q) => q.id)).not.toContain("p1");
      expect(t.baseline.getLastSynced("drive", "p1")).toBeNull();
      expect(await t.save()).toBe(true);
      t.kill();
      const r = await browser.reload();
      expect(r.prose("c1", p1(r))).toBe("Typed after.");
      expect(copies(r)).toEqual([]);
    });

    it("finds what turned up after it was listed with nothing", async () => {
      const a = await library();
      lose();
      for (const [k] of proseOf("p1")) table("manuscripts").delete(k);
      const t = await browser.openTab();
      const q = list(t)[0];
      expect(q.key).toBeNull();
      expect(await t.persistence.readQuarantinedFile(q)).toBeUndefined();
      a.type("c1", "Still typing in A.");
      a.close();
      expect(await t.persistence.readQuarantinedFile(q)).toContain("Still typing in A.");
    });
  });

  it("deleting a project never deletes a damaged record that could not be copied", async () => {
    (await library("p2")).kill();
    cut();
    const record = table("projects").get("p1");
    browser.db.failWrites = true;
    const t = await browser.openTab();
    browser.db.failWrites = false;
    t.state().openDoc(backup());
    expect(await t.save()).toBe(false);
    t.state().deleteProject("p1");
    await t.save();
    expect(table("projects").get("p1")).toBe(record);
    expect(proseOf("p1").map(([, v]) => v).sort()).toEqual(["p1 one.", "p1 two."]);
    expect(shellNow().projectIds).toContain("p1");
  });
});
