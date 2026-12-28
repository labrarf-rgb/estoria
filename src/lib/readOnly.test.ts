import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryDoc } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import type { SyncFolder } from "@/lib/syncFolder";
import type { DriveLink } from "@/lib/driveFolder";
import { DriveOfflineError } from "@/lib/driveErrors";
import { FakeDrive } from "@/test/fakeDrive";
import { memoryStorage } from "@/test/memoryDir";

/**
 * Read only (docs/SPECS.md, "Read only"): a viewer window picks up what the
 * file holds and can never write to it, nor edit the project.
 */

let active: SyncFolder | null = null;
/** The folder's permission: "ask" = a background call sees nothing until a user-gesture call is made. */
let access: "ask" | "denied" | "granted" = "granted";

vi.mock("@/lib/syncFolder", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/syncFolder")>();
  return { ...real, getSyncFolder: vi.fn(async (o?: { requestPermission?: boolean }) => {
      if (access === "granted") return active;
      if (access === "ask" && o?.requestPermission) {
        access = "granted";
        return active;
      }
      return null;
    }), forgetSyncFolder: vi.fn(async () => {}) };
});

const { DriveFolder } = await import("@/lib/driveFolder");
const { createDrive } = await import("@/lib/drive");
const { checkRemoteChanged, fingerprint, pushCanonicalIfSafe, resolveConflict, restoreFromFile, syncProject, writeSavedCopyFile } =
  await import("@/lib/sync");
const { writeRotatingBackup } = await import("@/lib/backup");
const { isReadOnly, ReadOnlyError, resetReadOnlyForTests, setReadOnly } = await import("@/lib/readOnly");
const { enterReadOnly, leaveReadOnly, leaveReadOnlyOffline, refreshReadOnly } = await import("@/lib/readOnlyMode");
const { useStore } = await import("@/store/useStore");
const { getLastSynced, setLastSynced } = await import("@/lib/syncBaseline");
const { noteViewed } = await import("@/lib/sync");
const { pullOnly } = await import("@/lib/sync");

let fake: FakeDrive;
let folderId: string;
let links: Map<string, DriveLink>;
let drive: InstanceType<typeof DriveFolder>;

const LIVE = "my-story.estoria.json";

function makeDoc(): StoryDoc {
  return normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: [{ id: "c1", title: "Arrival", scenes: ["She lands."] }],
  });
}
const retitle = (doc: StoryDoc, title: string): StoryDoc => ({
  ...doc,
  chapters: doc.chapters.map((c) => ({ ...c, title })),
});

const WRITE = /^(create|createFolder|update|rename|trash)/;
const writes = (from = 0) => fake.calls.slice(from).filter((c) => WRITE.test(c));

/** The real store, as the footer wires it. */
const port = {
  getDoc: () => useStore.getState().doc,
  applyRemote: (d: StoryDoc) => useStore.getState().applyRemoteDoc(d),
};

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  resetReadOnlyForTests();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 11, 9, 0, 0));
  fake = new FakeDrive();
  folderId = fake.folder();
  links = new Map();
  drive = new DriveFolder(
    fake.api(),
    folderId,
    { get: (id) => links.get(id) ?? null, set: (id, l) => (l ? links.set(id, l) : links.delete(id)) },
    () => false
  );
  active = drive;
  access = "granted";
  useStore.setState({ doc: makeDoc() });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const tick = () => vi.setSystemTime(Date.now() + 1000);

/** A linked project, Drive and this browser agreeing (set up in normal mode). */
async function connected() {
  const doc = makeDoc();
  const id = await drive.createLive(doc.id, LIVE, JSON.stringify(doc));
  expect((await syncProject(doc)).kind).toBe("in-sync");
  return id;
}

describe("the switch", () => {
  it("is remembered in this browser only, never in the project", async () => {
    const before = await fingerprint(useStore.getState().doc);
    setReadOnly(true);
    expect(localStorage.getItem("estoria:readOnly")).toBe("1");
    expect(await fingerprint(useStore.getState().doc)).toBe(before);
    expect(JSON.stringify(useStore.getState().doc)).not.toMatch(/readOnly/i);
    setReadOnly(false);
    expect(localStorage.getItem("estoria:readOnly")).toBeNull();
  });
});

