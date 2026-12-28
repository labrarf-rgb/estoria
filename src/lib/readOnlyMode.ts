import type { StoryDoc } from "@/types";
import { fingerprint, noteViewed, pullOnly, pushCanonicalIfSafe, type PullOutcome } from "@/lib/sync";
import { getLastSynced } from "@/lib/syncBaseline";
import { getSyncFolder } from "@/lib/syncFolder";
import { activeTarget } from "@/lib/syncTarget";
import { isReadOnly, setReadOnly } from "@/lib/readOnly";

/**
 * What the Read only switch and the viewer's refresh do, apart from any screen,
 * so they can be tested against a fake Drive. See docs/SPECS.md, "Read only".
 */

/** The store, as far as this module needs it. */
export interface DocPort {
  getDoc: () => StoryDoc;
  /** Replace the viewer's local project with a pulled copy (the guard's one exemption). */
  applyRemote: (doc: StoryDoc) => void;
}

export type SwitchResult =
  /** `note`: something the person should know (shown after the switch). */
  | { ok: true; note?: string }
  /** `canLeaveOffline`: the file couldn't be read, but this copy matches the last agreed one. */
  | { ok: false; message: string; canLeaveOffline?: boolean };

const refuse = (message: string, canLeaveOffline?: boolean): SwitchResult => ({
  ok: false,
  message,
  ...(canLeaveOffline ? { canLeaveOffline } : {}),
});

/** True when this browser holds nothing the file lacks (it matches the last agreed copy). */
async function matchesLastSynced(doc: StoryDoc): Promise<boolean> {
  const target = (await getSyncFolder().catch(() => null))?.target ?? activeTarget();
  return getLastSynced(target, doc.id) === (await fingerprint(doc));
}

/**
 * Turn Read only on. Entering must never succeed while this browser holds edits
 * the file doesn't: once on, a refresh replaces local state with the file's.
 * Anything unsaved is pushed first, the normal safe way (fast-forward only), and
 * if that can't finish the switch is refused with the reason. The folder's
 * permission is asked for here (the switch is a click), not given up on.
 */
export async function enterReadOnly(port: DocPort): Promise<SwitchResult> {
  if (isReadOnly()) return { ok: true };
  const doc = port.getDoc();
  // The copy that goes to the file: read when the push runs, which may be after
  // a Sync ahead of it has loaded a newer one.
  let pushed = doc;
  if (!(await matchesLastSynced(doc))) {
    const folder = await getSyncFolder({ requestPermission: true }).catch(() => null);
    if (!folder) {
      return refuse(
        "Can't switch to Read only yet: this project has changes here that aren't saved to the file, and Estoria can't reach your Estoria folder or Google Drive. Allow access (the folder button) and try again."
      );
    }
    const r = await pushCanonicalIfSafe(() => {
      const now = port.getDoc();
      return now.id === doc.id ? (pushed = now) : null;
    });
    if (port.getDoc().id !== doc.id) return refuse("Your project changed while switching. Try again.");
    if (r !== "created" && r !== "updated" && r !== "in-sync") {
      return refuse(
        r === "behind"
          ? "Can't switch to Read only yet: this project has changes here that aren't saved to the file, and the file has changed too. Press Sync and choose which to keep first."
          : r === "unlinked"
            ? "Can't switch to Read only yet: this project isn't backed up to Drive. Press Sync first."
            : r === "missing" || r === "account-changed"
              ? "Can't switch to Read only yet: Estoria can't reach this project's file. Press Sync to sort that out first."
              : "Can't switch to Read only yet: your latest changes couldn't be saved to the file (offline, or not connected). Try again once Sync works."
      );
    }
  }
  // An edit made while the push ran isn't in the file: don't hide it.
  const print = await fingerprint(pushed);
  if (port.getDoc() !== pushed) return refuse("Your project changed while switching. Try again.");
  // This copy now matches the file: remember it, so a pull can tell it is untouched.
  noteViewed(pushed.id, print);
  setReadOnly(true);
  return { ok: true };
}

