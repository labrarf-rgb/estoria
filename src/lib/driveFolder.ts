import { fileStamp, parseCopyName } from "@/lib/backup";
import { drive, type DriveApi, type DriveFile } from "@/lib/drive";
import { DRIVE_CONFIG } from "@/lib/driveConfig";
import { assertWritable, isReadOnly } from "@/lib/readOnly";
import {
  DriveAccountChangedError,
  DriveDuplicateError,
  DriveFileMissingError,
  DriveOfflineError,
  DrivePausedError,
  DriveRequestError,
  DriveRevisionMovedError,
  DriveVersionRefusedError,
} from "@/lib/driveErrors";
import { sha256Hex } from "@/lib/sha256";
import { forgetLastSynced } from "@/lib/syncBaseline";
import type { SyncFileEntry, SyncFileRead, SyncFolder } from "@/lib/syncFolder";
import { drivePaused, driveFolderRef, setDriveFolderRef, type DriveFolderRef } from "@/lib/syncTarget";

/**
 * The Estoria folder in the user's Google Drive, as a `SyncFolder`, so Drive
 * gets Sync's three-way compare, conflict copies, backups and history
 * unchanged (docs/PLAN-drive-sync.md, "Shape of the solution").
 *
 * What Drive needs that a folder on disk doesn't:
 * - **H2a:** the live file is found by the Drive file ID this device linked to
 *   the project, not by name. Drive allows two files with one name, and a
 *   listing can miss a brand-new file for a moment.
 * - **H2b:** a project with no link reads as `"unlinked"`. Sync then asks
 *   "pick the existing file, or create one?" instead of ever creating one.
 * - **H2c/d:** a failed create is checked by listing before anything else;
 *   after a create, two files with the name stops everything (`DriveDuplicateError`).
 * - **H3:** a renamed project renames its file in place, so the phone, which
 *   follows the file, keeps following it.
 * - **H4:** a live write first checks the file's revision against the one the
 *   compare read; if it moved, nothing is written. Drive has no "write only if
 *   unchanged", so another device can still save between that check and the
 *   upload landing. Every upload is therefore checked afterwards against
 *   Drive's version history (`finishUpload`), and a save found underneath is
 *   copied out and offered by the next compare.
 * - **H7:** removing (backup pruning) moves files to Drive's trash.
 * - **H16:** a project linked under another Google account than the one
 *   connected now raises `DriveAccountChangedError` instead of reading, and
 *   linking a project to a different file forgets its old "last agreed"
 *   fingerprint, which says nothing about the new file.
 * - **Kill switch:** while paused, every write throws `DrivePausedError`.
 */

const LINK_PREFIX = "estoria:drive:link:";

/** Which Drive file is a project's live file, on this device. */
export interface DriveLink {
  fileId: string;
  /** The account it was linked under (H16). */
  account?: string;
  /** An upload not yet known to have landed cleanly. Kept across a reload. */
  upload?: UploadCheck;
  /** Another device's save that our upload covered: version `rev`, under our version `head`. */
  displaced?: { rev: string; head: string };
}

interface UploadCheck {
  /** The version it was written over. */
  from: string;
  /** Every version there was before it. */
  before: string[];
  /** SHA-256 of what was sent, to know our own version again if Drive's reply was lost. */
  hash: string;
  /** The version it made, once Drive has said. */
  mine?: string;
  /** When it was sent. */
  at: number;
}

/** How long to wait for Drive to list a version it says exists, before settling with the ones it does. */
const LISTED_WITHIN_MS = 60 * 60 * 1000;

/** The last try had landed after all; only its reply was lost. */
class UploadLanded {
  constructor(readonly file: DriveFile) {}
}

export interface LinkStore {
  get(projectId: string): DriveLink | null;
  set(projectId: string, link: DriveLink | null): void;
}

export const localLinks: LinkStore = {
  get(projectId) {
    try {
      const v = JSON.parse(localStorage.getItem(LINK_PREFIX + projectId) ?? "null") as DriveLink | null;
      return v && typeof v.fileId === "string" ? v : null;
    } catch {
      return null;
    }
  },
  set(projectId, link) {
    try {
      if (link) localStorage.setItem(LINK_PREFIX + projectId, JSON.stringify(link));
      else localStorage.removeItem(LINK_PREFIX + projectId);
    } catch {
      // Without storage the project reads as unlinked and Sync asks again.
    }
  },
};

