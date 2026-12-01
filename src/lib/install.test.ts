import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * install.ts wires its listeners on import, so each test builds a fake window
 * first and then imports a fresh copy of the module.
 */

type Listener = (e?: unknown) => void;

let mode: string; // the current display mode
let iosStandalone: boolean | undefined;
let winListeners: Record<string, Listener[]>;
let mqListeners: Record<string, Listener[]>;
let store: Map<string, string>;

function memoryStorage() {
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
}

/** Switch the display mode and fire `change` on every query, as a browser does. */
function setMode(next: string) {
  mode = next;
  Object.values(mqListeners).flat().forEach((l) => l());
}

function fire(type: string, e: unknown = { preventDefault() {} }) {
  (winListeners[type] ?? []).forEach((l) => l(e));
}

async function load() {
  vi.resetModules();
  return import("./install");
}

beforeEach(() => {
  mode = "browser";
  iosStandalone = undefined;
  winListeners = {};
  mqListeners = {};
  store = new Map();
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("navigator", {
    get standalone() {
      return iosStandalone;
    },
  });
  vi.stubGlobal("window", {
    addEventListener: (type: string, fn: Listener) => (winListeners[type] ??= []).push(fn),
    matchMedia: (q: string) => ({
      get matches() {
        return q === `(display-mode: ${mode})`;
      },
      addEventListener: (_: string, fn: Listener) => (mqListeners[q] ??= []).push(fn),
    }),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("offering Install", () => {
  it("offers it in a browser tab that has never seen Estoria installed", async () => {
    const m = await load();
    expect(m.shouldOfferInstall()).toBe(true);
  });

  it.each(["standalone", "window-controls-overlay", "minimal-ui"])(
    "hides it in an app window (%s) and remembers the install",
    async (display) => {
      mode = display;
      const m = await load();
      expect(m.isStandalone()).toBe(true);
      expect(m.shouldOfferInstall()).toBe(false);
      expect(store.get(m.INSTALLED_KEY)).toBe("1");
    },
  );

  it("hides it on iOS home-screen launches", async () => {
    iosStandalone = true;
    const m = await load();
    expect(m.shouldOfferInstall()).toBe(false);
  });

  it("hides it on a cold launch before the window reports standalone", async () => {
    // A previous session in the app window left the flag; this launch starts
    // out reading `browser`, as Chrome does for the first moments.
    store.set("estoria:installed", "1");
    const m = await load();
    expect(m.isStandalone()).toBe(false);
    expect(m.shouldOfferInstall()).toBe(false);
  });

  it("follows the display mode live", async () => {
    const m = await load();
    expect(m.shouldOfferInstall()).toBe(true);
    // No re-import: the same module has to notice the change on its own.
    setMode("standalone");
    expect(m.shouldOfferInstall()).toBe(false);
    expect(store.get(m.INSTALLED_KEY)).toBe("1");
  });

  it("hides it while full screen, without taking that as installed", async () => {
    const m = await load();
    setMode("fullscreen");
    expect(m.shouldOfferInstall()).toBe(false);
    expect(store.has(m.INSTALLED_KEY)).toBe(false);
    setMode("browser");
    expect(m.shouldOfferInstall()).toBe(true);
  });

  it("hides it after installing from this tab", async () => {
    const m = await load();
    fire("appinstalled");
    expect(m.shouldOfferInstall()).toBe(false);
    expect(store.get(m.INSTALLED_KEY)).toBe("1");
  });

  it("offers it again once the browser offers an install (uninstalled)", async () => {
    vi.useFakeTimers();
    store.set("estoria:installed", "1");
    const m = await load();
    expect(m.shouldOfferInstall()).toBe(false);
    fire("beforeinstallprompt");
    // Not at once: it might be a cold launch still settling.
    expect(m.shouldOfferInstall()).toBe(false);
    vi.advanceTimersByTime(m.UNINSTALL_SETTLE_MS);
    expect(m.shouldOfferInstall()).toBe(true);
    expect(store.has(m.INSTALLED_KEY)).toBe(false);
  });

  it("keeps the flag if an install prompt lands before a cold app window reports standalone", async () => {
    vi.useFakeTimers();
    store.set("estoria:installed", "1");
    const m = await load();
    fire("beforeinstallprompt");
    setMode("standalone");
    vi.advanceTimersByTime(m.UNINSTALL_SETTLE_MS);
    expect(store.get(m.INSTALLED_KEY)).toBe("1");
    expect(m.shouldOfferInstall()).toBe(false);
  });

  it("keeps the flag if an install prompt arrives inside the app window", async () => {
    mode = "standalone";
    const m = await load();
    fire("beforeinstallprompt");
    expect(store.get(m.INSTALLED_KEY)).toBe("1");
    expect(m.shouldOfferInstall()).toBe(false);
  });

  it("still works when storage is blocked", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    });
    const m = await load();
    expect(m.shouldOfferInstall()).toBe(true);
    fire("appinstalled");
    expect(m.shouldOfferInstall()).toBe(false);
  });
});
