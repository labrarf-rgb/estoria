import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryDoc } from "@/types";
import { normalizeDoc } from "@/store/persistence";
import type { SyncFolder } from "@/lib/syncFolder";
import type { DriveLink } from "@/lib/driveFolder";
import { FakeDrive } from "@/test/fakeDrive";
import { memoryStorage } from "@/test/memoryDir";

/**
 * Read only, window-only Auto-arrange (docs/SPECS.md, "Read only"): the layout
 * lives outside the project, is derived from the current project, and never
 * reaches the file.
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
const { syncProject } = await import("@/lib/sync");
const { resetReadOnlyForTests, setReadOnly } = await import("@/lib/readOnly");
const { useStore } = await import("@/store/useStore");
const { selectLayoutChapters, selectLayoutBooks, watchReadOnlyForTempLayout } = await import("@/store/useStore");
const { autoArrange, bookAutoArrange } = await import("@/lib/layout");
const { TEMP_ARRANGE_COPY, tempLayoutShown } = await import("@/lib/tempArrange");

let fake: FakeDrive;
let folderId: string;
let links: Map<string, DriveLink>;
let drive: InstanceType<typeof DriveFolder>;

const LIVE = "my-story.estoria.json";

function makeDoc(): StoryDoc {
  return normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: [
      { id: "c1", title: "Arrival", scenes: ["She lands."], x: 1, y: 2 },
      { id: "c2", title: "Storm", scenes: ["Rain."], x: 3, y: 4 },
    ],
  });
}

const WRITE = /^(create|createFolder|update|rename|trash)/;
const writes = (from = 0) => fake.calls.slice(from).filter((c) => WRITE.test(c));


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


const st = () => useStore.getState();
const pos = (cs: { id: string; x: number; y: number }[]) => cs.map((c) => [c.id, c.x, c.y]);

/** A linked project, Drive and this browser agreeing (set up in normal mode). */
async function connected() {
  const doc = makeDoc();
  await drive.createLive(doc.id, LIVE, JSON.stringify(doc));
  expect((await syncProject(doc)).kind).toBe("in-sync");
}

beforeEach(() => {
  watchReadOnlyForTempLayout(); // resetReadOnlyForTests (above) dropped the store's listener
  useStore.setState({ tempLayout: null, boardW: 1400, boardH: 800, view: "board" });
});

