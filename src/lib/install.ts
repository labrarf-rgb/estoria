import { useSyncExternalStore } from "react";

/**
 * Installing Estoria as an app.
 *
 * Chrome fires `beforeinstallprompt` once, early — usually before React has
 * mounted — and the event is only usable if you hold on to it. So the listeners
 * live at module scope and run on import (main.tsx), not in a component. React
 * reads the captured state through `useCanInstall`.
 *
 * The prompt can only be shown from a user gesture, and only once per event:
 * after `prompt()` resolves the event is spent, whatever the user chose.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * Display modes that mean Estoria is in an installed app's own window. The
 * manifest asks for `standalone`; the others are what a browser may use
 * instead (Chrome's title-bar overlay, a fallback to `minimal-ui`).
 */
const APP_WINDOW_QUERIES = [
  "(display-mode: standalone)",
  "(display-mode: window-controls-overlay)",
  "(display-mode: minimal-ui)",
];
/**
 * Chrome reports `fullscreen` instead of `standalone` while an app window is
 * full screen (macOS green button). A browser tab can be full screen too, so
 * this hides the offer but never counts as proof of being installed.
 */
const FULLSCREEN_QUERY = "(display-mode: fullscreen)";

/**
 * Remembered across launches: this browser has Estoria installed. Same origin,
 * same storage as the installed window, so a tab can know it too.
 *
 * It matters at startup. On a cold launch Chrome can start the page before it
 * tells the page it's in an app window, so `display-mode` reads `browser` for
 * the first moments and only then turns `standalone`. Reading this flag
 * synchronously keeps the offer hidden through that gap, on first paint.
 */
export const INSTALLED_KEY = "estoria:installed";
/** How long an install prompt must stand before it's taken to mean uninstalled. */
export const UNINSTALL_SETTLE_MS = 3000;

let deferred: InstallPromptEvent | null = null;
let installed = false;
let knownInstalled = readInstalledFlag();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function readInstalledFlag(): boolean {
  try {
    return localStorage.getItem(INSTALLED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberInstalled(yes: boolean) {
  if (knownInstalled === yes) return;
  knownInstalled = yes;
  try {
    if (yes) localStorage.setItem(INSTALLED_KEY, "1");
    else localStorage.removeItem(INSTALLED_KEY);
  } catch {
    // Storage blocked: the flag lives for this page only.
  }
}

function matches(query: string): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(query).matches;
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // suppress Chrome's own mini-infobar; we have a menu item
    deferred = e as InstallPromptEvent;
    // Chrome only offers an install when the app isn't installed, so this is
    // how an uninstall shows up. Not on the spot, though: at a cold launch an
    // app window can still read as a tab (see INSTALLED_KEY), so look again
    // once the display mode has had time to arrive.
    if (!isStandalone()) {
      setTimeout(() => {
        if (deferred && !isStandalone()) {
          rememberInstalled(false);
          emit();
        }
      }, UNINSTALL_SETTLE_MS);
    }
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    rememberInstalled(true);
    emit();
  });
  // Follow the display mode live: it can turn `standalone` after startup (see
  // INSTALLED_KEY), and a tab moves into its own window right after installing.
  const onDisplayMode = () => {
    if (isStandalone()) rememberInstalled(true);
    emit();
  };
  if (typeof window.matchMedia === "function") {
    for (const q of [...APP_WINDOW_QUERIES, FULLSCREEN_QUERY]) {
      window.matchMedia(q).addEventListener?.("change", onDisplayMode);
    }
  }
  if (isStandalone()) rememberInstalled(true);
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** True when a native install prompt is available to show right now. */
export function useCanInstall(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => deferred !== null,
    () => false, // no prompt during SSR/prerender
  );
}

/** True once `appinstalled` has fired in this session. */
export function useJustInstalled(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => installed,
    () => false,
  );
}

/**
 * Show the browser's install dialog. Returns what the user chose, or null if
 * there was no prompt to show. Must be called from a click handler.
 */
export async function promptInstall(): Promise<"accepted" | "dismissed" | null> {
  const e = deferred;
  if (!e) return null;
  deferred = null; // spent either way — a second prompt() on it throws
  emit();
  await e.prompt();
  const { outcome } = await e.userChoice;
  return outcome;
}

/** Already running as an installed app, rather than in a browser tab. */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    APP_WINDOW_QUERIES.some(matches) ||
    // iOS Safari predates display-mode and still reports it its own way.
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * Whether Settings should offer Install (and the Settings button its dot):
 * not in an app window, not full screen, and not known to be installed.
 */
export function shouldOfferInstall(): boolean {
  if (typeof window === "undefined") return false;
  return !knownInstalled && !isStandalone() && !matches(FULLSCREEN_QUERY);
}

/** `shouldOfferInstall`, kept current as the display mode or install state changes. */
export function useOfferInstall(): boolean {
  return useSyncExternalStore(subscribe, shouldOfferInstall, () => false);
}

/**
 * Running inside an iframe.
 *
 * Chrome never fires `beforeinstallprompt` in a frame — installability belongs
 * to the top-level page — so a framed Estoria can't offer the real button, and
 * the browser's own install menu would target the *host* page rather than this
 * one. Production hits this: labrarf.com/estoria-app.html is a full-page iframe
 * around /estoria/.
 *
 * A cross-origin parent makes `window.top` throw on access, which is itself
 * proof of being framed.
 */
export function isFramed(): boolean {
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
}

export type Browser = "chromium" | "safari" | "ios-safari" | "firefox" | "other";

/**
 * Which set of manual install steps to show. Only used for wording when there's
 * no `beforeinstallprompt` to fire — never to gate a feature, so UA sniffing is
 * doing no harm here beyond occasionally naming the wrong menu.
 */
export function detectBrowser(): Browser {
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
  if (iOS) return "ios-safari";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Edg\/|Chrome\/|Chromium\//.test(ua)) return "chromium";
  if (/Safari\//.test(ua)) return "safari";
  return "other";
}
