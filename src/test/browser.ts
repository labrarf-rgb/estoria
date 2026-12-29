import { vi } from "vitest";
import type { StoryDoc } from "@/types";
import { memoryStorage } from "@/test/memoryDir";

/**
 * One browser with several tabs, for the saving code: shared localStorage,
 * IndexedDB and Web Locks, and a fresh copy of every module per tab. Only what
 * `store/idb.ts` and `store/persistence.ts` use is here. Tests only.
 */

type Stores = Map<string, Map<string, string>>;

/** Transactions run one after another, each all or nothing. */
class Db {
  data: Stores = new Map();
  private queue: Promise<void> = Promise.resolve();
  /** Every committed change, for tests that count writes or stop one. */
  writes = 0;
  failWrites = false;
  /** Refuse a write that would put this key: a disk with room for some things only. */
  refuse: ((store: string, key: string) => boolean) | null = null;
  onCommit: (() => void) | null = null;

  connect() {
    const tab = { closed: false, opens: 0, failOpens: false, refuseAll: false, dropNextWrite: false };
    let live: { gone: boolean; onclose: (() => void) | null } | null = null;
    const connection = () => {
      const db = {
        gone: false,
        onclose: null as (() => void) | null,
        objectStoreNames: { contains: (n: string) => this.data.has(n) },
        createObjectStore: (n: string) => this.data.set(n, new Map()),
        transaction: (_names: string | string[], mode: "readonly" | "readwrite") => {
          if (db.gone || tab.refuseAll)
            throw new DOMException("The database connection is closing.", "InvalidStateError");
          return this.transaction(mode, tab);
        },
        close: () => {
          db.gone = true;
        },
      };
      return db;
    };
    const open = () => {
      tab.opens++;
      const db = connection();
      const req: Record<string, unknown> & { result: unknown } = { result: db };
      let aborted = false;
      req.transaction = { abort: () => (aborted = true) };
      queueMicrotask(() => {
        const fail = () => {
          req.error = new DOMException("The open failed.", "AbortError");
          (req.onerror as (() => void) | undefined)?.();
        };
        if (tab.failOpens) return fail();
        const oldVersion = this.data.size === 0 ? 0 : 3;
        (req.onupgradeneeded as ((e: unknown) => void) | undefined)?.({ oldVersion });
        if (aborted) {
          this.data.clear();
          return fail();
        }
        live = db;
        (req.onsuccess as (() => void) | undefined)?.();
      });
      return req;
    };
    /** The browser drops this tab's connection, telling the page or not. */
    const drop = (tell: boolean) => {
      if (!live) return;
      live.gone = true;
      if (tell) live.onclose?.();
    };
    return { tab, drop, indexedDB: { open } };
  }

  private transaction(mode: string, tab: { closed: boolean; dropNextWrite: boolean }) {
    const todo: (() => void)[] = [];
    const tx: Record<string, unknown> = {};
    const staged: (() => void)[] = [];
    let refused = false;
    const request = (run: () => unknown) => {
      const req: Record<string, unknown> = {};
      todo.push(() => {
        req.result = run();
        (req.onsuccess as (() => void) | undefined)?.();
      });
      return req;
    };
    tx.objectStore = (n: string) => {
      const os = this.data.get(n)!;
      return {
        get: (k: string) => request(() => os.get(k)),
        put: (v: string, k: string) => {
          if (this.refuse?.(n, k)) refused = true;
          staged.push(() => os.set(k, v));
        },
        delete: (k: string) => staged.push(() => os.delete(k)),
        openCursor: () => {
          const rows = () => [...os];
          const req: Record<string, unknown> = {};
          let list: [string, string][] | null = null;
          let i = 0;
          const step = () => {
            list ??= rows();
            const row = list[i++];
            req.result = row
              ? { key: row[0], value: row[1], continue: () => todo.push(step) }
              : null;
            (req.onsuccess as (() => void) | undefined)?.();
          };
          todo.push(step);
          return req;
        },
      };
    };
    this.queue = this.queue.then(
      () =>
        new Promise<void>((done) =>
          setTimeout(() => {
            // The connection goes with this write under way.
            const cut = mode === "readwrite" && tab.dropNextWrite;
            if (cut) tab.dropNextWrite = false;
            const failed = cut || tab.closed || (mode === "readwrite" && this.failWrites);
            if (!failed) while (todo.length) todo.shift()!();
            if (!failed && !refused) {
              for (const w of staged) w();
              if (staged.length) {
                this.writes++;
                this.onCommit?.();
              }
              (tx.oncomplete as (() => void) | undefined)?.();
            } else {
              tx.error = cut
                ? new DOMException("The connection was closed.", "AbortError")
                : new Error("the transaction failed");
              (tx.onerror as (() => void) | undefined)?.();
            }
            done();
          }, 0)
        )
    );
    return tx;
  }
}

class Locks {
  private tails = new Map<string, Promise<unknown>>();
  private held = new Set<string>();
  private releases = new Map<string, () => void>();

  request = (name: string, fn: () => unknown): Promise<unknown> => {
    const run = async () => {
      this.held.add(name);
      try {
        return await Promise.race([
          Promise.resolve(fn()),
          new Promise((r) => this.releases.set(name, () => r(undefined))),
        ]);
      } finally {
        this.held.delete(name);
      }
    };
    const next = (this.tails.get(name) ?? Promise.resolve()).then(run, run);
    this.tails.set(name, next.catch(() => {}));
    return next;
  };
  query = async () => ({ held: [...this.held].map((name) => ({ name })) });
  release(name: string) {
    this.releases.get(name)?.();
  }
}

