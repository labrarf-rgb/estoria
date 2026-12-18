/**
 * Small shared state for the Read only switch, which lives in Settings
 * (components/ReadOnlySetting.tsx) while the footer only shows a label.
 *
 *  - **Notice**: the result of the last switch attempt (refusal, confirm
 *    outcome, success). Kept here, not in the row, so it survives the Settings
 *    menu closing behind a confirm dialog.
 *  - **Focus request**: the footer label asks Settings to open at the switch.
 */

export interface ReadOnlyNotice {
  text: string;
  error?: boolean;
  at: number;
}

/** A notice older than this isn't shown when Settings is opened again. */
export const NOTICE_TTL_MS = 5_000;

let notice: ReadOnlyNotice | null = null;
const noticeSubs = new Set<() => void>();

export function getReadOnlyNotice(): ReadOnlyNotice | null {
  return notice;
}
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
export function setReadOnlyNotice(n: { text: string; error?: boolean } | null, now = Date.now()): void {
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = null;
  notice = n ? { ...n, at: now } : null;
  if (notice) {
    // Expire on a timer and tell subscribers: nothing else re-renders the row when the TTL passes.
    const mine = notice;
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      if (notice === mine) {
        notice = null;
        noticeSubs.forEach((f) => f());
      }
    }, NOTICE_TTL_MS);
  }
  noticeSubs.forEach((f) => f());
}
export function subscribeReadOnlyNotice(f: () => void): () => void {
  noticeSubs.add(f);
  return () => void noticeSubs.delete(f);
}
export function isNoticeFresh(n: ReadOnlyNotice | null, now = Date.now()): n is ReadOnlyNotice {
  return !!n && now - n.at < NOTICE_TTL_MS;
}

/* ---- Busy flags: a switch in flight, or a Sync in flight (set by the footer). ---- */
let switching = false;
let syncBusy = false;
const busySubs = new Set<() => void>();
const emitBusy = () => busySubs.forEach((f) => f());
export const isSwitching = () => switching;
export const isSyncBusy = () => syncBusy;
export function setSwitching(v: boolean): void {
  if (switching !== v) {
    switching = v;
    emitBusy();
  }
}
export function setSyncBusy(v: boolean): void {
  if (syncBusy !== v) {
    syncBusy = v;
    emitBusy();
  }
}
/** True while the switch must not be used (module state, so it survives Settings closing). */
export const isSwitchBlocked = () => switching || syncBusy;
export function subscribeBusy(f: () => void): () => void {
  busySubs.add(f);
  return () => void busySubs.delete(f);
}

let focusPending = false;
let focusTimer: ReturnType<typeof setTimeout> | null = null;
/** A focus request nobody picked up (switch not rendered) lapses, so a later open doesn't steal focus. */
export const FOCUS_TTL_MS = 2000;
let openSettings: (() => void) | null = null;

/** The toolbar registers how to open Settings (its own menu, or More > Settings). */
export function registerSettingsOpener(f: (() => void) | null): void {
  openSettings = f;
}
/** Footer's "Read only" label: open Settings and land on the switch. */
export function requestReadOnlyFocus(): void {
  focusPending = true;
  if (focusTimer) clearTimeout(focusTimer);
  focusTimer = setTimeout(() => {
    focusPending = false;
    focusTimer = null;
  }, FOCUS_TTL_MS);
  openSettings?.();
}
/** The switch row calls this when it mounts: true once per request. */
export function consumeReadOnlyFocus(): boolean {
  const p = focusPending;
  focusPending = false;
  if (focusTimer) clearTimeout(focusTimer);
  focusTimer = null;
  return p;
}