describe("zero Drive writes while read only", () => {
  it("load, focus, Refresh with the file equal, Refresh with the file ahead, and an edit", async () => {
    const id = await connected();
    setReadOnly(true);
    const from = fake.calls.length;

    // load: the notify-only check, and the mirror a load/save would run
    expect(await checkRemoteChanged(makeDoc())).toBe(false);
    expect(await pushCanonicalIfSafe(retitle(makeDoc(), "Local edit"))).toBe("unavailable");
    // focus and the 5 minute check
    expect(await refreshReadOnly(port)).toEqual({ kind: "up-to-date" });
    // Refresh, file equal
    expect(await refreshReadOnly(port, { prompt: true, strict: true })).toEqual({ kind: "up-to-date" });
    // an attempted edit
    useStore.getState().addChapter();
    useStore.getState().setManuscript("c1", "typed");
    // Refresh, file ahead
    fake.writeExternally(id, JSON.stringify(retitle(makeDoc(), "From the other window")));
    tick();
    expect(await refreshReadOnly(port, { prompt: true, strict: true })).toEqual({ kind: "pulled" });
    expect(await refreshReadOnly(port)).toEqual({ kind: "up-to-date" });

    expect(writes(from)).toEqual([]);
  });

  it("the Sync, conflict, restore, backup and saved-copy paths all refuse", async () => {
    await connected();
    setReadOnly(true);
    const from = fake.calls.length;
    await expect(syncProject(makeDoc())).rejects.toThrow(ReadOnlyError);
    await expect(resolveConflict(makeDoc(), retitle(makeDoc(), "x"), "mine")).rejects.toThrow(ReadOnlyError);
    await expect(restoreFromFile(makeDoc(), "my-story-backup-x.estoria.json")).rejects.toThrow(ReadOnlyError);
    await expect(writeRotatingBackup(drive, makeDoc())).rejects.toThrow(ReadOnlyError);
    await expect(drive.createLive("p2", "other.estoria.json", "{}")).rejects.toThrow(ReadOnlyError);
    await expect(drive.write("a.estoria.json", "{}")).rejects.toThrow(ReadOnlyError);
    await expect(drive.remove("a.estoria.json")).rejects.toThrow(ReadOnlyError);
    await expect(drive.writeLive("p1", "renamed.estoria.json", "{}")).rejects.toThrow(ReadOnlyError);
    expect(await writeSavedCopyFile({ ...makeDoc(), savedCopy: { reason: "series", fromId: "p1", savedAt: 1 } as never })).toBeNull();
    expect(writes(from)).toEqual([]);
  });

  it("the Drive client sends nothing but reads", async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ id: "f1", name: "x" }), { status: 200 }));
    const api = createDrive({
      fetch: fetchSpy as never,
      getToken: async () => "t",
      invalidateToken: () => {},
      sleep: async () => {},
    });
    setReadOnly(true);
    await expect(api.update("f1", "x")).rejects.toThrow(ReadOnlyError);
    await expect(api.create("p", "n", "x")).rejects.toThrow(ReadOnlyError);
    await expect(api.rename("f1", "n")).rejects.toThrow(ReadOnlyError);
    await expect(api.trash("f1")).rejects.toThrow(ReadOnlyError);
    await expect(api.createFolder("n")).rejects.toThrow(ReadOnlyError);
    expect(fetchSpy).not.toHaveBeenCalled();
    await api.get("f1");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    setReadOnly(false);
    await api.trash("f1");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe("the edit guard", () => {
  it("drops edits to the project, lets view-only state through", () => {
    setReadOnly(true);
    const doc = useStore.getState().doc;
    useStore.getState().addChapter();
    useStore.getState().setManuscript("c1", "typed");
    useStore.getState().setProjectTitle("Renamed");
    useStore.getState().replaceDoc(retitle(doc, "Elsewhere"));
    expect(useStore.getState().doc).toBe(doc);
    const unit = useStore.getState().countUnit;
    useStore.getState().toggleCountUnit();
    expect(useStore.getState().countUnit).not.toBe(unit);
    setReadOnly(false);
    useStore.getState().setProjectTitle("Renamed");
    expect(useStore.getState().doc.projectTitle).toBe("Renamed");
  });

  it("applying a pulled copy gets through the guard, and keeps the open chapter", () => {
    setReadOnly(true);
    useStore.setState({ openCh: "c1", view: "timeline" });
    useStore.getState().applyRemoteDoc(retitle(makeDoc(), "From the other window"));
    expect(useStore.getState().doc.chapters[0].title).toBe("From the other window");
    expect(useStore.getState().openCh).toBe("c1");
    expect(useStore.getState().view).toBe("timeline");
    // and the guard is shut again right after
    useStore.getState().setProjectTitle("Nope");
    expect(useStore.getState().doc.projectTitle).toBe("My Story");
  });
});

