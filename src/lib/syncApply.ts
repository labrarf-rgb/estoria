import type { StoryDoc } from "@/types";
import {
  FileMovedError,
  backupNow,
  fingerprint,
  resolveConflict,
  restoreFromFile,
  syncProject,
  type ResolveReceipt,
  type Resolution,
  type SyncOutcome,
} from "@/lib/sync";
import { movedElsewhere, settle } from "@/store/persistence";

/**
 * Sync, conflict and restore wait on a file while the writer carries on. These
 * apply their results only to the project they were worked out from: one that
 * has since been typed in, or swapped for another, is left alone, and nothing is
 * recorded as agreed until it has actually been loaded.
 */

/** The store, as far as this module needs it. */
export interface SyncPort {
  getDoc: () => StoryDoc;
  /** Load a copy in place of the open project. */
  applyPulled: (doc: StoryDoc) => void;
  /** Fold a copy's Pace log and proofread marks into the open project. */
  foldRecords: (from: Pick<StoryDoc, "pace" | "proofread">) => void;
  /** Commit any text a field is still holding (a rename saved on leaving it). */
  flush?: () => void;
}

const TRIES = 3;

class SwitchedError extends Error {}

/** The app's `flush`: leaving a field is what saves a project, section or position edit. */
export function commitHeldText(): void {
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
}

export type Switched = { kind: "switched" };
export type StillChanging = { kind: "still-changing" };

/**
 * True when `now`, the open project, still reads as `then` did. The caller
 * applies at once: no keystroke can land between this and the next statement.
 */
async function stillAs(port: SyncPort, then: StoryDoc, now: StoryDoc): Promise<boolean> {
  if (now === then) return true;
  const [a, b] = await Promise.all([fingerprint(now), fingerprint(then)]);
  return a === b && port.getDoc() === now;
}

/**
 * The Sync button. A pull that finds the project changed since the compare is
 * not loaded: it is compared again, which normally ends in the conflict dialog.
 */
export async function syncAndApply(
  port: SyncPort
): Promise<Switched | StillChanging | { kind: "done"; res: SyncOutcome; compared: StoryDoc }> {
  const id = port.getDoc().id;
  for (let i = 0; i < TRIES; i++) {
    port.flush?.();
    // Read when this Sync's turn comes, not when it was asked for: another
    // operation may load a copy while this one waits.
    let compared = port.getDoc();
    let res: SyncOutcome;
    try {
      res = await syncProject(() => {
        compared = port.getDoc();
        if (compared.id !== id) throw new SwitchedError();
        return compared;
      });
    } catch (e) {
      if (e instanceof SwitchedError) return { kind: "switched" };
      throw e;
    }
    const loads = res.kind === "pulled" && !res.recordsOnly;
    if (loads) port.flush?.();
    const now = port.getDoc();
    if (now.id !== id) return { kind: "switched" };
    if (res.kind === "pulled") {
      if (res.recordsOnly) port.foldRecords(res.doc);
      else if (await stillAs(port, compared, now)) port.applyPulled(res.doc);
      else continue;
      await res.commit();
    }
    return { kind: "done", res, compared };
  }
  return port.getDoc().id === id ? { kind: "still-changing" } : { kind: "switched" };
}

/**
 * The conflict dialog's choice. `changed`: a merge built from older text is not
 * written at all. `changed-after`: the choice reached the file, but the project
 * moved while it did, so it was not loaded here. `file-changed`: the folder's
 * copy moved under the dialog, nothing was written, and `again` is a fresh Sync.
 */
export async function resolveAndApply(
  port: SyncPort,
  conflict: { local: StoryDoc; remote: StoryDoc; rev?: string },
  keep: Resolution
): Promise<
  | Switched
  | { kind: "changed" | "changed-after" }
  | { kind: "file-changed"; again: Awaited<ReturnType<typeof syncAndApply>> }
  | { kind: "done"; res: ResolveReceipt }
> {
  const id = conflict.local.id;
  const switched = () => port.getDoc().id !== id;
  if (movedElsewhere()) await settle();
  port.flush?.();
  if (switched()) return { kind: "switched" };
  if (typeof keep === "object" && !(await stillAs(port, conflict.local, port.getDoc())))
    return { kind: switched() ? "switched" : "changed" };
  const before = port.getDoc();
  if (before.id !== id) return { kind: "switched" };
  let res: ResolveReceipt;
  try {
    res = await resolveConflict(before, conflict.remote, keep, conflict.rev);
  } catch (e) {
    if (e instanceof FileMovedError) return { kind: "file-changed", again: await syncAndApply(port) };
    throw e;
  }
  if (res.applied) port.flush?.();
  if (switched()) return { kind: "switched" };
  if (!res.applied) port.foldRecords(res);
  else if (await stillAs(port, before, port.getDoc())) port.applyPulled(res.applied);
  else return { kind: switched() ? "switched" : "changed-after" };
  await res.commit();
  return { kind: "done", res };
}

/** Restore a copy from the folder. What it replaces is backed up as it reads at that moment. */
export async function restoreAndApply(
  port: SyncPort,
  fileName: string
): Promise<Switched | StillChanging | { kind: "done"; backedUpAs: string }> {
  const id = port.getDoc().id;
  if (movedElsewhere()) await settle();
  port.flush?.();
  let compared = port.getDoc();
  const res = await restoreFromFile(compared, fileName);
  let backedUpAs = res.backedUpAs;
  for (let i = 0; i < TRIES; i++) {
    port.flush?.();
    const now = port.getDoc();
    if (now.id !== id) return { kind: "switched" };
    if (await stillAs(port, compared, now)) {
      port.applyPulled(res.doc);
      return { kind: "done", backedUpAs };
    }
    compared = port.getDoc();
    if (compared.id !== id) return { kind: "switched" };
    backedUpAs = (await backupNow(compared)).fileName;
  }
  return port.getDoc().id === id ? { kind: "still-changing" } : { kind: "switched" };
}
