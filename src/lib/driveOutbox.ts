import { driveAuth } from "@/lib/driveAuth";
import { driveSyncFolder, localLinks } from "@/lib/driveFolder";
import { allProjectDocs, createWantedDriveFile, latest, wantsDriveBackup } from "@/lib/driveProjects";
import { markBackedUp } from "@/lib/driveSession";
import { isReadOnly } from "@/lib/readOnly";
import { pushCanonicalIfSafe } from "@/lib/sync";
import { drivePaused, onDriveStatus } from "@/lib/syncTarget";
import { isUnsent, lastEdit, markSent } from "@/lib/unsent";
import { onSaveStatus, settle } from "@/store/persistence";
import { useStore } from "@/store/useStore";
import type { StoryDoc } from "@/types";

/**
 * The Drive side of the auto-save mirror: push every project with edits Drive
 * doesn't have, whichever one is open, until each has gone up (`lib/unsent.ts`
 * keeps the marks). Every push is the mirror's own (`pushCanonicalIfSafe`), so
 * a file that changed elsewhere is never written over. Tabs take turns on
 * Sync's lock, and each looks at the mark again when its turn comes.
 *
 * The open project is also compared once each time it is opened, marked or not:
 * its file may be in the trash or its link gone, or an edit left without a mark.
 */

export type PushResult = Awaited<ReturnType<typeof pushCanonicalIfSafe>>;

export interface Outbox {
  /** How a project's push ended. */
  onResult: (projectId: string, result: PushResult) => void;
  /** Take in marks and Pace records the open project's file gained elsewhere. */
  fold: (from: Pick<StoryDoc, "pace" | "proofread">) => void;
}

/** How long after an auto-save settles before pushing it. */
const DEBOUNCE_MS = 2500;
/** At most one round per 30 s while typing (H13). */
const EVERY_MS = 30_000;
const CHECK_MS = 5 * 60 * 1000;
/** After a failed round, typing and focus wait this long, doubling up to `CHECK_MS`. */
const RETRY_FIRST_MS = 60_000;

/** Waiting for Drive: unsent edits, or an upload still being checked. */
export const isWaiting = (projectId: string): boolean =>
  isUnsent(projectId) || !!localLinks.get(projectId)?.upload;

const isSent = (r: PushResult) => r === "created" || r === "updated" || r === "in-sync";

