import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryDoc } from "@/types";
import { Browser, closeAll, type Tab } from "@/test/browser";
import { FakeDrive } from "@/test/fakeDrive";

/**
 * Edits reach Drive whichever project is open and whatever got in the way
 * (review items 4 and 5): real tabs, real saving, an in-memory Drive.
 */

const shared = vi.hoisted(() => ({
  errors: null as unknown,
  folder: null as unknown as (links: unknown, make: unknown) => unknown,
  auth: { state: "connected" as string },
  account: undefined as string | undefined,
  listeners: new Set<(s: { state: string }) => void>(),
}));
// One set of error classes for the fake Drive and every tab.
vi.mock("@/lib/driveErrors", async (importOriginal) => (shared.errors ??= await importOriginal()) as object);
vi.mock("@/lib/driveAuth", () => ({
  consumeRedirectResult: () => null,
  driveAuth: {
    status: () => shared.auth,
    connectedEmail: () => undefined,
    onStatus: (fn: (s: { state: string }) => void) => (shared.listeners.add(fn), () => shared.listeners.delete(fn)),
  },
}));
vi.mock("@/lib/driveFolder", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/driveFolder")>();
  return { ...real, driveSyncFolder: () => shared.folder(real.localLinks, real.DriveFolder) };
});
vi.mock("@/lib/syncTarget", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/syncTarget")>();
  real._setDriveStatusForTests("on");
  return { ...real, activeTarget: () => "drive" };
});

let browser: Browser;
let fake: FakeDrive;
let folderId: string;
const files: Record<string, string> = {};
let apis: Map<unknown, unknown>;

const { setTimeout: realTimeout } = globalThis;
const breathe = (ms = 4) => new Promise((r) => realTimeout(r, ms));
/** Let time go by, with hashing (not a timer) given room to finish. */
async function pass(ms: number) {
  for (let left = ms; left > 0; left -= 500) {
    await vi.advanceTimersByTimeAsync(Math.min(left, 500));
    if (left % 5000 === 0) await breathe();
  }
  for (let i = 0; i < 40; i++) {
    await vi.advanceTimersByTimeAsync(1);
    await breathe(2);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 9, 0, 0) });
  browser = new Browser();
  fake = new FakeDrive();
  folderId = fake.folder();
  apis = new Map();
  shared.auth = { state: "connected" };
  shared.account = undefined;
  shared.listeners.clear();
  shared.folder = (links, Folder) => {
    if (!apis.has(Folder)) apis.set(Folder, fake.api());
    return new (Folder as new (...a: unknown[]) => unknown)(apis.get(Folder), folderId, links, () => false, shared.account);
  };
});
afterEach(async () => {
  stops.splice(0).forEach((s) => s());
  vi.useRealTimers();
  await closeAll();
  vi.unstubAllGlobals();
});

const stops: (() => void)[] = [];
type Open = Tab & {
  unsent: typeof import("@/lib/unsent");
  waiting: (id: string) => boolean;
  results: string[];
  box: { stop: () => void; kick: () => void };
};

async function tab(): Promise<Open> {
  const opening = browser.openTab();
  const t = await (async () => {
    let done = false;
    void opening.then(
      () => (done = true),
      () => (done = true)
    );
    while (!done) {
      await vi.advanceTimersByTimeAsync(50);
      await breathe(1);
    }
    return opening;
  })();
  const { startDriveOutbox, isWaiting } = await import("@/lib/driveOutbox");
  const unsent = await import("@/lib/unsent");
  const results: string[] = [];
  const box = startDriveOutbox({ onResult: (id, r) => results.push(`${id}:${r}`), fold: t.port.foldRecords });
  stops.push(box.stop);
  return { ...t, unsent, waiting: isWaiting, results, box };
}

const project = (id: string, title: string) =>
  ({ id, projectTitle: title, chapters: [{ id: `${id}-c1`, title: "One", manuscript: "Start." }] }) as unknown as StoryDoc;

/** Two projects, A open, both linked and on Drive. */
async function twoProjects(): Promise<Open> {
  const t = await tab();
  const { normalizeDoc } = t.persistence;
  const { localLinks } = await import("@/lib/driveFolder");
  for (const [id, title] of [["b", "Beta"], ["a", "Alpha"]]) {
    t.state().openDoc(normalizeDoc(project(id, title)));
    files[id] = fake.put(folderId, `${title.toLowerCase()}.estoria.json`, JSON.stringify(t.doc()));
    localLinks.set(id, { fileId: files[id] });
  }
  t.box.kick();
  await pass(40_000);
  expect([t.waiting("a"), t.waiting("b")]).toEqual([false, false]);
  fake.calls = [];
  t.results.length = 0;
  return t;
}
const onDrive = (id: string) =>
  (JSON.parse(fake.files.get(files[id])!.content) as StoryDoc).chapters[0].manuscript;
