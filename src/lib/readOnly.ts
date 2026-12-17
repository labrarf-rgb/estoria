/**
 * Read only: a per-browser switch that makes this window a viewer.
 *
 * The flag lives in this browser's localStorage and nowhere else. It is never
 * part of the project document, the persisted store, or anything that reaches
 * Drive or the Android app. A viewer can pick up changes made elsewhere, but it
 * can never write to the sync target and never edit the project.
 *
 * This module has no imports from the store or from sync, so every layer (the
 * store's guard, the Drive client, the folders, the footer) can read it without
 * an import cycle.
 */

const KEY = "estoria:readOnly";

let on = false;
let loaded = false;
const listeners = new Set<() => void>();

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    on = localStorage.getItem(KEY) === "1";
  } catch {
    on = false;
  }
}

export function isReadOnly(): boolean {
  load();
  return on;
}

export function setReadOnly(next: boolean): void {
  load();
  if (next === on) return;
  on = next;
  try {
    if (next) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // The switch still works for this page load; it just won't be remembered.
  }
  for (const l of [...listeners]) l();
}

export function subscribeReadOnly(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * Another window of this browser flipped the switch. Adopting it blindly would
 * skip the safety steps (flush on, pull on off), so when a handler is registered
 * (the footer does) it decides; it adopts the change with `setReadOnly` or puts
 * the shared flag back with `revertSharedFlag`. Without a handler the change is
 * simply adopted.
 */
let external: ((want: boolean) => void) | null = null;
let lastRevert = 0;

export function onExternalReadOnly(handler: ((want: boolean) => void) | null): void {
  external = handler;
}

/** This window couldn't follow another window's flip: put the shared flag back. */
export function revertSharedFlag(): void {
  load();
  lastRevert = Date.now();
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Nothing to put back to.
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    const want = e.newValue === "1";
    load();
    if (want === on) return;
    if (!external) {
      on = want;
      for (const l of [...listeners]) l();
      return;
    }
    // Two windows that both refuse each other must not trade reverts forever.
    if (Date.now() - lastRevert < 2000) return;
    external(want);
  });
}

/** Test hook: forget the cached flag so the next read goes to storage again. */
export function resetReadOnlyForTests(): void {
  loaded = false;
  on = false;
  listeners.clear();
}

// ---- The one exemption: applying a pulled copy --------------------------------

let applying = 0;

/**
 * Run `fn` with the store's read-only guard open. Only the pull path uses this:
 * a copy that came from the sync target replaces the viewer's local state. Every
 * other change to the project stays blocked.
 */
export function whileApplyingRemote<T>(fn: () => T): T {
  applying++;
  try {
    return fn();
  } finally {
    applying--;
  }
}

export const isApplyingRemote = (): boolean => applying > 0;

// ---- Writes to the sync target ------------------------------------------------

export class ReadOnlyError extends Error {
  constructor() {
    super("This window is read only, so nothing is written to your Estoria folder or Google Drive.");
    this.name = "ReadOnlyError";
  }
}

/** Every write to the sync target calls this first. */
export function assertWritable(): void {
  if (isReadOnly()) throw new ReadOnlyError();
}