describe("Refresh", () => {
  it("with the file ahead updates the document despite the edit guard, then stays quiet", async () => {
    const id = await connected();
    setReadOnly(true);
    const theirs = retitle(makeDoc(), "From the other window");
    tick();
    fake.writeExternally(id, JSON.stringify(theirs));
    expect(await refreshReadOnly(port, { prompt: true, strict: true })).toEqual({ kind: "pulled" });
    expect(await fingerprint(useStore.getState().doc)).toBe(await fingerprint(theirs));
    // a second look at the same file applies nothing
    const applied = useStore.getState().doc;
    expect(await refreshReadOnly(port)).toEqual({ kind: "up-to-date" });
    expect(useStore.getState().doc).toBe(applied);
  });

  it("a window holding unsaved edits is never refreshed over them (load, focus or Refresh)", async () => {
    // e.g. the flag was already on when this tab loaded, so nothing was flushed
    const id = await connected();
    const fileText = fake.files.get(id)!.content;
    const mine = retitle(makeDoc(), "Unsaved local edit");
    useStore.setState({ doc: mine });
    setReadOnly(true);
    const from = fake.calls.length;
    for (const opts of [{}, { prompt: true, strict: true }]) {
      const res = await refreshReadOnly(port, opts);
      expect(res).toMatchObject({ kind: "blocked", reason: "diverged" });
    }
    expect(useStore.getState().doc).toBe(mine);
    expect(fake.files.get(id)!.content).toBe(fileText);
    expect(writes(from)).toEqual([]);
    // even when the file is ahead too
    tick();
    fake.writeExternally(id, JSON.stringify(retitle(makeDoc(), "Newer in the file")));
    expect((await pullOnly(mine, { strict: true })).kind).toBe("diverged");
    expect(useStore.getState().doc).toBe(mine);
  });

  it("turning off with unsaved edits keeps them and says so", async () => {
    await connected();
    const mine = retitle(makeDoc(), "Unsaved local edit");
    useStore.setState({ doc: mine });
    setReadOnly(true);
    const res = await leaveReadOnly(port);
    expect(res.ok).toBe(true);
    expect((res as { note?: string }).note).toMatch(/unsaved/);
    expect(isReadOnly()).toBe(false);
    expect(useStore.getState().doc).toBe(mine);
  });

  it("an unlinked project is explained, never linked or created", async () => {
    setReadOnly(true);
    const res = await refreshReadOnly(port, { prompt: true, strict: true });
    expect(res.kind).toBe("blocked");
    expect(writes()).toEqual([]);
  });

  it("does nothing in normal mode: auto-pull never runs there", async () => {
    const id = await connected();
    fake.writeExternally(id, JSON.stringify(retitle(makeDoc(), "From the other window")));
    const from = fake.calls.length;
    const doc = useStore.getState().doc;
    expect(await refreshReadOnly(port, { prompt: true, strict: true })).toEqual({ kind: "up-to-date" });
    expect(useStore.getState().doc).toBe(doc);
    expect(fake.calls.slice(from)).toEqual([]);
  });
});