const uploads = () => fake.calls.filter((c) => c.startsWith("update:")).length;
const type = (t: Tab, id: string, text: string) => t.type(`${id}-c1`, text);

describe("switching projects", () => {
  it("pushes the project that was edited, not only the one open when the timer fires", async () => {
    const t = await twoProjects();
    type(t, "a", "Edited in A.");
    await pass(200);
    t.state().switchProject("b");
    await pass(35_000);
    expect(onDrive("a")).toBe("Edited in A.");
    expect(t.waiting("a")).toBe(false);
  });

  it("marks only what changed", async () => {
    const t = await twoProjects();
    const before = t.unsent.lastEdit("b");
    type(t, "a", "Edited in A.");
    t.state().switchProject("b");
    await pass(1000);
    expect(t.waiting("a")).toBe(true);
    expect(t.unsent.lastEdit("b")).toBe(before);
  });

  it("leaves a newer Drive file alone when the edited project isn't open", async () => {
    const t = await twoProjects();
    type(t, "a", "Edited in A.");
    await pass(200);
    t.state().switchProject("b");
    const phone = { ...JSON.parse(fake.files.get(files.a)!.content), projectTitle: "From the phone" };
    fake.writeExternally(files.a, JSON.stringify(phone));
    await pass(35_000);
    expect(fake.files.get(files.a)!.content).toBe(JSON.stringify(phone));
    expect(t.results).toContain("a:behind");
    expect(t.waiting("a")).toBe(true);
    // It waits for a person: no asking again until it is edited or opened.
    fake.calls = [];
    await pass(11 * 60_000);
    expect(fake.calls).toEqual([]);
    t.results.length = 0;
    t.state().switchProject("a");
    await pass(35_000);
    expect(t.results).toContain("a:behind");
  }, 20_000);
});

describe("Drive down, then back", () => {
  it("goes up on `online`, without another edit", async () => {
    const t = await twoProjects();
    fake.down = true;
    type(t, "a", "Written offline.");
    await pass(40_000);
    expect(t.waiting("a")).toBe(true);
    fake.down = false;
    t.fire("online");
    await pass(100);
    expect(onDrive("a")).toBe("Written offline.");
    expect(t.waiting("a")).toBe(false);
  });

  it("goes up on the 5-minute check with no event at all", async () => {
    const t = await twoProjects();
    fake.down = true;
    type(t, "a", "Written offline.");
    await pass(40_000);
    fake.down = false;
    await pass(5 * 60_000);
    expect(onDrive("a")).toBe("Written offline.");
  });

  it("is remembered by a reload, for a project that isn't the open one", async () => {
    const t = await twoProjects();
    fake.down = true;
    type(t, "a", "Written offline.");
    await pass(3000);
    t.state().switchProject("b");
    await pass(3000);
    t.box.stop();
    t.close();
    const again = await tab();
    expect(again.waiting("a")).toBe(true);
    fake.down = false;
    await pass(40_000);
    expect(onDrive("a")).toBe("Written offline.");
  });

  it("is remembered when the page closes before the save lands", async () => {
    const t = await twoProjects();
    type(t, "a", "Typed, then closed.");
    t.box.stop();
    t.close();
    const again = await tab();
    expect(again.waiting("a")).toBe(true);
    await pass(40_000);
    expect(onDrive("a")).toBe("Typed, then closed.");
  });

  it("isn't hammered: typing and focus wait out a failure", async () => {
    const t = await twoProjects();
    fake.down = true;
    for (let i = 0; i < 20; i++) {
      type(t, "a", `Line ${i}.`);
      t.fire("focus");
      await pass(15_000);
    }
    // Five minutes of it: rounds at about 0, 1 and 3 minutes, and the 5-minute check.
    expect(fake.calls.length).toBeLessThanOrEqual(5);
    expect(fake.calls.length).toBeGreaterThan(1);
  }, 20_000);

  it("one project that keeps failing doesn't hold up another", async () => {
    const t = await twoProjects();
    type(t, "a", "Edited A.");
    await pass(100);
    t.state().switchProject("b");
    type(t, "b", "Edited B.");
    fake.beforeGet = (id) => {
      if (id === files.b) throw new Error("a fault with this one file");
    };
    await pass(35_000);
    t.fire("online");
    await pass(1000);
    expect(onDrive("a")).toBe("Edited A.");
    expect(t.waiting("b")).toBe(true);
  });
});

