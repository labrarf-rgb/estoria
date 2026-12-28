import type { SyncTarget } from "@/lib/syncFolder";

/**
 * The "last agreed" fingerprint per project: the third point of Sync's
 * three-way compare (lib/sync.ts). Its own module so DriveFolder can forget
 * it when a project is linked to a different file.
 */

/**
 * Kept per target, not just per project. A device that switches targets must
 * not compare a new target's file against the baseline it agreed with the old
 * one: an older Drive copy would look like "only the file changed" and load
 * over newer local work (docs/PLAN-drive-sync.md, H1). A target's first sync
 * has no baseline, so any difference is a conflict, never a silent pull.
 *
 * The folder target keeps the key it has always used, so existing devices keep
 * their baselines and a rollback to an older build finds them too.
 */
export const lastSyncedKey = (target: SyncTarget, docId: string) =>
  target === "folder"
    ? `estoria:sync:lastHash:${docId}`
    : `estoria:sync:lastHash:${target}:${docId}`;

export const lastBareKey = (target: SyncTarget, docId: string) =>
  lastSyncedKey(target, docId).replace(":lastHash:", ":lastBare:");

/**
 * The agreement this tab itself recorded, or loaded the writing of. Memory
 * only, per tab: another tab shares the stored baselines but may hold older
 * writing, and "the file still reads as agreed" would let it push that over.
 */
const owned = new Map<string, string>();

export function ownsLastSynced(target: SyncTarget, docId: string): boolean {
  const last = getLastSynced(target, docId);
  return last !== null && owned.get(lastSyncedKey(target, docId)) === last;
}

/** Take the agreement as this tab's own, if `bare` is the writing it recorded. */
export function adoptLastSynced(target: SyncTarget, docId: string, bare: string): void {
  const last = getLastSynced(target, docId);
  if (last && getLastBare(target, docId) === bare) owned.set(lastSyncedKey(target, docId), last);
}

export function getLastSynced(target: SyncTarget, docId: string): string | null {
  try {
    return localStorage.getItem(lastSyncedKey(target, docId));
  } catch {
    return null;
  }
}

/**
 * `bare` is the same copy's fingerprint without the Pace log and proofread
 * marks, which tells writing apart from records when both sides have changed.
 */
export function setLastSynced(target: SyncTarget, docId: string, hash: string, bare: string): void {
  owned.set(lastSyncedKey(target, docId), hash);
  try {
    localStorage.setItem(lastSyncedKey(target, docId), hash);
    localStorage.setItem(lastBareKey(target, docId), JSON.stringify({ full: hash, bare }));
  } catch {
    // Non-fatal: without it the next divergence shows as a conflict instead
    // of a fast-forward — safe, just noisier.
  }
}

/**
 * The second baseline, only when it belongs to the last agreed copy. An older
 * build writes the first key alone, leaving a pair that no longer matches.
 */
export function getLastBare(target: SyncTarget, docId: string): string | null {
  try {
    const pair = JSON.parse(localStorage.getItem(lastBareKey(target, docId)) ?? "null");
    return pair && pair.full === getLastSynced(target, docId) && typeof pair.bare === "string" ? pair.bare : null;
  } catch {
    return null;
  }
}

/**
 * Forget the baseline, so the next compare treats any difference as a
 * conflict. Used when a project is linked to a different Drive file (a new
 * account, or picking another copy): the old agreement says nothing about it.
 */
export function forgetLastSynced(target: SyncTarget, docId: string): void {
  owned.delete(lastSyncedKey(target, docId));
  try {
    localStorage.removeItem(lastSyncedKey(target, docId));
    localStorage.removeItem(lastBareKey(target, docId));
  } catch {
    // Nothing stored, nothing to forget.
  }
}
