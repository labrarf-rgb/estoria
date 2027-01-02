# Estoria — Specs

> Living document. This is the source of truth for what Estoria **is**, how it's
> built, and why — the current state, not the history. **Read this first.**
>
> Update it in the same session a decision is made or a feature lands: §4 for
> feature status, §9 for the fix backlog. The dated record of what happened when
> lives in [`SESSIONS.md`](SESSIONS.md) — appending there is not a substitute for
> updating the section above that the change made stale.
>
> **§§1-9 describe what Estoria is and what was decided. §10 is a *proposal* and
> describes nothing that exists** — it is parked analysis to revisit, and must not
> be read as current state or as a commitment.

---

## 1. What Estoria is

**Where a writer maps a story and writes it.** Authors arrange chapters on an
infinite canvas, map the scenes inside each chapter, track characters and worldbuilding, and write the manuscript
itself, with the map and the phone reading the same file. Since 2026-10-04 the
same tools also serve **a single piece with no chapters** (a short story, an
essay, a poem); see "Single piece" below.

It is the **whole workflow**, not a planning front-end for some other editor:
there is no third-party integration and none is planned (§7). The reach beyond
this browser is the **Android companion app** over one shared project file in the
user's Google Drive folder (§8).

It feels like a calm, papery desk tool (warm palette, serif display type), not a
flashy SaaS app. The aesthetic and full feature set come from the original design
prototype in [`Story Mapping WebApp Prototype/`](../Story%20Mapping%20WebApp%20Prototype%20/)
(`Estoria.dc.html` + screenshots) — that folder is the **design reference**, kept
for visual ground-truth. It is a static design-tool export and is **not** the
running app.

### Core concepts

- **Chapter** — a card on the board: number, act, status, title, summary, word
  count, the characters in it, an ordered list of **scenes**, and pinned refs.
  **Click a card to open it** (drag still drags; a press that doesn't move is a
  click).
- **Scene** — a beat inside a chapter. Consecutive scenes are joined by a
  **connector**, a plain line that shows order only. Connectors were once typed
  `therefore` / `but` / `and` (the "but / therefore" method); the web app
  dropped the labels on 2026-10-13 (see "Connector labels dropped" in §4).
- **Chapter link** — a connector between two chapters on the board.
- **Character / World entry** — rich reference records.
- **Relationship** — how two characters relate: a kind (from the project's own
  editable list), the writer's label, how each sees the other, and notes. One
  record per pair, in the series bible beside characters. Edited in the
  character window; drawn on the Characters drawer's **Chart** view, where
  characters can be dragged and stay where they're put.
- **Asset** — a shared, book-level **note, image or to-do list** in one pool,
  linkable ("pinned") into any number of chapters and world entries. Each surface
  keeps its **own pin order**, independent of the library's order.
- **Archived** (characters, world entries and assets alike, schema v8) — retired
  from its roster/library and from every picker, so nothing new can be attached
  to it, while **everything already attached to it is kept**. The chapter still
  casts the character, still references the world entry, still pins the note;
  those attachments render dimmed and marked "Archived". Restoring is therefore
  always lossless, which is what makes archiving a low-stakes move rather than a
  soft delete. ⚠️ Under v6/v7 archiving an asset *unpinned it everywhere first* —
  the opposite rule; see §9 and the "Archive / restore (history)" row in §4.
- **Manuscript** — a chapter's **prose**, written inside the chapter modal.
  Markdown, one string per chapter. This is not an editor with a map beside it;
  it is the map with a place to write inside it, and the point is seeing your
  beats while you draft. The beats sit **beside** the prose as a guide — they do
  not divide it (see §4, "The beats are a guide, not a structure").
- **Series** — optional multi-book planning layer above the current book, with its
  own story-map (books as cards) and timeline. Navigated via a header breadcrumb.
- **Draft / version** — **per book**: each book has its own named versions, and
  each version is a **standalone fork** of the whole board (chapters, scenes,
  connectors, statuses, notes, layout). Creating a version deep-copies the
  current one; edits never leak between versions. The series bible (characters/
  world/assets) stays shared. The version selector is hidden on the series map.
- **Main version** — the version a book treats as canonical, held in
  `mainDraftId` (v7). It is a **movable marker, not an id**: the star in the
  version menu moves it, and `MAIN_DRAFT_ID` is only the seed value. The starred
  version sorts first in the menu, can't be deleted, and is where deleting the
  version you're on drops you. Nothing else follows it — export, Sync, and the
  toolbar word count all track the version you're *viewing*, and `+ Add version`
  forks the board you're reading rather than the starred one.
- **Project** — an independent `StoryDoc` (a single piece, a standalone book, or
  a whole series). Multiple projects live side by side in a library; you switch,
  create, delete, and merge them.
- **Single piece** (`form: "piece"`, 2026-10-04) — one work with no chapters: a
  short story, an essay, a poem, or other. Underneath it is **one chapter that is
  never shown as a chapter**, so it has every chapter feature (scene flow,
  manuscript, cast, world, notes, pins, versions) and changing form moves
  nothing. It has no board: it opens as a page, switched between **Map** and
  **Write** with the same tabs, in the same place, as a chapter's Scene flow /
  Manuscript. Its **kind** is a label that names the parts (scenes, sections,
  stanzas, parts) and sets defaults (a poem keeps line breaks), and does not
  change which features exist, with one exception: only a short story is offered
  templates (§4 "Short story templates"). **Its connectors are always plain
  lines.** See `lib/piece.ts`.
- **Anthology** (`form: "anthology"`, 2026-11-21)
  — a standalone book whose chapters are **pieces that keep their own form**:
  each has its own `kind`, `keepLineBreaks` and optional `section` on the
  chapter, read only in an anthology (a regular book never reads them). Board
  of piece cards in section bands; a piece opens as a page like a single piece.
  See `lib/anthology.ts` and [`PLAN-anthology.md`](PLAN-anthology.md).
- **Change of form** — piece → book or anthology (Expand), standalone book →
  piece (Turn into single piece), standalone book ↔ anthology (Make this an
  anthology / Make this a book), a piece in or out of an anthology (Bring in /
  Make its own project), book → series (Make this a series, or Merge). **Each saves a
  copy first**: a **saved copy** is an ordinary project marked `savedCopy`,
  listed apart under Projects › Saved copies. Opening one as a project is how a
  change is walked back; nothing stays linked to its copy, so no change is ever
  blocked.

---

## 2. Tech decisions (and why)

| Decision | Choice | Why |
| --- | --- | --- |
| Build tool | **Vite 6** | Fast dev loop, first-class TS, simple config. |
| UI | **React 19 + TypeScript** | Prototype is already React-shaped; types keep the document model honest. |
| State | **Zustand 5** (`persist`) | One store maps cleanly onto the single document model; far less boilerplate than Context/reducers for this much shared, frequently-mutated state. |
| Styling | **Tailwind v4 + CSS variables** | The prototype's design tokens already exist as CSS custom properties; Tailwind v4 consumes them via `@theme`, so we keep the exact look and get utilities for the static chrome. Theming is a `data-theme` attribute swap. |
| Canvas | **DOM + SVG** (not `<canvas>`) | Cards are positioned divs on a transformed world layer; connectors are an SVG path layer. Text stays crisp, selectable, accessible. |
| Persistence | **Local-first**, behind a `StorageAdapter` | Auto-save to the browser + explicit file/markdown export. A cloud backend can be added later by implementing the same adapter — no UI/store changes. |

### Persistence architecture (the growth path to cloud)

Everything hinges on two seams so we can grow from local → cloud incrementally:

1. **One serializable document** — [`StoryDoc`](../src/types.ts) is plain JSON with
   a `schemaVersion`. It's exactly what we auto-save, what the user exports as a
   `.estoria.json` file, and what a server would persist.
   **The document is always whole above the at-rest layer.** Manuscripts
   ([`store/prose.ts`](../src/store/prose.ts)) and pictures
   ([`store/images.ts`](../src/store/images.ts)) are lifted into IndexedDB on
   the way *into* localStorage and put back on the way out, so the store, every
   export, Sync and the Android contract still see one document with its prose
   and its images inline.
   **Each project's map is its own IndexedDB record** (added 2026-10-07,
   [`store/projects.ts`](../src/store/projects.ts)). localStorage keeps only a
   small shell — prefs, which project is open, the project list — so no project
   shares a quota with another, and one that will not load is set aside rather
   than taking the library with it. See the layout table below.
2. **`StorageAdapter`** — [`src/store/persistence.ts`](../src/store/persistence.ts)
   defines `load()` / `save()`. v1 ships `LocalStorageAdapter`. Cloud later =
   write a new adapter against the same interface + swap `activeAdapter`.

What cloud adds later (and only then do we pay for it): **auth** and
**multi-device sync / conflict resolution**. Starting local does not lock us out.

