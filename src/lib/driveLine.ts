import { ago } from "@/lib/driveSession";

/** Warn when edits haven't reached Drive for this long (H9). */
const STALE_MS = 30 * 60 * 1000;
/** Most edits go up within 30 seconds: say nothing about one before this. */
export const WAITING_MS = 60 * 1000;

export type Mirror = "unknown" | "current" | "behind" | "unlinked" | "missing" | "account-changed" | "waiting";

export interface DriveLineState {
  /** Drive's sign-in state (`driveAuth.status`). */
  auth: string;
  paused: boolean;
  /** This browser has no network. */
  offline: boolean;
  /** How the open project's last push or check ended ("waiting": Drive couldn't be used). */
  mirror: Mirror;
  /** Something of the open project isn't confirmed on Drive (`isWaiting`). */
  waiting: boolean;
  /** When its oldest edit still to go up was made (`waitingSince`). */
  since: number | null;
  backedUp: number | null;
  now: number;
}

/** Drive's part of the footer line (H9): can I tell whether Drive has my latest work? */
export function driveLine(s: DriveLineState): { text: string; warn: boolean } {
  const say = (text: string, warn = false) => ({ text: text && ` · ${text}`, warn });
  const late = s.waiting && !!s.backedUp && s.now - s.backedUp > STALE_MS;
  if (s.auth === "reconnect" || s.auth === "not-connected") return say("Google Drive needs reconnecting", true);
  if (s.paused) return say("Drive backup paused", late);
  if (s.mirror === "behind") return say("changed elsewhere, press Sync", late);
  if (s.mirror === "unlinked") return say("not backed up to Drive yet, press Sync", late);
  if (s.mirror === "missing") return say("can't see this project's Drive file", true);
  if (s.mirror === "account-changed") return say("backed up under another account, press Sync", late);
  if (s.auth === "offline") return say("Drive offline, will retry", late);
  if (late) return say(`not backed up to Drive for ${ago(s.backedUp!, s.now).replace(" ago", "")}`, true);
  if (s.waiting && s.mirror === "waiting") return say("Drive offline, will retry");
  if (s.since !== null && s.now - s.since > WAITING_MS)
    return say(s.offline ? "Drive offline, will retry" : "waiting for Drive");
  // Never "backed up N ago" while something newer hasn't gone up.
  return say(s.backedUp && !s.waiting ? `backed up to Drive ${ago(s.backedUp, s.now)}` : "");
}
