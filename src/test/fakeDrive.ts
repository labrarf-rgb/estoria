import type { DriveApi, DriveFile } from "@/lib/drive";
import { FOLDER_MIME } from "@/lib/drive";
import { DriveOfflineError, DriveRequestError } from "@/lib/driveErrors";

/**
 * An in-memory Google Drive with the behaviors DriveFolder's rules exist for:
 * revisions that move on every write, a trash, names that aren't unique, and
 * creates that can fail after landing. Tests only.
 */

interface StoredFile extends DriveFile {
  content: string;
  createdOrder: number;
  /** Every content write, oldest first; the last is the live content. */
  history: Array<{ id: string; content: string; modifiedTime: string; kept?: boolean }>;
}

export class FakeDrive {
  files = new Map<string, StoredFile>();
  /** Every call, in order, e.g. "update:f3". */
  calls: string[] = [];
  private nextId = 1;
  private nextRev = 1;
  private clock = Date.UTC(2026, 9, 11, 9, 0, 0);
  /** One-shot failure for the next create: "landed" = it reached Drive but the reply was lost. */
  failNextCreate: "landed" | "lost" | null = null;
  /** Runs inside `get`, before it answers: lets a test have "another device" write mid-sync. */
  beforeGet: ((id: string) => void) | null = null;

  /**
   * One entry per upload try. "lost": it never arrived. "landed": it did, and
   * the reply was lost.
   */
  uploads: Array<"ok" | "lost" | "landed"> = [];
  /** Another device saving after the last check and before our content lands. */
  beforeLanding: ((id: string) => void) | null = null;
  /** The same just after it lands, before the reply. */
  afterLanding: ((id: string) => void) | null = null;
  /** Drive can't be reached. */
  down = false;
  /** Listing versions fails: "offline" for now, or "refused" (403). */
  failRevisions: "offline" | "refused" | null = null;
  /** Handing over an older version is refused. */
  refuseVersions = false;
  newestFirst = false;
  /** How long each call takes, in ms, by the API method's name. Half before it reaches Drive, half after. */
  delay: ((call: string) => number) | null = null;

  private tick(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  private meta(f: StoredFile): DriveFile {
    const { content: _c, createdOrder: _o, history: _h, ...m } = f;
    return { ...m };
  }

  /** Put a file in Drive the way another device or the Drive website would. */
  put(parent: string, name: string, content: string, mimeType = "application/json"): string {
    const id = `f${this.nextId++}`;
    const rev = `r${this.nextRev++}`;
    const modifiedTime = this.tick();
    this.files.set(id, {
      id,
      name,
      parents: [parent],
      mimeType,
      trashed: false,
      content,
      headRevisionId: rev,
      modifiedTime,
      createdOrder: this.nextId,
      history: [{ id: rev, content, modifiedTime }],
    });
    return id;
  }

  /** Another device writes new content to an existing file (a new revision). */
  writeExternally(id: string, content: string): void {
    const f = this.files.get(id)!;
    f.content = content;
    f.headRevisionId = `r${this.nextRev++}`;
    f.modifiedTime = this.tick();
    f.history.push({ id: f.headRevisionId, content, modifiedTime: f.modifiedTime });
  }

  private reach(): void {
    if (this.down) throw new DriveOfflineError();
  }

  folder(name = "Estoria"): string {
    return this.put("root", name, "", FOLDER_MIME);
  }

  live(parent: string): StoredFile[] {
    return [...this.files.values()].filter((f) => !f.trashed && f.parents?.includes(parent));
  }

  named(parent: string, name: string): StoredFile[] {
    return this.live(parent).filter((f) => f.name === name);
  }

  api(): DriveApi {
    const files = this.files;
    const self = this;
    const api: DriveApi = {
      async list({ parent, name, folders }) {
        self.calls.push(`list:${name ?? "*"}`);
        self.reach();
        return self
          .live(parent)
          .filter((f) => (name === undefined || f.name === name) && (!folders || f.mimeType === FOLDER_MIME))
          .map((f) => self.meta(f));
      },
      async findFolders(name) {
        return [...files.values()]
          .filter((f) => !f.trashed && f.mimeType === FOLDER_MIME && f.name === name)
          .map((f) => self.meta(f));
      },
      async get(id) {
        self.calls.push(`get:${id}`);
        self.reach();
        self.beforeGet?.(id);
        const f = files.get(id);
        return f ? self.meta(f) : null;
      },
      async download(id) {
        self.calls.push(`download:${id}`);
        self.reach();
        const f = files.get(id);
        if (!f) throw new Error(`no file ${id}`);
        return f.content;
      },
      async createFolder(name, parent) {
        self.calls.push(`createFolder:${name}`);
        const id = self.put(parent ?? "root", name, "", FOLDER_MIME);
        return self.meta(files.get(id)!);
      },
      async create(parent, name, text) {
        self.calls.push(`create:${name}`);
        self.reach();
        const fail = self.failNextCreate;
        self.failNextCreate = null;
        if (fail === "lost") throw new DriveOfflineError();
        const id = self.put(parent, name, text);
        if (fail === "landed") throw new DriveOfflineError();
        return self.meta(files.get(id)!);
      },
      // Retries as `createDrive` does: up to five tries, `recheck` before each one after the first.
      async update(id, text, recheck?: () => Promise<void>) {
        for (let attempt = 0; attempt < 5; attempt++) {
          if (attempt) await recheck?.();
          self.calls.push(`update:${id}`);
          self.reach();
          const how = self.uploads.shift() ?? "ok";
          if (how === "lost") continue;
          self.beforeLanding?.(id);
          self.writeExternally(id, text);
          const reply = self.meta(files.get(id)!);
          self.afterLanding?.(id);
          if (how === "ok") return reply;
        }
        throw new DriveOfflineError();
      },
      async revisions(id) {
        self.calls.push(`revisions:${id}`);
        self.reach();
        if (self.failRevisions === "offline") throw new DriveOfflineError();
        if (self.failRevisions === "refused") throw new DriveRequestError(403, "forbidden");
        const all = files.get(id)!.history.map(({ id: rev, modifiedTime }) => ({ id: rev, modifiedTime }));
        return self.newestFirst ? all.reverse() : all;
      },
      async keepRevision(id, rev) {
        self.calls.push(`keep:${id}:${rev}`);
        self.reach();
        if (self.refuseVersions) throw new DriveRequestError(403, "forbidden");
        files.get(id)!.history.find((h) => h.id === rev)!.kept = true;
      },
      async downloadRevision(id, rev) {
        self.calls.push(`version:${id}:${rev}`);
        self.reach();
        const v = files.get(id)!.history.find((h) => h.id === rev);
        if (self.refuseVersions || !v?.kept) throw new DriveRequestError(v ? 403 : 404, "forbidden");
        return v.content;
      },
      async rename(id, name) {
        self.calls.push(`rename:${id}:${name}`);
        const f = files.get(id)!;
        f.name = name;
        return self.meta(f);
      },
      async trash(id) {
        self.calls.push(`trash:${id}`);
        files.get(id)!.trashed = true;
      },
    };
    const slowed = Object.entries(api).map(([name, call]) => [
      name,
      async (...args: unknown[]) => {
        const half = (self.delay?.(name) ?? 0) / 2;
        const wait = () => half && new Promise((r) => setTimeout(r, half));
        await wait();
        const reply: unknown = await (call as (...a: unknown[]) => unknown)(...args);
        await wait();
        return reply;
      },
    ]);
    return Object.fromEntries(slowed) as DriveApi;
  }
}
