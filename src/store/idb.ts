/**
 * The one IndexedDB database Estoria keeps at rest, and the helpers both of its
 * payload stores share.
 *
 * There are two payloads now — manuscripts (`store/prose.ts`) and images
 * (`store/images.ts`) — and they are the same idea twice: something too big to
 * sit in the ~5MB localStorage blob, lifted out before `JSON.stringify` sees it
 * and put back on load. What they must **not** be is two independent databases.
 * One open, one timeout, one availability answer: the load has to make a single
 * decision about whether the payloads behind this document are reachable, and
 * two databases would let it half-answer — reaching the prose, missing the
 * images, and saving a document that has quietly lost its covers.
 */

const DB_NAME = "estoria";
/**
 * v1 held `manuscripts` alone. v2 adds `images`. v3 adds `projects`, one story
 * map per project (`store/projects.ts`). Every upgrade is additive and guarded,
 * so a browser carrying an older database gains the new stores and keeps every
 * manuscript and picture already in it.
 */
const DB_VERSION = 3;

export const STORE_PROSE = "manuscripts";
export const STORE_IMAGES = "images";
export const STORE_PROJECTS = "projects";

let dbPromise: Promise<IDBDatabase> | null = null;
/** This page has had the database open, so it exists and holds what was read from it. */
let opened = false;
/**
 * Which database that was. Site data can be cleared while Estoria is open, and
 * another tab can then make a new one: every project this page knew is missing
 * from it, which is not the same as deleted. So each database carries a random
 * id, given when a page first opens it, and a page that has seen one id works
 * with no other. Beside the projects, where a load reads only the ids the shell
 * lists, so builds that know nothing of it pass over it.
 */
const ID_KEY = "__database-id";
/** Null: opened, but there was no room to store an id. */
let knownId: string | null = null;
/** Connections the browser has closed. */
const dropped = new WeakSet<IDBDatabase>();

/**
 * How long to wait for `indexedDB.open` before giving up on it.
 *
 * It is not enough to handle `onerror` and `onblocked`: an open can simply
 * never settle — a database left locked by an unclean shutdown, or a second
 * window (an installed app and a browser tab are two) holding it. Without a
 * bound, the load that awaits this never returns, hydration never finishes, and
 * the app sits forever on a first-launch screen over an intact document. That
 * is the failure this timeout exists to convert into an honest error.
 */
const OPEN_TIMEOUT_MS = 5000;

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const mine = new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("IndexedDB timed out"));
    }, OPEN_TIMEOUT_MS);
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      // Gone since this page opened it (site data cleared, say). An empty one in
      // its place would read as every project deleted elsewhere, and saving would
      // take them out of memory too, so this fails and they stay on screen.
      if (opened && e.oldVersion === 0) {
        req.transaction?.abort();
        return;
      }
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROSE)) db.createObjectStore(STORE_PROSE);
      if (!db.objectStoreNames.contains(STORE_IMAGES)) db.createObjectStore(STORE_IMAGES);
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) db.createObjectStore(STORE_PROJECTS);
    };
    req.onsuccess = () => {
      // Too late to be used, and left open it would block an upgrade.
      if (settled) return req.result.close();
      const db = req.result;
      // Step aside for a newer build's upgrade instead of blocking it. Builds
      // from before v3 never did this, which is why the first upgrade can still
      // be blocked by an old window — the load treats that as "unavailable".
      db.onversionchange = () => {
        db.close();
        forget(mine);
      };
      // The browser closed it: storage failed or was cleared. Never fired for `close()`.
      db.onclose = () => {
        dropped.add(db);
        forget(mine);
      };
      const refuse = (e: unknown) => {
        db.close();
        finish(() => reject(e));
      };
      identify(db).then((id) => {
        if (settled) return db.close();
        if (opened && (id === null || id !== knownId)) return refuse(new Error("The database was replaced"));
        knownId = id;
        opened = true;
        finish(() => resolve(db));
      }, refuse);
    };
    req.onerror = () => finish(() => reject(req.error));
    req.onblocked = () => finish(() => reject(new Error("IndexedDB blocked")));
  });
  dbPromise = mine;
  // A failed open is not kept either, or every later save would fail with it.
  mine.catch(() => forget(mine));
  return mine;
}

