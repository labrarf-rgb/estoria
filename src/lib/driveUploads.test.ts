import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryDoc } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import type { SyncFolder } from "@/lib/syncFolder";
import { DriveRequestError } from "@/lib/driveErrors";
import { localLinks } from "@/lib/driveFolder";
import { FakeDrive } from "@/test/fakeDrive";
import { memoryStorage } from "@/test/memoryDir";

/**
 * Another device saving while an upload is on its way (review item 7). Drive
 * has no "write only if unchanged", so every one of these is decided by looking
 * again before a retry and at the version history afterwards.
 */

let active: SyncFolder | null = null;
vi.mock("@/lib/syncFolder", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/syncFolder")>();
  return { ...real, getSyncFolder: vi.fn(async () => active), forgetSyncFolder: vi.fn(async () => {}) };
});

const { DriveFolder } = await import("@/lib/driveFolder");
const { setReadOnly } = await import("@/lib/readOnly");
const { checkRemoteChanged, pullOnly, pushCanonicalIfSafe, resolveConflict, syncProject } = await import("@/lib/sync");

const base = normalizeDoc({
  id: "p1",
  projectTitle: "My Story",
  chapters: [{ id: "c1", title: "Arrival", manuscript: "One." }],
});
const saying = (text: string): StoryDoc => ({
  ...base,
  chapters: base.chapters.map((c) => ({ ...c, manuscript: text })),
});
const WEB = saying("Written on the web.");
const PHONE = saying("Written on the phone.");
const asFile = (d: StoryDoc) => JSON.stringify(d);

let fake: FakeDrive;
let folderId: string;
let file: string;
const live = () => fake.files.get(file)!.content;
const copies = () => fake.live(folderId).filter((f) => f.name.includes("-conflict-"));
const phoneSaves = (text = asFile(PHONE)) => fake.writeExternally(file, text);
/** A new page over the same browser storage: nothing remembered but what was stored. */
const reload = () => (active = new DriveFolder(fake.api(), folderId, localLinks, () => false));

beforeEach(async () => {
  vi.stubGlobal("localStorage", memoryStorage());
  fake = new FakeDrive();
  folderId = fake.folder();
  file = fake.put(folderId, "my-story.estoria.json", asFile(base));
  (reload() as InstanceType<typeof DriveFolder>).link("p1", file);
  expect(await pushCanonicalIfSafe(base)).toBe("in-sync");
  fake.calls = [];
});
afterEach(() => vi.unstubAllGlobals());

/** The phone's text is kept as a copy and offered; choosing it puts it back on top. */
async function expectOffered(doc = WEB) {
  expect(copies().some((c) => c.content.includes("Written on the phone."))).toBe(true);
  expect(await checkRemoteChanged(doc)).toBe(true);
  const res = await syncProject(doc);
  if (res.kind !== "conflict") throw new Error(res.kind);
  expect(res.remote.chapters[0].manuscript).toBe("Written on the phone.");
  return res;
}

const MOVED = "File changed on Drive. Both versions kept. Sync again.";
const HIDDEN = "Another device's save may be hidden. Check version history in Drive soon.";