**Decided 2026-07-01:** the cloud backend is the user's **own Google Drive**
(`GoogleDriveStorageAdapter`), with **Sign in with Google** for auth — see §8.
**As built (2026-10-11), Drive is not a storage adapter:** it is a `SyncFolder`
under Sync, and the browser store stays the only working copy (§8 "Google Drive
sync (as built)"). The per-project adapter below stands on its own merits.
The seam is ready for it: since Session 20 both reads and writes go through
`activeAdapter` (async rehydrate, single debounced write path, save failures
surfaced in the footer). Since 2026-10-07 the adapter is **per project**
(`loadShell` / `saveShell`, `loadProjects` / `saveProjects`), which is the shape
a Drive adapter implements — one file per project.

**At rest (2026-10-07):**

| Where | Key | Holds |
| --- | --- | --- |
| localStorage | `estoria:shell:v2` | prefs, `activeProjectId`, `projectIds[]`, zustand `version`, `quarantined[]` |
| localStorage | `estoria:map-pad:v1` | crash pad: maps with a write in flight (`beforeunload` is sync, IndexedDB is not) |
| localStorage | `estoria:prose-pad:v1` | the same, for prose |
| localStorage | `estoria:store:v1` | after migration, a non-JSON tombstone; before it (or with no IndexedDB), the old single blob |
| localStorage | `estoria:device:v1` | this browser's Pace word-log key, `web-xxxxxx` (2026-10-29). The log itself is in the document (`StoryDoc.pace`); losing this key only starts a new cell, old cells still count |
| IndexedDB `estoria` v3 | `projects` | one map per project (prose and pictures lifted out), plus keys that start with `__`, which are not projects: `__legacy-backup:<ms>` from the migration, `__database-id` (2026-12-28, below), and the kept copies `__unreadable:<id>:<ms>` (the damaged record, or an empty string if there was none) with `__unreadable-text:<id>:<ms>` (that project's manuscripts and pictures) |
| IndexedDB `estoria` | `manuscripts`, `images` | unchanged |

- **Writes:** only projects whose map changed are stringified and written —
  usually just the open one. Pad first, shell, then IndexedDB; the pad entry is
  cleared once its write lands.
- **Longest wait for a save (2026-12-28):** a save waits for a pause in typing,
  but never longer than 2 s for prose or 5 s for the map, so nonstop typing is
  still saved.
- **Lost database connection (2026-12-28):** if the browser drops the IndexedDB
  connection, the next read or write opens it again and is tried once more. If
  that fails too, the save error shows as before.
- **Deletes:** a project leaves storage only when the last shell listed it and
  the snapshot holds it nowhere (`deleteProject`); its map, prose and pictures
  go in one transaction.
- **Migration:** on the first load after the update — every record, prose and
  picture plus a backup of the old blob in one transaction, then the shell,
  then the tombstone. Any failure leaves the old blob as what the next load
  reads, and that session saves the old way.
- **A project that will not load** is copied aside with its manuscripts, its
  pictures and any crash pad text, and listed under "Couldn't be read" in the
  Projects modal (download its data / remove); the others load. Only if every
  one fails does Recovery show (`projects-unreadable`). It is tried again at
  every load.
- **Kept copies (2026-12-28):** the copies decide what is listed, not
  `quarantined[]`: a load lists any copy the list has lost. A save that would
  write over stored data this tab never loaded (a backup opened under a listed
  project's id) first checks that a copy holds it, and if not makes one in the
  same transaction. With no room for it, that project isn't saved and the others
  are. A copy goes when the writer removes it, or when the project opens with
  the same record, writing and pictures. A copy that is damaged itself counts
  as holding nothing: a new one is made, and only the writer removes the old.
- **A listed project with no record** opens from the crash pad if the pad holds
  its whole map. Otherwise the pad's text goes into its copy. A project opened
  this way forgets what it last agreed with its synced file, so Sync asks before
  it writes.
- **Database id (2026-12-28):** `__database-id` is a random id, given when a page
  first opens the database. A page that has seen one id works with no other: if
  site data is cleared while Estoria is open, its projects stay on screen and
  saving fails with an error, where the empty database would have read as every
  project deleted. If there was no room to store an id, this check is off.
- **The tombstone is not JSON on purpose:** a stale build (cached service
  worker, un-updated installed app) would otherwise take a doc-less blob for a
  first launch and save the sample story. Unparseable, it shows that build's
  Recovery screen and writes nothing.
- **No IndexedDB** (some private windows): the old single-blob path, unchanged.

### Several tabs, one saved copy (2026-12-27)

Each tab holds whole projects in memory and they share one saved copy, so a save
is never a plain write. [`store/persistence.ts`](../src/store/persistence.ts)
writes only if every key still holds what this tab last saw, checked and written
in one IndexedDB transaction (`writeIfUnmoved`), inside a Web Lock
(`estoria-save`; a Sync takes its own lock first, never the reverse). If the copy
moved, nothing is written: the tab reads it, merges three ways
([`store/tabMerge.ts`](../src/store/tabMerge.ts)) and tries again.

- **The merge:** what one side changed is taken, record by record and field by
  field; Pace and marks merge as in Sync; books and versions line up by id, so
  tabs may look at different ones; editing beats deleting. Where both wrote the
  same thing, this tab's stays and the other copy is kept whole under Projects →
  Saved copies ("Written in another tab", `savedCopy.reason: "tabs"`, never
  trimmed or counted), with a notice that stays until closed.
- **Versions and books** are listed exactly when their board is there
  (`listed`). One written in while another tab deleted it stays listed when the
  writing tab saves last; when the deleting tab saves last it goes, and the
  writing is in the saved copy. One renamed, or marked main, stays either way.
- **The other version is saved first.** Before a tab moves what it holds as
  saved, the copy's record, words and pictures go down in one transaction and it
  is listed (`secure`). If that fails nothing is written over, a Sync stops with
  a message, and the retry reuses the same copy. A load also lists any
  "Written in another tab" record the list lost in a browser crash.
- **What counts as "the same thing":** text, lists and groups of settings. A
  single number or on/off value changed in both tabs takes the saving tab's,
  with no copy and no notice.
- **A new chapter's text** is saved only together with the record that names
  it, so no tab can find it unnamed and clear it.
- **An idle tab** picks changes up on the `storage` event, and on focus, visible
  and `pageshow` for a frozen one. It waits while it has anything unsaved, had a
  keystroke in the last 2s, is composing text, or holds a focused one-line field.
  View, open chapter, scroll and caret stay. Picking up writes nothing. The
  caret is put back in the same step as the new text (`lib/keepCaret.ts`), beside
  the same words, and its line stays at the same height on screen if in view.
- **Closing a tab** is synchronous and takes no lock: it writes only the crash
  pads. `estoria:pad-owner:v1` (beside the pads, which keep their keys and
  format) records who wrote each entry and over what. An entry is laid over the
  saved copy only if that hasn't changed; otherwise both are kept. One tab's
  pad write never discards another's (`estoria:pad-spill:v1`). Two closed tabs
  that wrote the same thing are both kept; text for a chapter deleted elsewhere
  meanwhile goes into a copy, titled "From a closed tab".
- **Sync** first takes in other tabs' saves, and records a copy as agreed only
  once this browser has saved it (`record` in `lib/sync.ts`), so a crash after a
  pull or push can't bring older text back.
- **Not covered:** a tab still running an older build saves as before. The old
  single-blob layout (no IndexedDB) merges on save but has no idle pickup.
  Where the move to separate records could not finish, the blob layout has
  IndexedDB but neither check nor merge: an older tab overwrites, as before.
  A project deleted in one tab stays if another has it open.
- Tests: `store/tabs.test.ts`, `lib/crash.test.ts`, with the two-tab browser in
  `src/test/browser.ts`.

### The load lock (added 2026-08-11)

**Nothing is written until a load has said what is already there.** One
invariant, and it is the one that makes every other storage failure survivable.

The hazard it closes: since the manuscripts moved to IndexedDB, reading the
store is **asynchronous** — an IndexedDB open plus a full cursor read before
`getItem` answers — so zustand's persist middleware hydrates asynchronously and
the store holds its defaults until it lands. Those defaults are the sample story
and `onboarded: false`, which is to say **the first-launch chooser, rendered
over a document that exists**, with two buttons that replace it. A load that
fails, hangs, or has merely not finished yet all arrive on screen as "you have
no work here."

Three parts, in `store/persistence.ts` unless noted:

- **`writesArmed`.** `flushMap`, `flushProse` and `setItem` all no-op until a
  load reaches a definite answer. A first launch with genuinely nothing stored
  counts as definite and arms; every failure does not, and the Footer says
  auto-save is paused rather than showing "Saving…" forever. `armWrites()` is
  the reader's explicit override, from the recovery screen only.
- **`null` means absent, and nothing else.** `LocalStorageAdapter.load` no
  longer swallows throws. A failed read, an unparseable blob and an unreachable
  prose store are each a `LoadFailure` with its own wording, not a shrug that
  looks like a new user.
- **The hydration gate** (`store/hydration.ts`). `Welcome` renders only once
  persist has finished *and* the load succeeded; `Recovery` renders when it did
  not. Kept outside the store deliberately — marking it in state would be a
  state change, which persist answers with a write of the state we have only
  just finished reading.
- **A way out that destroys nothing.** When the chooser does come up over a
  document that has work in it, "Keep working on this" leads, naming the project
  and its size. Reaching that state means something is off — nothing sets
  `onboarded: false` over real work — but "we are confused, pick which way to
  destroy it" is not a question to ask a writer. The two replacing options stay,
  behind confirms.
- **A confirm that tells you to save first has to carry the save.**
  `ConfirmRequest.extraAction` renders beside the choice and does not answer it,
  so the dialog stays open. `guardReplace` uses it for "Download a copy".
  Without it the advice was unfollowable: the welcome screen is a full-screen
  overlay, and the File menu it was pointing at is underneath it.

**`proseExternal`.** The stored blob records whether its manuscripts were lifted
into IndexedDB. Without it, a doc with no inline prose is ambiguous between "has
none" and "its prose is somewhere we currently cannot read", and loading the
second shows every chapter blank and is one auto-save from making that true.
Absent on older blobs, which read as `false` and still carry prose inline.

**Durable storage** (`lib/storageDurability.ts`). Browser storage defaults to
the *best-effort* bucket, which the browser may clear under disk pressure —
silently, and taking localStorage and IndexedDB together, which from inside the
app is indistinguishable from a first launch. `navigator.storage.persist()` is
requested at startup; the answer is reported in About, because "best effort"
means the Sync folder and exports are not optional.

---

## 3. Project layout

```
estoria/
├─ index.html                 # Vite entry: Google Fonts, icons, manifest, theme-color
├─ vite.config.ts             # React + Tailwind plugins, "@/" alias, build-info +
│                             #   version.json plugins (§ Session 42)
├─ tsconfig*.json             # app + node TS projects
├─ public/                    # copied verbatim into dist/ — manifest.webmanifest,
│                             #   sw.js, and the generated icons (5 PNGs, favicon.svg)
├─ art/icon*.svg              # the icon masters (108 adaptive artboards, also drawn
│                             #   for Android). Outside public/ so they aren't served
├─ scripts/make-icons.sh      # `npm run icons`: regenerate the icons from art/
├─ scripts/deploy.sh          # `npm run deploy`: build → portfolio repo → verify live
├─ auth-server/               # Drive sign-in broker for auth.labrarf.com (own package,
│                             #   no deps, `npm test` there; deployed on its own, never
│                             #   by `npm run deploy`). See its README + PLAN-drive-sync.md
├─ docs/SPECS.md              # ← you are here: current state, §§1-9
├─ docs/SESSIONS.md           # dated session log (history; §N refs point here)
├─ docs/archives/            # closed records — read for background, don't work from
│  ├─ REVIEW-FINDINGS.md     #   3 code reviews + 1 task brief, all items closed
│  ├─ manuscript-mode-brainstorm.md  # why manuscript mode is shaped as it is:
│  │                         #   the rejected alternatives, kept after the build
│  │                         #   brief itself was folded into §4 and deleted
│  └─ manuscript-mode-v3-repositioning.md  # the v3 rename, closed
├─ Story Mapping WebApp Prototype/   # design reference (not built on)
└─ src/
   ├─ main.tsx                # React root
   ├─ App.tsx                 # layout: Toolbar + Board + Footer + overlays; theme effect
   ├─ index.css               # Tailwind import + design tokens (@theme)
   ├─ types.ts                # StoryDoc and all model types  ← single source of truth
   ├─ vite-env.d.ts           # Window.__ESTORIA_BUILD__ typing
   ├─ data/
   │  ├─ sampleStory.ts       # "The Drowned Map" default document
   │  └─ emptyStory.ts        # blank document for a new project
   ├─ store/
   │  ├─ useStore.ts          # Zustand store: doc + UI state + all actions
   │  ├─ persistence.ts       # StorageAdapter (per project), the two-stream save (shell ->
   │  │                       #   localStorage, maps + payloads -> IndexedDB), the one-time
   │  │                       #   migration, quarantine, the load lock + LoadFailure,
   │  │                       #   normalizeDoc, save-status, file I/O
   │  ├─ projects.ts          # one IndexedDB record per project map + the map crash pad
   │  ├─ hydration.ts         # has persist finished reading the store back, and did it
   │  │                       #   succeed — what Welcome/Recovery gate on (§2 "load lock")
   │  ├─ idb.ts               # the one IndexedDB database both payloads share: open with
   │  │                       #   timeout, availability, stale-key rule, raw read/write
   │  ├─ prose.ts             # manuscripts at rest: the doc split/merge and the
   │  │                       #   synchronous crash pad
   │  └─ images.ts            # pictures at rest: the same split/merge for asset `src`
   │                          #   and book `coverSrc` (no pad — see flushImages)
   ├─ lib/
   │  ├─ look.ts              # theme mode (Light / Dark / Auto by the clock) and the
   │  │                       #   background scene per theme, Shuffle and pairing. Pure.
   │  ├─ layout.ts            # board layout, auto-arrange, fit-to-content, scene grids
   │  ├─ sceneFit.ts          # SCENE_TEXT_MAX + measured card capacity: how wide a
   │  │                       #   timeline scene card must be to show its text whole
   │  ├─ markdown.ts          # *map* export builder (markdown), import prompt + parser
   │  ├─ manuscript.ts        # prose: markdown block parsing, word count
   │  ├─ manuscriptExport.ts  # *prose* export: .md / .txt / .docx in the Page setup
   │  │                       #   format (standard manuscript, or a book interior)
   │  ├─ pages.ts             # page count: Page setup formats (presets), Times
   │  │                       #   metrics, the one page estimator, markers. Pure
   │  ├─ author.ts            # author details: byline + title-page contact block,
   │  │                       #   read/write on a doc, the title page's line order
   │  ├─ paceLog.ts           # Pace word log in the file: record, read, grow-only merge,
   │  │                       #   progress (projectWords) and target (projectTarget),
   │  │                       #   draft done state and its report (draftReport)
   │  ├─ paceImport.ts        # read a Pace calculator backup into the log
   │  ├─ proofread.ts         # Proofread mode: place and flags, anchors, merge
   │  ├─ pace/                # Pace's projection maths, copied from the Pace calculator
   │  ├─ inline.ts            # inline-markdown tokenizer, shared by the reading
   │  │                       #   view and the .docx runs so they cannot drift
   │  ├─ zip.ts               # minimal store-only ZIP writer (a .docx is a ZIP)
   │  ├─ chapterRoles.ts      # Prologue / Interlude / Coda / Epilogue: shown numbers, placement, wording
   │  ├─ filledTitles.ts      # titles filled in from a label, in memory only
   │  ├─ templates.ts         # story-structure skeletons (34 cards, 3 facets)
   │  ├─ shortStoryTemplates.ts # the short story set drawn from them (Blank + 16,
   │  │                       #   2 groups) and how one becomes scenes
   │  ├─ sync.ts              # cross-app sync: fingerprint, 3-way compare, addressable
   │  │                       #   conflict diff, file history, saved-copy files
   │  ├─ syncFolder.ts        # SyncFolder: read/write/list/remove behind one interface
   │  │                       #   (LocalFolder; DriveFolder in driveFolder.ts)
   │  ├─ syncTarget.ts        # per-device target (folder / Drive / none), the
   │  │                       #   kill switch (§8 "Google Drive")
   │  ├─ syncApply.ts         # apply a Sync, conflict choice or restore only if nothing moved
   │  ├─ syncBaseline.ts      # forget a project's "last agreed" fingerprint on re-link
   │  ├─ readOnly.ts          # per-browser Read only flag (localStorage, never in the doc
   │  │                       #   or Drive), and the cross-tab storage event that keeps
   │  │                       #   every window of this browser in step
   │  ├─ readOnlyMode.ts      # the Read only switch and the viewer's refresh: flush or
   │  │                       #   refuse on, pull on off, pull-only refresh. Apart from
   │  │                       #   any screen, so a fake Drive can test it
   │  ├─ tempArrange.ts       # Read only: window-only auto-arrange (view state, copy constant)
   │  ├─ readOnlyUi.ts        # Read only switch notice + "open Settings at the switch" request (footer label)
   │  ├─ readOnlyPort.ts      # the store as the Read only logic sees it (DocPort)
   │  ├─ useReadOnly.ts       # React hook for the Read only flag (re-renders when it flips)
   │  ├─ drive.ts             # Drive REST v3 over fetch: backoff, resumable over 4 MB
   │  ├─ driveAuth.ts         # the broker client: in-memory token, quiet refresh
   │  ├─ driveConfig.ts       # public Google values (client ID, Picker key, broker URL)
   │  ├─ driveErrors.ts       # Drive's named failures and their user-facing messages
   │  ├─ driveFolder.ts       # DriveFolder: file by ID, ask before create, rename in
   │  │                       #   place, revision check, trash on prune
   │  ├─ driveProjects.ts     # Open from Google Drive, Back up all, new-project files
   │  ├─ driveLine.ts         # the footer's Drive text, and which one wins
   │  ├─ driveSession.ts      # connect / disconnect / chooser state, "backed up" times
   │  ├─ drivePicker.ts       # Google Picker, loaded on click only
   │  ├─ merge.ts             # per-entity conflict merge over sync.ts's diff, incl.
   │  │                       #   reference closure (§8 "Conflicts (v2)")
   │  ├─ backup.ts            # folder handle (File System Access) + rotating backups
   │  ├─ drafts.ts            # version-fork helpers (clone/stash a board)
   │  ├─ piece.ts             # single pieces: kinds and part names, form labels, and
   │  │                       #   the changes of form (expand, collapse, saved copies)
   │  ├─ anthology.ts         # anthologies: per-piece kind / line breaks, sections,
   │  │                       #   make / unmake, bring in, take out
   │  ├─ entities.ts          # character/world lookup helpers
   │  ├─ relationships.ts     # relationships, kinds (starter set), chart layout:
   │  │                       #   readers for normalizeDoc, delete cleanup
   │  ├─ chips.ts             # how many cast avatars a card shows before "+n"
   │  ├─ refs.ts              # asset-backed pinned-ref resolution (asset-backed
   │  │                       #   since v5; resolves to-do `items` too), link
   │  │                       #   counting, `findAssetPins` (every place an asset is
   │  │                       #   pinned, across books + versions)
   │  ├─ prune.ts             # sweep records left with no content in them
   │  ├─ ids.ts               # uid() — shared by the store and draft records
   │  ├─ install.ts           # the install prompt: captures `beforeinstallprompt`,
   │  │                       #   detects standalone (§8 "Installing Estoria")
   │  ├─ sw.ts                # service-worker registration, the update handshake,
   │  │                       #   and the `?sw=off` escape hatch
   │  ├─ storageDurability.ts # asks `navigator.storage.persist()` at startup so the
   │  │                       #   browser stops treating projects as evictable
   │  └─ files.ts             # reading a picked image in: downscale to IMAGE_MAX_EDGE
   │                          #   (2048), JPEG unless the source carries alpha,
   │                          #   GIF/SVG untouched
   └─ components/
      ├─ Toolbar.tsx          # identity/rename, File + Settings menus, view + version controls.
      │                       #   File is the work: projects and their shape; files in
      │                       #   and out, and backups; Pace; Author details. Settings is the
      │                       #   app: zoom, theme and background (Read only switch under
      │                       #   Background), Google Drive; then Install
      │                       #   (dot on the button until installed), Contact, About
      ├─ ReadOnlySetting.tsx  # Settings, under Background: the Read only switch, with its refusal/confirm messages beneath
      ├─ LookSettings.tsx     # Settings' Theme segment (Light / Dark / Auto) and Background dropdown
      ├─ backgrounds/         # background scenes, ported from TTePub and warmed (paper.ts: Plain's texture): engine (loop,
      │                       #   30 fps, dpr cap, pause when hidden, still frame under reduced
      │                       #   motion), scenes.ts (ids, pairs; pure), sky.ts (CSS skies from
      │                       #   the tokens), sun.ts (clock to arc; pure), one file per scene,
      │                       #   SceneBackground.tsx (the fixed layer, portaled to <body>)
      ├─ Board.tsx            # story map: pan/zoom/drag, cards, connectors
      ├─ Timeline.tsx         # chapter rail + scene-flow pane (scrolling, no camera)
      ├─ SeriesMap.tsx        # series-level board: book cards + links
      ├─ ChapterModal.tsx     # picks the chapter's face, and owns the word-count recompute
      ├─ ChapterDetail.tsx    # the story map face: scene flow, act controls, reference tabs
      ├─ ChapterMeta.tsx      # the meta line both faces share, so the two cannot drift
      ├─ ManuscriptModal.tsx  # the writing pane, with the beats beside it
      ├─ ProsePane.tsx        # prose rendering, shared by the timeline and the editor's View
      ├─ proof/               # Proofread mode: margin marks in Edit and View, card and footer marks
      ├─ PieceView.tsx        # a single piece: the chapter modal in page mode, no board
      ├─ AnthologyView.tsx    # an anthology: board of piece cards in sections, or a piece as a page
      ├─ Footer.tsx           # autosave status, Sync button, Read only label (on only; opens Settings), folder icon,
      │                       #   Drive status line
      │                       #   and the bottom-right corner: the view's hint, taking turns
      │                       #   with the Pace readout (today's words, finish date)
      ├─ TempArrangeNote.tsx  # dismissible note shown after a window-only Auto-arrange in Read only; Show saved layout
      ├─ SyncHistoryPopover.tsx / SyncFileList.tsx   # file history + restore
      ├─ Welcome.tsx          # the first-launch chooser, gated on hydration, plus the
      │                       #   "Opening your work…" panel for a slow load
      ├─ Recovery.tsx         # shown instead when the load failed: what happened, the
      │                       #   rescued copy, and a way on (§2 "load lock")
      ├─ ErrorBoundary.tsx    # the app's only class component: catches render errors
      │                       #   so React can't blank the page (§4 "A crash you can
      │                       #   get out of"). `resetKey` re-arms it on navigation
      ├─ CrashScreen.tsx      # what it draws instead — AppCrash (whole app, replaces
      │                       #   everything) and ChapterCrash (the modal only, board
      │                       #   still live). Both offer "Download a copy"
      ├─ Lightbox.tsx · ConfirmDialog.tsx
      ├─ UpdateToast.tsx      # "a new version is ready"
      │                       #   Stacking order, top down: ConfirmDialog (100) —
      │                       #   it guards the irreversible actions and is raised
      │                       #   *from* the screens below it; Recovery (95);
      │                       #   UpdateToast (90); Welcome (70); modals (60-80);
      │                       #   ChapterCrash sits at 50 with the chapter modal it
      │                       #   replaces, so all of the above still rise over it
      ├─ ui/                  # CountSwap (words/pages slot + the shared unit pref,
      │                       #   useSettled: page estimates wait for a ~150ms pause),
      │                       #   CardCutout (connector lines masked out under cards),
      │                       #   Overlay (Scrim/Drawer/MetaChip/CloseButton/stop),
      │                       #   Popover, RefList, DetailCard (the tile), DetailWindow
      │                       #   (the window a tile opens), useTileReorder (grip drag
      │                       #   for every ordered tile and chip), PositionInput
      │                       #   (the typed position), ExpandableTextarea,
      │                       #   AssetLinkPicker, AppIcon
      ├─ panels/              # CharactersPanel, WorldPanel, NotesPanel — modal
      │                       #   `Drawer`s, one at a time (§4 "Characters, World and Notes as modals")
      ├─ relationships/       # RelationshipChart (the Characters drawer's Chart
      │                       #   view), RelationshipsField (in CharacterWindow),
      │                       #   RelationshipDialog, KindsDialog, shared parts
      └─ modals/              # Export, Import, Templates, Projects (+ Saved copies),
                              #   NewBook (the "New project" chooser), FormChange
                              #   (expand / collapse / series dialogs + the saved-copy
                              #   notice), Backups, SyncConflict (summary +
                              #   compare/merge), DriveChooser ("Back up with…"),
                              #   DriveLink ("Which file is this project?"),
                              #   Author (byline, contact, saved default), PageSetup
                              #   (format, numbering, show page details), Pace (dates,
                              #   calendar, day log, import from Pace), About, Install
```

### Conventions

- Imports use the `@/` alias for `src/` (e.g. `import { useStore } from "@/store/useStore"`).
- All persistent data lives in `doc`; transient UI state (open modals, camera,
  selections) lives alongside it in the store but is **not** all persisted —
  see `partialize` in `useStore.ts` (persists `doc` + durable prefs only).
- Colors/spacing reference design tokens (`bg-bg`, `text-ink`, `text-therefore`,
  `var(--shadow)`). Don't hardcode hex values.
- Runtime-computed styles (card x/y, zoom transform, character `oklch` colors,
  SVG paths) stay as inline `style={}` — Tailwind is for static chrome only.
- **No em dashes in anything the user reads** (labels, tooltips, empty states,
  error and status messages, template blurbs). Use a period, a comma,
  parentheses, or the app's existing `·` separator. Session 54 swept 21 strings
  that had drifted; the rule is house style, so re-adding one is a regression.
  Code comments and these docs are exempt.
  **One deliberate exception, and it is not copy:** the em dashes emitted by
  `lib/markdown.ts` are **field separators in the export format**
  (`- **Name** — role | archetype`). The importer parses them
  (`parseCharacters`, `parseWorld`), the AI import prompt documents them literally,
  and the Android app reads the same files, so "cleaning" them would desync
  every exported file already on disk. Leave them.

---

## 4. Feature status

Legend: ✅ done · 🟡 partial · ⬜ not started

| Area | Feature | Status | Notes |
| --- | --- | --- | --- |
| Board | Pan / zoom / drag cards | ✅ | Wheel zooms; drag rearranges; **a click opens the chapter** — a press that moves is a drag, a press that doesn't is a click, and a click that jiggled puts the card back. The chapter modal ignores backdrop dismissals for 400ms after opening so the old double-click habit can't close it on the way in. Map-only since Session 51: the timeline is its own component, so `Board` no longer branches on `view`. |
| Board | Reorder chapters | ✅ | Drop a card on another → confirm → resequences **and** auto-arranges so threads stay clean. Connector chain rebuilt to follow the new order. **A drop always lands the card *before* the one it hit.** Until 2026-08-05 the side was read off the drag direction (`dragged.x > target.x`), which compared the dragged card's *final* position against the target it was sitting on top of — so the same gesture onto the same card could land on either side of it depending on a few pixels of overlap. Which way a card was carried in from says nothing about where its author wants it. **Board only** since Session 51 — the timeline dropped drag-to-reorder when it became a reading surface. |
| Board | End-of-book drop slot | ✅ | **2026-08-05.** Since a drop always lands *before* the card it hit, the tail of the book has no card left to aim at — so it gets a target of its own: a card-sized dashed ghost reading **End of book**, one `GRID_GAP_X` past the last chapter that isn't itself moving. Drawn only once a drag has actually moved (every press sets `dragId`, so keying it off that alone would flash a ghost on each click) and **suppressed when the moving cards are already the tail**, where the reorder would be a no-op. The store needs nothing new: "at the end" is `after: true` against the last chapter left standing, so `reorderChapter` / `reorderChapters` keep their signatures. A card under the cursor wins over the slot. Same slot on the series map (**End of series**), map view only — the series timeline reorders by live reflow, where dragging past the last card already lands at the end. |
| Board | Connectors | ✅ | SVG curves in the neutral line colour, per-version (each version forks its own links). Links still carry a stored `type` (`ConnType`), but since 2026-10-13 nothing draws it. |
| Board | Auto-arrange | ✅ | Decaying-jitter grid, floored so it approaches straight but never a rigid lattice. In Read only it arranges this window only and is never saved (see Read only). |
| Board | Add chapter | ✅ | |
| Timeline | Read the story continuously | ✅ | **Session 51, web-app only** (deliberately not mirrored on Android — see §8; from build 88 the phone has a plain whole-book reader instead, its SPECS §3.7). A chapter **rail** beside (vertical) or above (horizontal) a **scene pane** that renders each chapter's scene flow, so a book reads start to finish without opening anything. The rail keeps the familiar chapter cards, act bands and curved type-coloured chapter links — though the **vertical** rail routes those curves *down the column* (bottom edge → top edge) rather than looping out to the sides as the board does, because the board's sweep needs about twice a card's width in horizontal room and a fixed-width rail hasn't got it; the horizontal rail keeps the board's exact shape. Card gaps in the rail are wide (52px) because the curves are drawn in them. Which chapter you're on shows twice: an active ring on the rail card and a sticky header in the pane. Scroll sync is two-way — scrolling the pane moves the highlight and pulls the rail along; clicking a rail card jumps the pane. |
| Timeline | Vertical / horizontal layout | ✅ | The ↓ / → toolbar buttons are unchanged. Vertical puts the rail on the left and fills each scene grid row-major; horizontal puts the rail on top and fills column-major, so beats always advance along the axis the pane scrolls. |
| Timeline | Scene grid fits the space | ✅ | `sceneMetrics` picks its track count against a **minimum** node size (`TL_NODE_MIN_W/H`) and then grows the nodes into the leftover, capped by `TL_NODE_MAX_W/H`. Choosing the count against a *fixed* node size instead strands the remainder — the design prototype measured a 833px pane fitting one 208px column and wasting 293px. Measured on the shipped view: a 1256px pane renders a 1211px canvas (**96%**) with 333px nodes. Re-fits on resize (`ResizeObserver` on the pane) and is computed per chapter, so chapters with different scene counts get different column counts in the same pane. `sceneGrid` then *places* scenes on those tracks — the split exists because the caller has to know the column width before it can work out how many columns a scene's text needs. |
| Timeline | A scene card never cuts its text off | ✅ | **Session 56.** Cards keep a **fixed height** and grow **sideways**: a scene that will not fit one column takes two (`sceneSpan` in [`lib/sceneFit.ts`](../src/lib/sceneFit.ts), placed by `sceneGrid`). Rows therefore stay level and no vertical space is wasted, which is the point — the timeline exists to be read straight through, and text that stops mid-word with no ellipsis, fade or tooltip reads as a finished sentence rather than a truncation. **The bug this fixes was a wide-screen one, counter-intuitively:** more columns means *narrower* cards, so on a 1280px window 50 of the 421 scenes in the reference book clipped (12%), against 4 at half screen where a single column grows to 336px. Now 0 clip on a wide screen and 43 cards (10%) take the double width. Capacity is **measured off a hidden DOM probe** mirroring the real card, not a characters-per-line guess, because it depends on font, padding and the label line — all styling that drifts. Memoized per pane size, so it costs a handful of probes per resize, not one per scene; the exact-text check (`fitsAt`) runs only for the few that fail the cheap conservative test. Column fill (the horizontal timeline) ignores spans: there the pane is height-bound and a wide card would break the column, so it leans on the cap alone. |
| Detail | Scene length cap | ✅ | **Session 56.** `SCENE_TEXT_MAX` = **200 characters**, set by the *narrowest* place a card still has to fit whole: a half-screen window, where the pane holds one ~336px column and a card cannot widen at all (that card shows ~205). A wide-screen two-column card holds ~344, with room to spare. **Enforced on input, never on stored data** — deliberately *not* `maxLength`, which makes the browser drop the keystroke silently, and a refusal the writer cannot see is the one thing this cap must not do. `writeScene` refuses it and says so: the card border goes red (`--but`) and nudges 3px once via `element.animate` (not a CSS class — replaying a class needs a frame callback between removing and re-adding it, and frame callbacks are paused in a hidden tab, so a held key would land its refusals silently). Reduced motion keeps the red edge, drops the nudge. The counter is hidden until it matters, then red, at `>= max`. |
| Detail | Scenes written before the cap | ✅ | **No migration, by design — nothing is truncated and no schema changed.** Each scene's ceiling is `max(SCENE_TEXT_MAX, its current length)`, so a pre-cap scene can be shortened or left alone but never grown, and ordinary editing of it still works. (A plain `maxLength={200}` gets this *wrong* in a way worth remembering: it blocks **all** insertion once the value already exceeds it, freezing the scene entirely.) On the timeline such a scene still widens to show what it can and carries the `N / 200` count in its top-right corner, on the label line, so it costs no layout space. Because `StoryDoc` is untouched this is invisible to the Android app and is **not** a cross-app event. |
| Timeline | Open a scene for editing | ✅ | Clicking a scene node opens the chapter modal **on that scene** — scrolled into view, textarea focused, border flashed for 1600ms (`focusScene` in the store; transient, never persisted). Rail cards jump rather than open, so a scene-less chapter's empty canvas is itself the way in. The fade timer lives in a **ref, not the effect's cleanup** (fixed Session 56): the effect consumes `focusScene` as it runs, which changes its own deps and immediately re-runs it, and a cleanup-held timer was cancelled by that re-run while the early-return guard stopped a replacement being scheduled — so the green ring never faded and sat on the card for as long as the modal stayed open. |
| Detail | Manuscript: its own modal | ✅ | **The prose lives in the map, on the chapter's second face.** One chapter, two modals: the **story map** (`ChapterDetail` — scenes, cast, world, notes, refs) and the **manuscript** (`ManuscriptModal` — the writing pane with the chapter's beats in a rail down the left). The **Scene flow / Manuscript** tabs (`ChapterModeTabs`) swap between the two without closing the chapter. On the story map they sit on the Scene flow row; in the manuscript they sit on the meta line after the status (since 2026-10-12: they used to head the beat rail, and folding the rail would have moved them). Which one you were last in is remembered globally (`chapterMode`), not per chapter, because a drafting session opens every chapter to write in and a planning session opens every chapter to plan in. `ChapterModal` picks between them and owns the word-count recompute, which belongs to the open chapter rather than to either face of it: left in the manuscript modal, switching to the story map would unmount it and take the pending 700ms timer with it, so the count would stop updating on exactly the click that goes to look at it. Since 2026-08-06 the timer is also **flushed rather than dropped** when the chapter closes or the arrows step to the next one, which is the same failure at the other edge. **Opening it lands the caret at the *end* of the prose**, not the start (2026-08-15): the modal exists to be written in, so it focuses the textarea rather than asking for a click first, and a chapter you have already written is one you are carrying on from — landing at the top puts the caret in front of your first sentence and hides the last thing you wrote below the fold. The selection is set from the textarea's live value and the scroll is set explicitly, because moving the selection alone does not reliably scroll the caret into view. It re-runs per chapter (so the prev/next arrows land the same way) and per view (so coming back from View is not a dead end); an unwritten chapter just gets an empty focused sheet. **It was a collapsible section of the chapter modal until this**, and the reasons it stopped being one are the next row. |
| Detail | Why the manuscript is a modal, not a section | ✅ | **A writing surface and a planning surface were competing for one scrolling column.** Four separate complaints turned out to have one cause: beat cards too tall, the section's controls scrolling out of reach, an empty sheet making the modal scroll with no visible scrollbar, and moving between the canvas and the prose feeling messy. Each was patched individually and the cause was not, so the chapter modal ended up stacking **three sticky layers** (its own header, the manuscript header, the beat guide) over **two nested scroll contexts** (the modal and the textarea), and every fix added another rule to that pile. Splitting it out deleted all of them at once, along with `manHeaderH`, `sheetView`, the sticky wrapper, and seven `manuscriptOpen` conditionals that had been hiding the summary, the act stepper, Characters and World whenever the section was open — the story map modal is now unconditionally itself again. **Three shapes carry the fix and should not be undone:** the manuscript modal is a **fixed** height (the whole window less a 16px margin; `h-[92vh]` in the collapsed size retired on 2026-11-26), not a maximum, so an empty chapter and a finished one are the same size and there is no page scroll for a scrollbar to go missing from; the rail and the prose scroll **side by side rather than nested**, so neither needs to be sticky; and the rail's cards **may grow downwards**, which the horizontal strip's could not (a card that grew down made the guide as tall as its wordiest beat and pushed the writing off screen), so a beat at the 200-character cap shows whole instead of in one of three width steps. The rail is on the **left**, matching the timeline's vertical rail, so the beats do not change sides depending on where you are. It can be folded to a strip (see "Manuscript: hide the scenes"). It is **inert except for one thing**: clicking a beat opens that scene on the story map through `openChapterAtScene`, which forces `chapterMode` back to `"map"` — so the button only has to name a scene, and the story map stays the single place scenes are edited. This does not break the original premise ("the map, with a place to write inside it") or the locked decision against a fourth top-level view: it is still entered from a chapter and still shows the beats while you draft. |
| Detail | The beats are a guide, not a structure | ✅ | **The prose is not bound to the scenes**, and this is a reversal worth knowing about. An earlier design separated scenes with `***` thematic breaks and kept the two in step: the carousel followed your caret, each beat knew whether it had been written, unnamed beats borrowed their opening line, and a drift bar reconciled the two whenever a scene was deleted or reordered. It was **dropped** — the app *seeded* those breaks, so opening a fresh nine-scene chapter greeted you with eight rows of `***` and nothing between them. The argument for the marker was that it is what a novelist types anyway; pre-filling it is the app typing it for you, which is the opposite thing. Adding, deleting or reordering a beat now changes the map and leaves every word where it is. That cost per-scene written state, borrowed labels, and roughly 300 lines of sections, drift and reconciliation — and the premise survives intact, because seeing your beats while you draft never required the beats to own the paragraphs. |
| Detail | Markdown in, markdown out | ✅ | You write markdown and `View` renders it: bold, italic, bold-italic, inline code, headings, blockquotes, bulleted and numbered lists, and thematic breaks as a plain rule. `parseBlocks` (block structure) and `inlineTokens` (inline) live in `lib/` and are used by **the reading view and the `.docx` exporter alike**, so a heading is a heading and a word emphasised on screen is emphasised in the file an agent opens. |
| Timeline | Read the book as prose | ✅ | A `Scenes / Manuscript` **pane toggle** beside the ↓ / → control, not a fourth view: same rail, same cards, same active ring, same two-way scroll sync — only the pane's contents change. Renders through `ProsePane`, the same component the editor's View mode uses. The toggle says **Manuscript**, not Prose: one word for one thing, matching the chapter modal and the export. Vertical fills the pane (the rail already takes the left of the window); horizontal keeps a fixed column, because there the pane scrolls sideways and every chapter needs the same width. **Windowed** since 2026-08-02 (g): only the chapter you are reading and its two neighbours either side render their prose, because rendering all of them put 14,602 nodes in the DOM and froze the main thread for 1,242ms on one 300k-word book. Every chapter's *header* still renders — the rail's two-way sync and `jumpTo` read each group's offset — with a spacer beneath it holding the chapter's height, measured once it has been on screen and estimated from `words × px-per-word` before that (cold error 0.2%). **`Cmd+P` still prints the whole book**: `beforeprint` renders every chapter and `flushSync` is what lands it before the dialog snapshots the page, since the print stylesheet *is* the PDF route and a windowed page would print a book with holes in it. `jumpTo` `flushSync`es the mode change before measuring, or it would aim at spacer heights one render away from changing. |
| Projects | Single pieces | ✅ | **2026-10-04, branch `feature/short-stories`.** New project offers **Single piece** above **Book**: one card per kind (Short story / Essay / Poem / Other), each with a one-line description and its part name, in the same card style as the Book options; clicking a card starts it (since 2026-10-07, Session 63; it was a kind picker plus a Start button). `PieceView` shows the chapter modal in **page mode**: no number, act, prev/next or Delete chapter, title bound to the project title (mirrored onto the chapter so the phone reads it), kind picker in the map view's meta row, and **no reference tab strip** (since 2026-10-13): the piece is the whole project, so its cast, world links, notes and pins would only repeat Characters, World and Notes in the toolbar. Notes already on the piece's chapter (typed in the old tab, or gathered there by Turn into single piece) show in the Notes panel as **Earlier notes on this piece** while they hold anything, and the library there is labelled just Library. Map / Write is switched by the same tabs a chapter uses for Scene flow / Manuscript, in the same place (`ChapterModeTabs` relabels for a piece) — a toolbar toggle was tried and dropped as confusing next to book mode. Toolbar: no Board / Timeline, New chapter, Auto-arrange or zoom. **Templates, short stories only** (since 2026-12-13, web only): see Templates, "Short story templates". **Connectors are plain lines**, which since 2026-10-13 is true of books too (see "Connector labels dropped"). Parts are named by kind on the canvas, rail, meta row, board, timeline, toolbar, footer and project list (`partNouns` / `countParts`). Optional fields only, **no schema bump**; `normalizeDoc` validates and keeps them. A piece that comes back from the phone with extra chapters says so and offers Expand. **Android at parity since 2026-10-12** (Android Session 32, Android SPECS §7 "Single pieces"): New project with the same cards, the piece as a page, part names, Expand / Turn into single piece, each saving a copy first (on the phone, into its backups). |
| Projects | Anthologies | ✅ | **2026-11-21, shipped after Ray's local test.** Expand → *An anthology* (was "A collection", a label only), or File → *Change form* → *Make this an anthology* on a standalone book; File → *Make this a book* reverses it. Pieces keep their own kind, part names and line breaks (`Chapter.kind` / `.keepLineBreaks`, falling back to the project's); sections are `Chapter.section` on every piece of a run. The board is cards in section bands (drag to reorder or move section, Shift-click to pick several and move, duplicate (see Multi-select chapters) or delete them together, + Add piece per band, + Add section (the first one takes the existing pieces as Section 1), ⋯ to rename / move / remove a section); a piece opens as a page with ‹ › and ⋯ (Move to section, Make its own project, Delete), and **Board** in the toolbar (where a book's Board / Timeline switch is) goes back. On a piece's page, **Sections ▾** after the piece's ⋯ jumps to another section or piece. Add a piece: new of any kind, or **bring in** a single-piece project (moved, saved copy first; its main version, into **every** version of the anthology; its Story notes go into the piece's own notes; characters, world, library and relationships joined by id, where a record that differs from the anthology's record with the same id comes in as a second record with a fresh id, its references following, `lib/join.ts`; Pace days added). **Make its own project**: move (saved copy of the anthology first; the piece leaves **every** version, with its chapter links) or copy. (Review 2026-11-22: S1, S2, S6.) Export: piece titles, sections, contents page, per-piece line breaks. Not in a series; Turn into single piece needs Make this a book first. A poem's "One longer work" now reads **An epic** (tag "Epic"). No schema bump. **The phone follows** (Android Session 38, 2026-11-22, Android SPECS §7 "Anthologies"): sections as bands with drag between them and Move to section, each piece's own kind, line breaks and part names, Add a piece, Make this an anthology / a book, Expand → An anthology; Turn into single piece, series and templates blocked. Bring in / Make its own project and section rename / reorder / remove stay web-only. The story map export's summary line counts pieces (2026-11-22, here and on the phone); the rest keeps the book layout, since `parseImportMarkdown` reads only `## Act` and `### N.`, but an anthology writes **one** `## Act I` with every piece in board order (pieces keep their old acts, which would otherwise scatter them; review S3, web and phone). |
| Projects | Changes of form save a copy | ✅ | **2026-10-04.** Expand into a book (asks one longer work / a collection → `grownInto`; since 2026-11-21 *a collection* makes an **anthology**, see that row, and a poem's longer work reads *An epic*), Turn into single piece (standalone books only; asks the kind and the chapter separator: `***`, a heading, or nothing), Make this a series (now behind a dialog), Merge into a series. Every one calls `makeSavedCopy` first — a merge copies **both** projects — and shows a notice linking to **Projects › Saved copies**. A saved copy is a project with `savedCopy: { reason, savedAt, fromId }`; **Open as a project** clears it (dating the title on a clash). With a connected Estoria folder the copy is also written as `<slug>-saved-<reason>-<stamp>.estoria.json` (never pruned) and the file's name is noted on the copy (`savedCopy.file`). **This browser keeps the 5 newest saved copies of each project** (`SAVED_COPIES_KEPT`, Ray 2026-11-22): past that, the oldest are removed automatically with a notice, but **only copies whose file is in the folder**, so the last copy of anything is never removed; nothing in Drive is deleted. **Storage warning:** from 80% of the origin's storage (`navigator.storage.estimate()`, checked at startup, every 5 minutes and after each copy) the Footer and every "A copy is saved first" note say so, before a save can fail. Collapse rules: prose joined in board order; scenes run on with plain seams (empty placeholders dropped); cast/world/pins unioned (pins deduped by asset); summaries and chapter notes gathered into the notes under each chapter title; targets summed; least-finished status; acts, layout and chapter links dropped; every version collapsed the same way. |
| Detail | Keep line breaks | ✅ | **2026-10-04.** `keepLineBreaks` on the project, on by default for a poem, switched from the manuscript footer. View renders paragraphs `whitespace-pre-line` (the parser already kept the newlines); `.md` export writes markdown hard breaks, `.txt` keeps the newlines, `.docx` puts `<w:br/>` inside the paragraph. The footer counts lines when it is on. Leading indentation is still trimmed by `parseBlocks`. |
| App | Word count is derived | ✅ | `words` is a **cache of the manuscript**, recomputed on the save rhythm and written back — still a stored field, because eight places read it and deriving at those call sites would put a manuscript scan inside every render. Counting strips markdown (`**tension**` is one word) and ignores `***`. **One definition of the count, `syncChapterWords` in `lib/manuscript.ts`**, called by every path that can change prose — the debounced typing recompute, a manuscript pulled from another version, a piece expanded into a book or a book turned into a piece (`expandIntoBook` / `turnIntoPiece`), and every document arriving through `openDoc` / `replaceDoc` (`reconcileWords`, at the door rather than at hydration, where `mergeProse` has just restored counts this app already wrote). Two paths set the count directly instead: the pull's undo restores the saved `words` and `target`, and a structure-only fork (`withoutProse`) zeroes it. Before 2026-08-06 only the first of those existed, so the board, the toolbar, the version menu and the series map all read one cache that five other paths could leave behind. **Promote, don't overwrite** survives: the first real prose moves the old number into `target`, because `words` used to mean *planned* (the AI import prompt says "estimate from scene length"), so cards read `1.2k / 3k words`. That promotion is **not** `syncChapterWords`' job — it cannot tell a first count from a later one — but **`withManuscript`**'s, which fires only on the transition from *no manuscript* to *a manuscript*: the first keystroke (`setManuscript`), a pull into a chapter that had none (`pullManuscriptFrom`; its undo restores the old `target`), and an imported chapter that arrived with prose (`parseImportMarkdown`, before `openDoc` counts it). A structure-only fork keeps its own deliberate promotion in `withoutProse`, so the fork reads `0 / plan`. `openDoc` / `replaceDoc` only recount (2026-10-04; until then `syncChapterWords` promoted whenever `target` was empty, so the second debounced recount of a chapter written without a plan made the last count its goal — `4 words of 3`). A chapter with **no manuscript is never touched** — a pre-prose book's hand-typed count is not a number to recount. **Emptying one now reads 0**, where it used to freeze at its last count: `manuscript` stays `undefined` until someone types, so a defined-and-empty one means the words were deleted, and the plan is already safe in `target`. |
| Detail | Selection word count | ✅ | **How long is this passage?** The manuscript's status bar carries the live chapter count (`1,204 words of 3,200`), and since 2026-08-20 a chip to its **left** counts whatever is highlighted — `54 words selected`. It appears only while a selection exists, so the bar is otherwise exactly what it was. **One `selectionchange` listener covers both sides of the Edit/View toggle**, because the two report a selection differently: a textarea's lives in its own `selectionStart`/`selectionEnd` (the document selection does not reach inside one), while reading mode's is the window selection — taken only when its anchor is inside the prose container, or highlighting the chapter title would count as manuscript. It goes through **`countWords`** like every other number in the app, so a selection full of `**bold**` does not read longer than it is, and the count is cleared when the chapter or the view changes: a selection belongs to the text it was made in, and a number standing with nothing lit under it is the kind of lying count the *Word count is derived* row above exists to prevent. |
| Export | Manuscript (prose) | ✅ | **A second export with a different purpose**, tabbed apart from the map export and never merged: that one is the map's structure, this one is prose for a person. `.docx` in **standard manuscript format** (12pt Times, double spaced, 1" margins, half-inch indents except the first paragraph of a scene, title page, `#` scene breaks, running `Surname / Title / page` header) — the one export agents and beta readers expect, and the reason §7 closed the Google Docs plan: this covers handing the manuscript to a person, offline and with no OAuth. Plus `.md` / `.txt`. `StoryDoc` gained an optional `author` for the title block; **no name is invented when none is given**. **Author details (2026-10-11):** `author` is now the byline (a pen name if used), joined by an optional `authorContact` (legal name, address, phone, email, website), edited in **File → Author details** and summarised with an Edit button on the Manuscript tab. The title page prints the contact block single spaced at top left with the word count on its first line, and "by <byline>" under the title. A per-browser saved default (`authorDefault`, never in the file) is **copied** into new projects, and into a project with no details when its details or the Manuscript tab are opened; each project keeps its own copy, so it travels to Drive and Android and can differ per project. Merge compares byline + contact as one `doc:author` unit. No schema bump: both fields are optional, and a whitespace-only value is dropped on read (the rule Android matches). See `lib/author.ts`. A ZIP writer (`lib/zip.ts`, stored not deflated) rather than a dependency. A markdown thematic break in your prose exports as the centred `#` standard format uses for a passage break, because that is what the reading view shows — but nothing inserts one for you. **Since 2026-12-05 the project's Page setup format lays the .docx out** (row "Page count"): the default (CA) and US formats write this file with one change, the title page (and an anthology's contents) in its own unnumbered, headerless section so page 1 is the first page of text, as standard manuscript format counts it (shunn.net/format/novel.html); A4 regions change paper and margins; book formats write a book interior. |
| Writing | Page count | 🟡 | **2026-12-05, live; no test by Ray on record** (mockup and decisions: `docs/pagecount/mockup/NOTES.md`, PROJECT.md). Estimated manuscript pages beside the word counts, from **Settings → Page setup**, a per-project `pageSetup` (`{ show, preset, numbering }`, top level, optional; absent = shown, Standard Manuscript Format (CA), restart each chapter; written only once something changes, so old files are untouched; whitelisted in `normalizeDoc`, one `doc:pageSetup` merge unit compared with defaults filled in; Android keeps it as an unknown key). **Formats are presets** (`lib/pages.ts` `PRESETS`): six manuscript regions (CA, US on Letter; UK, IE, EU, AU/NZ on A4) and eleven book trims, each fixing trim, margins, body size and leading; no custom format. **The dialog** (`PageSetupModal`): Show page details, Format (a grouped select) with a quiet summary line under it (`presetSummary`: paper, margins, 12pt Times New Roman, double-spaced on manuscript formats, paper and size/leading on books, ending "~N words per page"; "double-spaced" uses a non-breaking hyphen so it never splits), Page numbering, and beside them a to-scale sheet and the readout: a small grey uppercase "Each page holds" label, "~N words" on one baseline under it, then "about N characters a line", "N lines a page" and "this book: ~N pages" ("this piece" for a single piece). Words a page is the project's written prose laid out in the format (`wordsPerPage`); with nothing written, a built-in reference passage (`REFERENCE`, which also gives characters a line). The readout dims with page details off. **One estimator** (`layoutChapter`): Times advance widths (AFM), no calibration constant, greedy wrap of the same blocks `parseBlocks` gives the reading view and the export (heading + empty paragraph per chapter, quarter-page sink on books, indents and kept line breaks as the export writes them); memoized per chapter, format and line-break setting, so a render lays out again only a chapter whose text changed. It drives the toolbar stat (words **or** pages, click to swap; written chapters only), the chapter count chip (click to swap; an unwritten chapter's "words" label is the swap target, "0 pages" in pages), the status bar ("Page 2 of 4", caret page in Edit, top-of-scroll page in View), and page markers (hairline + "p. N") in View and in Edit, where a hidden mirror of the textarea places them on a layer behind it. **Estimates follow the text after a pause** (`useSettled` in `components/ui/CountSwap.tsx`, `PAGE_SETTLE_MS` 150ms): the toolbar stat, chapter count, status bar and markers catch up about 150ms after typing stops, not on every keystroke, since a page count moves at paragraph scale; a new chapter, project, draft version or series book, and the project loading on launch, show at once. The words/pages choice is one device pref (`countUnit`, shell). Every swapping value sits in a slot as wide as its wider reading, so nothing beside it moves. **Show page details off** hides all of it (the app reads exactly as before); the format still sets the export. **The format sets the .docx**: manuscript formats change only paper and margins and always number straight through from 1 on the first page of text, the front matter unnumbered (US and CA are the old file plus that front matter section, pinned by hashes in `manuscriptExport.test.ts`, which also undoes the change and gets the old file back byte for byte); book formats get trim, mirror margins, size, exact leading, justified text, a section per chapter (folio in a centred footer, none on openers, restart when chosen), chapter sink, `* * *` breaks and a plain title page. Font stays Times New Roman. No hyphenation (the estimate doesn't model it; later, in both at once). Measured text is what the export's inline tokenizer prints (`inlineTokens`): emphasis marks take no room, a `[link](url)` prints and counts as typed. Continuous numbering on screen and the .docx agree on where each chapter starts (tested). The Export dialog names the format. Print/PDF unchanged. Later: odd-page chapter starts, running heads, front matter. |
| Export | PDF, via print | ✅ | **Deliberately not an exporter.** `Cmd+P` from the timeline's Prose mode or the editor's View mode prints a typeset reading copy, through an `@media print` block in `index.css`. A PDF writer would be a second implementation of the reading view that could drift from it; this *is* the reading view, on paper. Screen-only furniture (chrome, hover affordances, the scroll spacer, unwritten scenes) is marked `data-print-skip`. |
| App | Versions carry their prose | ✅ | Prose forks with the version, exactly as scenes do — "version" keeps meaning a version of the book. So: forking **asks whether to take the writing**, but only when there is prose to copy (with none, both answers are identical and the prompt is just a click); the version menu shows **word counts**, so a fork's cost is visible before you pay it; and a chapter can **pull its text from another version** (`Also written in …`), behind a confirm naming the version and the count, with one undo. Deliberately **not a merge engine** — merging prose is a hard problem and a bad one to half-solve. |
| Detail | Scene flow canvas | ✅ | Drag-to-reorder scene nodes (live grid preview + edge auto-scroll), long-press Add scene to drop it in place, plain SVG connectors, add/edit/delete scene, **move selected scenes to another chapter** (Beginning/Middle/End). |
| Detail | Connector labels dropped | ✅ | **2026-10-13.** The Therefore / But / And labels on scene seams (and the colours on chapter links) are gone from the web app: in practice they complicated the map more than they helped, and a writer can say "but" in the scene's own text. **Every connector is a plain line**: no pills on the scene flow, the manuscript beat rail or the timeline's scene pane, and board / timeline chapter links in the neutral line colour. `cycleSceneLink` was removed and **every new seam is `"none"`** (`inheritedLink` went with it). With no pill to clear, the scene grid's column gap dropped from 88px to the row gap, 48px (`SCENE_GAP_X`), in the chapter map and the timeline alike. **The data stays:** `sceneLinks` and each link's `type` are still in the document, so labels already in a file survive (and the phone, which still draws them, keeps working); `normalizeDoc` validates them as before. Markdown export writes no tags; the AI import prompt no longer asks for them, and `parseImportMarkdown` strips a trailing `(therefore)` / `(but)` / `(and)` from a scene line (old exports) and records `"none"`. History: schema v9 added `"none"` as the unlabeled fourth value, with a click-to-cycle pill and new seams inheriting the one before. |
| Detail | Scene map fits the window | ✅ | **2026-10-13.** The map's grid is worked out from the canvas width on every render (`sceneFit`), not drawn from the stored positions: as many columns as fit with cards at 208px, then **every card widens** (up to 340px) so a full row reaches the right margin, and a column is added as soon as the width allows one. It re-flows live as the window resizes (a `ResizeObserver` on the canvas; `scrollbar-gutter: stable` so a scrollbar appearing doesn't jog it). Card width follows the width, not the scene count, so adding a scene never resizes the others. Drop slots (`sceneSlotAt`) and the drag preview use the same grid. Every edit is a reorder into this grid, so **Auto-arrange was removed from the map**: the grid is always arranged. The store still writes `scenePos` / `scenePosCompact` (v6, one per canvas size, laid out at `SCENE_W` by `sceneAutoArrange`) for the file and the phone, but the web map no longer reads them. Before this, the stored layout was drawn as-is, so a window a few pixels short of another column left most of a column empty on the right. |
| Detail | Each modal keeps its own size | ✅ | **Retired 2026-11-26: neither chapter modal has a size any more** (see "Expand-only panels and chapter modals"). History: there were two flags, `sceneFlowExpanded` for the story map and `manuscriptExpanded` for the manuscript, split when the manuscript left the story map modal, because both `Expand` buttons had widened the same modal and a writer who wants the page wide has no opinion about the scene canvas. Both are gone (stripped from stored prefs on load, `RETIRED_PREFS`). **`scenePosCompact` stays in the file**: it was the collapsed canvas's layout, and the store still writes it (estimated for the old 980px canvas, `scenePosBoth`) so files are unchanged for the phone and for older web builds. |
| Detail | Expand fills the window | ✅ | **2026-10-12.** Expanded, both chapter modals fill the window less a 16px margin (`Scrim`'s `fill`), mirroring how a single piece fills the page; they still read as the chapter over a dimmed board, and the close, arrows and backdrop click are unchanged. Before this, Expand capped the width at 1500px and the story map's canvas at 58% of the window's height. The story map becomes a column whose **scene canvas takes the height left over** (`flex-1`, floor 320px): an open reference tab pushes it down, and past the floor the modal scrolls. The manuscript is the window's height, the prose filling what the header and rail leave. **Since 2026-11-26 both are always this size** and neither has Expand / Collapse (the 980px collapsed size, the story map sized to its content and the manuscript at `h-[92vh]`, is gone). A single piece never had one: it already fills the page. Scene edits lay out `scenePos` with the measured column count for every project (`wideScenes` is gone with the flag). |
| Detail | Manuscript: hide the scenes | ✅ | **2026-10-12.** **‹ Hide** beside the rail's scene count folds the beat rail to a 38px strip carrying a **›** and the count running vertically, so the prose gets the room and the beats are still visibly there. The strip keeps the rail's place on the left so the prose does not jump sideways when it comes back. Remembered globally like the size flags (`beatRailHidden`, a UI preference, never in the document, so the phone never sees it), and the same on a single piece. To keep anything from moving when the rail folds, the manuscript header was rearranged: the **top row is only the number, title, ‹ › and ✕**; the **meta line** runs under the buttons as well as the title (the header is a grid; inside the title's column the line stopped where the buttons began and wrapped early) and carries words, target, scenes, status, the **mode tabs**, then **Edit / View** pushed to its right end (Expand sat after it until 2026-11-26) (`ChapterMetaRow`'s `trail`). Glide animations for the moved controls were built and dropped: animating some controls and not others read as inconsistent, and with the tabs fixed in one place nothing needs one. |
| Detail | Reference material is tabbed | ✅ | Characters, World details, Chapter notes and Pinned references were four stacked collapsible sections, two above the scene canvas and two below, any number open at once — so the canvas could end up anywhere on a long scroll and a chapter opened to look at its scenes opened on its cast instead. Now **one tab strip above the canvas and one panel under it** (`ChapterTab`), so the canvas is always in the same place. Clicking the open tab closes it, which keeps the click-to-show-and-hide the sections had, and `null` (all closed) is a real state and the default. Counts ride on the tab; an empty tab shows no number at all rather than a grey `0`, and Chapter notes has nothing to count so it gets a dot when written in. **Story map only, and chapters only** — a single piece has no strip (see Single pieces). The manuscript modal shows the beats and nothing else, because reference material beside a writing surface is the crowding this branch exists to remove. `SectionHeader` and `chapterSectionsCollapsed` went with the change; Scene flow keeps its own chevron. |
| Detail | Act on several scenes at once | ✅ | **Select scenes** mode picks any number of beats, and offers the block two verbs: **move** it, or **delete** it. One mode, not two — the picking is identical either way, so a separate delete mode would have been the same mechanic under another name. A moved block can go **to another chapter or stay in this one**. `moveScenesWithin` is a separate action from `moveScenesToChapter` rather than a loop over `reorderScene`: each single hop renumbers everything after it, so the result of "move 2 and 5 to the front" would depend on the order the hops ran in. **`atIdx` counts against the scenes left after the selection is lifted out**, not the original list — the only unambiguous reading, since an index into the original can point at a scene that is itself moving, and it is what beginning / middle / end mean to someone looking at the chapter. Two ways in: the destination picker leads with **This chapter · reorder** (hidden when every scene is selected, where there is nothing to position against), and **dragging any selected card moves the whole block**. The drag arms on press and only becomes a drag once the pointer moves, because in select mode a click on a card toggles its selection and a drag that started on mousedown would deselect the card it was picked up by. The block's ghost is one card standing in for several; the selection follows the block to where it lands, since selection is by index and would otherwise highlight whatever now sits at the old positions. **Deleting** the block goes through `deleteScenes`, a sibling of the move actions and separate for the same reason — indices are read against the list the writer sees and resolved once, where repeated `deleteScene` would renumber under its own feet. Seams close via the shared `sceneSubset`, so a gap that closes over deleted scenes comes back unlabeled. The stored positions are filtered rather than re-arranged; the map closes the gap anyway, since it draws the grid live. **Clearing every scene leaves the chapter with one blank scene**, the state a fresh chapter starts in and the one `moveScenesToChapter` leaves an emptied source in — and the confirm says so, because finding a blank scene you did not ask for should be the thing you were told would happen. The prose is untouched either way. |
| Board | Multi-select chapters | ✅ | **Modifier-click** (cmd / ctrl / shift) a card to add it to a selection, rather than a mode button: the board has no toolbar of its own and a press on a card already means three things (click to open, drag to move, drop to reorder), so a modifier is the one addition that needs no arbitration. A floating bar names the count and offers **Duplicate**, **Delete** and **Clear**; a press on bare board clears. **Duplicate** (`duplicateChapters`, no confirm, the selection clears afterwards): the copies go together after the **last** selected chapter in story order, keeping their own order, gaps in the selection or not (pick 2 and 4: 2, 3, 4, copy of 2, copy of 4). A copy holds everything the chapter does (writing, notes, summary, scenes and their layouts, characters, world entries, pins, role, target, word count, and fields this build does not know) under new chapter and pin ids. Pinned notes, images and checklists stay links to the same library item. The chapter's status (Idea, Draft, Done) is copied, so a copy can be cut down into the second half of a split. Proofread marks and "Stopped here" stay with the original (they are keyed by chapter id). The copy takes the act of the chapter it follows (and in an anthology its section, so no section is split). Its title gets " (copy)"; a blank title, or a role chapter titled only by its role, is left as it is. Role placement rules are not applied: a copied Prologue lands after the last selected chapter like any other. Only the version on screen gets the copies. On a book the board is then **auto-arranged** (the Auto-arrange button's own layout, and the camera fits it), in the same update as the copy, so the copies show where they sit in the story; like the button, this moves every card, hand-placed ones included. An anthology has no Auto-arrange and needs none. There is no undo, as for add and delete. **Reorder**: dragging a *selected* card onto an unselected one moves the whole selection **before** it, keeping the order the chapters were already in — dragging an unselected card still moves just that card, so an idle selection elsewhere changes nothing. The block can go to the end via the end-of-book slot, which anchors past the last chapter *not* in the selection. **Delete**: one confirm naming the chapters, and the store refuses to empty a book (the bar says so rather than letting a confirm run and do nothing). Both are single store actions (`reorderChapters` / `deleteChapters`), not loops over the single-chapter versions, which renumber and re-chain on every call — the survivors are re-chained once, at the end. |
| Board | Drop target is hit-tested at release | ✅ | The reorder-on-drop hit test lives in a coalescing `requestAnimationFrame`, and `onUp` cancels any pending frame — so a drag ending in the same frame as its last move never ran one, and the drop target could be a frame stale or never set at all on a quick flick. Release now re-tests against the card's final position rather than trusting the ref. Found while building multi-chapter reorder, which rides the same drop path. |
| Toolbar | New chapter / Auto-arrange are board-only | ✅ | Neither does anything the timeline can show: Auto-arrange lays out free-floating board cards and the timeline's rail is an ordered list with no positions to arrange, while a new chapter would be appended somewhere off screen. The same rule the timeline already followed when it dropped drag-to-reorder on becoming a reading surface. |
| Board | Card meta redesign | ✅ | Bottom row reads "N scenes · N.Nk words"; character avatars moved to the top-right; pinned-notes count dropped (board + timeline rail). The avatar stack is **capped at 7 slots** (`lib/chips.ts`) — a bigger cast fills six and turns the seventh into a muted **`+n`** counter, tooltipped with the hidden names, instead of running the row off the card. Seven is the narrowest card's budget (the horizontal rail's 234px), so board and rail cap alike. |
| Detail | Edit title / summary / status | ✅ | Inline; status picker Idea/Draft/Done. |
| Detail | Act +/- controls | ✅ | |
| Detail | Pinned refs | ✅ | Add/link/rename/delete note, image + to-do refs; asset-backed since v5. Content edits write through the store (`updateChapterRefAsset` / `updateWorldRefAsset`) rather than a caller-resolved `updateAsset` — resolving `refId → asset` from a render closure dropped keystrokes typed in the moments right after a draft committed. |
| App | Reorder pinned resources | ✅ | Grip-drag tiles or chips, **or type a position number**: in the shared library, on a chapter (chips), and on a world entry. The grip leads the tile's top row and **the position number is the tile's badge** (`03`, typed into), so the two ways to move something sit together. Neither control opens the tile. The draft has neither (its badge reads "New"). Each surface owns its order: `reorderAsset` (counts non-archived, leaves archived slots alone) / `reorderChapterRef` / `reorderWorldRef`. **Since 2026-11-22 the drag is the shared `useTileReorder`** (see "Rearrange cards" below), replacing RefList's own mouse-only "drop on a tile to take its place": the others make room live, and it uses pointer events so a finger should work (not yet tried on a real touchscreen). |
| Notes | Where a note is pinned + jump | ✅ | Opening a library item's window lists every pin as a button, in the same compact form as a character's "Appears in" — just `Ch N ↗`, with the chapter name in the tooltip. Pins outside the loaded board are **grouped** under one small heading rather than repeating the location on each chip. That heading is **the user's own names, not a fixed label** — `pinWhere` builds it as the version's name, prefixed with `bookTitle · ` only when the project has more than one book. So a note pinned into a version called "Template addition" gets a heading reading exactly that, sitting between "Pinned in" and the Archive/Delete row. Worth knowing when reading a bug report: unexplained text in that block is usually a version name, not chrome (Session 49 — it was mistaken for a stray label once). Clicking switches book and version through the normal stashing actions, closes the panel and opens the chapter (`jumpToChapter`); world pins sit under a "World" heading and open the World panel with that entry's window open (`jumpToWorldEntry`). Data from `findAssetPins`. |
| App | Archive / restore | ✅ | **One rule for characters, world entries and assets** (schema v8): archiving flags `archived` and touches *nothing else*. The record leaves its roster/library and every picker, so it can't be attached to anything new, but every casting, reference and pin it already has is kept and renders dimmed (`ARCHIVED_DIM`, 50%) with an "archived" tooltip or an "Archived" caption. Restore just clears the flag, so it is always lossless. Each panel lists its archived records under a collapsed "Archived · N" shelf (`ui/ArchiveShelf.tsx`, shared by all three) with Restore and a Delete the panel confirms. Archive confirms count castings/references **across every version and book** (`countCharacterCastings` / `countWorldReferences` / `countAllAssetLinks`) and say so out loud, because the card above them counts the loaded board only and the two numbers differ often. |
| Notes | Archive / restore (history) | — | Until v8 archiving an asset ran the same five-location unpin sweep as delete, so an archived asset was attached to nothing by construction and restore brought it back bare. Assets archived under the old rule stay unpinned: the pins were dropped from the saved document at archive time and no migration can recover them. So a note archived before v8 restores empty while one archived after restores whole — expected, not a bug. |
| Notes | To-do lists as a pinnable resource | ✅ | Schema v6 `TODO` asset with `items[{id,text,done}]`: checkboxes, add/remove tasks, "N/M done" in the row and library caption, pinnable into chapters and world entries like a note. Exported as real markdown checkboxes (`- [x]`), blank lines omitted. The add row reads **+ Note · + To-do · + Image** everywhere `RefList` appears. **Enter inserts the next task directly below the one you're in and moves the caret into it** (Session 53); "+ Add task" appends to the end and focuses that. **Backspace in an *empty* task deletes it and merges back into the one above, caret at the end** — the undo of that Enter. It only fires on the *first* row's terms: with text in the field Backspace stays an ordinary character delete, and on the top row it does nothing (nowhere to merge into), which is also what stops a held Backspace from chewing through the list. The ✕ remains the way to remove a top or non-empty task. Both views share one `checklist` helper, so the keyboard behaves the same in cards and rows. |
| App | Remove vs. archive vs. delete | ✅ | Session 47b, extended in Session 55: one meaning per control — an **✕ detaches** (a cast or world chip off a chapter; since 2026-11-22 a pinned note is taken off a chapter / world entry with "Remove from this chapter / entry / piece" in its window, the word standing in for the ✕; confirm button says "Remove"), a labelled **Archive** retires without destroying (keeps every attachment, reversible), and a labelled **Delete** destroys — "Delete character", "Delete entry", and plain "Delete" in the shared library, where the confirm is what names the blast radius: "Delete this note everywhere?". Archive and Delete sit side by side at the foot of the record's window (the expanded card, before 2026-11-22) in all three panels, **Archive first**, matching the order the shared library's destroy row has always used — the reversible action reads before the destructive one. (Session 55 shipped the panels the other way round and it was caught reviewing the spec against the code.) `RefList`'s `removeMode` prop picks which affordance a list gets; only the library passes `destroy`. |
| App | Nothing saved until typed | ✅ | Session 47: "+ Add character / world entry / Note / To-do / Image" open a **draft** card that isn't in `doc` (a to-do counts as typed on its title *or* a task's text) — the record is created by the first keystroke (`charDraft`/`worldDraft` in the store; `RefList`'s own draft row). So a blank record is never saved, listed or castable. `lib/prune.ts` sweeps records *emptied later* (and pre-existing blanks) on the same panel/modal close, clearing their ids from every chapter. |
| Characters | Tiles + window | ✅ | Tiles in the drawer, a click opens the character's window (since 2026-11-22; see "Detail cards look and open like chapter cards"). |
| Characters | Add / inline edit | ✅ | "+ Add character" opens a blank **draft** in its window (a card before 2026-11-22); the character exists once you type (Session 47, superseding Session 27's "new entries start empty"). Every field editable in the window, from the drawer or from a chapter's cast chip. |
| World | Tiles + window | ✅ | Tiles in the drawer, a click opens the entry's window (since 2026-11-22). |
| World | Add / edit / refs | ✅ | Name/category/desc/notes in the entry's window; refs via the shared `RefList`, as tiles inside it. |
| Characters / World | Rearrange cards | ✅ | **2026-11-22** (`docs/PLAN-detail-cards-reorder.md`, mockup `docs/mockups/detail-cards-reorder.html`). **The ⠿ grip at the start of a tile's top row is the only drag source**, so a click anywhere else still opens the window, and the grip never does (it is `data-no-open`, and the click the browser fires after a drop, which lands on the tile itself when a card is dropped back where it was, is swallowed). A press lifts after **4px**, the board's click slop applied to the grip. **The other tiles make room live**: the list is drawn in a preview order and the carried card's own element stays mounted as the dashed space (same key, contents hidden), so its size is exact and a finger's pointer target never leaves the page; the store changes only on release. The space goes before the first tile the pointer is ahead of in reading order (above its row, or in its row and left of its middle; the one-column mode went with the side panel on 2026-11-26). Hit-tested against layout boxes cached after each change (relative to the list, so scrolling never stales them); the slide (200ms, off under reduced motion) is interrupted cleanly by cancelling running animations before measuring. Auto-scroll within 48px of the scrolling area's edges. The carried card is portalled to `<body>` at z 90 (over windows at 65, under confirm at 100). **Pointer events with `touch-action: none` on the grip only**, so a finger drags by the grip and the rest of the list still scrolls: the first touch drag in the app (not yet tried on a real touchscreen). **Typed position:** a faint number at the end of the top row, **shown only while rearranging** (Ray, 2026-11-21): a press or focus on a grip or number turns it on for that list, and a press elsewhere, Escape or focus leaving ends it; numbers follow the preview while a card is carried. **Keyboard:** arrow keys on a focused grip move one place, focus stays on the grip, and a live region announces the move. **Order is the array**: `reorderCharacter` / `reorderWorldEntry` share `moveAmongVisible` with `reorderAsset` (index counts visible items, archived keep their slots, so Restore puts a card back near where it was). No new field, no schema bump. The new order shows in the chapter's cast and world pickers and in Markdown export; board and timeline cast avatars keep each chapter's own order. The phone shows the order after sync with no update (it keeps array order on load, save and merge) but cannot change it yet. The draft tile has no grip or number. The relationship chart follows roster order for characters nobody has dragged on it and for "Arrange in a ring" ("Relationships and the relationship chart"). One hook, `useTileReorder`, behind Characters, World, the library, a world entry's references and a chapter's pin chips. |
| Notes | Story notes editor | ✅ | Auto-saved, in export. |
| Notes | Images downscaled on import | ✅ | `readImageForStorage` in `lib/files.ts` (2026-08-18), used by both upload sites — image assets and book covers. Longest edge 2048, measured against the lightbox (92vw, then 1.6× on click) rather than picked round; JPEG at 0.85 **unless** the source can carry alpha and does, since a transparent PNG re-encoded as JPEG comes back on a black background. GIF and SVG never touch a canvas (one would lose its animation, the other its vectors). An image already within the edge and under 1MB is stored byte-for-byte. It never rejects: an undecodable format, a canvas that will not paint, or a re-encode that comes out bigger all fall back to the original data URL — this is an optimisation, not a gate. The reason it matters after the pictures left localStorage is that the *document* is still what gets exported, synced and read by the Android app. |
| Templates | Insert / replace skeletons | ✅ | 33 structures + blank starter (34 template cards), every structure carrying per-chapter writing prompts; incl. 9 life-story arcs and 14 genre beat sheets (4 of them magical realism, Session 50); facet filter bar. The card's tag pill is **pinned to the right edge**, not trailed after the name (Session 54) — the name is what varies in length, so trailing it put the tag in a different place on every card, and on a two-line name it squeezed the pill until its own text wrapped. `items-start` keeps the tag on the name's first line; `shrink-0` is what stops the pill breaking. |
| Chapters | Chapter roles | ✅ | **2026-12-22, tested by Ray on localhost** (`docs/book-sections/`). **No schema bump**: see "Chapter roles" below. Android shows and edits them from build 87 (`948d1fc`); earlier builds keep `role` but show these as ordinary chapters. |
| Templates | Short story templates | ✅ | **2026-12-13, shipped after Ray's local test** (`docs/short-story-templates/`, PROJECT.md). Web only, **no schema bump**; the phone is unchanged and shows the result as plain scenes. A short story (not an essay, poem or Other) has **File → Use a template**, and the window opens by itself after New project → Short story. Its set is Blank (one empty scene) plus 16 of the book structures (`lib/shortStoryTemplates.ts`), with filters **All / Structure / Genre**, each template in exactly one group; it opens on All. Each card has one **Use** button. With no written scenes it applies at once; otherwise a dialog offers **Cancel / Insert / Replace** (`ConfirmDialog` `altAction`). Insert drops blank cards at the end of the writer's scenes (blanks between written ones stay), the dialog's count follows the document while it is open, and applying a template leaves scene select mode. Beats become scenes on the Map (`"Title: prompt"`, within the 200-character cap; 8 structures reworded for scenes, genre prompts as they are). Template acts are dropped and prose in Write is never touched. With a story target, each scene card shows its even share ("~630 words", display only). Books keep all 34 cards and their Replace / Insert buttons; the path is `applyStoryTemplate`, not `applyTemplate`. **Known limit:** a Map scene card shows three lines and scrolls past about 90 characters (as in book chapters), so many prompts read in full only in Write's beat rail. |
| Import | AI prompt + markdown parse | ✅ | Prompt copy, drop-to-parse, summary card, opens as a new project. Parser tolerates AI drift (Session 43). Validation still only errors on 0 chapters. **A numbered marker alone on its line (`2.`, `2)`) is an empty beat**, not a stray number — a blank scene exports as `2. ` and arrives trimmed, so without this rule it vanished and every later link shifted up a seam. Only the **numbered** form may stand alone; bullets still require their space, because relaxing the shared rule to `\s*` would read a lone `*`, an emphasised line (`*She lies here*`), `---`, `+1 …` and `3.5 hours later` (as "5 hours later") all as beats — the exact drift tolerance Session 43 exists to protect. **The export format did not change.** |
| Import | Manuscript comes with it | ✅ | A **Map only / Map + manuscript** toggle in step 1 swaps the copied prompt (2026-08-06). With prose on, each chapter carries its text under `#### Manuscript`, last in the chapter, ending at the next `###`/`##`; the parser lifts that block off the chunk **before** the scene matcher runs, or a paragraph beginning `- ` or `1. ` would be read as a beat. Prose lands in `chapter.manuscript` and the chapter opens as `draft` rather than `idea`. `manuscript` is left **undefined** when the block is missing or wordless, because that is the value `syncChapterWords` reads as "never drafted". No new counting code: the parser hands each written chapter to `withManuscript`, which promotes the AI's estimate to `target`, and `openDoc`'s `reconcileWords` then counts the real prose — cards read `27 / 3.2k words`. (Until 2026-10-04 the promotion happened inside `reconcileWords` itself; see the *Word count is derived* row.) Off by default: the map costs a page, the prose is the whole book. The prompt asks for parts split at chapter boundaries rather than a compressed book, and forbids summaries or `[chapter continues]` in place of text. |
| Export | Markdown (story map) | ✅ | Copy + download. A readable snapshot of the map, and the shape `parseImportMarkdown` reads back — its `[[wikilinks]]` and `—` field separators are **this format's own syntax**, not a promise about another tool (§7). Scenes are a plain numbered list: **no seam tags** since 2026-10-13 (see "Connector labels dropped"), and the import prompt no longer asks for them; a tag left on an old file's scene line is stripped on import. **The `# heading` is the project title** outside a series, and the active book's title inside one (where the project title is the series'). Until 2026-10-07 it read the book record's title always, and that record kept the title from import, so a renamed project exported its map under the old name while the manuscript showed the new one. `setProjectTitle` now renames the active book too when there is no series. **An anthology's summary line counts pieces** ("across 4 pieces", 2026-11-22); everything else keeps the book layout, because section headings in place of `## Act` would drop every piece on re-import (see "Anthologies"). The phone's `Markdown.kt` matches, except that its `#` heading still reads the book record's title. |
| Export | Project file (.json) | ✅ | Save + "Open file…" in the Projects modal (Session 9). |
| Series | Planner view + mode toggle | ✅ | Book cards editable in place (title, premise, status, cover, link labels). |
| Series | Add book / reorder / auto-arrange | ✅ | Toolbar "+ New book" and "Auto-arrange" (series map only). In Read only it arranges this window only and is never saved (see Read only). Reorder via grip handle: map drop → confirm → resequence + re-arrange; timeline drag → live reflow. A map drop lands the book **before** the card it hit, with an **End of series** slot past the last book for the tail — same rule as the chapter board. The map drop also **re-tests at release** now (2026-08-05), instead of trusting a ref only written inside the coalescing rAF; it had the same frame-staleness the board fixed when multi-chapter reorder landed (see the "Drop target is hit-tested at release" row), and the new end slot would otherwise miss a quick flick. |
| App | Expand-only panels and chapter modals | ✅ | **2026-11-26 (Ray).** Characters / World / Notes render through the shared **`Drawer`** at one size: the panel filling the viewport, content capped at 1180px and centred, inside the usual `Scrim` so the app behind it is inert. The 460px side panel, the panels' **Expand / Collapse** button (`SizeButton`) and the `panelExpanded` pref are gone, and so are both chapter modals' Expand / Collapse (`sceneFlowExpanded` on the story map, `manuscriptExpanded` on the manuscript; Ray, the same day: they were one control originally). All three prefs are stripped from a stored shell on load (`RETIRED_PREFS` in the persist `merge`), so an old `false` cannot bring a partial view back; no schema bump, nothing in the project file changed. Lost with the side panel: seeing the dimmed board beside a panel, the one-column tile list, and **closing a panel with a backdrop click** (the full-screen panel covers its scrim, and the panels have no Escape, so ✕ is the way out). Impact notes: `docs/expand-only/IMPACT.md`, before/after mockup `docs/expand-only/mockup/index.html`. The backdrop click came back the next day with the redesign: see "Characters, World and Notes as modals". |
| App | Characters, World and Notes as modals | ✅ | **2026-11-27 (Ray, from an approved mockup; the mockup and its notes are local design files, not in the repo).** The three panels open in the **expanded chapter modal's frame** instead of covering the window: `Scrim fill` (16px of dimmed board showing all round, 2px backdrop blur kept for now), a `rounded-2xl` panel with the chapter's border and shadow, and the chapter's header: `px-[26px] py-[22px]`, 24px serif title, 14px soft subtitle, a meta row of chips (`MetaChip`, styled like the chapter's word count) and ✕ top right. **A click on the dimmed band closes the panel again** (lost with expand-only); there is still no Escape for panels, as for the chapter modal. Meta chips: Characters has the **Roster / Chart** switch, "N on the roster" and "N ties" (ties between two characters still on the roster, the tiles' rule); World has a count per category (Place, Faction, Lore, Event; archived entries not counted); Notes has the story notes' word count (`countWords`) and "N in the library". **Content fills the window's width** (the 1180px cap is gone): tile grids gain columns, the Story notes box runs full width and is otherwise as before (9 rows, its own Expand), the relationship chart fills the body. Body padding matches the header (26px / 22px). Unchanged by Ray's choice: a tile still opens its `DetailWindow` on top (not a split view), the Archived shelves stay, the Timeline is as it was. All in `Drawer` (`ui/Overlay.tsx`), which now takes `title` / `subtitle` / `meta` / `label` instead of a whole `header`. Web only; nothing in the project file changed. |
| Characters | Relationships and the relationship chart | ✅ | **2026-11-22** (`docs/PLAN-relationships.md`, mockup `docs/mockups/relationship-chart.html`). **Data:** three optional top-level fields, no schema bump, all series-wide like characters (`lib/relationships.ts`): `relationships` (one record per **unordered** pair: `a`, `b`, `kind?`, `label?`, `aView?`, `bView?`, `notes?`), `relationshipKinds` (the project's own kinds `{ id, name, color 1-10 }`; **absent = the starter six** Family, Friend, Romance, Mentor, Rival, Other with fixed ids, so two copies that never edited kinds agree; `[]` = no kinds) and `relationshipLayout` (character id → `{ x, y }` fractions of the chart, only for characters that were dragged). `normalizeDoc` whitelists all three and reads defensively: a tie to a missing character, a tie to oneself and a second record for a pair are dropped; a kind naming no kind is cleared (the tie stays, as "No kind"); positions are clamped and dropped for missing characters. **Editing:** the character window's **Relationships** field, under Appears in (also from a chapter's cast chips): each tie with both points of view, click to edit, "+ Add relationship"; the editor is a `DetailWindow` stacked on the character window (Cancel, Escape or a click outside leaves it unchanged). The picker leaves out the character, archived characters and anyone already tied to them. **Kinds** are edited in **Edit kinds** (from the editor or the chart): rename, recolor from ten muted swatches (`--sw-1`…`--sw-10` in `index.css`), add, remove; removing a kind in use asks first and its ties become "No kind". **Saved default** (Ray, 2026-11-21), built like Author details': `relationshipKindsDefault` in the store, this browser only and never in the file, copied into new projects (`newProject`, `startFresh`) and into a project with no kinds and no relationships when the chart or Edit kinds opens; the footer offers Save as default / Use saved default with the same three status lines. **The chart:** the Characters drawer's **Roster / Chart** switch (persisted as `charsView`); The switch just switches (since 2026-11-26 the drawer is always full screen; before, Chart forced it full screen and the side panel showed the roster). **Drag characters anywhere** (pointer events, `touch-action: none`, the board's 4px click slop; arrow keys move a focused character); the position is saved on release. **Anyone not dragged sits on a ring in roster order**, so rearranging cards arranges them; **Arrange in a ring** clears every position. A click on a character highlights their ties and dims the rest (nothing moves); a click on a line shows both points of view with Edit. **Labels never overlap**: each tries spots along its line from the middle out, then beside it, and takes the first clear of every character and every label already placed (short lines first; least overlap wins on a crowded chart); labels draw above characters. Kind filters, "Show archived characters" (off by default; archived ties draw dimmed and dashed). The tile footer adds "N ties" (archived partners not counted). **Delete** removes a character's relationships and chart position (`deleteCharacterDoc`), and both delete confirms say how many relationships go; **archive** keeps them. A blank character that has relationships isn't pruned as empty. **Joining projects** (merge into a series, bring a piece into an anthology) unions the relationship fields (`unionRelationshipFields`), after `reconcileIncoming` (`lib/join.ts`) has given a fresh id to any incoming character, relationship or stored kind that differs from the target's record with the same id (ties and positions follow); the target still wins a shared pair between two unchanged characters; taking a piece out of an anthology copies the relationships among its own cast. **Compare and merge:** each relationship is a row ("Wren and Sela"); `Relationship kinds` and `Chart layout` are story-wide rows taken whole (story-wide units 12 → 14). Taking a relationship from the file brings in both its characters and its kind if missing ("Also coming along"). **Markdown export** lists each character's relationships as wikilinks (export only, not re-imported). **Android:** carries all three fields untouched (top-level extras through `Normalize.kt`'s `d.toMutableMap()` and `StoryDocSerializer`), shows them as one "Other story settings" row in its own conflict dialog, and has no relationship UI; a character deleted on the phone leaves its ties behind until the web drops them on read. A fixed map: relationships don't change over the story (deferred). |
| App | Detail cards look and open like chapter cards | ✅ | **2026-11-22** (`docs/PLAN-detail-cards.md`, mockup `docs/mockups/detail-cards.html`). Every record you can open is a **`DetailCard` tile with the board chapter card's face**: an ink badge, a small uppercase tag, the name in serif, two lines of body, a mono count line. Characters (initials in their colour · role; archetype · in N chapters), World entries (category; on N chapters · N refs), and the `RefList` items in the Notes library and a world entry's References (position number · kind; the note, the open tasks or the picture; to-do progress · pins). **Inside a chapter or anthology piece every tab list is chips instead** (Ray, 2026-11-22, after comparing now / all tiles / all chips in `docs/mockups/detail-cards-tabs.html` and `detail-cards-chips.html`): the cast and world chips are as before, Pinned references are compact pills (`RefList layout="chips"`: grip, typed order number, title, kind), and **clicking any chip opens the same window** the drawers use. From a chapter or piece the character and world windows' foot reads "Remove from this chapter / piece" (Archive and Delete stay in the drawers); a chip's ✕ still removes it without opening anything. **A click opens the record in a `DetailWindow`**, a centred dialog over whatever opened it, holding the same fields the expanded card had, in the same order, with Archive / Delete (or "Remove from this chapter / entry / piece") at its foot. Tiles never edit. **Layout:** the drawers are a grid (230px minimum; the side panel's one column went with it on 2026-11-26); a chapter's pins are a 200px grid, a world entry's references 170px. **The window** is portalled at z 65 (over drawers 55 and the chapter modal 50, under the lightbox 80 and confirm 100); windows stack (a reference opened from its world entry's window) and **Escape closes the top one only**, never while a confirm or the lightbox is up. "+ Add …" opens the window on the blank draft with its first field focused; closing an untouched draft drops it, as leaving a panel always did. "Appears in" chips close the window and the panel on the way to the chapter. **The List / Cards switch is gone** (`ViewToggle`, the `refView` preference), everywhere. Unchanged: the story notes box, a chapter's notes box, the archive shelves. Web only; nothing in the file changed, so the phone is unaffected. The tile's two optional slots (`grip`, `position`) are filled by the rearranging feature ("Rearrange cards"), and the character window holds the relationship chart's Relationships field (under Appears in). |
| App | One panel at a time | ✅ | The scrim covers the toolbar, so a second panel is unreachable by pointer — a click there closes the open one instead. `setPanel` also enforces it in state for the paths that open a panel from *inside* another surface (a draft started from the chapter modal, a note's world-pin jump), and re-opening the panel you're already in deliberately does **not** sweep the draft you're typing into. |
| Characters / World | Appears in → jump to chapter | ✅ | A character's "Appears in" chips, and a matching list on world entries, are buttons: clicking closes the panel and opens that chapter (`jumpToChapter`). Scoped to the loaded board, matching the "in N chapters" line above them — unlike a note's pin list, which spans books and versions because the asset library does. **Three scopes now coexist on one card and they are meant to differ:** "Appears in" and "in N chapters" count the loaded board, the archive confirm counts every version and book (`countCharacterCastings`), and a note's pin list spans the library. The archive confirm names its scope in the sentence for exactly this reason. |
| App | Light/dark theme | ✅ | `data-theme` swap on the root repoints the tokens in `index.css`; Tailwind reads them through `@theme`. **Dark is its own lightness ladder, not an inversion of light** (2026-08-04): same warm brown hue at low chroma, floor at OKLCH L 0.24 rather than near-black (a black background reads harsh against a design whose premise is warm paper), and a small +L step per surface — bg 0.24 → panel 0.28 → card 0.31. Ink lands at L 0.90, not white. Accents reuse their light hue with L raised ~8 points to clear the lighter floor. **`chip` sits between bg and panel in both themes**, because it is the recessed trough a control group sits in and `hover:bg-card` lifts out of it; putting it above `card` makes the resting state louder than the hover. Two known trade-offs carried deliberately: `rule` is lighter than `line` in dark and darker in light, so dividers read heavier than borders there, and `faint` on `card` measures 2.85:1, just under the 3:1 floor. **The canvas dot grid is its own token, `dot`, and is the one value that does not follow `rule` into dark** (2026-08-07 c): in light, dots are ink on paper, *darker* than the surface under them; equal to `rule` in dark that flips, and the grid reads as light specks sitting on top of the canvas instead of texture pressed into it. So dark puts `dot` (`#1a1712`) *below* `bg` (`#231f19`) rather than above it, and light keeps `dot` identical to `rule` (`#e1d6bf`), unchanged. All four canvases share it — board, timeline scene pane, chapter story map, series map. It is a separate token because `rule` is also every hairline border in the app, and repointing `rule` would have darkened all of those too. **The grid is not equally weighted on all four**: board and series map draw it on `bg`, timeline and chapter draw it on `panel`, so the dots have slightly more contrast in the panelled surfaces. Consistent token, not identical weight; a second value would be the fix if that ever matters. **Switched from Settings › Theme**: since 2026-11-27 a three-way segment, **Light / Dark / Auto** (see "Background scenes" below for Auto). From 2026-10-12 it was a row stating the current state ("Light" / "Dark") beside the Feather moon (light on) or sun (dark on). It was a 36px circle on the toolbar matching the portfolio site's button (2026-08-05 b), folding into a ⋯ menu when the bar was too narrow; it moved when the toolbar split into File (the work) and Settings (the app). |
| App | Background scenes and Auto theme | ✅ | **2026-11-27** (commits 682bedc and a0938ff; designed in a mockup Ray approved over several rounds, kept as local design notes, not in the repo). Optional animated scenes behind the app, adapted from TTePub's scene system (`src/components/backgrounds/`, ported from `TTePub/src/ui/backgrounds/`). **Scenes:** Plain (the default, today's look), and for dark Starry night, Underwater, Snowy night, Rainy night; for light Sunny day, Underwater, Snowy day, Rainy day. **Every scene but Plain has a counterpart** in the other theme, Starry night with Sunny day included (TTePub pairs neither), and picking one sets the other theme to it, so switching theme keeps the idea. **Retune from TTePub:** skies and particles warmed from blue to Estoria's browns (skies are CSS gradients mixed from the live tokens, so they land on `--bg`); Underwater has **no caustic shimmer**; rain falls at **half speed** in **short, varied streaks**, slanting down and to the right; Sunny day is the simpler look Ray preferred (glow, a fan of seven breathing beams, gold motes), on TTePub's clock mapping with a 6 s easing. **Engine** (TTePub's): two canvases, about 30 fps, devicePixelRatio capped (1.5 for Underwater) and refitted when it changes, stops while the tab is hidden, one still frame under `prefers-reduced-motion` (live). The layer is **fixed to the viewport**, behind the app at `z-index: -1`, portaled to `<body>`; while it is mounted `<html>` carries `data-scene`. **Settings:** Theme is **Light / Dark / Auto**; Auto follows the clock as TTePub does (light 6:00 to 17:59, dark otherwise; checked on open, once a minute and when the tab comes back). **Background** is a native dropdown for the theme on screen: Plain, that theme's scenes, then **Shuffle** (both themes shuffle; a scene other than Plain and the one showing is picked each time the app opens and when chosen; picks are never stored). **All of it is local UI prefs in the shell** (`themeMode`, `sceneLight`, `sceneDark` in `estoria:shell:v2`, beside `theme`), read back defensively by `readLookPrefs` (unknown values become Plain, a scene stored under the wrong theme becomes its counterpart, an older shell keeps its theme as the mode, and under Auto the clock sets the theme on load). **The project file does not change**, so the phone never sees it. `--bg-deep` was added for the dark skies. **Surfaces under a scene**, all from `index.css`, keyed on `:root[data-scene]` with hook classes: **every see-through surface is 40%** (cards, the chapter and panel frames, a piece's page, the timeline's act bands) **except the toolbar, the footer, the floating selection bars, sticky headers and small dialogs, at 88%** (`.scene-bar`, `.scene-bar-bg`), **and popovers and dropdown menus, at 95%** (`.scene-pop`, `--scene-pop-a`: every `Popover`, so File, Settings, the version menu and the narrow toolbar's More, and the inline pickers, the story map's cast, world and move-to and the shared-library `AssetLinkPicker`; raised from 88% on 2026-11-30, when Ray saw card text reading through a menu). The levels are pinned in `lib/sceneSurfaces.test.ts`. Inner columns on a frame (the beat rail, the story map's scene canvas, the relationship chart's canvas) take a light 45% `--bg` tint; headers that nothing scrolls under have no fill. Form fields, chips, toasts and drag ghosts stay solid. **Backdrops are clear and only the top layer shows:** every backdrop (`Scrim`, the tile's `DetailWindow`, Welcome, Recovery) is in one layer stack (`OverlayLayer` / `useOverlayLayer` in `ui/Overlay.tsx`); under a scene each is clear, the app is hidden behind any of them, and every layer below the top (`data-covered`) is hidden too, so each frame sits alone over the scene, never over other text. The top is chosen by z-index and then document order (`lib/layers.ts` `topLayer`, tested), not by mount order, so a draft window that opens with its panel still shows. No backdrop is hidden by the rule on the app, so dialogs rendered inside a hidden region (the Footer's sync conflict and Drive link dialogs) still show and take clicks. Light `--soft` on a 40% frame measures 3.99 at the worst sky stop (Plain 4.34), `--faint` 2.18 (2.38); dark 6.14 / 3.28. **Small dialogs show the layer you were in, blurred** (Ray, 2026-11-28, after a lab of five options, `docs/SESSIONS.md`): when a centred layer (a confirm, an alert, a tile's `DetailWindow`, Welcome, Recovery) is on top, the layer directly under it (`data-under`), or the app itself when nothing else is open, stays visible, the dialog's backdrop blurs everything behind it at **5px** with no dim, and its frame is 88%. While it is open **the scene is paused** on its current frame (`setScenePace` in `engine.ts`, driven by the layer stack in `ui/Overlay.tsx`) and resumes with no jump, so the blur is of a still image: measured on an M3 at 2x, about a tenth of the GPU time of a running scene, 60 fps throughout. Light `--soft` on such a dialog measures about 4.1 at the worst stop of Above water's teal sky (2.77 at 40% over a bare scene). Full-window layers (the chapter, a panel) keep the clear backdrop with what is behind them hidden, and no blur, since the scene keeps running there (a blur over a moving layer repaints every frame). **The dot grid is for Plain only** (`.scene-dots`: board, series map, timeline scene panes, story map canvas, anthology board, relationship chart). **Connector lines stop at card edges** under a scene: `ui/CardCutout.tsx` masks each connector layer (board, story map, timeline, series map) with every card's box cut out, using measured heights (`useCardHeights`) where cards only have a `minHeight`; on Plain there is no mask. **Plain** is exactly as before, plus a faint paper texture under the dot grid (`components/backgrounds/paper.ts`, painted once per theme, `--paper` on `<html>`, drawn on the app root). Rules in `lib/look.ts`, tested in `look.test.ts` with the ported `scenes.test.ts`, `sun.test.ts` and `engine.test.ts` (Node fakes; TTePub's component tests need jsdom, which Estoria does not use). A temporary opacity slider's pref (`sceneSolidA`) is in `RETIRED_PREFS`, so any stored value is dropped on load. |
| App | File and Settings menus | ✅ | **2026-10-12, build 26.** The toolbar's one File menu had reached 14 entries and ran About off the bottom of shorter windows (Chrome only escaped because Install was already hidden there). Split by what an entry is about: **File ▾ is the work** (projects, changes of form, import / save, backups, Author details) and **Settings ▾ is the app** (Zoom, Theme, Google Drive, then Install, Contact, About last, as a Settings screen ends on iOS, Android and Windows). The Settings button carries a `but` dot until Estoria runs standalone, so Install is not buried. `Popover` caps at the room below its anchor and scrolls past it, so no menu can hide its last items again. **Android keeps its single menu as it is, by decision** (Ray, 2026-10-12): the split is web-only and not a parity gap, recorded in the Android SPECS §7 too. **2026-12-27: File has two submenus that open in place**, to keep it short: **Change form** (Turn into single piece, Make this an anthology, Make this a series; only a standalone book has two or more) and **Import and save** (Import markdown, Save to file, Backups & conflict copies). A submenu needs two or more items: a single piece's *Expand into a book* and an anthology's *Make this a book* are their own rows, and a series book has neither. Everything else keeps its order, with Use a template and Pace at the top level. One submenu is open at a time and both start closed each time the menu opens. File now takes the keyboard as More does: focus moves in, ↑ ↓ Home End move, → opens a submenu, ← or Escape closes it (the next Escape closes the menu, or steps back inside More), Tab closes. Rows and conditions are `lib/fileMenu.ts` (`fileMenu.test.ts`). |
| App | Background scenes, round 7 | ✅ | **2026-11-27 (Ray, mockup round 7: `docs/backgrounds/mockup-r7/`, every value and measurement in `docs/backgrounds/mockup/NOTES.md`, "Ray's picks"; both are local design notes, not in the repo).** Builds on "Background scenes and Auto theme" above and supersedes its scene list (four per theme) and its note that every sky is mixed from the live tokens. The surfaces under a scene and the prefs are unchanged; the engine gains one optional renderer hook (`attach` / `detach`) and now tells `paintFrame` whether a frame is a real still frame or only the repaint after a resize. **Thirteen scenes, six per theme:** dark Starry night, Underwater, **Sea bed**, **Above water**, Snowy night, Rainy night; light Sunny day, Underwater, **Sea bed**, **Above water**, Snowy day, Rainy day (new ids `sea-bed`, `sea-bed-day`, `above-water`, `above-water-day`, each paired with its twin). The water scenes sit together in the dropdown, surface last. **Shuffle** draws from all six of a theme (was four), never Plain and never the one showing; it needed no change of its own, since its pool is the scene list. **Sunny day** is a deep blue sky (`#89c2ed` → `#b2dbf4` → `#f5eede`) under the same sun, beams and motes. **Underwater** by day is the turquoise lagoon of Ray's photos (`#a2dcdf` → `#6ecbd0` → `#40b6c0`, white shafts, bubbles with a turquoise rim), by night a matching teal (`#09282a` → `#05171b`, teal shafts and motes), replacing the sea green. **Sea bed** is the same water over sand: sunlit ripples (moonlit and faint by night) on a sand floor in the bottom fifth, painted once on the static layer. **Above water** is shallow water seen from above: by day turquoise easing to pale sandy shallows (Ray's third photo), by night deep teal easing to a darker warm grey; a soft, patchy **caustic net** (white at 0.6 by day, teal at 0.4 by night) drifts and loops every 14 s, with a few glints, by day in a patch under the sun's clock position. The net's 24 frames (a seamless 240-cell tile of warped cell edges, `causticNet.ts`) are computed **in a Web Worker** (`causticNet.worker.ts`, about 0.44 s, no main-thread long task), once per session and shared; until they arrive the water shows without the net, which then fades in, and the engine's new optional `attach` hook repaints a reduced-motion still frame when they land. Each frame then costs about 0.13 ms. **Rain** is about twice as strong with streaks 1.2 times as wide (Ray found it too subtle); counts, lengths and speeds unchanged. **Contrast, chosen by eye:** Ray accepted that the deep blue and turquoise light skies take soft and faint text on a 40% frame below the old floor (3.99 / 2.18): Sunny day 3.19 / 1.75, Underwater 2.75 / 1.50, Sea bed 3.13 / 1.71, Above water 2.77 / 1.52 at the worst point of the sky; prose stays 6.9 or more. Every dark scene holds the dark floor (6.14 / 3.28): Underwater 6.24 / 3.33, Sea bed 6.41 / 3.42, Above water 6.47 / 3.45. Those seven skies are fixed hex colors, not token mixes, so the browser blends them in sRGB exactly as measured. A stored id that doesn't exist (a later version's, or the mockup's working names) still reads as Plain. **The project file does not change.** If the worker fails, errors or doesn't answer in 15 s, the frames are computed one per idle slice instead; if that fails too, the water shows without its net and the next Above water layer tries again. Each layer frees its colored tiles when it stops. Tests: `scenes.test.ts` and `look.test.ts` (list, labels, pairs, Shuffle pool, stored prefs before and after round 7), `causticNet.test.ts` (the border, the value matching across both tile edges at several points of the loop, a net, the loop closing), `abovewater.test.ts` (repaint when the net lands, the net showing when a still frame is followed by motion, the fade-in and a resize repaint that doesn't flash it, tiles freed on stop, no net without failing), `abovewater.loadnet.test.ts` (the worker's frames shared, each fallback to idle slices: no worker, an error, an unreadable message, the wrong frames, no answer; a retry after a failure) and `engine.test.ts` (the still flag, the `attach` / `detach` hook). |
| Toolbar | Narrow windows | ✅ | **2026-11-28, commit c954427 after Ray's local test; merged to main, not deployed.** The toolbar used to scroll sideways with its scrollbar hidden, so at about 1080px (Ray's portrait monitor) File was cut off and Settings could not be reached. One row needs 759px (single piece) to 1169px (book board), and over 1500px for a series with long names. Now it stays one row and never scrolls; when the row would not fit, in order and each only when the step before is not enough: **(1)** New chapter / New book / Add piece, Auto-arrange and Characters / World / Notes become line icons (title and accessible name kept); **(1b)** the **"Estoria" wordmark** beside the nib hides and the nib stays, its name kept for screen readers (`sr-only`), measured as its own `brand` / `brand-icon` pair (since 2026-12-06); **(2)** **File and Settings fold together** into **More ▾** at the far right, where they are rows (**File ›**, **Settings ›**) that open their full menu in place with **‹ More** to go back, and the install dot moves onto More; **(3)** Characters / World / Notes fold, then Auto-arrange, the ↓ → direction, the add button, Scenes / Manuscript, Board / Timeline; **(4)** if still too wide (long names at 768), the names truncate. Ray's order (approach C in the approved mockup, `docs/toolbar/mockup/`, untracked). The decision is arithmetic in `lib/toolbarFit.ts` (tested) on widths from an invisible, inert copy of every control in both forms (the measurer in `Toolbar`), re-run by a ResizeObserver, so a wide window renders exactly the bar it did before and the answer never feeds back into its input; while a name is being renamed the copy reserves the input's 150px. The version chip is capped at 190px with its name in the tooltip. More is keyboard first: focus moves in, ↑ ↓ Home End move, Enter opens File › or Settings ›, Escape steps back then closes, Tab closes, focus returns to More (also after a toggle row); toggles carry `aria-pressed`. **Every `Popover`** now stays 12px inside the window and closes on Escape (newest only, not while a confirm is up), focus back on its button. **Footer:** status, sync message and hint shrink and truncate (hint first) instead of overflowing at 768 with long Drive lines. Under a scene the bar, More and its pages keep `.scene-bar` / `.scene-pop` (88%). Web only; no project file change. |
| App | Drafts (main/alt) | ✅ | Standalone forks since v4 (2026-07-17): toggle swaps the whole board (chapters/scenes/links/notes); add = deep copy of the current version. **Which version is "main" is chosen by the user** (v7, Session 54) — a star per row in the version menu writes `mainDraftId`. Before this, `"main"` was a hardcoded id fixed at seed time, so a writer whose real book lived in a fork got the amber "changes stay in this version" banner on their actual work and could not delete the empty stub. Promotion is a **relabel only**: no board is copied or swapped, which is what keeps pinned refs (they record a draft id) pointing at the text they were pinned to. The demoted version becomes ordinary and deletable. `resolveMainDraftId` pins the marker to a version that exists, defaulting a missing pointer to the seed id — so pre-v7 files behave exactly as they used to. |
| Persist | Local auto-save | ✅ | Via zustand persist → BrowserStorageAdapter (debounced; failures surfaced in footer). **Since 2026-10-07 each project's map is its own IndexedDB record** and localStorage holds only the shell (prefs, open project, project list) — see §2's at-rest table; the rest of this row describes the payload split, which is unchanged. **Split at rest, whole everywhere else:** the maps go out on a 500ms trailing timer, while manuscripts (`store/prose.ts`) and pictures (`store/images.ts`, 2026-08-18) go to IndexedDB on a 200ms one, sharing one database via `store/idb.ts`. `StoryDoc` is reassembled on load, so the store, exports, Sync and the Android contract only ever see one whole document — the ~5MB blob carries the map and nothing else. A blob written this way is marked `payloadsExternal`, and a load that cannot reach IndexedDB refuses rather than showing blank chapters and missing covers. Prose has a synchronous localStorage crash pad (IndexedDB is async, `beforeunload` is not); pictures deliberately do not, since megabytes of base64 in the pad would recreate the quota failure the split removes. |
| Persist | Nothing is written before the load answers | ✅ | The load lock (§2, 2026-08-11). Reading the store is async, so until it lands the store holds its defaults — the sample and `onboarded: false`, i.e. the first-launch chooser over a document that exists, with buttons that replace it. `writesArmed` gates every flush until a load reaches a definite answer; `Welcome` is gated on hydration, `Recovery` shows when the load failed, and `navigator.storage.persist()` is asked for at startup so the browser stops treating projects as evictable. |
| Onboarding | The chooser knows when it's wrong | ✅ | If it comes up over a document with work in it, "Keep working on this" leads and resolves the state without touching anything. The two replacing options go through a confirm that names the project and **carries a "Download a copy"** — the welcome screen is a full-screen overlay, so pointing at the File menu underneath it would be advice you cannot follow. Skipped entirely on a genuine first launch, where `doc` is still the untouched `sampleStory` object. |
| Onboarding | The sample opens as a map | ✅ | Its authored coordinates run left to right across ~2100px, so `useSample` auto-arranges on load with `bestColumns` sized to the current window (2026-08-11). The "Alt ending" fork takes the same positions — it exists to compare two endings, and the map shouldn't move underneath that. **Fresh starts open arranged too** (2026-11-27, commit 5a5f381): the sample is also the store's default document, which is what shows behind the Welcome screen, during a slow load, and after a failed load's "Continue without saving", and none of those run `useSample`. So `data/sampleStory.ts` ships it already laid out on Auto-arrange's first pass at a fixed **4 columns**, arranged in place (the store still recognises the untouched default by identity, `docHasContent`) and before the Alt ending is forked from it, so both versions share positions. Explore the sample still re-arranges to fit the window. **Saved layouts are never rearranged**: a stored project loads as its own object. Only the sample's positions changed; **the `.estoria.json` format is unchanged**. Tested in `lib/sampleArrange.test.ts`. |
| Persist | Cross-app Sync + rotating backups | ✅ | Footer "Sync" + folder icon. Reconciles with `<slug>.estoria.json` in the Estoria folder (shared with the Android app), writes a timestamped backup on every sync (newest 5 kept), auto-mirrors auto-saves into the file (fast-forward only), and saves the local state as a `-before-pull` backup before loading a newer file. Folder icon opens the file history popover (live/backup/conflict badges) with undoable per-file Restore. Runs over either target (next row). Replaced the "Back up" button 2026-07-03; see §8. |
| Persist | Two targets: a folder, or Google Drive | ✅ | Chosen per device under Settings → Google Drive ("Back up with…"). **A folder on this computer** (File System Access API, desktop Chrome/Edge only), or **Google Drive** through Drive's API on any browser, including Safari, Firefox and the iPad. Drive signs in once per device through the broker at `auth.labrarf.com` and stays signed in; files are addressed by Drive file ID, renamed in place, and never created without asking. A device with no target keeps local auto-save and the export menus. Built Sessions 66-67, Deploy B 2026-10-11 (behind a per-device switch), Deploy C 2026-10-12 (on every device); see §8 "Google Drive sync (as built)". |
| Persist | Drive status, Open from Drive, Back up all | ✅ | Footer line says when Drive last got this project's work, or why it didn't (needs reconnecting, paused, offline, changed elsewhere, can't see the file, other account). The Projects window shows each project's Drive state, **Open from Google Drive…** (how a new device or a wiped iPad gets its projects) and **Back up all to Drive**. New projects ask whether to back up to Drive. §8 "Google Drive sync (as built)". |
| Pace | Word log + Pace panel | ✅ | **2026-10-29.** Net words written per day are recorded as you type and stored **in the project file** (`StoryDoc.pace`, `lib/paceLog.ts`), so the history travels with Drive sync to every browser and the phone. **File → Pace** (and the footer readout, "+412 today · finishing Mar 20, 2027", which takes turns with the hint in the bottom-right corner, about 8 s each with a short fade, none under reduced motion, held while the pointer or focus is on it, and is left out when there are no words today and no pace is set; md and up, like the hint) opens `PaceModal`: the date you're aiming at vs the date your log implies, progress, the habit calendar, streaks and every recorded day with where it was written. Pace's maths is copied into `lib/pace/` from the Pace calculator (commit `308ca01`, one change: the head start may be negative, see `headStart`). **Progress** = prose written (chapters with a manuscript, every book's active version); **target** = every chapter's target added up, or its planned count where it has none (`projectTarget`), never stored. A cut-only day is listed but not a day worked (Pace's rule). **Import from Pace Calculator…** reads Pace's backup file: its days become `pace` cells, its pace settings come over, its target and total do not; a day Estoria already recorded keeps Estoria's count. Grow-only merge on every arriving document: see §8 "The Pace word log". **Draft done** (2026-10-29): a "Draft done…" button, confirmed, marks the draft finished (`pace.draft`, §8). The panel then shows the run instead of the outlook: done and start dates, how long it took, days written out of the run, days a week, words a writing day (each beside the goal), best streak, and how the finish compares with the goal pace's date and the due date. The calendar stops at the done day. Typing books nothing while done, and the footer readout says "draft done". "Reopen draft…", confirmed, writes a newer open state, and tracking and the outlook carry on. Not yet: cost ledger, what-if slider, burn-up chart, editing a day. The phone records its own typing (build 73) and, from build 74, keeps and honours "draft done" (no phone UI for it). Replaces the rolled-back per-browser `estoria.wordLog.v1`. |
| Proofread | Place and come-back flags | ✅ | **2026-12-27, Ray tested the marks on localhost.** **File → Proofread** is a switch (after Pace); Draft done turns it on, reopening leaves it. On: each paragraph of a manuscript has a margin mark in Edit and View to set **Stopped here** (one per book and version) or **Come back to this** (any number); Cmd/Ctrl+Enter sets the place, with Shift a flag. The footer shows **Stopped in Chapter 3** (click to go there) and **N to come back to** (a list that jumps); board, Timeline and anthology cards show the ribbon, "Stopped here" and the count. Opening the chapter that holds the place lands on that paragraph; other chapters open with the cursor at the end, as before. Off hides everything and keeps it. Marks are never printed or exported. Read only shows and jumps, nothing else. Data is in the project file (§8 "Proofread marks"). Web only: the phone does not show them. |
| Persist | Conflict compare + per-entity merge | ✅ | The conflict dialog's second mode: every difference is one row you take from either side, with both sides' field values on demand, bulk controls and a live tally. Whole-entity granularity; connections/versions/view stay whole-side; references a kept row needs are brought in and named first. A merge preserves *both* copies as conflict files. `lib/merge.ts` + `DiffAddress` in `lib/sync.ts`; web-only and no schema change (2026-08-08); see §8 "Conflicts (v2)". **Order units (2026-11-22):** Character order, World order and Library order are story-wide rows, so two copies that only disagree on card order can be compared and merged (before, that read "differ only in details this report doesn't name" with no merge). **Relationships (2026-11-22):** one row per relationship, plus story-wide Relationship kinds and Chart layout (14 story-wide units in all); a relationship taken from the file brings in its characters and kind. **Piece order (2026-11-22):** between two anthologies, "Piece order and sections" is one more story-wide row (15) and piece rows leave `num` and `section` out, so a merge never duplicates a number or splits a section. |
| Persist | Project / book renaming | ✅ | `EditableName` in the toolbar identity line — series ▸ book breadcrumb, both editable. |
| App | A crash you can get out of | ✅ | **2026-09-07.** React's answer to a component that throws mid-render is to unmount the whole tree, which is a white page — and in the installed app there is no address bar to reload from, so the only move left was quit and restart. Two `ErrorBoundary`s now stand between that and the writer. **Around the chapter modal**, keyed on `openCh` + `chapterMode`: a chapter that will not draw costs you the chapter, not the session, so the board, the toolbar and everything unsaved stay live behind a card offering *Close the chapter* / *Try again* / *Download a copy*, and the key re-arms the boundary as you navigate — without it one bad chapter would poison every chapter opened after it. **At the root**, in `main.tsx`: everything else lands on a full page saying the writing is saved, with *Reload Estoria* as the way out. Both write the error and its component stack to the console, and both put a whole-project `.estoria.json` one click away (`downloadProjectFile` straight off `useStore.getState()`), the same instinct as `Recovery`'s rescued copy — say nothing is lost, put a copy within reach, then offer the way on. Honest limits: **render errors only** (handlers, timers and promises never pass through render, so React never routes them here), and the theme comes from the `data-theme` the app already wrote on the document element, falling back to the OS preference for the one case that has neither — a crash on the very first render, where no effect has run and the store has not finished rehydrating. |
| App | Version / build stamp | ✅ | About shows `v… · build N · sha · time` from `window.__ESTORIA_BUILD__`; `npm run deploy` verifies the commit is live (Sessions 41–42). |

### Chapter roles (Prologue, Interlude, Coda, Epilogue)

An optional `Chapter.role`: `prologue`, `interlude`, `coda` or `epilogue`. Absent
means an ordinary chapter. A value this build doesn't know is kept in the file
and shown as a chapter. Books and series only: anthologies and single pieces
ignore roles but keep them. All the rules are in `lib/chapterRoles.ts`.

- **Numbering.** `num` stays plain position. The shown number skips role
  chapters, and a role chapter shows its name instead: badges ("PROLOGUE"),
  lists, Characters and World ("Prologue" where "Ch 3" would be), pinned
  references, Page setup, exports and Compare & merge. "N chapters" counts
  numbered chapters only. Delete and join confirmations count everything.
- **Placement.** The *opening* is the unbroken run of Prologues at the start, the
  *closing* the unbroken run of Codas and Epilogues at the end, the *body*
  everything between. Only an action by the writer moves a chapter: load, sync,
  pull, merge, map import and version switch never reorder.
- **Adding.** The arrow beside **+ New chapter** (in More when the button has
  folded away) offers Chapter and the four. A Prologue goes after the opening, an
  Epilogue last, a Coda before a closing Epilogue; an Interlude or a Chapter goes
  after the last chapter but before the closing. A new one is titled with its
  role, and a blank title is restored to it (both apps turn a blank title into
  "Chapter N"). Turning it back to Chapter clears a title the app filled in
  from a label, but only until a reload or project switch (remembered in memory,
  never saved, `lib/filledTitles.ts`). A typed title is never cleared.
- **Changing the label.** The number badge in the chapter's window is a menu.
  Prologue goes to the end of the opening (stays if already in or right after
  it), Epilogue to the very end, Coda to the end before a closing Epilogue.
  Interlude and Chapter stay put, unless they were in the opening or closing,
  which they leave for the nearest spot in the body. The menus list only the
  options, with no descriptions. A choice that would move asks first; label, order and board arrangement then
  change in one step. A Prologue outside the opening also offers **Move to the
  start**, a Coda or Epilogue outside the closing **Move to the end**.
- **Rearranging.** Chapters and Interludes stay in the body: dropped on the
  opening they become first in it, dropped on the closing or End of book last in
  it. On a board with a label, a drop that would change nothing puts the card
  back without asking. Such a card
  or End of book never lights up as a target (End of book is not drawn), and a
  refused drop says why in one line at the foot of the board for a few seconds. A Prologue, Coda or Epilogue goes exactly where dropped, and so does a
  selection holding one. The role travels with the card. With any role on the
  board, the confirmation also says what happens to the numbers. Links and
  auto-arrange are unaffected.
- **Templates.** Insert adds before a closing Coda or Epilogue. Replace keeps
  the four (Prologues, then the new chapters, then Interludes, Codas,
  Epilogues), and **asks first** whenever it would remove a chapter, in any book.
- **Export.** `.docx`, `.md` and `.txt` head them "Prologue. Title", or
  "Prologue" when the title is just the role. A title that already starts with
  the role ("Prologue: Before") is printed alone. The markdown map writes
  `### Prologue. Title` with no number, and import reads the role back from an
  unnumbered heading only, with a period, colon or dash (`### 1. Prologue` stays
  a chapter).
- **Map order.** The map follows the board: a new `## Act` heading starts each
  time the act changes, so an act can appear twice.
- **Compare & merge.** In a book, a chapter only the file has goes after the one
  it follows there, the file's order is used when every shared chapter carries
  its place, and a board that took any chapter is renumbered. The raw `num` row
  reads "position".
- **Tests.** `lib/chapterRoles.test.ts`.

---

## 5. How to run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build to dist/
npm run typecheck  # types only
npm test           # vitest: every src/**/*.test.ts, dev-only, never shipped
npm run preview    # serve the production build
npm run icons      # regenerate the app icons from art/ (ImageMagick)
npm run deploy     # build + publish to www.labrarf.com/estoria, then verify it's live
```

`deploy` refuses a dirty tree — commit first, so the SHA prod reports is real.
See §8 "Deploy runbook".

The service worker is production-only, so `npm run dev` never has one: to
exercise offline, the install prompt or the update toast, use `npm run preview`
(the app is at `/estoria/` there, not `/`). `npm run icons` is by hand only —
it never runs during a build or a deploy.

Node 20+ (developed on Node 24). VS Code: install the recommended extensions
(`.vscode/extensions.json`) for Tailwind IntelliSense + ESLint/Prettier.

---

## 6. Roadmap (suggested order)

1. ~~**Full chapter-detail editing**~~ — ✅ done (Session 2).
2. ~~**Inline editing for Characters & World**~~ — ✅ done (Session 3).
3. ~~**Project rename + multi-document picker**~~ — ✅ done (Session 6, Projects modal).
4. ~~**Timeline act band labels**~~ — ✅ done (Session 8). The pending "fit-to-view
   on timeline switch" is moot as of Session 51: the timeline has no camera to fit.
5. ~~**Markdown import parser**~~ — ✅ done (Session 9). `parseImportMarkdown`.
6. ~~**Open a project file from disk**~~ — ✅ done (Session 9). "Open file..." in
   the Projects modal. (Drag-drop onto the board still a nice-to-have.)
7. **Cloud backend = Google Drive + Google sign-in** — ✅ **built**, Deploy C
   2026-10-12 (v4), described in §8 "Google Drive sync (as built)". It
   became Drive as a second Sync target (a `SyncFolder`) plus a small sign-in
   broker at `auth.labrarf.com`, not a `GoogleDriveStorageAdapter`; the app
   stays on labrarf.com. This is the **only** external surface Estoria is
   getting: third-party integrations are closed (§7).

   > **Status (2026-10-12).** On prod for every device since Deploy C, which
   > removed the per-device `?drive=on` switch Deploy B shipped behind. Checked
   > on prod end to end before that (connect, existing folder, mirror, changed
   > elsewhere, conflict + merge, rotation, history + restore, Open from
   > Drive, a 5 MB project, two tabs, Disconnect on one device, still signed
   > in after an hour). Deploy C came ahead of the planned week of use, by the
   > user's call: one user, and the switch couldn't reach the iPad's Home
   > Screen app. **Still to check in real use:** the iPad (Safari, Chrome and
   > the Home Screen app), still signed in after a day. The record is
   > [`HANDOFF-drive-sync.md`](HANDOFF-drive-sync.md); the design and its
   > hazard register are [`PLAN-drive-sync.md`](PLAN-drive-sync.md).
   > **Not part of it:** loading only the open project at startup (§10.7
   > Phase 0's other half), and the Android app calling Drive's API (it keeps
   > the file picker).

8. **Saved copies when no folder is connected** — *future, noted 2026-10-04.* A
   change of form saves its copy as a project in this browser, and also as a file
   in the Estoria folder when one is connected. Without a folder (Firefox,
   Safari, or never set up) the copy exists only in this browser's storage, so
   clearing site data loses it. *Since Drive (2026-10-11):* with Drive
   connected the copy is also written to Drive, so this is left only for a
   device with no target at all. Option when picked up: offer a download of
   the copy alongside the change.

> **Cross-project note — the Android companion app (not built in this repo).**
> A **separate** native Kotlin/Compose app (decided 2026-07-02, since built); its
> own spec lives at `/Users/rfcl/AndroidStudioProjects/Estoria-aa/docs/SPECS.md`
> (with its session log beside it in `docs/SESSIONS.md`; the old single-file
> `ESTORIA-ANDROID.md` path this note used to give no longer exists). The v6
> brief written for that side is its **§3.1**.
> **It is not part of this repo's roadmap and does not add web work** — it is
> listed here only so web-side changes stay aware of it. What that awareness
> means in practice:
> - The Android app reads/writes the **same `.estoria.json` (currently schema
>   v9 — see `SCHEMA_VERSION` in `src/types.ts`; v4 = standalone version forks,
>   v5 = asset-backed pinned refs, v6 = `TODO` assets + `archived` + per-mode
>   scene layout, v7 = movable `mainDraftId`, v8 = `archived` on characters and
>   world entries **plus a reversal of what `archived` means**, v9 = a fourth
>   `ConnType`, `"none"`)**. Any
>   change to the document model here is a **cross-app compatibility event** —
>   coordinate schema bumps, don't silently reshape `StoryDoc`.
> - **⚠️ v9 is OPEN — the web app is on schema 9, the phone is on 8 (2026-08-07).**
>   `ConnType` gained a fourth value, `"none"`, for a scene seam that carries no
>   causal claim (see the "A seam can be left unlabeled" row in §4). The risk here
>   is **semantic, like v8's** rather than structural: nothing about the shape of
>   `sceneLinks` changed, so a v9 document parses on the phone — it is the
>   *meaning* of a value the phone has never seen that will not survive. Until
>   `Estoria-aa` takes `ConnType.None`:
>   - a v9 doc is **rejected outright** if the phone checks `schemaVersion`
>     the way this app does (`SchemaTooNewError`), which is the good failure;
>   - if it instead coerces unknown enum values, an unlabeled seam will most
>     likely come back as whatever its fallback is — and if that fallback is
>     `"therefore"`, round-tripping a doc through the phone **silently relabels
>     every unlabeled seam as causal**, which is exactly the invention v9 exists
>     to stop. Check which of the two it does before trusting a sync.
>   What Android needs: the fourth value in `ConnType`, `Normalize` mapping an
>   unrecognised link to `None` (not `Therefore`), no pill drawn for it, and — if
>   it ever writes markdown — no tag for it, plus untagged parsing back to `None`.
> - **v6, v7 and v8 are CLOSED — both apps were on schema 8 (verified 2026-08-01).**
>   Each of these was an open cross-app event for several days, and the warnings
>   that stood here are gone because the phone caught up, not because they
>   stopped mattering. Confirmed in the Android source rather than from its
>   session log: `SCHEMA_VERSION = 8` in `StoryDoc.kt`; v6's `RefKind.Todo`,
>   `items` and `scenePosCompact` all present with `Normalize` defending them;
>   v7's `mainDraftId` on both the doc and each book, carrying the "never compare
>   against `MAIN_DRAFT_ID`" warning; v8's `archived` on `Character`,
>   `WorldEntry` **and** `Asset`. The v8 one was worth checking properly, because
>   its risk was semantic rather than structural — and the phone documents the
>   reversal on the field itself ("a v8 doc can hold an archived asset with live
>   pins"), so it took on the rule change and not merely the new field. **What
>   each version added is still recorded in the bullet above and in
>   [`SESSIONS.md`](SESSIONS.md); what is retired here is only the "the phone
>   cannot read our files yet" warning.** Cross-app Sync was bidirectional again
>   from v8 until v9 opened above — which is the new event this note predicted,
>   and it closes the same way: when the phone reads `"none"` and means it.
> - **Manuscript mode added three optional fields and did NOT bump the schema.**
>   `Chapter.manuscript` (the prose), `Chapter.target` (the hand-set word goal)
>   and `StoryDoc.author` (the `.docx` title block) are all optional, which is
>   already the shape every existing document has — so this is **not** a cross-app
>   event and there is nothing for Android to match. Verified in `Estoria-aa`
>   that unknown chapter fields round-trip losslessly through two independent
>   layers: `normalizeDocJson` (`Normalize.kt`) builds each chapter with
>   `val out = p.toMutableMap()` and only *overwrites* known keys, and
>   `ExtrasSerializer` (`StoryDoc.kt`) captures unknown keys into `extra` on
>   decode and merges them back on encode. **Guarded by tests on that side**
>   (2026-08-02): `RoundTripTest` already covered the active board, and now also
>   covers a chapter in a `draftData` version and one in a stashed `bookData`
>   book — the two places forked prose lives, and a different normalize path
>   from the active board's. Recorded in that repo's §4(a) and session log.
> - **Two consequences to remember rather than fix.** A **prose-only edit on web
>   registers as a real change on Android**, because its conflict detection
>   hashes the canonical encoding — that is correct, not a bug. And the web app
>   now **derives `words` from the manuscript** while Android still offers a
>   hand-typed field, so a round trip can recompute a typed number away. That is
>   the first place the two apps would visibly disagree; if Android ever grows a
>   manuscript field, it should adopt the same two rules (leave a chapter with
>   no manuscript alone, and promote the old number into `target` rather than
>   overwriting it — a chapter whose prose was *deleted* reads 0). Note the
>   direction: Android **should not** derive `words` before it has a manuscript
>   of its own, since every pre-manuscript book there has a hand-typed count and
>   no prose to recompute from.
> - **The Timeline reading view is web-app only (Session 51) — by decision, not
>   by omission.** The user scoped it to the web app, and it is built so that
>   choice costs the phone nothing: it is pure presentation over data that
>   already exists (`Chapter.scenes`, `sceneLinks`, `ChapterLink`), it adds **no
>   fields to `StoryDoc`**, and its one piece of new state (`focusScene`, "open
>   the modal on this scene") is transient UI state outside `doc` and outside
>   `partialize`. So there is **no schema implication and nothing for Android to
>   match** — a phone that never builds this view reads and writes the same files
>   as before.
> - **`SCENE_TEXT_MAX` (200 characters, Session 56) is a web-side *input* rule,
>   not a document rule — do not enforce it on read, on either side.** It exists
>   so a timeline scene card can show its text whole, and the timeline is a view
>   the phone does not have. The web app never truncates: a longer scene (written
>   before the cap, or written on the phone, which has no such limit) keeps every
>   character, widens to show what it can, and carries an `N / 200` count. A
>   `.estoria.json` may therefore legitimately hold scenes over 200 characters,
>   and **validating or trimming against this number on import would destroy the
>   user's text to satisfy a layout constraint only one app has.** Not a schema
>   change and not a cross-app event; recorded only so the number is not mistaken
>   for a model constraint later.
> - **The `#### Manuscript` import block (2026-08-06) is a web-side addition to
>   the *AI import prompt's* markdown schema, not to `.estoria.json` — so it is
>   **not a cross-app event**, and prose written on either side still travels
>   between them through the JSON's existing `Chapter.manuscript` as before.
>   Worth knowing anyway: `Estoria-aa/lib/MarkdownImport.kt` has its own copy of
>   this parser and knows nothing about the block, and its scene regex is
>   `^\d+[.)]\s+`, so a *Map + manuscript* file imported **on the phone** would
>   drop every chapter's prose and could read a prose paragraph that happens to
>   begin `1. ` as a scene. The web app avoids exactly that by splitting the
>   block off before scene matching. If Android ever grows the same import mode,
>   port the split first; until then, import those files on the web.
> - The Google sign-in + Drive work (§8) **shares one Drive file** with the
>   Android app, which keeps opening it through Android's file picker (no sign-in
>   on the phone). Nothing in the web setup precludes a second (Android) OAuth
>   client under the same Google Cloud project later. What the phone still
>   needs (including the backup-prune fix the web made) is in Estoria-aa
>   `docs/SPECS.md` §7, "Google Drive sync on the web — TO DO on Android".
> - A future multi-user backend would be a **new adapter behind the existing
>   seam** for both apps — a reason to keep the `StorageAdapter` seam clean.

---

## 7. Integrations — CLOSED, not planned (decided 2026-09-19)

**Estoria is the end-to-end workflow. It does not project itself into another
writing tool, and no third-party integration is planned.** The loop is: map and
write on the web app, reach the same work from the Android app, and let the
shared file live in the user's Google Drive folder. That is the whole story —
see §8, which is where the real sync design lives.

This section used to plan an **Obsidian** folder sync as integration #1, with
**Google Docs** export behind it. Both are dropped. The section is kept rather
than deleted so the reasoning survives and nobody re-opens it by accident.

### Why a synced folder of files was dropped

- **It contradicts the shape of the product.** Obsidian sync meant a second tool
  owning the prose, which re-opens the round-trip problem Estoria exists to
  avoid: Estoria's model is a structured graph (board positions, typed
  connectors, scene layouts, per-book versions), the target is linear text, and
  reading edits *back* without losing structure is the expensive half. Paying
  that cost to hand the manuscript to an editor Estoria already has, in its own
  chapter modal, is a bad trade.
- **Conflict resolution would leave the app.** This is the real cost, and it is
  worth stating precisely because the *obvious* objection is wrong — see the
  correction below. Today Estoria reads the file itself, fingerprints it, runs
  the three-way compare, and when both sides changed runs `diffDocs` +
  [`merge.ts`](../src/lib/merge.ts) with reference closure. **Estoria owns
  correctness.** In a synced-folder topology it does not: it sees a local folder
  mutating underneath it, and a background sync app resolves by mtime or by
  "keep both, rename one". With **one file** that is survivable — a clobber is
  wholesale, and the fingerprint catches it on the next open ("file changed
  elsewhere, press Sync"). With **many files** it is not: a dumb syncer can merge
  *partially*, taking chapter 12 from the phone and the series bible from the
  laptop, and hand back a chapter casting a character id that does not exist.
  That is the §9 item 5 bug class arriving from **outside** the app, where
  nothing can detect it. Note the shape of this argument: it is about **many
  files**, not about folders.
- **SAF folder enumeration is slow.** `DocumentFile.listFiles()` is a known
  Android cost; Obsidian mobile draws complaints about it on large vaults.
  Opening one file is cheap, walking a few hundred chapter files on every open
  is not.
- **It puts a third-party sync app in the critical path** of the product's own
  sync story. Acceptable for a user who already runs one; a real setup cost to
  put in front of everyone else.

> **⚠️ Correction (2026-09-19) — an earlier draft of this section was wrong, and
> the wrong version is easy to re-derive from §8, so read this before citing it.**
> That draft claimed "the Android app cannot see a folder", citing §8's
> `ACTION_OPEN_DOCUMENT_TREE` note. **§8's claim is narrower than that and does
> not generalize.** It is about reaching *into Google Drive through Drive's own
> `DocumentsProvider`* — see the scope note on that bullet in §8. It says nothing
> about folders on the phone's **local** storage, where SAF grants persistable
> tree URIs normally. That is exactly how Obsidian mobile works: it reads a
> **local** vault folder, and a separate sync app (Autosync, FolderSync,
> Syncthing) mirrors that folder to Drive. Obsidian never talks to Drive at all.
> **Estoria Android could do the same.** The platform is not the blocker here;
> the bullets above are, and they are a choice about who owns correctness, not a
> limitation to hide behind.

The web side is **unchanged by that correction and is a separate constraint**: a
browser is not a filesystem. Estoria reaches disk through the File System Access
API — Chromium only, permission-gated, async, gesture-granted — and Firefox and
Safari get no folder access at all (§8, "No footer button where folder access
doesn't exist"). This limits *folder* features in the browser regardless of what
the phone can do. It is why the desktop side first leaned on a Drive-for-desktop
folder, and why Drive's API was added later (2026-10-11, §8 "Google Drive sync
(as built)"): Firefox, Safari and the iPad reach the same single project file
through it. That is the same one-file contract, not a folder of files, so none
of the objections above apply.

### Why Google Docs export was dropped

It rode the cloud milestone for OAuth, needed the `documents` scope and
realistically a small backend, and existed to hand a formatted manuscript to an
editor or beta reader. The **standard-manuscript-format `.docx` export**
(§4, "Manuscript (prose)") already does that job, offline, with no OAuth and no
backend, and in the format agents actually ask for. Nothing is left for a Docs
integration to add.

### What this does NOT retire

- **The markdown export stays** (§4, "Markdown (story map)"). It is a plain
  markdown rendering of the map, useful as a readable snapshot and as the thing
  the import parser reads back. It emits `[[wikilinks]]` and `— ` field
  separators; those are now just **the export format's own syntax**, load-bearing
  for `parseImportMarkdown` and for the Android app, not a promise about any
  other tool. See the em-dash exception in §3 Conventions.
- **`parseImportMarkdown` stays** (§6 item 5). It was built to make Import work
  and to be the AI-import read-back engine. That is its whole job now; it is no
  longer half of a pull-side for a vault.
- **The `.docx` / `.md` / `.txt` manuscript exports stay.** Getting prose *out*
  for a reader is a one-way export and always was. What is dropped is
  *syncing with* another tool, not exporting to a file.

### If it is ever re-opened

The one idea from the vault design worth keeping is **prose as separate files**,
and it is worth keeping for **durability, not interop**: chapter manuscripts are
the bulk of the bytes, are already markdown (`Chapter.manuscript`), are already
keyed four ways at rest (`ProseKey` in [`store/prose.ts`](../src/store/prose.ts),
which is a folder path in all but name), and a corrupt `.estoria.json` currently
costs the novel rather than costing the card positions. That is the same idea
§8's "How big can a project get?" reaches for under per-version/per-book file
granularity, and it belongs to the **§9 item 1** storage-granularity work, not to
an integration.

**The shape that survives all three objections above is a hybrid**, and it is
what to build if this is picked up: **prose as `.md` files beside a canonical
`.estoria.json`, with the JSON still authoritative.** The manuscripts are the
bulk of the bytes, are independent of each other, and are the thing worth being
readable by any text editor on any device; the JSON keeps the graph, keeps the
fingerprint, and keeps `merge.ts` able to reconcile — so **Estoria still owns
correctness** and a background sync app never gets to partially merge a project.
A user who mirrors their Estoria folder to the phone (the Obsidian-on-Android
pattern: local folder + a sync app) then gets their chapters readable there for
free, which is most of what the vault idea was ever worth.

The cost to be honest about: the prose then exists twice on disk, and the `.md`
copies can drift if they are hand-edited. Read-back stays behind an **explicit
pull**, never automatic — the stance §7 already took before it was closed.

**That idea is worked out in full in §10**, together with the lazy-loading half of
the same question, what can and cannot be markdown, and a phased order. Start
there rather than from this paragraph.

---

## 8. Auth, cloud storage & hosting plan (decided 2026-07-01)

Decisions locked with the user in the 2026-07-01 session. This is the concrete
shape of roadmap item 7 (cloud backend). **What was actually built is
"Google Drive sync (as built)" below**; where the 2026-07-01 bullets disagree
with it, it wins (marked inline).

### Auth — Sign in with Google, directly

- **Google OAuth directly**, no Supabase and no Firebase for auth. Drive
  already requires a Google account, so a separate auth provider adds nothing.
  Supabase/Firebase stay **optional later** only if a real hosted backend is
  ever needed. *As built:* not Google's in-page library but a full-page
  redirect through a small sign-in broker at `auth.labrarf.com`, so a device
  stays signed in (below).
- Web + Android use the same Google identity. Android needs its **own OAuth
  client ID** (normal Google setup), but no separate account-linking work.
  *As built:* Android doesn't sign in at all; it keeps opening the same file
  through Android's file picker.

### Storage — the user's own Google Drive

- ~~A **`GoogleDriveStorageAdapter`** implementing the same `load()`/`save()`
  interface as `LocalStorageAdapter`.~~ *As built:* Drive is **a second kind of
  Estoria folder under Sync** (`DriveFolder implements SyncFolder`), not a
  storage adapter. The browser store stays the only working copy; Drive gets
  the same `<slug>.estoria.json` the folder gets.
- **`drive.file` scope only**: the app sees only files it created, never the
  whole Drive. Works identically on web and Android.
- **Local-first stays.** `LocalStorageAdapter` remains as the offline cache;
  Drive syncs in the background. On first login, offer to migrate the existing
  local `StoryDoc` via the existing export/import path.
- **Cost: free at this scale.** The Drive API is free; storage comes out of the
  user's own Drive quota. No database to host or pay for.
- **Future sharing is not blocked**: Drive-native file sharing works
  immediately with no backend. Real collaboration (live cursors etc.) would be
  a new adapter added later — both can coexist.

### Google Drive sync (as built, Deploy C 2026-10-12)

> Offered on every device since Deploy C (Deploy B, 2026-10-11, showed it only
> on devices opened once with `?drive=on`). The design and its reasoning are in
> [`PLAN-drive-sync.md`](PLAN-drive-sync.md) (the hazard register, H1-H17);
> the prod test record is in [`HANDOFF-drive-sync.md`](HANDOFF-drive-sync.md).

**The goal:** Estoria backs up to Drive on every browser, including Safari,
Firefox and the iPad, which have no folder access. After connecting once per
device, saves reach Drive in the background with no taps or hourly sign-ins.

**Shape.** `lib/sync.ts` (fingerprint, three-way compare, conflicts, merge,
rotating backups, history, restore, the fast-forward-only mirror, the
"changed elsewhere" check) runs on a `SyncFolder`. `LocalFolder` wraps the
File System Access directory handle; `DriveFolder` talks to Drive's REST API
(`lib/drive.ts`). Everything above that interface is shared, so Drive got
every Sync behavior and the file contract below is unchanged.

**Targets, per device** (`lib/syncTarget.ts`). Safari, Firefox and the iPad can
only use Drive. Desktop Chrome chooses: Drive, or a folder on this computer.
**Settings → Google Drive** opens the chooser ("Back up with…"), which is also
where a device changes target or disconnects. A new project asks "Back up …
to Google Drive?" (or to connect first); a yes makes its Drive file from the
mirror once it has a real title (not "Untitled …") and the name is free.
"Last agreed" fingerprints are kept **per target**, so a device switching
from the folder to Drive starts with no baseline and sees a conflict, never a
silent pull of an older copy (H1).

**Signing in and staying signed in.** Browser-only Google sign-in lasts an hour
and renewing it needs a popup tied to a click. Staying signed in needs a
refresh token, which needs the client secret, which can't ship in a page. So:

- **The broker** (`auth-server/`, Vercel project `estoria-auth-server`, served
  as `auth.labrarf.com` so Safari treats its cookie as same-site) holds the
  secret and only trades tokens. It **never sees a manuscript**: the browser
  talks to Drive directly. No database, nothing stored: each device's refresh
  token lives only in that device's cookie, encrypted with `TOKEN_KEY`
  (`HttpOnly; Secure; SameSite=Strict`). Locked to Estoria's origins, with a
  custom header on every call (CSRF). Its own README has the endpoints.
- **Connect** is a full-page redirect on every device (`/auth/start` → Google →
  `/auth/callback` → back with `#drive=connected`), after pending saves are
  flushed. It always asks consent, so each device gets its own refresh token.
- The access token is **in memory only**, renewed quietly about 5 minutes
  before expiry or after a 401 (`lib/driveAuth.ts`). Checked on prod: still
  signed in after more than an hour.
- **Safari limit:** a cookie from a subdomain hosted elsewhere is capped at 7
  days, and every refresh re-sets it, so a device stays signed in as long as
  Estoria is opened there at least weekly. After a longer gap, one tap
  reconnects.
- **Disconnect forgets this device only** (it clears that device's cookie and
  sets the target to none). It does **not** revoke at Google, because a revoke
  removes the whole grant and signs out every device. Removing Estoria
  everywhere is done at myaccount.google.com/permissions; the app then shows
  "Google Drive needs reconnecting" with Reconnect.

**What Estoria can see.** Scope `drive.file` (plus `openid email` to show the
account): only files Estoria created, or files the person picked for it in
Google's Picker (`lib/drivePicker.ts`, loaded on click only).

- After connecting, if Estoria sees no Estoria folder, it asks "Is there an
  Estoria folder in your Drive already?" and either takes one from the Picker
  or makes a new one. It never creates one unasked (a second folder would split
  work with the phone, H17).
- Picking the folder does **not** expose the files in it (checked on prod).
  Files made by the Drive desktop app or the phone are handed over one at a
  time, where needed: "Not listed? Choose it in Google Drive…" in Open from
  Google Drive and in the "Which file is this project?" dialog.

**Files are addressed by Drive file ID**, remembered per project per device,
not looked up by name (Drive allows two files with one name).

- **Ask before create** (H2): a project with no linked file gets "Which file is
  this project?" (pick a copy, or create it). The mirror never creates a file
  in the background, except for a new project the person said yes to above.
  A failed create is never blindly retried, and two files with one name stop
  the sync and show both.
- **Rename in place** (H3): a title change renames the same file, so the phone
  keeps following it. (Folder sync still writes a new file on rename.)
- **Revision check before every write** (H4): a write carries the revision it
  read; if Drive's moved, the write aborts and the compare re-runs. Conflict
  resolution passes it too, so a phone write during the dialog isn't lost. The
  file is checked again before every retry of the upload as well (2026-12-28): if
  the last try had landed and only its reply was lost, that counts as done.
- **A save that lands during an upload** (H4, 2026-12-28). Drive documents no
  "write only if unchanged", so the check above leaves a gap of a moment. After
  every live upload, `DriveFolder.finishUpload` compares Drive's version list
  with the one read just before. A version that is neither ours nor the newest
  was covered. It is downloaded, written to the folder as
  `<slug>-conflict-<stamp>-other-device.estoria.json`, and offered by the next compare: the
  footer says "changed elsewhere, press Sync", and Sync opens the usual conflict
  dialog with that version as the file's side (`SyncFileRead.displaced`). It is
  never loaded without asking, and Read only shows the file as it is. The check is kept in the project's link until it
  is finished, so a reload or a lost reply can't skip it. If Drive refuses to
  hand the version over, Sync says once "Another device's save may be hidden.
  Check version history in Drive soon." and then carries on. Any other refusal
  keeps its own text, "Google Drive refused the request (…)".
  - A Sync that finds the file moved, before or during its upload, says "File
    changed on Drive. Both versions kept. Sync again." By then either nothing
    was written, or what the upload covered is kept as a conflict copy.
  - Uses `revisions.list`, `revisions.update` (`keepForever`, which Google
    requires before an older version can be downloaded) and `revisions.get`. All
    three accept `drive.file`. A version read this way stays marked "keep
    forever" in Drive.
  - Assumed, not documented: every upload gets its own version. If the newest
    version isn't in the list yet, the check runs again later, for up to an hour,
    then settles with what is listed. Not tested on
    real Drive. If Drive won't list versions at all, uploads go on unchecked.
- If the linked file was trashed, Sync says it "can't see this project's Drive
  file" and creates nothing.

**Writing.**

- **Mirror throttle** (H13): after edits settle, at most once every 30 s while
  typing (about 2.5 s after a pause), and straight away when the tab is hidden.
  A round with nothing to send doesn't start the 30 s.
  A closing tab can't carry a multi-MB upload, so the last ≤30 s reach Drive
  on the next open; the status line shows it meanwhile. Folder sync keeps 2.5 s.
- **Every project with unsent edits is pushed, not just the open one**
  (2026-12-28, `lib/driveOutbox.ts`). A save marks each project it changed
  (`lib/unsent.ts`): `estoria:sync:lastEdit:<id>` is the last edit saved here,
  `estoria:drive:sent:<id>` the edit the last successful push carried. They
  differ while something is waiting, so an edit made during a push stays
  waiting, and so does everything across a reload. Each push is the mirror's
  usual fast-forward: a newer Drive file is never written over. A project that
  isn't open and needs a person (changed elsewhere, file missing, another
  account) is asked about again once it is edited or opened. A mark that storage
  has no room for is kept by the tab, until it is reloaded.
- **Opening a project compares it with Drive once**, marked or not, and so does
  starting Estoria, so the footer can say its file is in the trash, not linked or
  under another account.
- **Chapters missing here never blank the file.** If a chapter has text in the
  Drive file, and here has a word count but no manuscript record, the project is
  held back and stays marked while it is closed, or open and not yet edited. An
  emptied chapter is `""`, not missing, and goes up.
- **Retries:** a round of pushes runs after a save, when the tab is hidden, on
  focus, on `online`, when sign-in or the kill switch comes back, and every 5
  minutes. The first project Drive can't be reached for ends the round and goes
  last in the next. After a failure, saves and focus wait 1 minute, doubling to 5.
  Nothing is sent while signed out, paused, offline or in Read only.
- **Resumable upload** over 4 MB (a big project is 15-18 MB; a 5 MB project
  was checked on prod).
- **No re-downloads** (Session 67): `DriveFolder` keeps the newest two copies
  per file and revision in memory, so a mirror write or a focus check on an
  unchanged file costs a metadata call only.
- **Backoff** on 429 and 5xx (a few retries at 1 s, 2 s, 4 s…), then the
  next round tries again. Offline is "will retry", never "needs reconnecting".
- **Two tabs** take turns through a Web Lock (`estoria-sync`), as on the folder.
  They share the unsent marks and look again when their turn comes, so one edit
  goes up once. A new project's file is made in one turn too: is it linked, is
  the name free, create.

**Backups and copies.** Same rules as the folder (above): a rotating backup on
every explicit Sync, newest 5 kept, never from the mirror; conflict copies and
saved-copy files are never pruned (the browser's own saved copies are, see §4 "Changes of form save a copy"). On Drive, pruning moves old backups to **Drive's
trash** (about 30 days to recover); Estoria never permanently deletes a Drive
file (H7). Before any pull, on every target, the local state is saved first as
`<slug>-backup-<stamp>-before-pull` (H15). Backups the Drive desktop app wrote
while a device used folder sync are invisible to the Drive side and are never
pruned by it.

**What the person sees.**

- **Footer status line** (H9): "backed up to Drive N min ago" (only while
  nothing newer is waiting, as in the Projects window), "not backed up
  to Drive for N" (edits waiting over 30 minutes), "not backed up to Drive yet,
  press Sync", "changed elsewhere, press Sync", "Google Drive needs
  reconnecting" (+ Reconnect), "Drive backup
  paused", "Drive offline, will retry", "can't see this project's Drive file",
  "backed up under another account, press Sync". When none of the others applies
  and the open project's oldest unsent edit is more than a minute old, "waiting
  for Drive"; before that, nothing (`lib/driveLine.ts`). The minute starts again
  when a project is opened, until its file has been looked at. The folder icon becomes
  "Google Drive · click for files & restore"; history and File → Import and save → Backups list
  the Drive files.
- **Projects window:** each project's Drive state ("On Drive · backed up N ago",
  "Not on Drive yet", "Needs a look"), **Open from Google Drive…** (a new device
  or a wiped iPad gets its projects; one already here is switched to, not
  duplicated) and **Back up all to Drive** (one at a time; a project whose name
  is already taken in the folder is marked "Needs a look" instead).
- **Another account** (H16): a project last backed up under a different Google
  account asks before continuing, so work doesn't split across two Drives.
- **iPad Safari** shows a one-time tip to add Estoria to the Home Screen,
  because Safari clears a website's data after 7 days without a visit.

**Kill switch.** The app reads the broker's `/status` at startup and every 30
minutes. While paused it also reads it when the device comes back online or
the window comes back into view, and while the broker can't be reached it
retries on its own (10 s, doubling up to 5 min), so an app that opens with
the computer, before Wi-Fi is up, picks Drive back up without a restart.
Until it has answered `on`, Drive does no writes ("Drive backup paused");
local saving is unaffected. To use it: set `DRIVE_STATUS=off` in the Vercel project's
environment variables, then **redeploy** (a saved value does nothing until
then). Open tabs pause at their next check, or straight away on reload. It
stops Estoria's writes; it doesn't cut the broker off from Google. Unit-tested;
not exercised on prod (user's choice, 2026-10-11).

**Folder sync and Drive share one file.** Chrome on folder sync (through the
Drive desktop app) and another browser on the Drive API wrote the same
`<slug>.estoria.json` correctly on prod. The Android app is unchanged: it opens
the same file through Android's file picker. Its own Drive to-do list (including
the backup-prune fix the web made) is in Estoria-aa `docs/SPECS.md` §7.

**Rollback.** The app and the broker deploy separately. The app: redeploy an
earlier commit. Drive writes only: the kill switch. Drive out of the app
entirely: empty `clientId` in `lib/driveConfig.ts` and deploy.

### Implementation notes (from the 2026-07-01 code review)

- **Fix the seam first**: `zustandStorage` currently reads localStorage
  directly (never calls `activeAdapter.load()`) and double-writes every save.
  A Drive adapter dropped in today would never be read from. §9 item 1.
- ~~**Debounce saves before Drive**~~ — **done, twice.** Session 20 debounced the
  *write* (500ms trailing + flush on `beforeunload`), and the manuscript work
  went further and debounced the **serialize**: `createJSONStorage` is gone, the
  storage is object-form and owns its own serialization, so `setItem` is one
  assignment and `JSON.stringify` runs on the timer rather than per keystroke.
  Measured on a 15-chapter project: 40 keystrokes stringify ~26KB in about no
  time, then one ~188KB serialization when the timer fires.
- **Prose is already split out**: chapter manuscripts live in **IndexedDB**,
  keyed by `(projectId, bookId, draftId, chapterId)` — see `store/prose.ts`. The
  split is **at the at-rest layer only**: `StoryDoc` stays whole in memory and in
  every file, so export, Sync, backup, import and Android see one document with
  `manuscript` on its chapters. A Drive adapter inherits this unchanged, and
  should note the crash pad: IndexedDB is async and `beforeunload` is not, so
  every prose flush writes a synchronous localStorage pad first and clears it
  only once the IndexedDB write resolves.
- ✅ **Done 2026-10-07** (see §2's at-rest table) — the adapter is per
  project and UI prefs live in a local-only shell. *Original note:*
  **Granularity**: the persisted blob today is doc + `projectStash` + prefs in
  one string. For Drive, prefer **one file per project**
  (`<title>.estoria.json` in an app folder) plus keeping UI prefs local-only —
  needs a small widening of `StorageAdapter` (`list()` / per-id load/save)
  while the seam is being fixed anyway.
- **Images**: cover/ref images are base64 data URLs inside the doc; on Drive
  these should eventually become separate files referenced by ID (§9 item 13).
  Not a blocker for v1 of the adapter.

### Cross-app Sync — CONTRACT SETTLED 2026-07-03 (both sides built; web behavior extended same day, see below)

Designed with the user in the Android session of 2026-07-03; the Android app
implements its half (see the Android spec §8, same-day session log), and the
web half shipped later the same day (Session 24). **The contract:**

- **One canonical file per project.** In the user's Estoria folder (their
  Google Drive folder, reached from this app via the remembered
  File System Access directory handle — same handle `lib/backup.ts` uses —
  or, on a device using Drive, by file ID through Drive's API; see "Google
  Drive sync (as built)" above),
  each project has ONE stable-named working file: `<slug>.estoria.json`.
  Both apps' Sync read/write that file. The timestamped
  `<slug>-backup-<stamp>.estoria.json` rotation stays as the safety net.
  Rationale: Android's file picker cannot grant *folder* access on Google
  Drive (no `ACTION_OPEN_DOCUMENT_TREE` support in Drive's provider), so the
  phone can only watch a single file — and `drive.file`-scoped API access
  wouldn't see desktop-synced backups anyway.
  **⚠️ Scope of that rationale (clarified 2026-09-19).** It holds *for the phone
  reaching into Drive itself*, which is the topology this contract assumes. It
  is **not** a general claim that the Android app cannot use folders: a folder on
  the phone's **local** storage grants a persistable SAF tree URI normally, and a
  third-party sync app can mirror that folder to Drive (this is how Obsidian
  mobile works — it never talks to Drive). So the one-file contract is held in
  place by **who resolves conflicts**, not by what Android can open. See §7,
  "Why a synced folder of files was dropped", including the correction box there.
- **Change detection = per-device content fingerprint + `modifiedAt`.**
  Each device remembers a hash of the state it last agreed on with the file
  (web: localStorage, one per project **per target** since 2026-10-11, so a
  device that switches from the folder to Drive starts with no baseline and
  sees a conflict rather than pulling an older copy). Compare:
  local == remote → in sync; remote == last-synced → local ahead (offer
  write); local == last-synced → remote ahead (offer reload; since
  2026-10-11 the web first saves the local state as
  `<slug>-backup-<stamp>-before-pull`, on every target, so a phone writing
  back a stale cached copy can't make newer work vanish); else →
  conflict. Android hashes SHA-256 over the codec-canonical encoding with
  `modifiedAt` stripped; the web side must likewise hash a canonical,
  `modifiedAt`-less serialization of its own (the two hashes never cross the
  app boundary, so they don't need to match each other — each device only
  compares its own).
  - **Applying a result (web, 2026-12-27, `lib/syncApply.ts`).** Sync, the
    conflict dialog and restore wait on the file while the writer carries on.
    A pulled or chosen copy is loaded only if the open project is the one that
    was compared and still reads the same; otherwise Sync compares again (at
    most three times) and normally ends in the conflict dialog. Nothing is
    recorded as agreed until it has been loaded (`commit()`) and, since
    2026-12-27, saved in this browser (`record`). A merge built
    from older text is not written. A restore backs up the project as it reads
    when replaced. Switching project mid-way loads and records nothing. Read
    only's refresh already refused a changed project. A Sync or automatic push
    that waits its turn reads the project and its baselines when the turn
    comes, so it can't write an older copy over one just loaded. Project,
    section and position fields, which save on leaving them, are left first.
    Every push, including "Back up all" and turning Read only on, reads the
    project when it runs. Drive refuses a conflict choice if the file's
    revision moved, leaving the live file alone (the conflict copies are
    already written). A folder reads the file again first; if it differs,
    nothing at all is written and Sync compares afresh.
  - **Writing on one side, marks or Pace on the other (web, 2026-12-27).** A
    second baseline, the fingerprint without `pace` and `proofread`, is stored
    with the full one (`estoria:sync:lastBare:…`) and used only while the pair
    matches. When both sides changed: the file matches it → push this copy with
    the file's records folded in; this copy matches it → pull the file's copy
    with this copy's records folded in, after the before-pull backup; otherwise
    the dialog. No pair (first run after the update, an older build, a new
    device) means the dialog. The automatic push does the first case too.
    Pushing this copy this way also needs the agreement to be this tab's own:
    one it recorded, or whose writing it loaded (`holdsAgreed`, run as a
    project opens). Tabs share the stored baselines but not the project, so an
    older tab would otherwise push old text over newer. After a reload with
    writing not yet synced, that means the dialog. Pulling needs no such check.
- **`modifiedAt` (ISO 8601) is now an optional v3 top-level field.** Stamped
  on every file write, used for "file last written …" display only — never
  for conflict logic (clock skew). The Android model declares it;
  **`normalizeDoc` here must preserve it** (and ideally stamp it in the
  save-to-file/backup paths).
- **Proofread marks, `proofread` (optional top-level field, added 2026-12-27, no
  schema bump).** `{ view: { on, at }, places: { bookId: { draftId: mark } },
  flags: { id: mark + { book, draft } } }`, where a mark is `{ at, anchor:
  { ch, pos, text, at }, gone? }`. `pos` is the paragraph's index and `text` its
  first 80 characters. Merged record by record, never as a whole: newer `at`
  wins, then removed (`gone`, kept as a record), then the newer anchor. Two
  copies that differ only in `proofread` or `pace` merge with no dialog, and
  that merge leaves prose typed during the sync alone. Marks follow their
  paragraph through edits, using the text from before the edit; with no sure
  match a mark stays at its position. Prose edited on one side and marks on
  the other merges too (see the second baseline, under Cross-app Sync).
  A copy of the app from before this field drops it when it saves.
  **Android:** from build 88 (`7fbf1cf`) the phone shows and sets marks and
  combines both copies' in every Sync choice. Build 87 and earlier can drop the
  other copy's when one whole copy is kept or pulled.
- **The Pace word log, `pace` (optional top-level field, added 2026-10-29, no
  schema bump).** `{ settings?: { startDate, deadline?, goal: { sessionsPerWeek,
  perSession }, whatIf?, at }, days: { "YYYY-MM-DD": { "<device>": { n, at } } } }`.
  `n` is the net words one device wrote that day, `at` is epoch ms of its last
  change; a day is the sum of its cells. Device keys: `web-xxxxxx` (one per
  browser, `estoria:device:v1`), `android-xxxxxx`, and `pace` for days imported
  from the Pace calculator. The target is **not** stored (chapter targets add
  up to it). **Grow-only:** every arriving document (pull, each conflict
  choice, restore) is merged cell by cell with the local one, newer `at`
  winning, and a missing cell or settings block is never a deletion
  (`keepPaceHistory`, `unionPace`). So an app that drops the field cannot erase
  history, and a restore keeps every recorded day. Two copies that differ
  **only** in `pace` merge without a conflict dialog (`syncProject`). Reading
  never throws: a malformed log is dropped cell by cell (`readPaceLog`) and the
  project opens. The Android app (build 73, `63c34b4`) records its own
  `android-…` cells and reads the log with its own port of `readPaceLog`, which
  rebuilds `pace` from `settings`, `days` and (build 74) `draft`.
  - **Draft done, `pace.draft` (added 2026-10-29).** `{ doneOn?: "YYYY-MM-DD",
    goalOn?: "YYYY-MM-DD", at }`. `doneOn` is the local day the writer marked
    the draft done; without it the draft is open. `goalOn` is when the goal
    pace (from the start date, crediting the head start) would have reached the
    target, frozen at done because revisions afterwards move the total and the
    target; it is only kept beside a `doneOn`. **Key order is part of the
    contract** (the sync fingerprint hashes the encoding): `pace` is
    `settings`, `days`, `draft`, and `draft` is `doneOn`, `goalOn`, `at`. The
    block merges like `settings`: replaced whole, newer `at` wins, a tie keeps
    the first side, a missing block is never a deletion. **Reopening is a write,
    not a removal:** it writes `{ at }` with a newer `at`, so an older copy that
    still says done loses the merge. A log holding only a draft block is kept
    as `{ days: {}, draft }`. A block without a finite `at` is dropped; a
    `doneOn` that is not a day reads as open. While `doneOn` is set, typing
    books nothing (decided with Ray: the log pauses until the draft is
    reopened). The report (`draftReport`) is worked out from the log, cut off
    at the done day, plus the frozen `goalOn`; it shows no word count or
    target. **Android:** from build 74 (`a480586`) the phone reads, merges and
    keeps `draft` in the same key order, and books nothing while it is done; it
    has no UI to mark or reopen a draft. Build 73 (`63c34b4`) dropped `draft`
    on a phone load and save; the web restores it on its next sync (a
    pace-only difference, no dialog).
- **Relationships: `relationships`, `relationshipKinds`, `relationshipLayout`
  (optional top-level fields, added 2026-11-22, no schema bump).** See the
  "Relationships and the relationship chart" row in §4 for the shapes. The
  phone needs nothing to keep them: its `Normalize.kt` starts the top level
  from the raw map and `StoryDocSerializer` keeps unknown keys as extras, so a
  phone load and save carries all three untouched (checked on `Estoria-aa`
  main `0f27338`). From build 86 (`a4ed46a`) its merge has a row for each, as
  here; before that they went together as "Other story settings".
  Two known gaps, neither a blocker: a character deleted on the phone leaves
  its relationships in the file until the web drops them on read; and the
  phone can't show or edit relationships.
- **Conflicts (v1): whole-file choice + diff summary, loser preserved.**
  Show what differs (entities matched by stable ids, neutral phrasing),
  user picks keep-mine/keep-theirs; the copy NOT kept is written as
  `<slug>-conflict-<stamp>.estoria.json` (web: into the Estoria folder;
  Android: stashed in app storage, exportable) so it can never override the
  canonical file and can be merged manually later. ~~Per-entity merge by ids
  remains the later evolution.~~
- **Conflicts (v2): per-entity merge — ✅ landed on the web 2026-08-08, and it
  is a *device-local* behavior, not a change to the file contract.** Each difference is now an addressable unit (`DiffAddress` in
  `lib/sync.ts`) and the dialog's second mode lets the user take each one from
  either side; `lib/merge.ts` builds the result. Nothing about
  `.estoria.json` changed, so **Android needs nothing** — it can keep offering
  the whole-file choice indefinitely and both apps still reconcile. The rules
  are worth mirroring if that side ever builds its own:
  - **The unit is the whole entity**, never a field. Fields are *shown* on both
    sides, but taking half a chapter can produce one neither device ever had
    (`sceneLinks` that no longer match the scenes they sit between).
  - **Chapters are addressed by book id, not by slot.** The active book's board
    is top-level and the rest are stashed, and the two copies can disagree about
    which book is active — so a merge pulls both docs into per-book boards,
    applies the choices there, and only then decides what sits on top.
  - **Some things stay whole-side units** because their parts only mean
    something together: chapter connections, draft versions, series-map links,
    board view settings. Per-link merging would let a kept link point at a
    chapter that wasn't kept.
  - **References are closed over.** A chapter taken from the file may cast a
    character this copy has never seen; the record it points at is brought in
    too (reported to the user first) rather than written as a dangling id — the
    bug class §9 item 5 records.
  - **Every project field has a row** (2026-10-11). `form`, `kind`,
    `grownInto` and `savedCopy` are one unit, `doc:form` ("Form"), and
    `keepLineBreaks` is `doc:lineBreaks` ("Line breaks") — the same keys the
    Android app uses. Before this a merge always kept this copy's value for
    them, even with "All from the file". The byline and contact block are
    likewise one unit, `doc:author` ("Author details"), so a merge never pairs
    one copy's name with the other's address. **When `form` itself differs** (a
    piece on one side, a book on the other; an anthology against either) the diff sets `mergeBlocked` and
    the dialog hides Compare & merge, offering keep-one only: a book's
    chapters taken into a piece would make a piece with N chapters.
  - **Card order is its own unit** (2026-11-22). `doc:charOrder`, `doc:worldOrder`
    and `doc:libraryOrder` ("Character order", "World order", "Library order")
    compare the relative order of the records *both* copies have (archived ones
    included, since they keep their slots; only visible names are shown), so
    adding or deleting a record is never an order difference. Taking the file's
    order is applied after every record choice and the reference closure: the
    shared records take the file's sequence in the slots they already hold, so a
    record only this copy has stays where it is (`followOrder`). Before this an
    order-only difference had no row, and a merge silently kept this copy's
    order. **The phone has them too** (Android, review S4, 2026-11-22): the
    same keys and `followOrder` in `DocDiff.kt` / `Merge.kt`, and its sync
    summary names "Character order differs" (World, Library likewise).
  - **Piece order and sections is one unit between two anthologies**
    (2026-11-22, review S5). `doc:pieceOrder` compares, over the pieces both
    copies have, their order and section; chapter rows then leave `num` and
    `section` out (`CollectionSpec.ignore`). After the choices, every shared
    piece takes its place from the chosen side and the board is renumbered,
    so a piece taken from the file brings its content, not its place. Counted
    only when both copies are anthologies. Same on the phone.
  - **Contract: a new field on `BookData` or `VersionData` needs a phone update
    before it ships.** The phone can't tell an unknown board field from a
    project-level one, so it would drop or misplace it in a merge. On the web,
    `recompose` spreads the existing stashed board before the named fields, but
    `normalizeDoc` still rebuilds each stashed board from named fields, so a
    new board field also needs adding there.
- **A merge preserves BOTH copies, not one.** There is no losing side to a
  merge, so `resolveConflict` writes `<slug>-conflict-<stamp>-local.estoria.json`
  *and* `…-file.estoria.json` before the merged doc becomes the canonical file.
  That keeps the v1 promise ("the copy NOT kept can never override the canonical
  file and can be merged manually later") true of a merge as well, and both read
  as **Conflict copy** in the folder history, whose badge matches on the
  `-conflict-` prefix.
- **Check cadence:** on open/focus + a user-set foreground interval
  (Android default 5 min; suggest mirroring), prompting to review — never
  auto-applying.
- Relation to Drive: unchanged in shape — Drive turned out to be a
  `SyncFolder` (transport), and Sync is the reconciliation policy on top, over
  either the File System Access folder or Drive's API ("Google Drive sync (as
  built)" above).

**Web implementation (Session 24, 2026-07-03) — DONE, with user-decided
extensions that go beyond the original to-do.** The web behavior is now:

- **The footer "Back up" button is gone; Sync absorbed it.** Every completed
  explicit Sync (including "already in sync" and conflict resolutions) writes
  one timestamped `<slug>-backup-<stamp>.estoria.json` and prunes to the
  newest 5 — the old Back up rotation, now a side effect of Sync. Copies are
  recognized by their full stamped name (`parseCopyName` in `lib/backup.ts`),
  not a `<slug>-backup-` prefix: until 2026-10-11 a project titled e.g. "My
  Story Backup 1" (`my-story-backup-1.estoria.json`) counted as My Story's
  oldest backup and was deleted by the prune. Backups are
  NOT written by the background mirror (below), so a long editing session
  can't churn out the 5 good copies.
- **Auto-save mirrors into the canonical file.** Local auto-save (localStorage
  via the `StorageAdapter` seam) stays the always-working base; ~2.5s after a
  save settles, the state is also pushed to `<slug>.estoria.json` — but ONLY
  as a pure fast-forward (file absent / identical / unchanged since
  last-synced). If the file moved on its own, the mirror never writes; the
  autosave line flips to "file changed elsewhere — press Sync". Effectively
  auto-sync with manual conflict review.
- **No footer button where folder access doesn't exist** (Firefox/Safari, the
  labrarf.com cross-origin embed): user decision — those contexts keep local
  auto-save and the export menus only. No download fallback on Sync.
  *Since Drive (2026-10-11):* Safari and Firefox get Sync through Google
  Drive instead; only a device with no target set (or the embed) has no
  Sync button.
- **Folder icon = file history + restore** (added later in Session 24, user
  decision). With a folder set, clicking the footer folder icon opens a
  popover listing this project's files in the Estoria folder with role badges
  — **Live file** (the no-suffix `<slug>.estoria.json` sync target),
  **Backup** (`-backup-<stamp>`, rotation copies), **Conflict copy**
  (`-conflict-<stamp>`) — each with its written time and a **Restore**
  action. Restore (after a confirm) replaces only the *working copy*; the
  current state is first written as a new rotating backup, so every restore
  is undoable from the same list. The live file is deliberately left alone —
  the mirror/Sync path updates it afterwards with the usual never-clobber
  guarantees, so restoring can still surface a conflict instead of silently
  overwriting a phone-side change. "Change…" in the popover re-picks the
  folder (`SyncHistoryPopover.tsx`; `listProjectFiles`/`restoreFromFile` in
  `lib/sync.ts`; `Popover` grew a `side="above"` mode for bottom anchors).
- Implementation: `lib/sync.ts` (fingerprint = SHA-256 over key-sorted,
  `modifiedAt`-stripped JSON of the `normalizeDoc`-normalized doc; three-way
  compare; addressable conflict diff; conflict copies; all folder ops
  serialized through one lock so the mirror and a Sync click can't interleave,
  and since 2026-10-11 a Web Lock so open tabs take turns too; "last agreed"
  fingerprints kept per target, the folder target on its original key),
  `lib/syncFolder.ts` (2026-10-11: every file operation goes through a
  `SyncFolder`; `LocalFolder` wraps the directory handle, `DriveFolder` in
  `lib/driveFolder.ts` talks to Drive),
  `lib/merge.ts` (per-entity merge + reference closure, added 2026-08-08),
  `lib/syncApply.ts` (loading a result safely), `lib/backup.ts` (folder handle + `writeRotatingBackup`, `backupProject`
  removed), the behavior suite in `lib/sync.test.ts` (`npm test`), `SyncConflictModal` (summary + compare-and-merge modes),
  footer wiring in `Footer.tsx` (focus + 5-min notify-only check per the
  cadence bullet). `modifiedAt` stamped by `stampModified()` on every file
  write incl. exports; preserved through `normalizeDoc`.
- **Android follow-up (user's plan, not web work):** mirror the same extended
  behavior on the phone — sync-writes-backup-rotation and auto-mirror. The
  file contract above is unchanged by these extensions (rotation and mirrors
  are device-local behavior), so nothing breaks while Android catches up.

### Read only (a per-browser viewer, added 2026-12-17)

A switch, "Read only mode", in Settings directly under the Background dropdown
(toolbar Settings menu, or More > Settings when the toolbar is narrow). The one
line of hint under it says "This browser only. Never saves."
(copy in `READ_ONLY_COPY`, `ReadOnlySetting.tsx`). The footer carries no switch
(it was cluttered and easy to hit by accident). It makes one
browser a viewer: it picks up what the other window saves, and it can never
change the project or write to the sync target. Built for keeping a reference
chapter open in a second browser while writing in the first.

- **Where it lives.** One localStorage key (`estoria:readOnly`, `lib/readOnly.ts`)
  in this browser. Never in `doc`, the persisted store, or anything that reaches
  Drive or Android; the file format is untouched. Two windows of the *same*
  browser share it (so they can't be one viewer and one writer; use two browsers).
- **The switch.** `components/ReadOnlySetting.tsx` runs the same flows as ever
  (`enterReadOnly` flush-or-refuse, `leaveReadOnly` pull-first, the offline
  "turn off anyway" confirm). Every refusal or result is printed right under the
  switch (state in `lib/readOnlyUi.ts`, so it survives the menu closing behind
  the confirm; shown for 5 s). Shown only where Sync is (folder access or
  Drive), as the footer switch was.
- **What it looks like.** A "Read only" label at the start of the footer, shown
  only while it is on; clicking it opens Settings at the switch (focused). A tab
  title prefixed "Read only · ", text fields refuse typing (`beforeinput` blocked
  page-wide; opt out a field with `data-ro-ok`), caret and grab cursors turned off.
- **Edit guard (store).** `useStore` wraps `set`: while on, any update that
  changes `doc` or `projectStash` is dropped whole (so adding, deleting, dragging,
  renaming, switching project or book, saved copies are all no-ops). View-only
  state (zoom, view, selection, theme) still works. `applyRemoteDoc` is the one
  exemption, and is only called with a copy pulled from the file; `replaceDoc`
  stays guarded. `applyRemoteDoc` keeps the open view and chapter when that
  chapter still exists, because it runs on every focus.
- **Zero writes.** Guarded at four levels: the Drive client refuses any non-GET
  request; `DriveFolder.guard()` and `LocalFolder.write/remove` refuse; `sync.ts`
  refuses `syncProject`, `resolveConflict`, `restoreFromFile`, the background push
  and saved copies; the footer registers no push listener, timer or on-hide push.
  So: no push, no conflict "keep mine", no rotating or before-pull backups, no
  saved copies, no creating a project or file, no restore (the button is hidden).
- **Refresh.** Sync reads "Refresh" and is pull only (`pullOnly` in `lib/sync.ts`):
  file ahead, take it; equal, nothing; never a conflict dialog. The file wins
  over any local divergence. Only the local "last agreed" note is updated.
  An unlinked project is explained (turn Read only off and press Sync to link it).
- **Auto-pull.** On window focus and the 5 minute check, only while read only
  (the flag is read when the check fires, `refreshReadOnly` no-ops otherwise).
  A copy already taken is not applied again.
- **Turning on.** If this browser has changes the file doesn't (local fingerprint
  differs from the last agreed one), they are pushed first the normal safe way. If
  that can't finish (file changed too, offline, not linked, not connected) the
  switch refuses and says why; nothing is discarded. With no folder or Drive set
  up there is nothing to protect, so it just switches.
- **Turning off.** The file is pulled first (strict compare, file wins), then
  editing resumes. If it can't be read, Read only stays on.
- **Safety rules added in review.** Turning on never succeeds while this browser
  holds edits the file lacks: it asks for folder access (the switch is a click),
  flushes, or refuses. Opening a chapter, closing it and opening panels are view
  state only (no layout seeding, no pruning of `doc`). A pull is recorded as taken
  only after it is applied; the quiet focus check uses a per-tab in-memory marker,
  not the shared note. A flip from another tab of the browser runs the same
  flush-or-refuse / pull logic in this tab, or the shared flag is put back. Turning
  off while the file can't be read is offered (with a confirm) only when this copy
  matches the last saved version. Switching book or draft is blocked. A pull
  (load, focus, Refresh, turning off) never replaces a copy holding edits the
  file lacks (it must match the last saved version or a copy this browser has
  viewed): it says so and keeps them. A window turned on or off by another tab
  says so in the footer.
- **Auto-arrange is window only.** In Read only the Auto-arrange button (and its
  More item) arranges the cards on this window and nothing else, on the board
  (chapters) and the series map (books). It runs the same pure arrange as normal
  mode (`autoArrange`, `bookAutoArrange`) but keeps the result as view state
  outside the project (`tempLayout` in the store: a click counter, the column
  count and the project/book it belongs to; not in `partialize`). The layout is
  derived: card positions are read through `selectLayoutChapters` /
  `selectLayoutBooks`, which re-run the arrange on the current project, so a
  refresh that brings a new chapter gives it a place too. Repeat clicks cycle the
  jitter with the local counter. A note ("Arranged in this window only...", copy
  in `TEMP_ARRANGE_COPY`, `lib/tempArrange.ts`) offers "Show saved layout", which
  clears it; the note can be dismissed (the layout stays, and the More menu keeps
  a "Show saved layout" item while it applies; a new Auto-arrange shows the note
  again). It also clears on leaving Read only, on a project or book switch and
  on reload. The project, `arrangeN` and Drive are never touched, and dragging
  stays blocked. Normal mode is unchanged.
- **Tests.** `lib/readOnly.test.ts`, `lib/readOnlyStorage.test.ts` (fake Drive; no write calls across load, focus,
  Refresh equal/ahead, an edit; the guard and its pull exemption; on/off flows).

### Hosting migration (updated 2026-07-02 — see Session 22)

- **The app is served same-origin, and no longer embedded.** The built app is
  synced into the portfolio repo (`Portfolio-Website/estoria/`, via
  `npm run deploy` — the old `sync:portfolio` script it replaced in Session 42)
  and served at **www.labrarf.com/estoria/**. Same-origin was the fix for
  Chromium blocking the File System Access pickers (backup folder) in
  cross-origin iframes with no `allow` delegation, so the old github.io iframe
  couldn't offer folder backups.
- **`estoria.html` links straight to `/estoria/` (2026-08-06).** It used to
  point at `estoria-app.html`, a full-page iframe around `/estoria/`, and that
  wrapper made the app uninstallable: `beforeinstallprompt` never fires in a
  frame, and the browser's install menu would have targeted the wrapper, which
  carries no manifest. Same-origin comes from serving `/estoria/` out of the
  portfolio repo, not from the iframe, so the wrapper bought nothing. It still
  exists for old links, and the app detects being framed (below).
- **Privatizing this repo is no longer blocked on Vercel.** The live demo now
  ships from the (public) portfolio repo as build output; the estoria source
  repo's own Pages site (`labrarf-rgb.github.io/estoria/`) is a secondary
  direct URL and can be retired when the repo goes private.
- **Vercel remains the eventual home** (rewrite/proxy under labrarf.com would
  make same-origin permanent without the copy step). When that happens:
  `vite.config.ts` hardcodes `base: "/estoria/"` in production — keep it if
  the app stays under a `/estoria/` path, switch to env-driven if it moves to
  a domain root.
- OAuth impact unchanged: authorized origins must list the final serving
  origin(s) — settle hosting before the Drive adapter so OAuth is set up once.
  With the same-origin copy, that origin is `https://www.labrarf.com`.

#### Deploy runbook — `npm run deploy` (updated Session 42, and 2026-10-04)

Publishing is still **two repos**, but `scripts/deploy.sh` now drives the whole
loop and verifies the result, so the manual steps below are only what it does
under the hood (and what to fall back on when Pages misbehaves):

1. Refuse a dirty tree — commit and push the source repo first, so the SHA
   stamped into the build is a real commit.
2. **Refuse to overlap another deploy** (2026-10-04): a lock directory in the
   portfolio repo's `.git` allows one run at a time on this machine, and the
   script refuses to run within **10 minutes** (`SETTLE_MIN`, the CDN's
   `max-age=600`) of the last `Deploy Estoria` commit on the portfolio remote,
   wherever it came from. `FORCE=1 npm run deploy` skips the wait. It also
   fast-forwards the portfolio checkout first, so the push can't be rejected.
3. `npm run build` — stamps `window.__ESTORIA_BUILD__` + writes
   `dist/version.json`.
4. `rsync` into `Portfolio-Website/estoria/`: everything except `assets/`
   mirrors `dist/` exactly (`--delete`), while **`assets/` keeps the hashed
   files of the last 3 deploys** (`KEEP_DEPLOYS`, read from the previous
   `estoria/index.html` revisions) and prunes anything older. Then commit + push
   the **portfolio** repo. That push triggers its `pages-build-deployment`
   Action, which is what actually publishes `www.labrarf.com/estoria/`.
5. Poll `…/estoria/version.json` (cache-busted) for up to ~5 min until prod
   reports HEAD's commit **and every asset the new `index.html` names returns
   200** → `✓ <sha> is live, and its assets load`. A timeout means Pages is
   still building; check `version.json` again by hand (re-running would hit
   step 2).

**Why steps 2 and 4 exist — the 2026-10-04 blank page.** Two deploys from two
sessions landed two minutes apart. The second one's `rsync --delete` removed the
first one's only script while the CDN was still handing out the first one's
`index.html` (cached up to 600s), so every visitor in that window got a 404 for
the script and a blank page — while `version.json`, the only thing step 5 then
checked, looked healthy. Keeping recent assets makes a stale `index.html`
harmless; the settle window keeps deploys from stacking; checking the assets
makes the "✓" mean the app actually loads.

Step 4 is the point of the script — it replaces the old "compare asset hashes
by hand" check below, which stays here as the manual fallback:

- **The rsync used to `--delete` the old content-hashed
  `assets/index-*.{js,css}`** (it now keeps three deploys' worth, see above). If the Pages
  deploy then fails or stalls, Pages keeps serving the **last successful**
  (old) build — so the site looks unchanged even though the repo is correct.
  This is the trap: a green push does **not** mean a green deploy.
- **Always confirm the deploy landed**, don't assume. Quick checks:
  - `gh run list --limit 3` in the portfolio repo — the newest
    `pages build and deployment` must be `completed / success`, not
    `failure`/stuck `queued`.
  - Compare hashes: `grep -o 'index-[^"]*\.\(js\|css\)'
    Portfolio-Website/estoria/index.html` vs
    `curl -s "https://www.labrarf.com/estoria/index.html?cb=$(date +%s)" |
    grep -o 'index-[^"]*\.\(js\|css\)'` — they must match. (Cache-bust the
    query string; hashed asset names already bust their own caches.)
- **If the deploy failed or is stuck** (seen 2026-07-04: transient
  "Deployment failed, try again later", and a `gh run rerun --failed` that then
  hung `queued` ~6 min): don't wait on the rerun. Push a fresh **empty** commit
  to the portfolio repo (`git commit --allow-empty -m "Redeploy Pages"`) to
  kick a clean build+deploy, then re-verify hashes. It's almost always a
  GitHub-side hiccup, not a content problem — the built artifact is fine.

### Installing Estoria as an app (added 2026-08-06)

Estoria is installable: Chrome, Edge and Safari can give it its own window, its
own icon, and offline loading. Nothing about the data changes — an installed
copy is the same origin reading the same browser storage as the tab.

**The pieces**

| File | Does |
| --- | --- |
| `public/manifest.webmanifest` | Name, colours, icons, `display: standalone` |
| `art/icon-r13-6L.svg`, `art/icon-r13-6D.svg` | The mark (r13-6: a pen nib whose slit is a map pin) for light and dark mode. The theme-swapping `favicon.svg` is built from both; r13-6D is also the Dock icon and Android's launcher icon (Android commit e94a7c5) |
| `art/icon.svg` | 2c-v3, the folded-corner sheet: the previous icon on both apps, kept as `make-icons.sh`'s other `DOCK` choice. Masters live outside `public/` so they aren't served |
| `public/icon-*.png`, `favicon-32.png`, `favicon.svg`, `apple-touch-icon.png` | Generated by `scripts/make-icons.sh`, committed |
| `src/components/ui/BrandMark.tsx` | The in-app mark, drawn inline: `BrandMark` (toolbar, on its tile) and `NibMark` (used by `AppIcon`). Colours follow `data-theme` (`.brand-tile`, `.app-mark` in index.css) |
| `public/sw.js` | Offline app shell |
| `src/lib/install.ts` | Captures `beforeinstallprompt`, detects standalone; Install and its dot show only outside an app window (followed live), not full screen, and not remembered as installed (`estoria:installed`, set by an app window or `appinstalled`, cleared by `beforeinstallprompt`) |
| `src/lib/sw.ts` | Registration + the update handshake |
| `src/components/modals/InstallModal.tsx` | Settings → Install Estoria (a dot on the Settings button until installed) |
| `src/components/UpdateToast.tsx` | "A new version is ready" |

**Two path decisions, both about `base`.** Vite rewrites root-absolute URLs in
`index.html` with the build's base, so `/favicon.svg` becomes `/estoria/favicon.svg`
in production on its own. The manifest is *not* processed by Vite (nothing in
`public/` is), so every URL inside it is **relative** instead — a relative
`start_url`/`scope`/icon `src` resolves against the manifest's own URL, which
gives `/` in dev and `/estoria/` in prod without a build step knowing anything.

**The worker's version is the version plus build number.** `sw.js` is static,
so it can't have a build stamped into it. The page registers it as
`sw.js?v=<version>-<build>` (e.g. `4-3`), the same stamp the About dialog
shows: a new commit means a new script URL, which is what makes the browser
install a new worker, and the query value is what names the cache inside it.
The version is in it because the build number restarts at 1 with each new
version (see "Version and build number" below). One version source, nothing
extra to bump.

**Version and build number (2026-10-11).** About shows `v<version> · build
<n> · <sha>`, e.g. `v5 · build 53`. The version is a single number, a release
label set by hand only for a big milestone, when the user asks (3 manuscript
writing, 4 Google Drive sync, 5 background scenes and everything since). package.json keeps it as `5.0.0` because npm
requires that form; only the first number is ever changed, and only it is shown. The build number counts by itself and **starts again
at 1 with each new version**: the commit that sets the version is build 1, and
each commit after it adds one (`buildInVersion` in `vite.config.ts`: commits
since the newest commit that changed that version line in package.json, plus
one). **v5 is the exception:** it was named on 2026-12-27 but counts from the first
release with background scenes (`a0938ff`, 2026-11-27), set in `COUNT_FROM` there. Never bump the version per change. Deploys are verified by commit SHA
(`version.json`'s `commit`), so a repeated build number across versions is
harmless. The Android app is separate: its `versionCode` must only ever go up,
so it keeps the plain commit count.

**Caching rules** (`public/sw.js`): hashed `/assets/*` cache-first (immutable by
construction); navigations network-first with the cached shell as the offline
fallback; Google Fonts cache-first in a cache that survives builds;
**`version.json` is never cached** — it's what a deploy is verified against.
On install the worker reads `index.html` and precaches the hashed assets it
finds, so offline works from the *first* visit rather than the second.

**Updates are offered, not applied.** The worker never calls `skipWaiting()` on
install. A new build sits in `waiting` and `UpdateToast` offers a reload;
swapping the running code out mid-session would reload the page under someone
in the middle of a sentence. Dismissing is safe — the update lands on the next
reload regardless.

**A frame blocks installing, so the dialog says so.** `beforeinstallprompt`
only fires for a top-level page. Inside an iframe there is no prompt to offer,
*and* the browser's own install menu would target the host page rather than
Estoria — so manual steps there would install the wrong thing. `isFramed()`
catches it and the dialog offers a top-level tab instead. A cross-origin parent
makes `window.top` throw on access, which is itself proof of being framed, so
the check holds both ways. This was live for one deploy: production reached
Estoria through `estoria-app.html`, an iframe wrapper, now unlinked.

**Only this build's shell, and only a real one (added 2026-08-11).** The
navigation handler is network-first and files what it gets back as the offline
shell, and `cacheShell` is the gate on that. Two ways it went wrong without one,
both producing an app that will not start — worse than one that will not start
*offline*:

- **A different build.** A deploy lands. The new worker installs and *waits*,
  because the reader hasn't taken the update yet, so the **old** worker's fetch
  handler is what sees the new HTML — and `SHELL` is named from the running
  worker's own `?v=`. The new markup lands in the old build's cache, whose
  `/assets/` entries are the old hashes. Offline, that shell asks for scripts
  nothing has and the window comes up blank. The stamp Vite injects
  (`__ESTORIA_BUILD__`) is read back out of the HTML as `<version>-<build>`
  (`htmlBuild`) and has to match `BUILD`, which is the worker's `?v=` in that
  same form. From 2026-10-11 to 10-13 it compared the bare build number
  against `4-32`, never matched, and no shell was cached: the installed app
  would not open offline. Change one side and the other has to follow.
- **Not an app at all.** `cache.put` will happily store a 404 or a 502 — unlike
  `cache.add`, which is why precache never hit this. GitHub Pages serves both
  mid-deploy and `deploy.sh` rsyncs with `--delete`, so the window is real.
  Cached once, an error page *is* the offline shell until a successful
  navigation replaces it.

The same function is the only writer of `"./"` in both places, install and
runtime, so precache no longer lists `"./"` among the URLs it `cache.add`s —
that add would re-fetch and overwrite the checked copy.

**Getting back out — two switches.** A service worker is the one thing Estoria
ships that keeps running on someone else's machine after a bad deploy, so both
ways out exist before they're needed:

| | What | When |
| --- | --- | --- |
| Fleet-wide | `KILL_SWITCH = true` at the top of `public/sw.js`, then commit + `npm run deploy` | A cached shell is bad for everyone |
| One person | `…/estoria/?sw=off` (and `?sw=on` to allow it again) | One person is stuck; a link you can paste into a reply |

The fleet-wide switch reaches clients even when the cached shell is broken,
because the browser always re-fetches `sw.js` from the network on navigation —
a cache can't hide the switch from itself. An armed worker skips waiting, drops
every `estoria-` cache, unregisters, and answers no requests, so the next load
is an ordinary uncontrolled one. It does **not** reload anybody: the session in
front of the user stays up.

`?sw=off` is deliberately **sticky** (a `estoria:sw-disabled` flag in
localStorage). Without that, the reload at the end of the teardown would
re-register the worker on the way back in — a fine cache repair, but useless to
someone the worker itself is breaking. It runs from `main.tsx` before React
renders, since the shell it's rescuing someone from may be why the app won't
mount.

**The mark is r13-6** (2026-12-06): a pen nib whose slit is a map pin, in ink
and paper with the Estoria green pin. In the app it swaps with the theme: the
toolbar tile is dark with a paper nib on the light bar and light with an ink
nib on the dark bar, and the tab's `favicon.svg` follows the browser's scheme
the same way. The Dock, install and launcher icons take a single image (no
browser lets an installed app's icon follow the system theme), so they use one
pick: `DOCK="r13-6D"` in `make-icons.sh`, the light tile, chosen for a dark
Dock. That line also sets the manifest's `?v=` and its splash
`background_color` (the tile, `#f6f0e2`). The r13 masters draw the nib's band
and slit as filled rects, because ImageMagick's SVG renderer drops those
strokes.

**One artboard, cropped per use.** Each master is drawn as a 108-unit
Android adaptive layer: the visible icon is the centre 72 units and the mark
sits inside the 66-unit safe circle. Each web icon is the master with its
viewBox cropped, rendered at 4x and scaled down:

| Output | Crop | Why |
| --- | --- | --- |
| `favicon.svg` | Both r13-6 marks, 70 units, rounded tile | A `prefers-color-scheme` rule inside the SVG shows r13-6L (dark tile) in a light browser and r13-6D (light tile) in a dark one |
| `favicon-32.png` | The Dock master's own favicon crop | The PNG fallback for browsers without SVG favicons |
| `icon-512.png`, `icon-192.png` | 72 units (the visible icon), rounded tile | Dock, install prompt, manifest `any` |
| `apple-touch-icon.png` | 72 units, square, opaque | iOS rounds it itself and puts black behind transparency |
| `icon-maskable-512.png` | 84 units, square, full bleed | The platform crops to its own shape; the guaranteed-visible region is the centre 80% circle (radius 205 of 512), and the nib reaches ~195px |

**New artwork needs a new `?v=` on the manifest's icon URLs** (now
`icon-192.png?v=r13d` and the other two). Since Chrome 144 an installed app
re-downloads its icons only when a manifest icon URL changes, so new pixels at
an old URL never reach the dock or launcher: 2c first shipped without the
query and installed copies kept the old card. `make-icons.sh` writes the tag. The worker fetches the manifest
network-first (revalidating past the HTTP cache), and precaches the tagged
icon URLs it reads from the manifest.

The tile stays in the favicon: a bare nib, ink in one scheme and paper in the
other, on a transparent ground at 16-32px vanishes into a tab strip of its own
tone, so each scheme's favicon keeps its tile.

Regenerate with `scripts/make-icons.sh` (`npm run icons`) after changing a
master in `art/` (`icon-r13-6L.svg`, `icon-r13-6D.svg`) or the `DOCK` pick, and
commit what it writes. It needs ImageMagick, and never
runs during a build or a deploy.

### How big can a project get? (measured 2026-08-18)

Asked directly — *50 chapters × 10,000 words × 5 versions, i.e. 2.5 million
words, does that hit a limit?* — and answered by measuring rather than
estimating, in Chrome on the dev machine. Recorded here because the intuition
is badly wrong in both directions: there is far more room than anyone expects,
and the thing that actually breaks first is not storage at all.

| | Measured |
| --- | --- |
| IndexedDB quota, one origin | **4.63 GB** |
| 2.5M words of prose on disk, repetitive text | 5.25 MB — **0.11%** of quota |
| 2.5M words on disk, high-entropy upper bound | 17.2 MB — **0.36%** of quota |
| Writing all 250 manuscripts | 47 ms |
| localStorage map, 250 chapters × 6 scenes | **282 KB** — ~11% of the ~5MB budget |
| `JSON.stringify` of that map (per-save cost while typing) | 4.3 ms |

Real prose falls between those two disk rows — Chrome compresses IndexedDB
values, so the first run (a 40-word vocabulary) compressed unrealistically well
and the second (random letters) is a hard upper bound. Call it 6–12 MB for a
2.5M-word project. **There is no storage problem at this scale, or at ten times
it.**

Three things do become real long before the quota does:

1. **The file, not the store.** The document is whole in every file, so that
   project's `.estoria.json` is ~15–18MB. Sync rewrites it in full on every
   sync and keeps five rotating backups, so the Estoria folder carries ~100MB
   of near-identical copies, and `downloadProjectFile` runs
   `JSON.stringify(doc, null, 2)` on the main thread for all of it. This is the
   actual ceiling.
2. **Memory.** All five versions' prose is one in-memory object, ~30–36MB of
   UTF-16 strings. Comfortable on a laptop, less so on the phone opening the
   same file.
3. **Eviction, not capacity.** That 4.63 GB was reported with
   `navigator.storage.persisted() === false`. A best-effort origin can be
   cleared wholesale under disk pressure no matter how little of it is in use —
   which is why the Sync folder and exports matter more than any byte count.

Two things blunt (1) before it needs solving. Versions only multiply the prose
if the prose is actually forked: `addDraft` takes `copyProse: false` precisely
so a re-arrangement experiment does not double the manuscript on disk. And
`splitProse`/`splitImages` already write only what changed, so the *store* cost
of a fifth version is near zero either way.

**The idea to reach for when (1) does bite**, floated 2026-08-18: per-version
or per-book granularity **in the file layer** — Sync writing only the version
that changed instead of rewriting five copies of a manuscript on every save.
Note what this is *not*: the same idea aimed at localStorage buys nothing,
because **the localStorage quota is per origin, not per key** (the note in
`store/prose.ts` says so, and it is why prose went to IndexedDB rather than to
a second key). It also has to reckon with the series bible — `characters`,
`world` and `assets` are project-level and shared across every book — so books
are not independent units, and any split has to keep a bible write and the
books referencing it consistent. In IndexedDB a transaction spans records and
gives that for free; across localStorage keys or separate files it does not.
See also §9 item 1, which already wants per-project granularity for the Drive
adapter — that is the moment to do this work, not before. **§10 is the worked-out
proposal** for exactly this, and its Phase 0 is cheaper than any of it: the
startup load currently pulls every manuscript of *every project* into memory, so
scoping that load is a change to one function and costs no format work at all.

---

## 9. Known issues & fix backlog (code review, 2026-07-01)

Full-project review (store, persistence, layout, markdown, board/series/detail
components, modals). Ordered by priority. Check items off here as they land,
with an entry in [`SESSIONS.md`](SESSIONS.md).

### P1 — persistence layer (fix before any cloud work)

1. ✅ **Fixed 2026-07-01 (Session 20)** — reads now go through
   `activeAdapter.load()` (async rehydrate), the duplicate write is gone, and
   the legacy `estoria:doc:v1` copy is removed on first load to reclaim quota.
   **Closed 2026-10-07:** the adapter is per project and each map is its own
   IndexedDB record (§2). *Was* still open from this item: widening `StorageAdapter` to per-project
   granularity (deferred to the §8 Drive work). **This is Phase 0 of §10** and is
   worth doing on its own merits — `partialize` puts the active doc *and every
   stashed project* into one string today.
   *Original finding:* **`zustandStorage` bypasses the adapter on read and double-writes on save**
   ([persistence.ts](../src/store/persistence.ts)). `setItem` writes the full
   serialized store twice — once via `activeAdapter.save()` (which stores under
   its own `estoria:doc:v1` key) and once directly to localStorage under the
   persist key `estoria:store:v1`. `getItem` reads only the latter, directly —
   `activeAdapter.load()` is **never called**, so the adapter copy is dead
   weight that ~halves the effective localStorage quota, and a future Drive
   adapter would save data no one ever loads. Fix: single write path through
   the adapter + an async-hydrate read path (zustand persist supports async
   storage), delete the duplicate key.
2. ✅ **Fixed 2026-07-01 (Session 20)** — `save()` now propagates errors; a
   `SaveStatus` pub/sub in persistence.ts drives the Footer, which shows a red
   "Couldn't save — browser storage is full" message on failure and the real
   last-successful-save time otherwise. *Original finding:*
   **Save failures are silent.** `LocalStorageAdapter.save` and the shim
   swallow quota errors (`QuotaExceededError`), while the footer keeps showing
   an autosave stamp — with base64 images in the doc, quota exhaustion is a
   *when*, not an *if*, and the user would lose work believing it saved. Fix:
   propagate save failure into store state, show it in the footer; consider
   IndexedDB (far larger quota) as the local adapter's backing store.
   **Closed 2026-08-18:** the second half landed — prose moved to IndexedDB
   earlier, and images now follow it (`store/images.ts`), so base64 pictures no
   longer sit in the quota-bound blob at all. The footer additionally tells a
   failed picture apart from failed prose, because the writer's next move
   differs. Pictures are also **downscaled on import** (`lib/files.ts`, longest
   edge 2048), which is what keeps the export, the Sync write and the Android
   app's copy small now that the quota no longer does it for us.
3. ✅ **Fixed 2026-07-01 (Session 20)** — saves are debounced 500ms trailing,
   with a synchronous flush on `beforeunload` and `visibilitychange → hidden`.
   *Original finding:*
   **Whole-store serialization on every keystroke.** zustand `persist` runs
   `partialize` + `JSON.stringify(doc + projectStash + prefs)` synchronously on
   each state change — typing in a scene textarea re-serializes every project
   (including embedded images) per keystroke. Debounce/throttle persist writes
   (~500ms trailing, flush on `beforeunload`). Mandatory before Drive.

### P2 — correctness bugs

4. ✅ **Fixed 2026-07-01 (Session 20)** — `deleteChapter` now bridges the two
   neighbors, carrying the incoming link's type. *Original finding:*
   **Deleting a middle chapter breaks the connector chain**
   (`deleteChapter` in [useStore.ts](../src/store/useStore.ts)): both links
   touching the deleted chapter are filtered out but the neighbors are never
   re-joined, leaving a permanent gap in the therefore-chain on the board.
   Fix: bridge the two neighbors (same idea as `reorderChapter`'s rebuild).
5. ✅ **Fixed 2026-07-01 (Session 20)**; **re-fixed 2026-07-18 (Session 40)**
   — Session 20's sweep only covered `chapters` + `bookData[*].chapters`;
   schema v4 (Session 36b established `draftData` version forks) added two more
   chapter locations that were never swept. See Session 40 in
   [`SESSIONS.md`](SESSIONS.md). Both
   deletes now sweep the active book's chapters *and* every stashed
   `bookData[*]` book, in both the active version and every `draftData[*]`
   fork; world deletes clear `worldRefs` too. *Original finding:*
   **`deleteCharacter` / `deleteWorldEntry` leave dangling ids.**
   `deleteCharacter` cleans only the *active* book's chapters — chapters
   stashed in `bookData` (inactive books) keep the deleted id in `chars`.
   `deleteWorldEntry` cleans nothing — even active-book `worldRefs` keep the
   id. Renders are defensive (missing ids render as nothing) but counts and
   markdown export can leak raw ids (`charName` falls back to the id string).
   Fix: sweep `chapters` **and** all `bookData[*].chapters` on delete.
6. ✅ **Fixed 2026-07-01 (Session 20)** — the rebuilt chain now carries over
   the type of any adjacency that already existed (same approach as
   `reorderChapter`). *Original finding:*
   **`applyTemplate` (insert mode) wipes existing chapter-link types**: it
   rebuilds the whole `links` array as a fresh all-"therefore" chain, so an
   imported doc's `but`/`and` chapter links are silently reset when a template
   is appended. Fix: keep existing adjacencies' types (like `reorderChapter`).
7. ✅ **Fixed 2026-07-01 (Session 20)** — new `normalizeDoc()` in
   persistence.ts defaults every missing v3 field (books, bookData, drafts,
   per-chapter arrays) and validates ids; `readProjectFile` routes through it.
   *Original finding:*
   **`openDoc` / `readProjectFile` accept unvalidated shapes**
   ([persistence.ts](../src/store/persistence.ts)): validation is only
   "`chapters` is an array". A pre-v3 export or hand-edited file missing
   `books` / `bookData` / `drafts` crashes the toolbar on first render
   (`doc.books.find`). Fix: normalize/default all v3 fields on open (a small
   `normalizeDoc()` — also the natural home for future schema migrations of
   *files*, which unlike localStorage never went through zustand's `migrate`).
8. ✅ **Fixed 2026-07-01 (Session 20)** — the drop zone (and the whole modal,
   so near-misses don't navigate) now handles `dragover`/`drop` and feeds the
   same parse path as the file picker. *Original finding:*
   **Import modal advertises drag-and-drop but has no drop handler**
   ([ImportModal.tsx](../src/components/modals/ImportModal.tsx) — "Drop a .md
   file here"): dropping a file triggers the browser's default navigation and
   leaves the app. Fix: `onDragOver` preventDefault + `onDrop` → same parse
   path as the file input (and the board-level drag-drop nice-to-have from §6
   could share it).
9. ✅ **Fixed 2026-07-01 (Session 20)** — the fit effect is keyed on `doc.id`
   as well. *Original finding:* **Board camera doesn't re-fit when switching
   projects.** The fit effect was keyed on `activeBookId` only, but
   `emptyStory()` and every import hardcode the book id `"book-1"`, so
   switching between two standalone projects kept the stale camera.
10. ✅ **Fixed 2026-07-01 (Session 20)** — the loose fallback is gone; only
    headings *starting* with "act" parse as acts. *Original finding:*
    **Import parser: any `##` heading containing "act" becomes an Act** (the
    fallback `/act/.test(h)` misparsed sections like `## Factions`).

20. ✅ **Fixed 2026-09-07 (Session 58) — a conditional hook, and the white
    screen it caused.** `ProseChapter` in
    [`ProsePane.tsx`](../src/components/ProsePane.tsx) called `useRef` *after*
    the early return that draws the "Nothing written yet" box, so a chapter with
    prose rendered four hooks and an empty one three. The modal's arrows swap
    the chapter on the same mounted component, so **stepping from a written
    chapter to an unwritten one in View mode dropped the hook count mid-life**,
    React threw `Rendered fewer hooks than expected` and tore the whole app down
    to a blank page. Only View mode, because Edit renders a textarea and never
    mounts the component; the timeline was exposed to the same fault by emptying
    a chapter while it was on screen. The ref moved above the return. A sweep of
    every component found no second instance — there is no ESLint in this
    project, so `react-hooks/rules-of-hooks` was not there to catch it. The
    unescapable *white page* was a separate failure, and got its own answer: see
    §4 "A crash you can get out of".
21. ✅ **Fixed 2026-10-04 (Session 61) — a chapter's goal followed its own
    count.** `syncChapterWords` promoted `words` into `target` whenever the
    chapter had a manuscript, no target and a count above 0. Meant for the first
    prose only, it had no way to know whether prose existed before, so in a
    chapter written without a plan the **second** debounced recount made the
    previous count the goal: type `one two three`, pause, type ` four`, and the
    footer read `4 words of 3`. The same fired through `reconcileWords` on every
    `openDoc` / `replaceDoc`, and on a pull into a chapter that already had
    prose. Promotion moved to `withManuscript` in
    [`lib/manuscript.ts`](../src/lib/manuscript.ts), which runs only where a
    manuscript goes from `undefined` to defined; `syncChapterWords` now only
    counts. A chapter already given a wrong `target` by this keeps it — nothing
    can tell a promoted count from one the writer typed.

### P3 — quality / round-trip / UX

11. 🟡 **Mostly fixed 2026-07-01 (Session 20)** — export now emits `## World`
    and full character fields (Desc/Bio/Traits/Goals/Motivations/Wants|Needs)
    in the import-prompt schema, and the parser learned the `Desc:` line, so
    the round-trip keeps them. Still open: export covers only the **active
    book** — add a per-book choice (or label it) if per-book export is wanted.
    *Original finding:* **Markdown export is lossy vs the import schema.**
12. **Wheel zoom is origin-anchored, not cursor-anchored** (Board + SeriesMap):
    zooming drifts the content instead of zooming at the pointer. Standard fix:
    adjust pan so the world point under the cursor stays fixed.
13. **Images live inline in the doc as data URLs** (covers, image refs): bloats
    every autosave/export and is the main localStorage-quota risk. Plan: store
    image blobs separately (IndexedDB locally / own Drive files later),
    reference by id. Coordinate with the Drive adapter design (§8).
14. ✅ **Fixed 2026-08-02 (f) — one line, found with a profiler.** The cause was
    `activeProseWords` in [`Toolbar.tsx`](../src/components/Toolbar.tsx): a
    `reduce` of `countWords` over **every chapter's manuscript**, computed on
    every render of a component that is always mounted, to answer the yes/no
    question "would forking copy anything?". On a 300k-word book that is a regex
    sweep of 1.7M characters per keystroke. It is now a `some`, which stops at
    the first chapter with prose.

    **Measured on the 42.4MB / 7.5M-word fixture:**

    | | Before | After |
    |---|---|---|
    | Scene beat, dev build | 52.2ms | **7.3ms** |
    | Prose field, dev build | 58.2ms | **12.9ms** |
    | Scene beat, **production** | — | **3.2ms** |
    | Prose field (56k-char chapter), **production**, warm | — | **7.9ms** |

    **The document-size dependence is gone**: 7.3ms at 42MB now matches 7.0ms at
    6.5MB. The whole table below was one unmemoized reduce.

    Two notes for whoever reads the numbers. Everything before this was measured
    on a **dev build**, where React's `jsx-dev-runtime` was 41.5% of the profile;
    production is faster again. And a burst measured immediately after switching
    into manuscript mode reads ~40ms from one-time warm-up — re-measure warm.

    *The investigation below is kept because the ruled-out list is the useful
    part: it is what stops the next person re-deriving it.*

    ⚠️ **Was: perf — no longer cosmetic. Measured 2026-08-02 (d); the top scale
    problem. Cause NOT yet identified — do not start fixing from this item's
    original prescription.**

    Every keystroke in any doc-backed field costs, and the cost tracks **total
    document size in bytes** — across all books and versions, including the ones
    not on screen:

    | Document | Per-keystroke median | p90 |
    |---|---|---|
    | 0.3MB (1 book, 30 chapters) | 8.4ms | 31ms |
    | 6.5MB (5×5, 750 manuscripts) | 7.0ms | 31ms |
    | 15.8MB (5×5, 2.5M words) | 23.3ms | 52ms |
    | 29.1MB (5×5, 5.0M words) | 26.2ms | 64ms |
    | 42.4MB (5×5, 7.5M words) | 52.2ms | 73ms |

    **What it is not**, each ruled out by measurement:

    - **Not the number of chapters or board cards.** 30 chapters in a 0.3MB
      document is 8.4ms; the same 30 cards in a 42MB document is 52ms.
    - **Not the number of manuscripts.** 750 manuscripts at 6.5MB is 7.0ms.
    - **Not the field being edited.** A 123-character scene beat costs the same
      as a 56,000-character manuscript.
    - **Not the open chapter's prose.** Shrinking the open chapter from 56,130
      characters to 51 left it at 49ms in the same document.
    - **Not React rendering.** A UI-only state change re-renders the same tree
      in **0.3ms**, and the cost is still 42ms with **no chapter modal mounted
      at all**.
    - **Not serialization or storage.** Per keystroke: 0.17ms of
      `JSON.stringify`, zero `localStorage` writes, zero `JSON.parse`.
      `setItem` is one assignment and both flushes are debounced (200/500ms),
      so neither runs inside a keystroke.

    What is left is the document *update* path — allocating a new object graph
    per keystroke against a large retained heap (~3MB allocated per keystroke;
    heap grew 59MB across 20). That is a hypothesis, not a finding: naming the
    actual line needs a profiler run, and **that is the first job**, because the
    original prescription below (narrower selectors) is now known not to
    address it. Numbers and method in [`SESSIONS.md`](SESSIONS.md), 2026-08-02 (d).

    **Practical limit until it is fixed:** comfortable below ~7MB total
    document; past one frame (16ms) somewhere around 10MB, roughly 1.5M words
    across every book and version.

    *Original finding (filed as cosmetic, and its fix is now known not to be
    the answer):* `ChapterDetail` subscribes to the whole `doc` (every keystroke
    re-renders the full modal — fine at current scale, use narrower selectors if
    it ever feels sluggish).
    *(The other half of this item — "delete-chapter confirm shows the base
    `ch.title` rather than the draft-resolved title" — is moot since schema v4
    (Session 36b): versions are standalone forks, so `ch.title` **is** the
    active version's title. No override layer left to resolve.)*

16. ✅ **Done 2026-08-02 — the manuscript is its own modal.** Raised and built the
    same day. Four separate complaints turned out to be one problem: beat cards
    too tall, the section's controls scrolling away, an empty sheet making the
    modal scroll with no visible scrollbar, and navigation between the scene
    canvas and the manuscript feeling messy. Each had been patched; the cause had
    not. See §4, "Why the manuscript is a modal, not a section", for the fix and
    the three shapes that carry it.

    **The one cost named when this was raised is real and was paid down where it
    could be:** a second surface has to stay in step with the chapter modal. The
    meta line is where the two would drift, so it is a shared component
    (`ChapterMetaRow`) rather than two copies, and the switch sits immediately
    after the status picker in both — *not* pushed to the end of the row, because
    the two headers carry different controls to the right of it and ending the
    row would put the button at a different place on screen in each.

15. ✅ **Fixed 2026-08-02 (c) — the author's call, taken.** The timeline's
    vertical card is 4px taller (`TL_NODE_H` in [`lib/layout.ts`](../src/lib/layout.ts),
    `SCENE_H + 4`), and the clip is gone: a 197-character scene renders whole at
    a 760px window, 0 overflow across every card on the board.

    **It is its own constant, not a bump to the shared `SCENE_H`** — the chapter
    modal's scene canvas has no clipping problem and no reason to grow. And the
    fit probe measures against whatever height it is handed, so raising the
    height raises capacity on its own; `sceneSpan` was not touched.

    **The rule is bounded, not abandoned.** "Wider, never taller" still holds:
    cards remain a fixed height that grows sideways, this is simply a slightly
    larger fixed height. What forced the exception is that at half screen the
    pane fits a single column, so there is nowhere to widen *to* — widening
    cannot solve a case with no horizontal room left.

    *Original finding:* **A timeline scene card can still clip by ~2px at half
    screen** (Session 56) — a clipped descender on the last line, not lost words.
    Measured at a 760px window: 4 of 421 scenes, worst 2px.

17. ✅ **Fixed 2026-08-02 (g) — the pane is windowed.** Only the chapter you are
    reading and its two neighbours either side render their prose; the rest keep
    their header and a spacer of their own height.

    | | Before | After |
    |---|---|---|
    | Blocked main thread, **production** | 1,242ms | **0** (no long task) |
    | Blocked main thread, dev | 415ms | **91ms** |
    | DOM nodes | 14,602 | **1,748** |
    | Chapters rendered | 30 | **3–5** |

    **The three things windowing had to not break, and how:**

    - **`Cmd+P` prints this view — it *is* the PDF export**, so a windowed page
      would print a book with holes in it. `beforeprint` renders every chapter
      and `flushSync` is what lands it before the dialog snapshots the page
      (320ms for 30 chapters); `afterprint` puts the window back.
    - **The rail's two-way sync and `jumpTo` read each group's offset**, so every
      chapter's header renders whether or not its prose does, and the spacer
      reserves the right height.
    - **`jumpTo` now `flushSync`es `activeId` before measuring.** The window
      moves with `activeId`, so measuring first would compute the scroll target
      against spacer heights that are one render away from changing, and land
      short of the chapter you clicked.

    Spacer heights are measured once a chapter has been on screen, and estimated
    from `words × px-per-word` before that — calibrated from whatever *has* been
    measured at this pane width, so it improves as you read. Cold estimate error
    over 21 unrendered chapters: **0.2%** (735px in 367,000), which shows up as
    slight scrollbar drift that self-corrects, never as a mis-aimed jump.

    Also fixed in the same pass: the pane's per-chapter header was calling
    `countWords` on every render — the same shape as the item 14 Toolbar bug, a
    regex sweep of every manuscript in the book. It reads the cached `c.words`
    now, which is what that cache is for.

    *Original finding:* the pane rendered every chapter's prose at once — 14,602
    DOM nodes, 4,399 prose blocks, 1.67M characters, 1,242ms blocked in
    production. Predicted by the build brief §8 item 5. Worth remembering that
    the scope was **one book's active version at 301.7k words** — one long novel,
    not an extreme document — so this was never an extreme-scale problem.

18. **`writePad` fails silently when localStorage is full.** The crash pad
    catches `QuotaExceededError` and ignores it, so the symptom is the safety
    net quietly not being there. **Not urgent, and the threshold is far higher
    than assumed:** measured on Chrome, the pad takes ~40M characters (80MB)
    before it fails — about 16× the ~2.5M the build brief predicted, and three
    orders of magnitude above the realistic worst case (one 10k-word chapter is
    0.11MB). Fix by capping what the pad accepts and *saying so* rather than
    failing quietly. Worth re-measuring on Safari and Firefox, which cap
    localStorage far lower and where the pad still runs. **The map pad
    (`estoria:map-pad:v1`, 2026-10-07) has the same shape** — `writeMapPad`
    ignores a quota failure too — so the fix belongs to both.

19. ✅ **Fixed 2026-08-02 (f)** — `countWords` in `ManuscriptModal`'s render is
    now behind `useMemo`. *Original finding:* it ran unmemoized (3.3ms on a
    10k-word chapter, on every keystroke), introduced 2026-08-02 (c) with the
    modal. Still open in the same shape but at a much rarer cadence:
    **`ExportModal` takes 78ms** to count 30 chapters when it opens — via
    `manuscriptExport`'s `proseChapters` / `totalProseWords`, which sweep every
    manuscript. Now the only surface that recounts instead of reading the cache
    (2026-08-06 made that cache trustworthy everywhere else). The claim that
    `Timeline.tsx` counts per chapter in its rail render was already stale — item
    17's pass moved it to `c.words`.

---

## 10. Proposal: folder-per-project storage + lazy loading (2026-09-19, NOT STARTED)

> **Status: a proposal to revisit, not a decision.** Nothing here is built and
> nothing here is committed to. It is written down because the analysis is the
> expensive part and it should not have to be redone. Read §7 first (why a
> *synced folder of files* was closed as an integration) — this section is the
> same shape of idea aimed at **storage and scale**, which is a different
> question with a different answer.

**The proposal, as put:** one folder per project, with the story map, manuscript,
versions, books, details, characters, notes and the future plotgrids / plotlines
/ stats each as separate markdown files, JSON for whatever cannot be markdown.
And, for scale as the manuscript grows, stop loading everything into the browser
at once: load what is needed, free what is not.

### 10.1 The first finding: these are two independent changes

**Lazy loading does not require the file split, and the file split does not give
you lazy loading.** Keeping them apart is the single most useful conclusion here,
because one of them is cheap and available today.

What happens today, in [`persistence.ts`](../src/store/persistence.ts)'s
`getItem`:

```ts
const [stored, storedImages] = await Promise.all([loadAllProse(), loadAllImages()]);
...
for (const [id, d] of Object.entries(state.projectStash ?? {})) stash[id] = rejoin(d);
```

`loadAllProse()` is, by its own docstring, *"Every manuscript on this origin"*.
So on startup Estoria loads **every manuscript, of every version, of every book,
of every project** — including the projects in `projectStash` that nobody is
looking at — and merges them all into memory.

That is the scalability problem, it exists now, and **the on-disk format has
nothing to do with it.** Prose is already keyed four ways in IndexedDB
(`ProseKey` in [`store/prose.ts`](../src/store/prose.ts)), which is a *better*
lazy-load source than a folder: indexed, transactional, no permission prompt, no
`await` on a directory handle. Scoping that load is a change to one function, not
to the document model.

### 10.2 What can be markdown, and what cannot

| Thing | Verdict |
| --- | --- |
| **Manuscript** | **Yes.** Already markdown (`Chapter.manuscript`), one string per chapter, independent of every other chapter. The whole case rests on this one. |
| **Notes** (`storyNotes`, `Chapter.notes`, `NOTE` assets) | **Yes.** Free text. |
| **Characters / World** | **Defensible, do last.** Frontmatter for `id`, `color` (an `oklch()` string), `archived`, `refs[]`; body for desc / bio / motivations / want / need. Lowest value of the "yes" group — it is where frontmatter starts outweighing body. |
| **Book meta** | **Partly.** `premise` / `arc` / `notes` are prose; `status` / `x` / `y` / `id` are frontmatter; `coverSrc` should stop being a base64 data URL and become a real image file (**this is §9 item 13**, and the folder model makes it natural). |
| **Story map** | **No.** See below. |
| **Plotgrids / plotlines** (future) | **No.** Grids are tabular; markdown tables are lossy and miserable to parse back. |
| **Stats** (future) | **No — and mostly should not be *stored*.** See §10.6. |

#### Why the map specifically cannot be markdown

`sceneLinks[i]` is the **gap** between scenes `i` and `i+1`, under a hard
invariant: `sceneLinks.length === scenes.length - 1`. `scenePos` and
`scenePosCompact` are arrays *parallel to* `scenes`. Add `x`, `y`, `rot`, `act`,
`num`, `chars[]`, `worldRefs[]`, `refs[]`.

That can be crammed into frontmatter, but then it is JSON wearing a markdown hat
— and, worse, it is JSON that a text editor can now break. **The value of
markdown is that anything can edit it, and that is exactly what destroys a
positional array.** Add a scene bullet to the body by hand and three parallel
arrays desync; `normalizeSceneLinks` then dutifully "repairs" it by truncating or
padding, which is silent loss of the writer's connector types.

Prose carries no such hazard: it is one string, and there is no way to corrupt it
by editing it. So the rule the split should follow is not an aesthetic one:

> **Markdown for what a human cannot break. JSON for what they can.**

Which is, not coincidentally, the same line Obsidian draws — its notes are
markdown and its Canvas is a `.canvas` JSON file.

#### And do not split the map per chapter

Measured in §8 ("How big can a project get?"): the whole map at **250 chapters ×
6 scenes is 282KB**, past any realistic book. Splitting it per chapter buys
nothing and costs a great deal, because renumbering, reordering and auto-arrange
all touch **every** chapter — N file writes where one `map.json` is one write.
**One `map.json` per version.**

### 10.3 Critical analysis — stability

- **Transactions are lost.** An IndexedDB transaction spans records; N file
  writes have no such thing (§8 already names this). Interrupt a reorder and
  chapters 1–7 are renumbered while 8–20 are not. Per-file atomic rename does not
  rescue this, because it is the **set** that has to be consistent, not each file.
- **The load lock's binary answer stops working.** §2's invariant is "nothing is
  written until a load has said what is already there", and it needs a definite
  yes/no. N files introduce a third state: *40 of 50 chapters read*. Treat that as
  ready and the next auto-save deletes the missing 10; treat it as failed and a
  single unreadable file locks the project. This is the same ambiguity
  `proseExternal` was added to kill, arriving once per file — and it is the
  strongest argument for §10.5's manifest.
- **The folder can never be the only store.** `beforeunload` is synchronous,
  IndexedDB is not, which is the entire reason `writePad` exists. The File System
  Access API is **also** async and has **no** synchronous escape hatch at all. A
  sync-capable local store therefore stays underneath the folder permanently.
  This one is a hard constraint, not a preference.

### 10.4 Critical analysis — performance

- **The win is real and already measured.** A 2.5M-word project is a 15–18MB
  `.estoria.json` rewritten *whole* on every sync, times five rotating backups,
  with `JSON.stringify(doc, null, 2)` on the main thread (§8). Splitting fixes
  exactly this, and it is the strongest argument for the proposal.
- **Lazy loading puts latency at the worst moment.** Opening a chapter becomes an
  async read before any text appears: ~1ms from IndexedDB, slower from the File
  System Access API and capable of prompting. An editor that opens blank and then
  fills is bad in a writing app. Prefetch neighbours; keep an LRU.
- **"Free memory when possible" has a floor, and it names the right unit.**
  [`Timeline.tsx`](../src/components/Timeline.tsx) loops every chapter reading
  `manuscript` — reading the book straight through needs the whole active version
  by design. That is not a problem; it is the answer to "what is the working
  set": **one version of one book.** Everything outside it can be evicted.

### 10.5 Critical analysis — cross-device, and the manifest

This is the part to worry about, and the proposal makes §7's objection **worse,
not better**: with everything split, a project is hundreds to thousands of files.
In a Drive-mirrored folder (local folder + a background sync app — see §7's
correction box) conflicts are resolved by mtime across all of them, and **at that
file count a partial sync stops being an edge case and becomes the normal
outcome of any interruption.** Estoria's fingerprint and `merge.ts` reference
closure never see it.

**The answer is a manifest, and it should be treated as mandatory, not optional:**

- one small `manifest.json` per project, holding **per-file hashes, expected
  counts, and the schema version**, and **written last**;
- it gives torn-set detection (manifest disagrees with the files ⇒ refuse and
  repair rather than arming writes over a partial project — the §10.3 problem);
- cheap change detection without reading every file;
- and a home for the fingerprint Sync already depends on.

Without it, multi-file sync is uncontrolled. **Schema coordination with Android
also gets harder:** today it is one file and one `schemaVersion` (and v9 is
already open — web on 9, phone on 8, see §6). A folder means versioning the
directory *structure* too, and two apps disagreeing about where a file lives is a
worse failure than disagreeing about a field.

### 10.6 Stats, when they come (the Pace precedent)

The sibling project **Pace** (`~/WebAppProjects/Pace Calculator`) already solved
this shape, and its answer should be copied rather than re-derived: the stored
data is an append-only log of `(date, amount)`, and **every projection is derived
at read time, never stored.** Its README states the rule that makes it work —
*progress* is a total, *pace* is measured only over logged days, and the atomic
unit is the day, not the sitting.

*Built 2026-10-29 in a different shape from this note: the day log lives in the
project file as `StoryDoc.pace` so it reaches every device through sync (§4
"Pace", §8 "The Pace word log"). The rule below still holds: the stats are
derived at read time and never stored.*

For Estoria that means: a day log is numeric, append-heavy, tabular data ⇒ JSON,
or better, per-day IndexedDB records. It is the clearest "must not be markdown"
case in the whole proposal, and the stats themselves should not be persisted at
all.

### 10.7 Suggested order, if this is picked up

**Phase 0 — costs nothing, fixes today, no format change.** *(Per-project
storage done 2026-10-07, §2. Still open: scoping the startup load to the open
project — stashed projects are still loaded whole, because `switchProject`,
`listProjects`, `openSavedCopy`, `mergeProjectIntoSeries` and `openDoc` read
them synchronously.)* Scope
`loadAllProse` / `loadAllImages` to the active project, then to the active
version. Do **§9 item 1**'s per-project granularity so `partialize` stops putting
every stashed project into one string. No new failure modes, and it is a
prerequisite for everything below.

**Phase 1 — lazy loading, still no format change.** Keep §2's invariant ("the
document is always whole above the at-rest layer") and **narrow its scope** to
the active book + version rather than breaking it. Deliberately avoid letting
`manuscript?: string` come to mean "absent, or merely not loaded yet" — that
ambiguity is precisely the `proseExternal` bug class, and it is one auto-save away
from making "not loaded" permanently true. Hydrate fully at the export / Sync /
backup boundary, where `loadAllProse()` already does the right thing.

**Phase 2 — file granularity in the sync layer only, not in the store.**

```
Estoria/
  the-drowned-map/
    manifest.json              # per-file hashes + counts + schema. WRITTEN LAST
    project.json               # the bible: characters, world, assets, books, bookLinks
    assets/<id>.md | <id>.jpg  # notes and to-dos as md, images as real files (§9 item 13)
    book-one/
      book.json                # BookMeta, drafts[], activeDraftId, mainDraftId
      cover.jpg
      main/                    # one folder per version
        map.json               # chapters (minus prose), links, storyNotes
        prose/01-the-wreck.md  # frontmatter: estoria-id, num, title
  the-drowned-map.estoria.json # KEEP WRITING until Android is ready (§8 contract)
```

Frontmatter on each prose file carries enough to rebuild if `map.json` is ever
lost. That is the durability argument in one line: **the map is reconstructible,
the novel is not.**

**Phase 3 — characters / world as markdown.** Only if there is a real wish to
edit them elsewhere.

**Phase 4 — plotgrids / plotlines / stats.** JSON from the start, per §10.6.

### 10.8 What this proposal should drop

- The **story map**, **plotgrids** and **stats** as markdown (§10.2, §10.6).
- **Per-chapter map files** — one `map.json` per version (§10.2).
- Any notion that the folder becomes the **primary store** for the web app
  (§10.3, and Firefox/Safari have no folder access at all — §7).

Everything else stands, and folder-per-project as an organising idea is
straightforwardly good.

### 10.9 The one-line summary

**The file split solves a measured problem (write amplification). Lazy loading
solves a speculative one (memory) and does not need the split. The part that
would hurt is putting the graph in markdown.** Do them in that order,
independently, and treat the manifest as the price of admission for multi-file
sync.