/** The database's id. Only a page's first open gives it one if it has none. */
async function identify(db: IDBDatabase): Promise<string | null> {
  const found = await new Promise<unknown>((resolve, reject) => {
    const req = db.transaction(STORE_PROJECTS, "readonly").objectStore(STORE_PROJECTS).get(ID_KEY);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (typeof found === "string") return found;
  if (opened) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_PROJECTS, "readwrite");
    const os = tx.objectStore(STORE_PROJECTS);
    let id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const req = os.get(ID_KEY);
    req.onsuccess = () => {
      // Another tab may have got here first.
      if (typeof req.result === "string") id = req.result;
      else os.put(id, ID_KEY);
    };
    tx.oncomplete = () => resolve(id);
    // A full disk must not stop the projects from being read.
    tx.onerror = () => resolve(null);
    tx.onabort = () => resolve(null);
  });
}

/** Whether these project records come from the database this page first opened, and not one emptied since. */
export const sameDatabase = (projects: Map<string, string>): boolean =>
  knownId === null || projects.get(ID_KEY) === knownId;

/** Stop using a connection, unless a newer one has already taken its place. */
function forget(which: Promise<IDBDatabase>): void {
  if (dbPromise === which) dbPromise = null;
}

/** Whether `e` says the connection went, not that the work was refused (a full disk, say). */
function connectionLost(db: IDBDatabase, e: unknown): boolean {
  if (dropped.has(db)) return true;
  const { name, message } = (e ?? {}) as Partial<DOMException>;
  // AbortError: what was under way when the browser closed the connection, which
  // is reported before `onclose`. Nothing here aborts a transaction itself. The
  // last is Safari's.
  return (
    name === "InvalidStateError" ||
    name === "AbortError" ||
    /connection to indexed database server lost/i.test(message ?? "")
  );
}

/**
 * Run `work` on the open database, and once more on a new connection if the
 * browser dropped this one. Once only: a second failure is the caller's to
 * report. Repeating is safe because every piece of work is one transaction, and
 * `writeIfUnmoved` checks again what it is about to write over.
 */
async function withDb<T>(work: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const connection = openDb();
  const db = await connection;
  try {
    return await work(db);
  } catch (e) {
    if (!connectionLost(db, e)) throw e;
    forget(connection);
    return work(await openDb());
  }
}

/**
 * Is IndexedDB usable here? Some private-browsing modes expose the API and then
 * fail to open, so this is a real open rather than a feature check.
 *
 * **When it is not, both payloads simply stay in the localStorage blob**,
 * exactly as they did before either split existed. Slower and quota-bound, but
 * never lost — a writer on a browser we cannot use IndexedDB in still keeps
 * their words and their pictures.
 *
 * That is the whole answer only for a document whose payloads were *never*
 * moved out. For one already written externally, "unavailable" does not mean
 * "there is none" — it means we cannot see it, and handing the store a doc of
 * blank chapters and missing covers would be one auto-save away from making
 * that permanent. The stored blob records which case it is (`payloadsExternal`)
 * and `persistence.getItem` refuses to load rather than guess.
 */
export async function payloadStoreAvailable(): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  try {
    await openDb();
    return true;
  } catch {
    dbPromise = null;
    return false;
  }
}

/** Both payloads key by a JSON array whose first element is the project id. */
export function projectOf(key: string): string {
  try {
    return (JSON.parse(key) as string[])[0] ?? "";
  } catch {
    return "";
  }
}