/**
 * Turn Read only off. The browser is brought up to date first, so it can't
 * start editing a stale copy. If the file can't be read the switch stays on,
 * unless this copy matches the last agreed one: then the caller may offer to
 * leave anyway (`leaveReadOnlyOffline`, after a confirm). A normal push is still
 * fast-forward only, so that can't overwrite newer work.
 */
export async function leaveReadOnly(port: DocPort): Promise<SwitchResult> {
  if (!isReadOnly()) return { ok: true };
  const doc = port.getDoc();
  let res: PullOutcome;
  try {
    res = await pullOnly(doc, { prompt: true, strict: true });
  } catch (e) {
    const why = e instanceof Error && e.message ? ` (${e.message})` : "";
    return (await matchesLastSynced(doc))
      ? refuse(`Couldn't check for newer edits${why}, so this copy may be out of date.`, true)
      : refuse(
          `Couldn't check for newer changes${why}, and this copy differs from the last saved version, so Read only stays on.`
        );
  }
  if (res.kind === "pulled") {
    if (port.getDoc() !== doc) return refuse("Your project changed while switching. Try again.");
    port.applyRemote(res.doc);
    await res.commit(port.getDoc());
  }
  setReadOnly(false);
  // Unsaved edits are kept: editing resumes, and the normal Sync decides what to do with them.
  return res.kind === "diverged"
    ? { ok: true, note: "This window has unsaved changes, so it wasn't refreshed. Press Sync to save them." }
    : { ok: true };
}

/** After the person confirmed: leave without a pull, only if nothing here differs from the last agreed copy. */
export async function leaveReadOnlyOffline(port: DocPort): Promise<SwitchResult> {
  if (!isReadOnly()) return { ok: true };
  if (!(await matchesLastSynced(port.getDoc()))) {
    return refuse("This copy differs from the last saved version, so Read only stays on.");
  }
  setReadOnly(false);
  return { ok: true };
}

export type RefreshResult =
  | { kind: "up-to-date" }
  | { kind: "pulled" }
  | { kind: "blocked"; message: string; reason?: "diverged" };

/**
 * Pick up what changed in the file. Used by the Refresh button (`prompt`: it may
 * ask for folder permission) and, quietly, on focus and every 5 minutes. A
 * no-op unless Read only is on: this must never run in normal mode.
 */
export async function refreshReadOnly(
  port: DocPort,
  opts: { prompt?: boolean; strict?: boolean } = {}
): Promise<RefreshResult> {
  if (!isReadOnly()) return { kind: "up-to-date" };
  const compared = port.getDoc();
  const res = await pullOnly(compared, opts);
  switch (res.kind) {
    case "up-to-date":
      return { kind: "up-to-date" };
    case "pulled":
      // The switch may have been turned off, or the project changed, while the
      // file was being read: then this copy is no longer the right thing to apply.
      if (!isReadOnly() || port.getDoc() !== compared) return { kind: "up-to-date" };
      port.applyRemote(res.doc);
      await res.commit(port.getDoc());
      return { kind: "pulled" };
    case "diverged":
      return {
        kind: "blocked",
        reason: "diverged",
        message: "This window has unsaved changes, so it wasn't refreshed. Turn Read only off to save them.",
      };
    case "no-folder":
      return { kind: "blocked", message: "Choose your Estoria folder (the folder button) to refresh." };
    case "needs-link":
      return {
        kind: "blocked",
        message: "This project isn't linked to a Drive file in this browser. Turn off Read only and press Sync to link it.",
      };
    case "no-file":
      return { kind: "blocked", message: "There's no saved file for this project in the folder yet." };
    case "account-changed":
      return {
        kind: "blocked",
        message: `This project was backed up under ${res.from}, and you're connected as ${res.to}. Turn off Read only to sort that out.`,
      };
  }
}