it("an edit made during a push stays waiting, and goes up next", async () => {
  const t = await twoProjects();
  type(t, "a", "First.");
  fake.beforeLanding = () => {
    fake.beforeLanding = null;
    type(t, "a", "Second.");
  };
  t.box.kick();
  await pass(3000);
  expect(onDrive("a")).toBe("First.");
  expect(t.waiting("a")).toBe(true);
  await pass(35_000);
  expect(onDrive("a")).toBe("Second.");
  expect(t.waiting("a")).toBe(false);
});

it("text typed during an upload longer than 30 seconds goes up soon after it", async () => {
  const t = await twoProjects();
  let release = () => {};
  const api = apis.values().next().value as ReturnType<FakeDrive["api"]>;
  const update = api.update;
  api.update = async (...a) => {
    api.update = update;
    await new Promise<void>((r) => (release = r));
    return update(...a);
  };
  type(t, "a", "First.");
  await pass(35_000);
  type(t, "a", "Typed during a slow upload.");
  await pass(45_000);
  expect(uploads()).toBe(0);
  release();
  await pass(10_000);
  expect(onDrive("a")).toBe("Typed during a slow upload.");
});

it("expired sign-in: nothing is asked of Drive, and it goes up on reconnecting", async () => {
  const t = await twoProjects();
  shared.auth = { state: "reconnect" };
  shared.listeners.forEach((l) => l(shared.auth));
  type(t, "a", "Signed out.");
  t.fire("online");
  await pass(6 * 60_000);
  expect(fake.calls).toEqual([]);
  expect(t.waiting("a")).toBe(true);
  shared.auth = { state: "connected" };
  shared.listeners.forEach((l) => l(shared.auth));
  await pass(200);
  expect(onDrive("a")).toBe("Signed out.");
}, 20_000);

it("an upload still being checked is looked at again without another edit", async () => {
  const t = await twoProjects();
  type(t, "a", "On the web.");
  fake.afterLanding = () => (fake.failRevisions = "offline");
  await pass(35_000);
  expect(onDrive("a")).toBe("On the web.");
  expect(t.waiting("a")).toBe(true);
  fake.failRevisions = null;
  fake.afterLanding = null;
  await pass(5 * 60_000);
  expect(t.waiting("a")).toBe(false);
}, 20_000);

describe("two tabs", () => {
  it("push one edit once between them", async () => {
    const a = await twoProjects();
    const b = await tab();
    await pass(1000);
    type(a, "a", "Typed in one tab.");
    const saved = a.save();
    await pass(100);
    await saved;
    expect(uploads()).toBe(0);
    a.box.kick();
    b.box.kick();
    await pass(3000);
    expect(onDrive("a")).toBe("Typed in one tab.");
    expect(uploads()).toBe(1);
    expect([a.waiting("a"), b.waiting("a")]).toEqual([false, false]);
  });

  it("a tab holding older text neither pushes it nor clears the mark", async () => {
    const a = await twoProjects();
    const b = await tab();
    await pass(1000);
    b.box.stop();
    type(b, "a", "Newer, from the other tab.");
    const saving = b.save();
    a.box.kick();
    await pass(3000);
    await saving;
    await pass(35_000);
    expect(onDrive("a")).toBe("Newer, from the other tab.");
    expect(a.waiting("a")).toBe(false);
  });
});

const titled = (title: string) => fake.named(folderId, `${title}.estoria.json`);