/**
 * Keys to delete: a payload we hold for a project that is still here, but for a
 * chapter, asset or book that no longer is. A payload belonging to a project
 * **absent from this snapshot is deliberately left alone** — an incomplete
 * snapshot is a bug we would rather leak a few kilobytes over than answer by
 * deleting someone's writing.
 */
export function staleKeys(live: Map<string, string>, known: Set<string>, projectIds: Set<string>): string[] {
  const out: string[] = [];
  for (const k of known) {
    if (!live.has(k) && projectIds.has(projectOf(k))) out.push(k);
  }
  return out;
}

/** Everything one store holds on this origin, keyed as that store keys it. */
export async function loadAllFrom(store: string): Promise<Map<string, string>> {
  return withDb((db) => new Promise((resolve, reject) => {
    const out = new Map<string, string>();
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (!cur) return resolve(out);
      if (typeof cur.value === "string") out.set(String(cur.key), cur.value);
      cur.continue();
    };
    req.onerror = () => reject(req.error);
  }));
}

/** Apply one batch of writes and deletes to one store, in a single transaction. */
export const writeTo = (store: string, puts: Map<string, string>, deletes: Iterable<string>): Promise<void> =>
  writeAcross({ [store]: { puts, deletes } });

/**
 * Writes and deletes across **several stores in one transaction** — all of it
 * lands or none of it does. Two callers need that rather than wanting it: the
 * one-time move of every project out of the old localStorage blob, which must
 * not leave a map without its prose, and deleting a project, which must not
 * leave prose without its map.
 */
export async function writeAcross(
  batches: Record<string, { puts?: Map<string, string>; deletes?: Iterable<string> }>
): Promise<void> {
  const stores = Object.keys(batches);
  if (stores.length === 0) return;
  await withDb((db) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    for (const [name, b] of Object.entries(batches)) {
      const os = tx.objectStore(name);
      for (const [k, v] of b.puts ?? []) os.put(v, k);
      for (const k of b.deletes ?? []) os.delete(k);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

/** One raw value, or `undefined` when the key is absent. */
export async function readFrom(store: string, key: string): Promise<string | undefined> {
  return withDb((db) => new Promise((resolve, reject) => {
    const req = db.transaction(store, "readonly").objectStore(store).get(key);
    req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : undefined);
    req.onerror = () => reject(req.error);
  }));
}

/** Several stores as they stand at one moment. */
export async function readAcross(stores: string[]): Promise<Map<string, Map<string, string>>> {
  return withDb((db) => new Promise((resolve, reject) => {
    const out = new Map(stores.map((s) => [s, new Map<string, string>()]));
    const tx = db.transaction(stores, "readonly");
    for (const name of stores) {
      const req = tx.objectStore(name).openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return;
        if (typeof cur.value === "string") out.get(name)!.set(String(cur.key), cur.value);
        cur.continue();
      };
    }
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export interface CheckedWrite {
  store: string;
  key: string;
  /** What this tab last saw there; `undefined` for nothing. */
  was: string | undefined;
  /** What to put; `undefined` deletes. */
  next: string | undefined;
}

/**
 * Write only if every key still holds what the caller last saw (or already what
 * it wants), checked and written in one transaction, so no other tab can get in
 * between. False: something moved, and nothing was written.
 */
export async function writeIfUnmoved(writes: CheckedWrite[]): Promise<boolean> {
  if (writes.length === 0) return true;
  const stores = [...new Set(writes.map((w) => w.store))];
  return withDb((db) => new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    let moved = false;
    let left = writes.length;
    for (const w of writes) {
      const req = tx.objectStore(w.store).get(w.key);
      req.onsuccess = () => {
        const now = typeof req.result === "string" ? req.result : undefined;
        if (now !== w.was && now !== w.next) moved = true;
        if (--left || moved) return;
        for (const x of writes) {
          const os = tx.objectStore(x.store);
          if (x.next === undefined) os.delete(x.key);
          else os.put(x.next, x.key);
        }
      };
    }
    tx.oncomplete = () => resolve(!moved);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}