describe("turning Read only on", () => {
  it("with nothing unsaved just switches", async () => {
    await connected();
    const from = fake.calls.length;
    expect(await enterReadOnly(port)).toEqual({ ok: true });
    expect(isReadOnly()).toBe(true);
    expect(writes(from)).toEqual([]);
  });

  it("flushes an unsynced edit first, so nothing is lost", async () => {
    const id = await connected();
    tick();
    useStore.setState({ doc: retitle(makeDoc(), "Edited here") });
    expect(await enterReadOnly(port)).toEqual({ ok: true });
    expect(isReadOnly()).toBe(true);
    expect(JSON.parse(fake.files.get(id)!.content).chapters[0].title).toBe("Edited here");
    // and the next Refresh finds the file equal to this window: nothing is lost
    expect(await refreshReadOnly(port, { prompt: true, strict: true })).toEqual({ kind: "up-to-date" });
    expect(useStore.getState().doc.chapters[0].title).toBe("Edited here");
  });

  it("refuses when the file moved too, and discards nothing", async () => {
    const id = await connected();
    tick();
    fake.writeExternally(id, JSON.stringify(retitle(makeDoc(), "From the phone")));
    const mine = retitle(makeDoc(), "Edited here");
    useStore.setState({ doc: mine });
    const res = await enterReadOnly(port);
    expect(res.ok).toBe(false);
    expect(isReadOnly()).toBe(false);
    expect(useStore.getState().doc).toBe(mine);
    expect(JSON.parse(fake.files.get(id)!.content).chapters[0].title).toBe("From the phone");
  });

  it("refuses when the file can't be reached (offline)", async () => {
    await connected();
    tick();
    useStore.setState({ doc: retitle(makeDoc(), "Edited here") });
    fake.beforeGet = () => {
      throw new DriveOfflineError();
    };
    const res = await enterReadOnly(port);
    expect(res.ok).toBe(false);
    expect(isReadOnly()).toBe(false);
    expect(useStore.getState().doc.chapters[0].title).toBe("Edited here");
  });

  it("refuses when an edit lands while the flush runs", async () => {
    await connected();
    tick();
    useStore.setState({ doc: retitle(makeDoc(), "Edited here") });
    fake.beforeGet = () => {
      useStore.setState({ doc: retitle(makeDoc(), "Typed during the flush") });
    };
    const res = await enterReadOnly(port);
    expect(res.ok).toBe(false);
    expect(isReadOnly()).toBe(false);
  });
});

describe("turning Read only off", () => {
  it("catches up with the file first, then edits work again", async () => {
    const id = await connected();
    expect(await enterReadOnly(port)).toEqual({ ok: true });
    tick();
    fake.writeExternally(id, JSON.stringify(retitle(makeDoc(), "From the other window")));
    const from = fake.calls.length;
    expect(await leaveReadOnly(port)).toEqual({ ok: true });
    expect(isReadOnly()).toBe(false);
    expect(useStore.getState().doc.chapters[0].title).toBe("From the other window");
    expect(writes(from)).toEqual([]);
    expect(getLastSynced("drive", "p1")).toBe(await fingerprint(useStore.getState().doc));
    useStore.getState().setProjectTitle("Mine again");
    expect(useStore.getState().doc.projectTitle).toBe("Mine again");
  });

  it("stays on when the file can't be read, rather than editing a stale copy", async () => {
    await connected();
    await enterReadOnly(port);
    fake.beforeGet = () => {
      throw new DriveOfflineError();
    };
    const res = await leaveReadOnly(port);
    expect(res.ok).toBe(false);
    expect(isReadOnly()).toBe(true);
  });
});

describe("turning on when the folder needs a permission prompt", () => {
  it("asks for access (the switch is a click) and flushes the unsaved edit before switching", async () => {
    const id = await connected();
    tick();
    useStore.setState({ doc: retitle(makeDoc(), "Edited here") });
    access = "ask";
    expect(await enterReadOnly(port)).toEqual({ ok: true });
    expect(JSON.parse(fake.files.get(id)!.content).chapters[0].title).toBe("Edited here");
  });

  it("refuses when access is refused, and keeps the edit", async () => {
    const id = await connected();
    const fileText = fake.files.get(id)!.content;
    tick();
    const mine = retitle(makeDoc(), "Edited here");
    useStore.setState({ doc: mine });
    access = "denied";
    const res = await enterReadOnly(port);
    expect(res.ok).toBe(false);
    expect(isReadOnly()).toBe(false);
    expect(useStore.getState().doc).toBe(mine);
    expect(fake.files.get(id)!.content).toBe(fileText);
    // so a Refresh can never be what discards it
    expect(await refreshReadOnly(port, { strict: true })).toEqual({ kind: "up-to-date" });
    expect(useStore.getState().doc).toBe(mine);
  });

  it("refuses unsaved edits when no folder is set up at all", async () => {
    active = null;
    const mine = retitle(makeDoc(), "Edited here");
    useStore.setState({ doc: mine });
    const res = await enterReadOnly(port);
    expect(res.ok).toBe(false);
    expect(isReadOnly()).toBe(false);
  });
});