describe("a new project's file, with two tabs open and a slow Drive", () => {
  const slow = () => (fake.delay = (call) => (call === "create" ? 3000 : 300));
  async function newProject(t: Open, title: string) {
    t.state().openDoc(t.persistence.normalizeDoc(project("n", title)));
    (await import("@/lib/driveProjects")).wantDriveBackup("n");
  }
  async function oneFile(...tabs: Open[]) {
    expect(titled("novella")).toHaveLength(1);
    expect(fake.calls.filter((c) => c.startsWith("create:"))).toHaveLength(1);
    const { localLinks } = await import("@/lib/driveFolder");
    expect(localLinks.get("n")?.fileId).toBe(titled("novella")[0].id);
    expect(tabs.map((t) => t.waiting("n"))).toEqual(tabs.map(() => false));
  }

  it("is made once when both come back online", async () => {
    const a = await twoProjects();
    const b = await tab();
    await pass(35_000);
    slow();
    fake.down = true;
    await newProject(a, "Novella");
    await pass(8000);
    await b.hear();
    fake.down = false;
    fake.calls = [];
    a.fire("online");
    b.fire("online");
    await pass(60_000);
    await oneFile(a, b);
  }, 30_000);

  it("is made once when the project gets its title with both visible", async () => {
    const a = await twoProjects();
    const b = await tab();
    await pass(35_000);
    slow();
    await newProject(a, "Untitled Story");
    await pass(1000);
    b.persistence.otherTabSaved();
    await pass(45_000);
    fake.calls = [];
    a.useStore.setState((s) => ({ doc: { ...s.doc, projectTitle: "Novella" } }));
    for (let i = 0; i < 20; i++) {
      await pass(100);
      b.persistence.otherTabSaved();
    }
    await pass(60_000);
    await oneFile(a, b);
  }, 30_000);
});

describe("the 30 second limit", () => {
  it("isn't started by a round with nothing to send", async () => {
    const t = await twoProjects();
    await pass(60_000);
    t.fire("focus");
    await pass(1000);
    type(t, "a", "Back at the desk.");
    await pass(6000);
    expect(onDrive("a")).toBe("Back at the desk.");
  });

  it("isn't started by comparing a project just opened", async () => {
    const t = await twoProjects();
    await pass(60_000);
    t.state().switchProject("b");
    await pass(4000);
    type(t, "b", "Straight into B.");
    await pass(6000);
    expect(onDrive("b")).toBe("Straight into B.");
  });

  it("isn't started at start-up by a closed project that has no file", async () => {
    const t = await twoProjects();
    (await import("@/lib/driveFolder")).localLinks.set("b", null);
    t.unsent.markEdited(["b"]);
    t.box.stop();
    t.close();
    const again = await tab();
    await pass(5000);
    expect(again.results).toContain("b:unlinked");
    type(again, "a", "Straight after a reload.");
    await pass(6000);
    expect(onDrive("a")).toBe("Straight after a reload.");
  });

  it("still spaces out uploads while typing", async () => {
    const t = await twoProjects();
    await pass(60_000);
    for (let i = 0; i < 20; i++) {
      type(t, "a", `Line ${i}.`);
      await pass(3000);
    }
    expect(uploads()).toBeLessThanOrEqual(3);
    expect(uploads()).toBeGreaterThan(1);
  });
});

describe("opening a project with nothing waiting compares it with Drive", () => {
  const opened = async (t: Open, id: string) => {
    t.results.length = 0;
    t.state().switchProject(id);
    await pass(35_000);
    return t.results.filter((r) => r.startsWith(id));
  };
  const links = async () => (await import("@/lib/driveFolder")).localLinks;

  it("in the trash", async () => {
    const t = await twoProjects();
    fake.files.get(files.b)!.trashed = true;
    expect(await opened(t, "b")).toEqual(["b:missing"]);
  });

  it("no longer linked", async () => {
    const t = await twoProjects();
    (await links()).set("b", null);
    expect(await opened(t, "b")).toEqual(["b:unlinked"]);
  });

  it("backed up under another account", async () => {
    const t = await twoProjects();
    (await links()).set("b", { fileId: files.b, account: "a@x" });
    shared.account = "b@x";
    expect(await opened(t, "b")).toEqual(["b:account-changed"]);
  });

  it("with an edit the version before recorded as backed up but never sent", async () => {
    const t = await twoProjects();
    fake.down = true;
    t.state().switchProject("b");
    type(t, "b", "Never sent.");
    await pass(3000);
    t.state().switchProject("a");
    await pass(3000);
    fake.down = false;
    localStorage.removeItem("estoria:drive:sent:b");
    localStorage.setItem("estoria:drive:backedUp:b", String(Date.now() + 1));
    expect(t.waiting("b")).toBe(false);
    await opened(t, "b");
    await pass(60_000);
    expect(onDrive("b")).toBe("Never sent.");
  });

  it("once, and again at start", async () => {
    const t = await twoProjects();
    expect(await opened(t, "b")).toEqual(["b:in-sync"]);
    fake.calls = [];
    t.fire("focus");
    await pass(6 * 60_000);
    expect(fake.calls).toEqual([]);
    fake.files.get(files.b)!.trashed = true;
    t.box.stop();
    t.close();
    const again = await tab();
    await pass(35_000);
    expect(again.results.filter((r) => r.startsWith("b:"))).toEqual(["b:missing"]);
  }, 20_000);

  it("later, if Drive couldn't be reached", async () => {
    const t = await twoProjects();
    fake.files.get(files.b)!.trashed = true;
    fake.down = true;
    expect(await opened(t, "b")).toEqual(["b:unavailable"]);
    fake.down = false;
    t.fire("online");
    await pass(1000);
    expect(t.results).toContain("b:missing");
  });
});