describe("a phone save during a web upload", () => {
  it("before the upload: nothing is written", async () => {
    let gets = 0;
    fake.beforeGet = () => void (++gets === 2 && phoneSaves());
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    expect(live()).toBe(asFile(PHONE));
    expect(fake.calls).not.toContain(`update:${file}`);
  });

  it("between the check and the upload landing: copied out and offered", async () => {
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    expect(live()).toContain("Written on the web.");
    const res = await expectOffered();
    const receipt = await resolveConflict(WEB, res.remote, "theirs", res.rev);
    await receipt.commit();
    expect(live()).toContain("Written on the phone.");
    expect((await syncProject(receipt.applied!)).kind).toBe("in-sync");
  });

  it("the same, keeping the web's: settles, and the copy stays", async () => {
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    await expect(syncProject(WEB)).rejects.toThrow(MOVED);
    const res = await expectOffered();
    await (await resolveConflict(WEB, res.remote, "mine", res.rev)).commit();
    expect(live()).toContain("Written on the web.");
    expect(await checkRemoteChanged(WEB)).toBe(false);
    expect((await syncProject(WEB)).kind).toBe("in-sync");
    expect(copies().length).toBeGreaterThan(0);
  });

  it("whenever Sync says both versions are kept, they are", async () => {
    const both = () => {
      const everywhere = [live(), ...copies().map((c) => c.content)].join();
      expect(everywhere).toContain("Written on the phone.");
      return everywhere;
    };
    // Before the upload: the phone's is the file, and nothing was written.
    let gets = 0;
    fake.beforeGet = () => void (++gets === 2 && phoneSaves());
    await expect(syncProject(WEB)).rejects.toThrow(MOVED);
    both();
    expect(fake.calls).not.toContain(`update:${file}`);
    fake.beforeGet = null;
    // Under it, then on top of it: both texts are on Drive.
    for (const when of ["beforeLanding", "afterLanding"] as const) {
      fake.writeExternally(file, asFile(base));
      fake[when] = () => ((fake[when] = null), phoneSaves());
      await expect(syncProject(WEB)).rejects.toThrow(MOVED);
      both();
      if (when === "beforeLanding") expect(live()).toContain("Written on the web.");
      await syncProject(WEB).catch(() => {});
    }
  });

  it("two phone saves around a try whose reply was lost: the covered one is copied before Sync says so", async () => {
    fake.uploads = ["landed"];
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    fake.afterLanding = () => ((fake.afterLanding = null), phoneSaves(asFile(saying("The phone again."))));
    await expect(syncProject(WEB)).rejects.toThrow(MOVED);
    expect(live()).toContain("The phone again.");
    expect(copies().filter((c) => c.content.includes("Written on the phone."))).toHaveLength(1);
  });

  it("whatever order Drive lists versions in", async () => {
    fake.newestFirst = true;
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    await expectOffered();
  });

  it("after ours lands, before the reply: the phone's stays on top and is compared", async () => {
    fake.afterLanding = () => ((fake.afterLanding = null), phoneSaves());
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    expect(live()).toBe(asFile(PHONE));
    const res = await syncProject(WEB);
    expect(res.kind).toBe("conflict");
    expect(live()).toBe(asFile(PHONE));
  });

  it("while waiting to try again: the retry doesn't write over it", async () => {
    fake.uploads = ["lost"];
    let gets = 0;
    fake.beforeGet = () => void (++gets === 3 && phoneSaves());
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    expect(live()).toBe(asFile(PHONE));
    expect(copies()).toHaveLength(0);
  });

  it("over ours, when our reply was lost: the retry doesn't write over it", async () => {
    fake.uploads = ["landed"];
    fake.afterLanding = () => ((fake.afterLanding = null), phoneSaves());
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    expect(live()).toBe(asFile(PHONE));
  });

  it("under ours, with the reply lost and the page gone: found after a reload", async () => {
    fake.uploads = ["landed"];
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    fake.afterLanding = () => (fake.down = true);
    expect(await pushCanonicalIfSafe(WEB)).toBe("unavailable");
    expect(live()).toContain("Written on the web.");
    fake.down = false;
    fake.afterLanding = null;
    reload();
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    await expectOffered();
  });

  it("two phone saves: both are kept, the newer is offered", async () => {
    fake.beforeLanding = () => {
      fake.beforeLanding = null;
      phoneSaves(asFile(saying("An earlier phone save.")));
      phoneSaves();
    };
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    expect(copies()).toHaveLength(2);
    await expectOffered();
  });

  it("a phone save cut off half way: kept as a copy, and Sync still works", async () => {
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves('{"id":"p1","chap'));
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    expect(copies().map((c) => c.content)).toEqual(['{"id":"p1","chap']);
    expect((await syncProject(WEB)).kind).toBe("in-sync");
  });

  it("never loads the phone's copy without asking, even when this one reads as agreed", async () => {
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    expect((await syncProject(base)).kind).toBe("conflict");
  });
});

describe("a version found under ours", () => {
  /** Found and copied out; then a new page, with nothing in memory. */
  async function found() {
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    reload();
    fake.calls = [];
  }

  it("is read without writing to Drive, so a paused Drive stays untouched", async () => {
    await found();
    expect(await checkRemoteChanged(WEB)).toBe(true);
    expect(fake.calls.some((c) => c.startsWith("keep:"))).toBe(false);
  });

  it("isn't loaded by a read-only window, which shows the file", async () => {
    await found();
    setReadOnly(true);
    try {
      const res = await pullOnly(saying("Older."), { strict: true });
      if (res.kind === "pulled") expect(res.doc.chapters[0].manuscript).toBe("Written on the web.");
      expect(localLinks.get("p1")?.displaced).toBeDefined();
    } finally {
      setReadOnly(false);
    }
  });

  it("gone from Drive later: Sync carries on with the file, and the copy stays", async () => {
    await found();
    const f = fake.files.get(file)!;
    f.history = f.history.slice(-1);
    expect((await syncProject(WEB)).kind).toBe("in-sync");
    expect(copies()).toHaveLength(1);
  });

  it("isn't copied while Drive is paused, and is found once it is back", async () => {
    let paused = false;
    active = new DriveFolder(fake.api(), folderId, localLinks, () => paused);
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    fake.afterLanding = () => (paused = true);
    expect(await pushCanonicalIfSafe(WEB)).toBe("updated");
    expect(fake.calls.some((c) => c.startsWith("keep:"))).toBe(false);
    paused = false;
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    await expectOffered();
  });
});

