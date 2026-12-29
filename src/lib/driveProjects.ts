import type { DriveFile } from "@/lib/drive";
import type { DriveFolder } from "@/lib/driveFolder";
import { markBackedUp, startDriveConnect } from "@/lib/driveSession";
import { activeTarget, chosenTarget, driveAvailableHere } from "@/lib/syncTarget";
import { bareFingerprint, canonicalFileName, fingerprint, locked, projectFileText, pushCanonicalIfSafe, record } from "@/lib/sync";
import { lastEdit, markSent } from "@/lib/unsent";
import { normalizeDoc, settle } from "@/store/persistence";
import { useStore } from "@/store/useStore";
import type { StoryDoc } from "@/types";

/**
 * Projects and Google Drive, from the Projects window
 * (docs/PLAN-drive-sync.md): opening a project that's only in Drive (H8, also
 * how a new iPad, or one Safari wiped, gets its work back), and backing up
 * every project at once (H11), including ones not linked to a file yet.
 */

/**
 * Open a Drive project here and link it. A project already in this browser
 * (same project ID) is switched to rather than duplicated; the next Sync then
 * compares the two like any other.
 */
export async function openFromDrive(folder: DriveFolder, file: DriveFile): Promise<"opened" | "switched"> {
  const { text } = await folder.readFile(file.id);
  const doc = normalizeDoc(JSON.parse(text));
  const st = useStore.getState();
  if (doc.id === st.doc.id || st.projectStash[doc.id]) {
    if (doc.id !== st.doc.id) st.switchProject(doc.id);
    folder.link(doc.id, file.id);
    return "switched";
  }
  st.openDoc(doc);
  const opened = useStore.getState().doc.id;
  folder.link(opened, file.id);
  // This browser's copy was just read from that file, so the two agree.
  // Opening can tidy the project (word counts recounted, an older file
  // brought up to date); recording the file as agreed lets that tidy-up
  // fast-forward to Drive instead of reading as a conflict on the first Sync.
  await record("drive", opened, await fingerprint(doc), await bareFingerprint(doc));
  markBackedUp(opened);
  return "opened";
}

export type BackupResult = "backed-up" | "needs-review" | "failed";

/** Every project in this browser, current one included, saved copies left out. */
export function allProjectDocs(): StoryDoc[] {
  const st = useStore.getState();
  return [st.doc, ...Object.values(st.projectStash)].filter((d) => !d.savedCopy);
}

/** A project as this browser holds it now: a queued push reads it when it runs. */
export function latest(id: string): StoryDoc | null {
  const st = useStore.getState();
  return st.doc.id === id ? st.doc : (st.projectStash[id] ?? null);
}

/**
 * Make a project's Drive file if it has none and its name is free. True once it
 * is linked; push it next, for anything typed meanwhile. The checks and the
 * create share one turn on Sync's lock, or two tabs would each find the name
 * free and make a file. What was written is recorded as agreed straight away
 * (linking forgot the old baseline), so that push is a fast-forward.
 */
function createIfFree(folder: DriveFolder, from: StoryDoc, ok: (doc: StoryDoc) => boolean = () => true): Promise<boolean> {
  return locked(async () => {
    if (folder.isLinked(from.id)) return true;
    await settle();
    const doc = latest(from.id) ?? from;
    const name = canonicalFileName(doc);
    if (!ok(doc) || (await folder.candidates(name)).length) return false;
    const text = projectFileText(doc);
    const hash = await fingerprint(doc);
    const bare = await bareFingerprint(doc);
    await folder.createLive(doc.id, name, text);
    await record("drive", doc.id, hash, bare);
    return true;
  });
}

/**
 * Back up each project, one at a time, without ever guessing:
 * - linked: the mirror's fast-forward (a file changed elsewhere is "needs review");
 * - not linked, name free: create its file (the click on "Back up all" is the ask, H2b);
 * - not linked, a file with its name is already there: "needs review", so the
 *   person picks or creates it from that project's own Sync.
 */