describe("window-only auto-arrange in Read only", () => {
  it("leaves the project untouched and writes nothing to Drive", async () => {
    await connected();
    setReadOnly(true);
    const doc = st().doc;
    const snapshot = JSON.stringify(doc);
    const from = fake.calls.length;
    st().tempArrangeBoard();
    st().tempArrangeBoard();
    expect(st().doc).toBe(doc);
    expect(JSON.stringify(st().doc)).toBe(snapshot);
    expect(st().arrangeN).toBe(0);
    expect(writes(from)).toEqual([]);
  });

  it("gives every chapter a temporary position, and repeat clicks cycle", () => {
    setReadOnly(true);
    st().tempArrangeBoard();
    const first = selectLayoutChapters(st());
    expect(first.map((c) => c.id)).toEqual(["c1", "c2"]);
    first.forEach((c) => expect(Number.isFinite(c.x + c.y)).toBe(true));
    expect(pos(first)).not.toEqual(pos(st().doc.chapters));
    const cols = st().tempLayout!.cols;
    expect(pos(first)).toEqual(pos(autoArrange(st().doc.chapters, 0, cols).chapters));
    st().tempArrangeBoard();
    expect(st().tempLayout!.n).toBe(2);
    expect(pos(selectLayoutChapters(st()))).not.toEqual(pos(first));
  });

  it("gives every book a temporary position on the series map", () => {
    st().addBook();
    st().addBook();
    setReadOnly(true);
    const doc = st().doc;
    st().tempArrangeSeries();
    expect(st().doc).toBe(doc);
    const books = selectLayoutBooks(st());
    expect(books).toHaveLength(doc.books.length);
    expect(pos(books)).toEqual(pos(bookAutoArrange(doc.books, st().tempLayout!.cols)));
  });

  it("re-derives when a pulled project brings a new chapter", () => {
    setReadOnly(true);
    st().tempArrangeBoard();
    const theirs = normalizeDoc({
      ...makeDoc(),
      chapters: [...makeDoc().chapters, { id: "c3", title: "New", scenes: ["x"], x: 9, y: 9 }],
    });
    st().applyRemoteDoc(theirs);
    const got = selectLayoutChapters(st());
    expect(got.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
    expect(pos(got)).toEqual(pos(autoArrange(st().doc.chapters, 0, st().tempLayout!.cols).chapters));
    expect(st().doc.chapters[2].x).toBe(9);
  });

  it("is cleared by Show saved layout", () => {
    setReadOnly(true);
    st().tempArrangeBoard();
    st().clearTempLayout();
    expect(st().tempLayout).toBeNull();
    expect(selectLayoutChapters(st())).toBe(st().doc.chapters);
  });

  it("is cleared on leaving Read only", () => {
    setReadOnly(true);
    st().tempArrangeBoard();
    setReadOnly(false);
    expect(st().tempLayout).toBeNull();
  });

  it("is cleared on a project switch and on a book switch", () => {
    setReadOnly(true);
    st().tempArrangeBoard();
    useStore.setState({ doc: { ...makeDoc(), id: "other" } });
    expect(st().tempLayout).toBeNull();
    st().tempArrangeBoard();
    useStore.setState({ doc: { ...st().doc, activeBookId: "book-x" } });
    expect(st().tempLayout).toBeNull();
  });

  it("shows the note only where the arrangement applies", () => {
    setReadOnly(true);
    st().tempArrangeSeries();
    const t = st().tempLayout;
    const d = st().doc;
    expect(tempLayoutShown(t, d.id, d.activeBookId, true, "board")).toBe(true);
    expect(tempLayoutShown(t, d.id, d.activeBookId, false, "board")).toBe(false);
    st().tempArrangeBoard();
    expect(tempLayoutShown(st().tempLayout, d.id, d.activeBookId, false, "board")).toBe(true);
    expect(tempLayoutShown(st().tempLayout, d.id, d.activeBookId, false, "timeline")).toBe(false);
    expect(tempLayoutShown(st().tempLayout, d.id, d.activeBookId, true, "board")).toBe(false);
  });

  it("dismissing the note keeps the layout; a new arrange shows it again", () => {
    setReadOnly(true);
    st().tempArrangeBoard();
    st().dismissTempNote();
    expect(st().tempNoteDismissed).toBe(true);
    expect(st().tempLayout).not.toBeNull();
    st().tempArrangeBoard();
    expect(st().tempNoteDismissed).toBe(false);
    st().dismissTempNote();
    st().clearTempLayout(); // what the More menu's "Show saved layout" calls
    expect(st().tempLayout).toBeNull();
    expect(st().tempNoteDismissed).toBe(false);
  });

  it("is never persisted", () => {
    setReadOnly(true);
    st().tempArrangeBoard();
    const persisted = useStore.persist.getOptions().partialize!(st());
    expect(JSON.stringify(persisted)).not.toContain("tempLayout");
  });

  it("keeps the copy free of em dashes", () => {
    for (const v of Object.values(TEMP_ARRANGE_COPY)) expect(v).not.toMatch(/\u2014/);
  });
});

describe("normal mode", () => {
  it("still writes the arrangement into the project", () => {
    const doc = st().doc;
    st().autoArrangeBoard();
    expect(st().doc).not.toBe(doc);
    expect(st().arrangeN).toBe(1);
    expect(pos(st().doc.chapters)).not.toEqual(pos(doc.chapters));
    expect(st().tempLayout).toBeNull();
  });
});