const running: (() => void)[] = [];

/** After a test: stop every tab, and let what was in flight finish before the next one's storage exists. */
export async function closeAll(): Promise<void> {
  running.splice(0).forEach((halt) => halt());
  await new Promise((r) => setTimeout(r, 100));
}

export class Browser {
  db = new Db();
  locks = new Locks();
  storage = memoryStorage();
  /** Run after every change to what is saved. */
  onChange: (() => void) | null = null;

  constructor() {
    const set = this.storage.setItem.bind(this.storage);
    const remove = this.storage.removeItem.bind(this.storage);
    this.storage.setItem = (k, v) => {
      set(k, v);
      this.onChange?.();
    };
    this.storage.removeItem = (k) => {
      remove(k);
      this.onChange?.();
    };
    this.db.onCommit = () => this.onChange?.();
    vi.stubGlobal("localStorage", this.storage);
    vi.stubGlobal("navigator", { locks: this.locks });
  }

  /** What a crash right now would leave behind. */
  capture() {
    const ls = new Map<string, string>();
    for (let i = 0; i < this.storage.length; i++) {
      const k = this.storage.key(i)!;
      ls.set(k, this.storage.getItem(k)!);
    }
    return { ls, db: new Map([...this.db.data].map(([n, m]) => [n, new Map(m)])) };
  }

  static restore(state: ReturnType<Browser["capture"]>): Browser {
    const b = new Browser();
    for (const [k, v] of state.ls) b.storage.setItem(k, v);
    b.db.data = new Map([...state.db].map(([n, m]) => [n, new Map(m)]));
    return b;
  }

  /**
   * A new tab: its own modules and listeners, loaded from what is saved. `early`
   * runs while it is still loading, as a component's first effect can.
   */
  async openTab(early?: (store: typeof import("@/store/useStore").useStore) => void) {
    const listeners = new Map<string, ((e: unknown) => void)[]>();
    const add = (type: string, fn: (e: unknown) => void) => listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    const view = {
      visibilityState: "visible",
      activeElement: null as { tagName: string; blur(): void } | null,
      hasFocus: () => true,
      addEventListener: add,
      removeEventListener: () => {},
      documentElement: { dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} } },
    };
    const conn = this.db.connect();
    vi.resetModules();
    vi.stubGlobal("window", { addEventListener: add, removeEventListener: () => {} });
    vi.stubGlobal("document", view);
    vi.stubGlobal("indexedDB", conn.indexedDB);
    const persistence = await import("@/store/persistence");
    const pads = await import("@/store/pads");
    const readOnly = await import("@/lib/readOnly");
    const { useStore } = await import("@/store/useStore");
    early?.(useStore);
    await vi.waitFor(() => {
      if (!useStore.persist.hasHydrated()) throw new Error("still loading");
    });
    const notices: import("@/store/persistence").TabNotice[] = [];
    persistence.onTabNotice((n) => notices.push(n));
    running.push(() => {
      conn.tab.closed = true;
      persistence.haltForTests();
    });
    const sync = await import("@/lib/sync");
    const syncApply = await import("@/lib/syncApply");
    const baseline = await import("@/lib/syncBaseline");
    const state = () => useStore.getState();
    /** As the footer hands it to Sync. */
    const port = {
      getDoc: () => state().doc,
      applyPulled: (d: StoryDoc) => state().replaceDoc(d),
      foldRecords: (d: Pick<StoryDoc, "pace" | "proofread">) => {
        state().mergePace(d.pace);
        state().mergeProofread(d.proofread);
      },
    };
    const fire = (type: string, e: unknown = {}) => listeners.get(type)?.forEach((fn) => fn(e));
    return {
      persistence,
      sync,
      syncApply,
      baseline,
      port,
      readOnly,
      useStore,
      view,
      notices,
      state,
      fire,
      doc: () => state().doc,
      prose: (chId: string, d: StoryDoc = state().doc) => d.chapters.find((c) => c.id === chId)?.manuscript,
      type: (chId: string, text: string) => state().setManuscript(chId, text),
      save: () => persistence.saveNow(),
      drop: conn.drop,
      /** This tab's database connection: how often it was opened, and ways to refuse it. */
      conn: conn.tab,
      /** Hear that another tab saved, and wait for it to be taken in. */
      hear: async () => {
        await vi.waitFor(
          async () => {
            persistence.otherTabSaved();
            await persistence.settle();
          },
          { timeout: 3000 }
        );
      },
      /** The browser dies: nothing runs, not even the unload handler. */
      kill: () => {
        conn.tab.closed = true;
        persistence.haltForTests();
        this.locks.release(`estoria-tab:${pads.TAB_ID}`);
      },
      /** The page goes away: the unload handler runs, nothing async after it. */
      close: () => {
        conn.tab.closed = true;
        fire("beforeunload");
        persistence.haltForTests();
        this.locks.release(`estoria-tab:${pads.TAB_ID}`);
      },
    };
  }

  /** The projects a tab opened now would see. */
  async reload() {
    return this.openTab();
  }
}

export type Tab = Awaited<ReturnType<Browser["openTab"]>>;