export async function backUpAll(
  folder: DriveFolder,
  onProgress: (projectId: string, result: BackupResult | "working") => void
): Promise<Record<string, BackupResult>> {
  const results: Record<string, BackupResult> = {};
  for (const doc of allProjectDocs()) {
    onProgress(doc.id, "working");
    const edit = lastEdit(doc.id);
    let result: BackupResult;
    try {
      if (await createIfFree(folder, doc)) {
        // A closed project with chapters missing here waits for a look, like one changed elsewhere.
        const closed = () => useStore.getState().doc.id !== doc.id;
        const r = await pushCanonicalIfSafe(() => latest(doc.id), undefined, closed);
        result = r === "created" || r === "updated" || r === "in-sync" ? "backed-up" : r === "behind" ? "needs-review" : "failed";
      } else result = "needs-review";
    } catch {
      result = "failed";
    }
    if (result === "backed-up") {
      markSent(doc.id, edit);
      markBackedUp(doc.id);
    }
    results[doc.id] = result;
    onProgress(doc.id, result);
  }
  return results;
}

// ---- Backing up a new project ----------------------------------------------------

const wantKey = (projectId: string) => `estoria:drive:wantBackup:${projectId}`;

/** The person said yes to backing up this project to Drive. */
export function wantDriveBackup(projectId: string): void {
  try {
    localStorage.setItem(wantKey(projectId), "1");
  } catch {
    // Without storage the project is backed up from its first Sync instead.
  }
}

export function wantsDriveBackup(projectId: string): boolean {
  try {
    return localStorage.getItem(wantKey(projectId)) === "1";
  } catch {
    return false;
  }
}

function clearWant(projectId: string): void {
  try {
    localStorage.removeItem(wantKey(projectId));
  } catch {
    // Nothing stored.
  }
}

/**
 * After a new project is created: ask whether to back it up to Google Drive,
 * or, on a device not connected yet, whether to connect. Never on a device
 * that chose a folder on this computer.
 */
export function offerDriveBackup(): void {
  if (!driveAvailableHere() || chosenTarget() === "folder") return;
  const st = useStore.getState();
  const id = st.doc.id;
  if (activeTarget() === "drive") {
    st.askConfirm({
      message: "Back up this project to Google Drive?",
      detail:
        "Estoria keeps a copy in your Estoria folder in Drive and updates it as you write, so your other devices " +
        "can open it.",
      confirmLabel: "Back up to Drive",
      cancelLabel: "Not now",
      onConfirm: () => wantDriveBackup(id),
    });
  } else {
    st.askConfirm({
      message: "Back up your projects with Google Drive?",
      detail:
        "Connect once and Estoria keeps a copy of your work in your own Google Drive, where your iPad and the " +
        "Android app can open it. You'll sign in on Google's page, then come straight back.",
      confirmLabel: "Connect Google Drive",
      cancelLabel: "Not now",
      onConfirm: () => {
        wantDriveBackup(id);
        startDriveConnect();
      },
    });
  }
}

/**
 * Make the Drive file for a project the person asked to back up, as soon as
 * that needs no guessing: its name must be free in the folder (H2b), so a
 * second "Untitled Story" waits until it's renamed. True once it has a file,
 * made here or by another tab: push it next.
 */
export async function createWantedDriveFile(folder: DriveFolder, doc: StoryDoc): Promise<boolean> {
  // Estoria can't see files it didn't make (drive.file), so "the name is free"
  // can miss an old "untitled-story" the phone or Drive app wrote, and the
  // folder would get a second one. Default titles clash most: wait for a name.
  const made = await createIfFree(folder, doc, (d) => wantsDriveBackup(d.id) && !hasDefaultTitle(d));
  if (made) clearWant(doc.id);
  return made;
}

/** "Untitled Story", "Untitled Poem", …: a title nobody chose yet. */
export function hasDefaultTitle(doc: StoryDoc): boolean {
  return /^untitled( (story|essay|poem|piece|series|book))?$/i.test((doc.projectTitle || "").trim());
}
