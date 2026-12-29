/**
 * Who wrote each crash-pad entry, and over what. The pads themselves
 * (`store/prose.ts`, `store/projects.ts`) keep their keys and plain strings, so
 * an older build reads them as before; this is kept beside them.
 *
 * It answers one question on the way back in: has the saved copy moved since
 * this entry was written? If another tab saved something else there, laying the
 * entry over it would undo that tab's work, so both are kept instead.
 */

const OWNERS_KEY = "estoria:pad-owner:v1";
/** Entries another tab's write would have replaced in a pad. */
const SPILL_KEY = "estoria:pad-spill:v1";
const BASES_KEPT = 20;

/** This page load. Another tab, and this one after a reload, get another. */
export const TAB_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export interface PadOwner {
  tab: string;
  /** Hashes of what may be saved under the entry without anyone else having written there. */
  bases: string[];
}

export interface PadEntry {
  key: string;
  value: string;
  owner?: PadOwner;
}

/** FNV-1a. Telling "the same text" from "not", not security. */
export function padHash(s: string | undefined): string {
  if (s === undefined) return "-";
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return `${s.length}:${(h >>> 0).toString(36)}`;
}

function read<T>(key: string, empty: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : empty;
  } catch {
    return empty;
  }
}

function write(key: string, value: object): void {
  try {
    if (Object.keys(value).length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A full quota: the pad write beside this one is the one that matters.
  }
}

export const padOwners = (): Record<string, PadOwner> => read(OWNERS_KEY, {});
export const spilled = (): PadEntry[] => read<PadEntry[]>(SPILL_KEY, []);

/**
 * Call before writing `entries` into a pad. `pad` is what the pad holds now,
 * `saved` what this tab last saw stored, and `name` tells the two pads' keys apart.
 */
export function ownPads(
  entries: Map<string, string>,
  pad: Record<string, string>,
  saved: (key: string) => string | undefined,
  name: (key: string) => string
): void {
  if (entries.size === 0) return;
  const owners = padOwners();
  let spill = spilled();
  let spilt = false;
  for (const [key, value] of entries) {
    const at = name(key);
    // What this tab moved aside or had moved aside before is older than this.
    const older = (e: PadEntry) => e.key === at && e.owner?.tab === TAB_ID;
    if (spill.some(older)) {
      spill = spill.filter((e) => !older(e));
      spilt = true;
    }
    const owner = owners[at];
    const before = pad[key];
    const mine = owner?.tab === TAB_ID;
    if (before !== undefined && !mine && before !== value) {
      spill.push({ key: at, value: before, ...(owner ? { owner } : {}) });
      spilt = true;
    }
    const bases = new Set(mine ? owner.bases : []);
    bases.add(padHash(saved(key)));
    // This tab's earlier entry may have landed without being cleared.
    if (mine && before !== undefined) bases.add(padHash(before));
    owners[at] = { tab: TAB_ID, bases: [...bases].slice(-BASES_KEPT) };
  }
  write(OWNERS_KEY, owners);
  if (spilt) write(SPILL_KEY, spill);
}

/** Entries this tab has taken in: they are its own to rewrite from here. */
export function claimPads(entries: { entry: PadEntry; saved: string | undefined }[]): void {
  if (entries.length === 0) return;
  const owners = padOwners();
  for (const { entry, saved } of entries) {
    const bases = new Set([...(entry.owner?.bases ?? []), padHash(saved)]);
    owners[entry.key] = { tab: TAB_ID, bases: [...bases].slice(-BASES_KEPT) };
  }
  write(OWNERS_KEY, owners);
}

/**
 * Say of entries left by a build that didn't what they were written over: what
 * is saved there now. `saved` answers for one key, or null to leave it alone.
 */
export function signPads(saved: (key: string) => { over: string | undefined } | null, padKeys: string[]): void {
  const sign = (key: string): PadOwner | null => {
    const at = saved(key);
    return at && { tab: "", bases: [padHash(at.over)] };
  };
  const owners = padOwners();
  let signed = false;
  for (const key of padKeys) {
    const owner = owners[key] ? null : sign(key);
    if (owner) {
      owners[key] = owner;
      signed = true;
    }
  }
  if (signed) write(OWNERS_KEY, owners);
  const spill = spilled();
  const next = spill.map((e) => {
    const owner = e.owner ? null : sign(e.key);
    return owner ? { ...e, owner } : e;
  });
  if (next.some((e, i) => e !== spill[i])) write(SPILL_KEY, next);
}

export function disownPads(names: Iterable<string>): void {
  const owners = padOwners();
  for (const n of names) delete owners[n];
  write(OWNERS_KEY, owners);
}

export function dropSpilled(done: PadEntry[]): void {
  if (done.length === 0) return;
  write(
    SPILL_KEY,
    spilled().filter((e) => !done.some((d) => d.key === e.key && d.value === e.value))
  );
}

/** `apply` it over the saved copy, `drop` it as already there, or keep `both`. */
export function judgePad(entry: PadEntry, saved: string | undefined): "apply" | "drop" | "both" {
  if (entry.value === saved) return "drop";
  // Written by a build that didn't say: trusted, as it always was.
  if (!entry.owner) return "apply";
  return entry.owner.bases.includes(padHash(saved)) ? "apply" : "both";
}