it("a phone save during a conflict choice's own upload: every version is kept", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 28, 9, 0, 0) });
  try {
    phoneSaves(asFile(saying("The one not chosen.")));
    const res = await syncProject(WEB);
    if (res.kind !== "conflict") throw new Error(res.kind);
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    await expect(resolveConflict(WEB, res.remote, "mine", res.rev)).rejects.toThrow(MOVED);
    expect(copies()).toHaveLength(2);
    expect(copies().some((c) => c.content.includes("The one not chosen."))).toBe(true);
    expect(copies().some((c) => c.content.includes("Written on the phone."))).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it("Drive's reply already naming the phone's version: that version is read, not taken for ours", async () => {
  const api = fake.api();
  const update = api.update;
  api.update = async (...a) => {
    await update(...a);
    phoneSaves();
    return (await api.get(file))!;
  };
  active = new DriveFolder(api, folderId, localLinks, () => false);
  expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
  const res = await syncProject(WEB);
  if (res.kind !== "conflict") throw new Error(res.kind);
  expect(res.remote.chapters[0].manuscript).toBe("Written on the phone.");
});

describe("a clean upload", () => {
  it("costs one look at the versions before and one after, and leaves nothing behind", async () => {
    expect(await pushCanonicalIfSafe(WEB)).toBe("updated");
    expect(fake.calls.filter((c) => c.startsWith("revisions"))).toHaveLength(2);
    expect(fake.calls.some((c) => c.startsWith("version:") || c.startsWith("download:"))).toBe(false);
    expect(localLinks.get("p1")?.upload).toBeUndefined();
  });

  it("whose reply was lost is recognised, not sent twice or called someone else's", async () => {
    fake.uploads = ["landed"];
    expect(await pushCanonicalIfSafe(WEB)).toBe("updated");
    expect(fake.calls.filter((c) => c === `update:${file}`)).toHaveLength(1);
    expect(copies()).toHaveLength(0);
  });
});

describe("when Drive can't say", () => {
  it("offline after landing: stays to be checked, across a reload, then finds the save", async () => {
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    fake.afterLanding = () => (fake.failRevisions = "offline");
    expect(await pushCanonicalIfSafe(WEB)).toBe("updated");
    expect(localLinks.get("p1")?.upload).toBeDefined();
    fake.failRevisions = null;
    reload();
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    await expectOffered();
  });

  it("our own version never listed: waits a while, then Sync works again", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 28, 9, 0, 0) });
    try {
      const api = fake.api();
      const all = api.revisions;
      const ours = () => localLinks.get("p1")?.upload?.mine;
      api.revisions = async (id) => (await all(id)).filter((r) => r.id !== ours());
      active = new DriveFolder(api, folderId, localLinks, () => false);
      expect(await pushCanonicalIfSafe(WEB)).toBe("updated");
      await expect(syncProject(WEB)).rejects.toThrow("can't be reached");
      vi.setSystemTime(Date.now() + 61 * 60_000);
      expect((await syncProject(WEB)).kind).toBe("in-sync");
      expect(localLinks.get("p1")?.upload).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("the older version is refused: said on Sync, once, and never before the person sees it", async () => {
    fake.refuseVersions = true;
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    await pushCanonicalIfSafe(WEB);
    expect(await pushCanonicalIfSafe(WEB)).toBe("behind");
    await expect(syncProject(WEB)).rejects.toThrow(HIDDEN);
    expect((await syncProject(WEB)).kind).toBe("in-sync");
  });

  it("the version is marked but its download refused: the same", async () => {
    const api = fake.api();
    api.downloadRevision = () => Promise.reject(new DriveRequestError(403, "forbidden"));
    active = new DriveFolder(api, folderId, localLinks, () => false);
    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    await pushCanonicalIfSafe(WEB);
    await expect(syncProject(WEB)).rejects.toThrow(HIDDEN);
  });

  it("any other refusal keeps its own text: listing versions, or no room for the copy or the upload", async () => {
    const full = () => Promise.reject(new DriveRequestError(403, "storageQuotaExceeded"));
    const FULL = "Google Drive refused the request (403, storageQuotaExceeded).";
    const api = fake.api();
    const { create, update } = api;
    active = new DriveFolder(api, folderId, localLinks, () => false);

    api.update = full;
    await expect(syncProject(WEB)).rejects.toThrow(FULL);
    api.update = update;

    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    api.create = full;
    await pushCanonicalIfSafe(WEB);
    await expect(syncProject(WEB)).rejects.toThrow(FULL);
    api.create = create;

    fake.beforeLanding = () => ((fake.beforeLanding = null), phoneSaves());
    fake.afterLanding = () => (fake.failRevisions = "refused");
    await pushCanonicalIfSafe({ ...WEB, projectTitle: "Another edit" });
    await expect(syncProject({ ...WEB, projectTitle: "Another edit" })).rejects.toThrow("Google Drive refused the request (403, forbidden).");
  });

  it("versions can't be listed at all: backups still go up", async () => {
    fake.failRevisions = "refused";
    expect(await pushCanonicalIfSafe(WEB)).toBe("updated");
    expect(live()).toContain("Written on the web.");
  });
});