/**
 * The live-file content this page last read or wrote, per file and revision
 * (H13). A Drive revision ID names exact content, so while a file's revision
 * hasn't moved, its content is already here: the mirror's check before every
 * write (each 30 s while typing) and the change check on focus cost one small
 * metadata call, not a download of a project that can be 15-18 MB. Kept per
 * Drive client (tests each have their own), and only the newest two, since a
 * page works on one project at a time.
 */
const liveCopies = new WeakMap<DriveApi, Map<string, { rev: string; text: string }>>();
const KEEP_LIVE_COPIES = 2;

const newestFirst = (a: DriveFile, b: DriveFile) => (b.modifiedTime ?? "").localeCompare(a.modifiedTime ?? "");

/** A project's live file, as opposed to its backups, conflict copies and saved copies. */
export const isLiveFileName = (name: string) => name.endsWith(".estoria.json") && !parseCopyName(name);

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export class DriveFolder implements SyncFolder {
  readonly target = "drive" as const;
  readonly label = "Google Drive";

  constructor(
    private readonly api: DriveApi,
    readonly folderId: string,
    private readonly links: LinkStore,
    private readonly paused: () => boolean,
    private readonly account?: string
  ) {}

  private guard(): void {
    assertWritable();
    if (this.paused()) throw new DrivePausedError();
  }

  private copies(): Map<string, { rev: string; text: string }> {
    let m = liveCopies.get(this.api);
    if (!m) liveCopies.set(this.api, (m = new Map()));
    return m;
  }

  /** Remember a live file's content at a revision (one we just read or wrote). */
  private remember(file: DriveFile, text: string): void {
    if (!file.headRevisionId) return;
    const m = this.copies();
    m.delete(file.id);
    m.set(file.id, { rev: file.headRevisionId, text });
    while (m.size > KEEP_LIVE_COPIES) m.delete(m.keys().next().value!);
  }

  /** A live file's content: from memory while its revision hasn't moved, else downloaded. */
  private async liveText(file: DriveFile): Promise<string> {
    const known = this.copies().get(file.id);
    if (known && file.headRevisionId && known.rev === file.headRevisionId) return known.text;
    const text = await this.api.download(file.id);
    this.remember(file, text);
    return text;
  }

  private async byName(name: string): Promise<DriveFile[]> {
    return (await this.api.list({ parent: this.folderId, name })).sort(newestFirst);
  }

  /**
   * Create, without ever making a second copy: a create is never retried, and
   * after one fails the folder is listed to see whether it landed anyway.
   */
  private async createOnce(name: string, text: string): Promise<DriveFile> {
    try {
      return await this.api.create(this.folderId, name, text);
    } catch (e) {
      if (!(e instanceof DriveOfflineError)) throw e;
      const landed = await this.byName(name).catch(() => []);
      if (landed.length) return landed[0];
      throw e;
    }
  }

  // ---- Any file, by name (backups, conflict copies, saved copies) ----------------

  async read(name: string): Promise<SyncFileRead | null> {
    const [file] = await this.byName(name);
    if (!file) return null;
    return { text: await this.api.download(file.id), rev: file.headRevisionId };
  }

  async write(name: string, text: string): Promise<void> {
    this.guard();
    const [existing] = await this.byName(name);
    if (existing) await this.api.update(existing.id, text);
    else await this.createOnce(name, text);
  }

  async list(): Promise<SyncFileEntry[]> {
    return (await this.api.list({ parent: this.folderId }))
      .filter((f) => f.name.endsWith(".estoria.json"))
      .map((f) => ({ name: f.name, lastModified: Date.parse(f.modifiedTime ?? "") || 0 }));
  }

  async remove(name: string): Promise<void> {
    this.guard();
    for (const f of await this.byName(name)) await this.api.trash(f.id);
  }

  // ---- The live file, by its linked ID ---------------------------------------------

  private async linkedFile(projectId: string): Promise<DriveFile | "unlinked"> {
    const link = this.links.get(projectId);
    if (!link) return "unlinked";
    if (link.account && this.account && link.account !== this.account) {
      throw new DriveAccountChangedError(link.account, this.account);
    }
    const meta = await this.api.get(link.fileId);
    if (!meta || meta.trashed) throw new DriveFileMissingError();
    return meta;
  }

  private patchLink(projectId: string, patch: Partial<DriveLink>): void {
    const link = this.links.get(projectId);
    if (link) this.links.set(projectId, { ...link, ...patch });
  }

  async readLive(projectId: string): Promise<SyncFileRead | "unlinked"> {
    // Metadata before content: if the file moves in between, the revision we
    // hold is the older one, so the next write's check fails safe.
    const file = await this.linkedFile(projectId);
    if (file === "unlinked") return file;
    const under = this.links.get(projectId)?.displaced;
    // A read-only window shows the file as it is; it can't offer a choice.
    if (under && under.head === file.headRevisionId && !isReadOnly()) {
      try {
        return { text: await this.versionText(file.id, under.rev), rev: under.head, displaced: true };
      } catch (e) {
        // Drive no longer has it. Its copy is in the folder.
        if (!(e instanceof DriveRequestError)) throw e;
        this.patchLink(projectId, { displaced: undefined });
      }
    }
    return { text: await this.liveText(file), rev: file.headRevisionId };
  }

  async writeLive(projectId: string, name: string, text: string, opts?: { expectRev?: string }): Promise<void> {
    this.guard();
    await this.finishUpload(projectId);
    // The versions there are now, listed before the revision check below: a
    // save that lands after this either fails that check or isn't on the list.
    const before = await this.versionsBefore(projectId);
    const file = await this.linkedFile(projectId);
    if (file === "unlinked") throw new Error("This project isn't linked to a Drive file yet.");
    const from = file.headRevisionId;
    if (opts?.expectRev && from !== opts.expectRev) throw new DriveRevisionMovedError();
    if (file.name !== name) await this.api.rename(file.id, name);

    const check = from && before ? { from, before, hash: await sha256Hex(text), at: Date.now() } : undefined;
    if (check) this.patchLink(projectId, { upload: check });
    let landed: DriveFile;
    try {
      landed = await this.api.update(file.id, text, async () => {
        const now = await this.api.get(file.id);
        if (!now || now.trashed) throw new DriveFileMissingError();
        if (now.headRevisionId === from) return;
        throw (await this.liveText(now)) === text ? new UploadLanded(now) : new DriveRevisionMovedError();
      });
    } catch (e) {
      // A try whose reply was lost may have covered a save: keep it before saying so.
      if (e instanceof DriveRevisionMovedError) await this.finishUpload(projectId);
      if (!(e instanceof UploadLanded)) throw e;
      landed = e.file;
    }
    this.remember(landed, text);
    this.patchLink(projectId, { displaced: undefined });
    if (!check || !landed.headRevisionId) return;

    const upload = { ...check, mine: landed.headRevisionId };
    this.patchLink(projectId, { upload });
    let clean: boolean;
    try {
      clean = await this.settleUpload(projectId, landed.id, upload);
    } catch {
      return; // It landed; `finishUpload` looks again later.
    }
    if (!clean) throw new DriveRevisionMovedError();
  }

  /** The version IDs a file has now, or null if Drive won't list them (then uploads go unchecked). */
  private async versionsBefore(projectId: string): Promise<string[] | null> {
    const link = this.links.get(projectId);
    if (!link) return null;
    try {
      return (await this.api.revisions(link.fileId)).map((r) => r.id);
    } catch (e) {
      // Missing or refused: `linkedFile` says what is wrong, if anything is.
      if (e instanceof DriveRequestError) return null;
      throw e;
    }
  }

  async finishUpload(projectId: string): Promise<void> {
    const link = this.links.get(projectId);
    if (!link?.upload) return;
    if (link.account && this.account && link.account !== this.account) return;
    await this.settleUpload(projectId, link.fileId, link.upload);
  }

  dropUploadCheck(projectId: string): void {
    this.patchLink(projectId, { upload: undefined });
  }

  /** An older version's content, kept in memory like the live one. */
  private async versionText(fileId: string, rev: string): Promise<string> {
    const key = `${fileId}@${rev}`;
    const known = this.copies().get(key);
    if (known) return known.text;
    const text = await this.api.downloadRevision(fileId, rev);
    this.remember({ id: key, name: "", headRevisionId: rev }, text);
    return text;
  }

  /** A covered version's content, marked to be kept first: Drive only hands over one that is. */
  private async coveredText(fileId: string, rev: string): Promise<string> {
    this.guard();
    try {
      await this.api.keepRevision(fileId, rev);
      return await this.versionText(fileId, rev);
    } catch (e) {
      throw e instanceof DriveRequestError ? new DriveVersionRefusedError(e.status, e.reason) : e;
    }
  }

  /**
   * Look for versions that appeared while an upload was on its way. Any other
   * than ours and the newest was covered: its content is copied into the folder
   * as a conflict copy, and if ours is the one on top, `readLive` offers it.
   * True when there was nothing to find. Throws while Drive can't say.
   */
  private async settleUpload(projectId: string, fileId: string, upload: UploadCheck): Promise<boolean> {
    const file = await this.api.get(fileId);
    if (!file || file.trashed) throw new DriveFileMissingError();
    const head = file.headRevisionId;
    const neverLanded = () => {
      this.patchLink(projectId, { upload: undefined });
      return true;
    };
    if (!upload.mine && head === upload.from) return neverLanded();
    const all = await this.api.revisions(fileId);
    const listed = (rev?: string) => all.some((r) => r.id === rev);
    // Not caught up yet, or, after a long while, a version Drive has since let go of.
    if ((!listed(head) || (upload.mine && !listed(upload.mine))) && Date.now() - upload.at < LISTED_WITHIN_MS)
      throw new DriveOfflineError();
    const known = new Set([...upload.before, upload.from, upload.mine]);
    const fresh = all
      .filter((r) => !known.has(r.id))
      .sort((a, b) => (a.modifiedTime ?? "").localeCompare(b.modifiedTime ?? ""));

    let mine = upload.mine;
    const others: Array<{ rev: string; text: string }> = [];
    for (const { id: rev } of fresh) {
      if (rev === head && mine) continue; // the live file: the next compare reads it
      const text = rev === head ? await this.liveText(file) : await this.coveredText(fileId, rev);
      if ((await sha256Hex(text)) === upload.hash) {
        // Drive's reply can have named another device's newer version as ours:
        // then what was remembered under it is wrong.
        if (mine) this.copies().delete(fileId);
        mine = rev;
      } else if (rev !== head) others.push({ rev, text });
    }
    if (!mine) return neverLanded();
    const slug = file.name.replace(/\.estoria\.json$/, "");
    for (const [i, other] of others.entries()) {
      // Its own ending, so it never lands on a copy a conflict choice made this second.
      const stamp = fileStamp(new Date(Date.now() + i * 1000));
      await this.write(`${slug}-conflict-${stamp}-other-device.estoria.json`, other.text);
    }
    const newest = others[others.length - 1];
    // One cut off half way is kept as a copy but not offered: Sync couldn't read it.
    const displaced = newest && head === mine && isJson(newest.text) ? { rev: newest.rev, head: mine } : undefined;
    this.patchLink(projectId, { upload: undefined, displaced });
    return !newest && head === mine;
  }

  // ---- Linking a project to its file (the "needs-link" answers) --------------------

  /** Live project files in the Estoria folder, newest first ("Open from Google Drive", H8). */
  async liveFiles(): Promise<DriveFile[]> {
    return (await this.api.list({ parent: this.folderId })).filter((f) => isLiveFileName(f.name)).sort(newestFirst);
  }

  /** One file's content, by ID (opening a project from Drive, H8). */
  async readFile(fileId: string): Promise<SyncFileRead> {
    const meta = await this.api.get(fileId);
    if (!meta || meta.trashed) throw new DriveFileMissingError();
    return { text: await this.liveText(meta), rev: meta.headRevisionId };
  }

  /** Files already carrying this name: the "is it already in Drive?" candidates. */
  candidates(name: string): Promise<DriveFile[]> {
    return this.byName(name);
  }

  /** "Pick it": this project's live file is that one. */
  link(projectId: string, fileId: string): void {
    const before = this.links.get(projectId);
    // A different file (or the same ID under another account) starts with no
    // agreement, so its first Sync is a conflict if it differs (H1, H16).
    if (before?.fileId === fileId && before.account === this.account) return;
    forgetLastSynced("drive", projectId);
    this.links.set(projectId, { fileId, account: this.account });
  }

  /** "Continue with this account" (H16): drop the old link; the next Sync asks for a file. */
  unlink(projectId: string): void {
    this.links.set(projectId, null);
    forgetLastSynced("drive", projectId);
  }

  /**
   * Keeping the file's copy can change the active project's ID (the file
   * holds another project ID). Keep the link with the project, or the next
   * Sync would ask "Which file is this project?" again. The agreement is
   * already recorded under the new ID, so it isn't forgotten here.
   */
  moveProject(fromId: string, toId: string): void {
    const link = this.links.get(fromId);
    if (fromId === toId || !link) return;
    this.links.set(toId, link);
    this.links.set(fromId, null);
  }

  isLinked(projectId: string): boolean {
    return !!this.links.get(projectId);
  }

  /**
   * "Create it": make the project's live file, only after the person said so.
   * Refuses if the name is already taken (offer those files instead), and
   * stops if the create left two files behind (H2d).
   */
  async createLive(projectId: string, name: string, text: string): Promise<string> {
    this.guard();
    const taken = await this.byName(name);
    if (taken.length) throw new DriveDuplicateError(name, taken.map((f) => f.id));
    const created = await this.createOnce(name, text);
    const after = await this.byName(name);
    if (after.length > 1) throw new DriveDuplicateError(name, after.map((f) => f.id));
    this.remember(created, text);
    this.link(projectId, created.id);
    return created.id;
  }
}

