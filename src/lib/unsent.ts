/**
 * Which projects have edits Drive doesn't have yet. Kept in localStorage, so a
 * reload remembers and every tab of this browser sees the same marks.
 *
 * Two values per project, never one flag to clear: the last edit saved here,
 * and the edit the last push carried. They differ while something is waiting,
 * so an edit made during a push, or in another tab, stays waiting.
 */

const editKey = (projectId: string) => `estoria:sync:lastEdit:${projectId}`;
const sentKey = (projectId: string) => `estoria:drive:sent:${projectId}`;
const backedUpKey = (projectId: string) => `estoria:drive:backedUp:${projectId}`;

/** Values storage had no room for. This tab still goes by them. */
const unsaved = new Map<string, string>();

const read = (key: string): string | null => {
  const kept = unsaved.get(key);
  if (kept !== undefined) return kept;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
    unsaved.delete(key);
  } catch {
    // A reload forgets it; opening the project then compares it with Drive.
    unsaved.set(key, value);
  }
};

const time = (v: string | null): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * These projects' saved content just changed. The value is also when this
 * device last edited the project (the conflict dialog shows it), with a
 * fraction so that two edits never share one.
 */
export function markEdited(projectIds: Iterable<string>): void {
  for (const id of new Set(projectIds)) {
    const edit = Math.max(Date.now(), Math.floor(getLocalEditedAt(id) ?? 0)) + Math.random();
    write(editKey(id), String(edit));
    const kept = toSend(id);
    if (edit - (kept[kept.length - 1] ?? 0) > EVERY_MS) edits.set(id, [...kept, edit]);
  }
}

/** This tab's own edits, oldest first and one in five seconds: which has waited longest. */
const EVERY_MS = 5000;
const edits = new Map<string, number[]>();
const toSend = (id: string): number[] => {
  const sent = Number(read(sentKey(id)) ?? backedUpAt(id) ?? 0);
  return (edits.get(id) ?? []).filter((t) => t > sent);
};

/**
 * When the oldest edit Drive doesn't have was made, or null if it has them all.
 * After a reload, or for another tab's edits, only the last one's time is known.
 */
export const waitingSince = (projectId: string): number | null =>
  isUnsent(projectId) ? (toSend(projectId)[0] ?? getLocalEditedAt(projectId)) : null;

/** When this device last edited the project. Never used to decide a conflict. */
export const getLocalEditedAt = (projectId: string): number | null => time(read(editKey(projectId)));

/** The last edit, to hand to `markSent` once a push that started after reading it has succeeded. */
export const lastEdit = (projectId: string): string | null => read(editKey(projectId));

/** Drive holds everything up to `edit`. */
export function markSent(projectId: string, edit: string | null): void {
  if (edit !== null) write(sentKey(projectId), edit);
}

/** Edits saved here that no push has carried to Drive. */
export function isUnsent(projectId: string): boolean {
  const edit = lastEdit(projectId);
  if (edit === null) return false;
  const sent = read(sentKey(projectId));
  // Before these marks existed, only the times say.
  if (sent === null) return Number(edit) > (backedUpAt(projectId) ?? 0);
  return sent !== edit;
}

/** Drive confirmed it holds this project (a write, or a match). */
export const noteBackedUp = (projectId: string): void => write(backedUpKey(projectId), String(Date.now()));

export const backedUpAt = (projectId: string): number | null => time(read(backedUpKey(projectId)));