describe("a project whose chapter records are missing", () => {
  const chapters = (id: string) => (JSON.parse(fake.files.get(files[id])!.content) as StoryDoc).chapters.map((c) => c.manuscript);

  /** "m" with three chapters on Drive, closed with an unsent edit; then those chapters' records are lost. */
  async function damaged(lost: string[], edit: (t: Open) => void = (t) => t.type("m-c1", "Edited one.")) {
    const t = await twoProjects();
    const doc = project("m", "Multi");
    const more = ["c2", "c3"].map((c) => ({ id: `m-${c}`, title: c, manuscript: `Text of ${c}.` }));
    t.state().openDoc(t.persistence.normalizeDoc({ ...doc, chapters: [...doc.chapters, ...more] }));
    files.m = fake.put(folderId, "multi.estoria.json", JSON.stringify(t.doc()));
    (await import("@/lib/driveFolder")).localLinks.set("m", { fileId: files.m });
    t.box.kick();
    await pass(40_000);
    fake.down = true;
    edit(t);
    await pass(4000);
    t.state().switchProject("b");
    await pass(3000);
    t.box.stop();
    t.close();
    const records = browser.db.data.get("manuscripts")!;
    for (const k of [...records.keys()]) if (lost.some((c) => k.includes(c))) records.delete(k);
    fake.down = false;
    const again = await tab();
    return again;
  }
  const START = ["Start.", "Text of c2.", "Text of c3."];

  for (const lost of [["m-c2"], ["m-c1", "m-c2", "m-c3"]])
    it(`${lost.length} of 3 lost: held back and still marked, and the others go up`, async () => {
      const t = await damaged(lost);
      type(t, "b", "Edited B.");
      await pass(70_000);
      expect(chapters("m")).toEqual(START);
      expect(t.waiting("m")).toBe(true);
      expect(onDrive("b")).toBe("Edited B.");
      // Opening it to look doesn't send it either.
      t.state().switchProject("m");
      await pass(70_000);
      expect(chapters("m")).toEqual(START);
      expect(t.waiting("m")).toBe(true);
      expect(t.results.filter((r) => r.startsWith("m"))).toEqual([]);
    }, 30_000);

  it("Back up all leaves it for a look", async () => {
    await damaged(["m-c2"]);
    const { backUpAll } = await import("@/lib/driveProjects");
    const { driveSyncFolder } = await import("@/lib/driveFolder");
    const all = backUpAll(driveSyncFolder()!, () => {});
    await pass(5000);
    expect((await all).m).toBe("needs-review");
    expect(chapters("m")).toEqual(START);
  }, 30_000);

  it("a chapter the writer emptied still goes up", async () => {
    await damaged([], (t) => t.type("m-c2", ""));
    await pass(40_000);
    expect(chapters("m")).toEqual(["Start.", "", "Text of c3."]);
  }, 30_000);

  it("a planned chapter with a word count and no text still goes up", async () => {
    await damaged([], (t) =>
      t.useStore.setState((s) => ({
        doc: { ...s.doc, chapters: [...s.doc.chapters, { ...s.doc.chapters[0], id: "m-c4", manuscript: undefined, words: 900 }] },
      }))
    );
    await pass(40_000);
    expect(chapters("m")).toEqual([...START, undefined]);
  }, 30_000);
});

it("no room for the mark: still waiting, and it goes up", async () => {
  const t = await twoProjects();
  const set = localStorage.setItem.bind(localStorage);
  vi.spyOn(localStorage, "setItem").mockImplementation((k: string, v: string) => {
    if (k.startsWith("estoria:sync:lastEdit") || k.startsWith("estoria:drive:sent")) throw new Error("QuotaExceededError");
    set(k, v);
  });
  type(t, "a", "Typed with storage full.");
  await pass(1000);
  expect(t.waiting("a")).toBe(true);
  await pass(35_000);
  expect(onDrive("a")).toBe("Typed with storage full.");
  expect(t.waiting("a")).toBe(false);
});