// ---- Setting up the Estoria folder in Drive ----------------------------------------

export type FolderSetup =
  | { kind: "ready"; ref: DriveFolderRef; created: boolean; several: boolean }
  /**
   * Estoria can't see an Estoria folder in this Drive. There may still be one
   * (made by the Drive desktop app, or used by the Android app) that
   * `drive.file` hides: ask before making a second one, which would split
   * the work between two folders (H17).
   */
  | { kind: "none" }
  /** This device's Drive folder belongs to another account (H16): confirm before switching. */
  | { kind: "account-changed"; previous: string; current: string };

/**
 * Find the Estoria folder for the connected account, once per device, and
 * create one only when asked (`create`, the person's "Make a new one"). With
 * the `drive.file` permission Estoria only sees folders it made or was handed
 * in the Picker, so "find" means one of those. Like files, a folder create is
 * never retried blindly.
 */
export async function connectDriveFolder(
  api: DriveApi,
  account: string | undefined,
  opts: { allowSwitch?: boolean; create?: boolean } = {},
  store: { get: () => DriveFolderRef | null; set: (ref: DriveFolderRef | null) => void } = {
    get: driveFolderRef,
    set: setDriveFolderRef,
  }
): Promise<FolderSetup> {
  const ref = store.get();
  if (ref?.account && account && ref.account !== account && !opts.allowSwitch) {
    return { kind: "account-changed", previous: ref.account, current: account };
  }
  if (ref && (!ref.account || !account || ref.account === account)) {
    const meta = await api.get(ref.id);
    if (meta && !meta.trashed) {
      const next = { ...ref, account: account ?? ref.account };
      store.set(next);
      return { kind: "ready", ref: next, created: false, several: false };
    }
  }

  const name = DRIVE_CONFIG.folderName;
  const found = (await api.findFolders(name)).sort(newestFirst);
  let folder = found[0];
  let created = false;
  if (!folder) {
    if (!opts.create) return { kind: "none" };
    try {
      folder = await api.createFolder(name);
      created = true;
    } catch (e) {
      if (!(e instanceof DriveOfflineError)) throw e;
      [folder] = await api.findFolders(name);
      if (!folder) throw e;
    }
  }
  const next: DriveFolderRef = { id: folder.id, name: folder.name, account };
  store.set(next);
  return { kind: "ready", ref: next, created, several: found.length > 1 };
}