describe("opening and closing in Read only (view state only)", () => {
  it("opens a chapter that has no stored scene layout, closes it, and opens and closes a panel", () => {
    const doc = useStore.getState().doc;
    expect(doc.chapters[0].scenePos).toBeUndefined();
    setReadOnly(true);
    useStore.getState().openChapter("c1");
    expect(useStore.getState().openCh).toBe("c1");
    expect(useStore.getState().doc).toBe(doc);
    useStore.getState().closeChapter();
    expect(useStore.getState().openCh).toBeNull();
    useStore.getState().setPanel("showWorld", true);
    expect(useStore.getState().showWorld).toBe(true);
    useStore.getState().setPanel("showWorld", false);
    expect(useStore.getState().showWorld).toBe(false);
    expect(useStore.getState().doc).toBe(doc);
  });

  it("opening a chapter still seeds its scene layout in normal mode", () => {
    useStore.getState().openChapter("c1");
    expect(useStore.getState().doc.chapters[0].scenePos).toBeDefined();
  });
});

describe("two tabs of one browser", () => {
  it("a pull is recorded only once it has been applied", async () => {
    const id = await connected();
    setReadOnly(true);
    const theirs = retitle(makeDoc(), "From the other window");
    tick();
    fake.writeExternally(id, JSON.stringify(theirs));
    const before = getLastSynced("drive", "p1");
    const res = await pullOnly(makeDoc(), { strict: true });
    expect(res.kind).toBe("pulled");
    expect(getLastSynced("drive", "p1")).toBe(before);
    if (res.kind === "pulled") await res.commit(theirs);
    expect(getLastSynced("drive", "p1")).toBe(await fingerprint(theirs));
  });

  it("this tab still catches up when another tab already recorded the new version", async () => {
    const id = await connected();
    setReadOnly(true);
    noteViewed("p1", await fingerprint(makeDoc())); // this tab's copy was viewed when it entered
    const theirs = retitle(makeDoc(), "Seen by the other tab first");
    tick();
    fake.writeExternally(id, JSON.stringify(theirs));
    // the other tab took it and wrote the shared note
    setLastSynced("drive", "p1", await fingerprint(theirs), await fingerprint(theirs));
    expect(await refreshReadOnly(port)).toEqual({ kind: "pulled" });
    expect(useStore.getState().doc.chapters[0].title).toBe("Seen by the other tab first");
  });
});

describe("leaving Read only while offline", () => {
  it("is offered, after a confirm, when nothing here differs from the last saved version", async () => {
    await connected();
    expect(await enterReadOnly(port)).toEqual({ ok: true });
    fake.beforeGet = () => {
      throw new DriveOfflineError();
    };
    const res = await leaveReadOnly(port);
    expect(res).toMatchObject({ ok: false, canLeaveOffline: true });
    expect(isReadOnly()).toBe(true);
    expect(await leaveReadOnlyOffline(port)).toEqual({ ok: true });
    expect(isReadOnly()).toBe(false);
  });

  it("is refused when this copy differs from the last saved version", async () => {
    await connected();
    expect(await enterReadOnly(port)).toEqual({ ok: true });
    useStore.setState({ doc: retitle(makeDoc(), "Stray local edit") });
    fake.beforeGet = () => {
      throw new DriveOfflineError();
    };
    const res = await leaveReadOnly(port);
    expect(res.ok).toBe(false);
    expect((res as { canLeaveOffline?: boolean }).canLeaveOffline).toBeUndefined();
    expect((await leaveReadOnlyOffline(port)).ok).toBe(false);
    expect(isReadOnly()).toBe(true);
  });
});