/** Start pushing, for as long as Drive is this device's target. `kick` runs a round now. */
export function startDriveOutbox(out: Outbox): { stop: () => void; kick: () => void } {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let again = false;
  /** Something asked for a round while one was running. */
  let missed = false;
  let lastRound = 0;
  let retryIn = RETRY_FIRST_MS;
  let notBefore = 0;
  /** Where the last round stopped. The next one leaves it for last, so it can't hold up the rest. */
  let stuck: string | null = null;
  /** Projects that need a person first, by the edit that found out: asked again once edited or opened. */
  const parked = new Map<string, string | null>();

  const openId = () => useStore.getState().doc.id;
  /** Opened, and not compared with Drive since. */
  let toCheck: string | null = openId();
  /** The open project's last edit when it was opened. */
  let openedWith = lastEdit(openId());
  const canPush = () => {
    const { state } = driveAuth.status();
    return (
      !stopped &&
      !isReadOnly() &&
      !drivePaused() &&
      state !== "reconnect" &&
      state !== "not-connected" &&
      (typeof navigator === "undefined" || navigator.onLine !== false) &&
      !!driveSyncFolder()
    );
  };
  const due = (id: string) =>
    id === openId() ? isWaiting(id) || toCheck === id : isWaiting(id) && (!parked.has(id) || parked.get(id) !== lastEdit(id));

  /** One project. False when Drive couldn't be used and the round should stop. */
  const push = async (id: string): Promise<boolean> => {
    // Read before the push reads the project: an edit saved after this stays waiting.
    const edit = lastEdit(id);
    const started = Date.now();
    let skip = false;
    let held = false;
    const attempt = () =>
      pushCanonicalIfSafe(
        () => {
          const doc = latest(id);
          // Another tab pushed it while this one waited its turn, or it was deleted.
          skip = !doc || !due(id);
          return skip ? null : doc;
        },
        id === openId()
          ? (from) => {
              if (openId() !== id || isReadOnly()) return false;
              out.fold(from);
              return true;
            }
          : undefined,
        // Chapters are missing here: not over the file, unless the writer is working on what is left.
        () => (held = id !== openId() || lastEdit(id) === openedWith)
      );
    let result = await attempt();
    if (skip || stopped) return true;
    // A new project the person asked to back up: make its file now, if its name is free.
    // Another tab may just have done it.
    if (result === "unlinked" && (wantsDriveBackup(id) || localLinks.get(id))) {
      const folder = driveSyncFolder();
      const doc = latest(id);
      if (folder && doc && (await createWantedDriveFile(folder, doc).catch(() => false))) {
        result = await attempt();
        if (skip && !stopped && !isWaiting(id)) out.onResult(id, "in-sync"); // the other tab pushed it too
        if (skip || stopped) return true;
      }
    }
    if (result !== "unavailable" && toCheck === id) toCheck = null;
    if (result === "created" || result === "updated") lastRound = Math.max(lastRound, started);
    if (held) {
      parked.set(id, edit);
      return true;
    }
    if (isSent(result)) {
      markSent(id, edit);
      markBackedUp(id);
      parked.delete(id);
    } else if (result !== "unavailable") parked.set(id, edit);
    if (!stopped) out.onResult(id, result);
    return result !== "unavailable";
  };

  const round = async (): Promise<void> => {
    // This tab's own edits, and what other tabs saved, get their marks first.
    if (!(await settle().catch(() => false))) return;
    const ids = allProjectDocs().map((d) => d.id).filter(due);
    if (stuck && ids.includes(stuck)) ids.push(...ids.splice(ids.indexOf(stuck), 1));
    stuck = null;
    // Only a round with something to send counts towards the limit. Another project
    // counts once it is sent (`push`): one with no file would start it at every load.
    if (ids.includes(openId()) && isUnsent(openId())) lastRound = Date.now();
    for (const id of ids) {
      if (!canPush()) return;
      if (await push(id)) continue;
      stuck = id;
      notBefore = Date.now() + retryIn;
      retryIn = Math.min(retryIn * 2, CHECK_MS);
      return;
    }
    retryIn = RETRY_FIRST_MS;
    notBefore = 0;
  };

  /** `now`: something changed for the better (back online), so don't wait out a failure. */
  const run = (now = false) => {
    if (running) {
      again ||= now;
      missed = true;
      return;
    }
    if (!canPush()) return;
    if (!now && Date.now() < notBefore) return schedule();
    if (timer) clearTimeout(timer);
    timer = null;
    running = true;
    void round()
      .catch(() => {})
      .finally(() => {
        running = false;
        const retry = again && !!stuck;
        const more = missed;
        again = missed = false;
        if (stopped) return;
        if (retry) run(true);
        else if (more) schedule();
      });
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    const now = Date.now();
    timer = setTimeout(run, Math.max(DEBOUNCE_MS, EVERY_MS - (now - lastRound), notBefore - now));
  };

  const offSave = onSaveStatus((s) => {
    if (s.state === "saved") schedule();
  });
  // Opened: say where it stands, and push what it was left with.
  const offOpen = useStore.subscribe((s, prev) => {
    if (s.doc.id === prev.doc.id) return;
    toCheck = s.doc.id;
    openedWith = lastEdit(s.doc.id);
    schedule();
  });
  const offStatus = onDriveStatus(() => run());
  let signedIn = driveAuth.status().state === "connected";
  const offAuth = driveAuth.onStatus((s) => {
    const back = s.state === "connected" && !signedIn;
    signedIn = s.state === "connected";
    if (back) run(true);
  });
  const online = () => run(true);
  const focus = () => run();
  // Don't sit on edits when the tab goes away (best effort; a closing tab
  // can't carry a multi-MB upload, H13).
  const visibility = () => {
    if (document.visibilityState === "hidden") run();
  };
  window.addEventListener("online", online);
  window.addEventListener("focus", focus);
  document.addEventListener("visibilitychange", visibility);
  const interval = setInterval(() => run(true), CHECK_MS);
  // Whatever the last visit left waiting.
  schedule();

  const stop = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    clearInterval(interval);
    offSave();
    offOpen();
    offStatus();
    offAuth();
    window.removeEventListener("online", online);
    window.removeEventListener("focus", focus);
    document.removeEventListener("visibilitychange", visibility);
  };
  return { stop, kick: () => run(true) };
}