/**
 * Use a folder the person handed Estoria in Google's Picker (moving from the
 * Drive desktop app, H17). Switching to a different folder drops this
 * device's links to files in the old one, or Sync would keep writing there by
 * file ID; each project's next Sync asks which file in the new folder is its.
 */
export function adoptPickedFolder(
  folder: { id: string; name: string },
  account: string | undefined,
  links: { forgetAll: () => void } = { forgetAll: forgetAllLinks }
): DriveFolderRef {
  const before = driveFolderRef();
  if (before && before.id !== folder.id) links.forgetAll();
  const ref: DriveFolderRef = { id: folder.id, name: folder.name, account };
  setDriveFolderRef(ref);
  return ref;
}

/** Forget every project's Drive link (and its agreement) on this device. */
export function forgetAllLinks(): void {
  try {
    const ids: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(LINK_PREFIX)) ids.push(key.slice(LINK_PREFIX.length));
    }
    for (const id of ids) {
      localLinks.set(id, null);
      forgetLastSynced("drive", id);
    }
  } catch {
    // Without storage there are no links to forget.
  }
}

/** This device's Drive target, or null until Drive has been set up here. */
export function driveSyncFolder(): DriveFolder | null {
  const ref = driveFolderRef();
  return ref ? new DriveFolder(drive, ref.id, localLinks, drivePaused, ref.account) : null;
}
