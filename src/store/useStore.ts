import {
  ROLE_NAMES,
  appendIndex,
  dropPlace,
  relabel,
  insertIndex,
  isRoleTitle,
  numberedCount,
  replaceQuestion,
  roleOf,
  splitForReplace,
  usesRoles,
} from "@/lib/chapterRoles";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  MAIN_DRAFT_ID,
  SCHEMA_VERSION,
  type Asset,
  type AuthorDetails,
  type BookData,
  type BookMeta,
  type Chapter,
  type ChapterLink,
  type ChapterRole,
  type ChartPos,
  type Character,
  type ConnType,
  type GrownInto,
  type PaceLog,
  type ProofAnchor,
  type ProofLog,
  type PaceSettings,
  type PageSetup,
  type PieceKind,
  type RefKind,
  type Relationship,
  type RelationshipKind,
  type SavedCopyInfo,
  type SavedCopyReason,
  type StoryDoc,
  type Vec2,
  type WorldEntry,
} from "@/types";
import {
  collapseToPiece,
  expandToBook,
  formLabel,
  isPiece,
  makeSavedCopy,
  savedCopiesToTrim,
  newPiece,
  shortDate,
  type ChapterJoin,
} from "@/lib/piece";
import { writeSavedCopyFile } from "@/lib/sync";
import { keepCaret } from "@/lib/keepCaret";
import { filledTitle, forgetFilledTitle, forgetFilledTitles, rememberFilledTitle } from "@/lib/filledTitles";
import { isApplyingRemote, isReadOnly, subscribeReadOnly, whileApplyingRemote } from "@/lib/readOnly";
import { appliesToBoard, appliesToSeries, layoutBooks, layoutChapters, type TempLayout } from "@/lib/tempArrange";
import { refreshStorageUse } from "@/lib/storageDurability";
import {
  bringIn,
  canBringIn,
  canMakeAnthology,
  fromAnthology,
  inOrder,
  insertPiece,
  isAnthology,
  movePiece as movePieceIn,
  movePieces as movePiecesIn,
  moveSection as moveSectionIn,
  newPieceChapter,
  removeSection as removeSectionIn,
  renameSection as renameSectionIn,
  sectionNames,
  startSections,
  takeOut,
  removePiece,
  toAnthology,
} from "@/lib/anthology";
import { activeVersionData, cloneVersionData, resolveMainDraftId, withMainDraft } from "@/lib/drafts";
import { removeAssetLinks } from "@/lib/refs";
import { deleteCharacterDoc, deleteWorldEntryDoc } from "@/lib/entities";
import { pairKey, unionRelationshipFields } from "@/lib/relationships";
import { reconcileIncoming } from "@/lib/join";
import { isCharacterEmpty, isWorldEntryEmpty, pruneEmptyEntries } from "@/lib/prune";
import { uid } from "@/lib/ids";
import { syncChapterWords, withManuscript, withoutProse } from "@/lib/manuscript";
import { pageSetupOf } from "@/lib/pages";
import {
  addWords,
  deviceId,
  draftDoneOn,
  dropTyping,
  markDraftDone,
  noteTyping,
  reopenDraft,
  samePace,
  settleTyping,
  unionPace,
  withSettings,
} from "@/lib/paceLog";
import {
  addFlag,
  copyMarks,
  dropProofBursts,
  endProofBurst,
  noteProofBurst,
  proofBurst,
  keepRecords,
  refreshAnchors,
  removeFlag,
  removePlace,
  sameProofread,
  setPlace,
  setProofreadOn,
  spotAt,
  unionProofread,
  type ProofSpot,
} from "@/lib/proofread";
import { toDayKey } from "@/lib/pace/dates";
import { sampleStory } from "@/data/sampleStory";
import { emptyStory } from "@/data/emptyStory";
import { authorOf, cleanAuthor, hasAuthor, withAuthor } from "@/lib/author";
import {
  autoArrange,
  bestColumns,
  bestBookColumns,
  bookAutoArrange,
  CARD_H,
  CARD_W,
  GRID_GAP_Y,
  sceneAutoArrange,
  sceneColumnsForWidth,
  type Camera,
  type TimelineOrient,
  type TimelinePane,
} from "@/lib/layout";
import { TEMPLATES } from "@/lib/templates";
import {
  applySceneTemplate,
  opensTemplatesOnNew,
  SHORT_STORY_TEMPLATES,
  takesStoryTemplates,
  templateQuestion,
  writtenSceneCount,
} from "@/lib/shortStoryTemplates";
import {
  downloadProjectFile,
  reconcileWords,
  zustandStorage,
  afterLoad,
  bindStore,
  onTabNotice,
} from "@/store/persistence";
import type { Library } from "@/store/tabMerge";
import type { PersistedShape, TabNotice } from "@/store/persistence";
import { markHydrated } from "@/store/hydration";
import {
  autoTheme,
  chooseScene as chooseScenePrefs,
  freshShufflePicks,
  lookPrefsToStore,
  readLookPrefs,
  type SceneChoice,
  type ShufflePicks,
  type ThemeMode,
} from "@/lib/look";

export type View = "board" | "timeline";
export type Theme = "light" | "dark";

/** Which level of the hierarchy is on screen: the series map or a book's board. */
export type Level = "series" | "book";

/**
 * The story map modal's reference material, tabbed.
 *
 * These four were stacked collapsible sections, two above the scene canvas and
 * two below it, and any number of them could be open at once — so the canvas
 * could end up anywhere on a long scroll, and the chapter you opened to look at
 * its scenes opened on its cast instead. One strip, one panel, and the canvas
 * always in the same place under it.
 *
 * `null` is a real state and the default: every tab closed, nothing but the
 * strip between the header and the canvas. Clicking the open tab returns to it,
 * which is what keeps the old click-to-show-and-hide behaviour intact.
 */
export type ChapterTab = "chars" | "world" | "notes" | "refs";

/**
 * Which face of a chapter is on screen. One chapter, two modals: the story map
 * (scenes, cast, notes, refs) and the manuscript (the writing pane, with the
 * beats beside it). A button on each one's meta line swaps between them.
 *
 * The manuscript used to be a collapsible section of the chapter modal, which
 * put a writing surface and a planning surface in one scrolling column — three
 * sticky layers over two nested scroll contexts, and every fix for it added a
 * fourth rule to the pile. See SPECS §4.
 *
 * Global and persisted, not per chapter: a drafting session opens every chapter
 * to write in, a planning session opens every chapter to plan in, and neither
 * wants to say so once per chapter.
 */
export type ChapterMode = "map" | "manuscript";

/** What the toolbar stat and the chapter count show (see `countUnit`). */
export type CountUnit = "words" | "pages";

/** Expandable textarea surfaces whose tall/short state is remembered (global). */
export type TextareaKey = "storyNotes" | "chapterNotes" | "worldDesc" | "worldNotes";

interface UiState {
  /** The theme on screen. Under Auto it follows the clock (see `themeMode`). */
  theme: Theme;
  /**
   * Light, Dark, or Auto (light from 6:00 to 17:59, dark otherwise, as in
   * TTePub). A local pref in the shell, never in the project file.
   */
  themeMode: ThemeMode;
  /**
   * The background scene chosen for each theme, or Shuffle. Local prefs in the
   * shell, never in the project file. See `lib/look.ts` for the rules.
   */
  sceneLight: SceneChoice;
  sceneDark: SceneChoice;
  /** Shuffle's pick for each theme: made fresh each time the app opens, never stored. */
  shufflePicks: ShufflePicks;
  view: View;
  level: Level;
  timelineOrient: TimelineOrient;
  /**
   * What the timeline's pane shows (persisted). A **pane toggle, not a fourth
   * view**: the rail, its cards, the active ring and the two-way scroll sync are
   * identical either way, and only the contents of the pane change.
   */
  timelinePane: TimelinePane;
  zoom: number;
  panX: number;
  panY: number;
  arrangeN: number;
  /** Bumps on each series-map auto-arrange, so the map can re-fit its camera. */
  seriesArrangeN: number;
  /**
   * Read only: this window's own Auto-arrange (lib/tempArrange.ts). View state
   * outside `doc`; never persisted, never saved. null = show the saved layout.
   */
  tempLayout: TempLayout | null;
  /** The note was dismissed (the layout stays); a new Auto-arrange shows it again. */
  tempNoteDismissed: boolean;
  /** Last reported board viewport size, used to size auto-arrange. */
  boardW: number;
  boardH: number;
  dragId: string | null;
  openCh: string | null;
  /**
   * Scene the chapter modal should land on when it opens — set by clicking a
   * scene in the timeline's pane, consumed and cleared by the modal. Transient
   * and NOT persisted: it is a one-shot navigation instruction, never document
   * content, so it stays out of `doc` and out of the file the Android app reads.
   */
  focusScene: { chapterId: string; index: number } | null;
  sceneArrangeN: number;
  newMenu: boolean;
  showChars: boolean;
  showWorld: boolean;
  showNotes: boolean;
  showExport: boolean;
  showTemplates: boolean;
  showImport: boolean;
  showSeries: boolean;
  showNewBook: boolean;
  showProjects: boolean;
  showBackups: boolean;
  showAbout: boolean;
  showInstall: boolean;
  showAuthor: boolean;
  /** The Pace panel (`PaceModal`): dates, calendar and day log from the word log. */
  showPace: boolean;
  /**
   * The writer's saved author details (persisted, global, this browser only).
   * Copied into each new project, and into an existing project that has none
   * the first time its details are looked at; never read live, so every
   * project file carries its own copy to Drive and Android. See `lib/author.ts`.
   */
  authorDefault: AuthorDetails;
  /**
   * The writer's saved relationship kinds (persisted, global, this browser
   * only), the same pattern as `authorDefault`: copied into each new project,
   * and into a project with no kinds and no relationships yet the first time
   * the chart or Edit kinds opens. `null` = none saved (new projects get the
   * starter kinds). See `lib/relationships.ts`.
   */
  relationshipKindsDefault: RelationshipKind[] | null;
  /** The Characters drawer's view: the roster of tiles, or the relationship chart. Persisted. */
  charsView: "roster" | "chart";
  /** A character to highlight when the chart opens ("See on chart"). Transient. */
  chartFocus: string | null;
  selChar: string | null;
  selWorld: string | null;
  selBook: string | null;
  /**
   * A blank character / world entry the user has opened but not yet typed into.
   * Transient and NOT persisted: it lives here rather than in `doc` precisely so
   * that an untouched record is never saved, exported or offered in a picker.
   * Committed into `doc` by the first keystroke; see `updateCharDraft`.
   */
  charDraft: Character | null;
  worldDraft: WorldEntry | null;
  /** Image data URL currently shown full-screen, or null. */
  lightbox: string | null;
  /** False until the user has chosen sample-vs-fresh on first launch. */
  onboarded: boolean;
  /** Scene flow's own collapse state in the story map modal (persisted, global). */
  scenesCollapsed: boolean;
  /** Which reference tab is open, or `null` for none. See `ChapterTab`. */
  chapterTab: ChapterTab | null;
  /** Which of the chapter's two modals opens (persisted, global). See `ChapterMode`. */
  chapterMode: ChapterMode;
  /** Tall/short state per expandable-textarea surface (persisted, global). */
  textareaExpanded: Record<TextareaKey, boolean>;
  /**
   * The manuscript's beat rail folded to a slim strip, for more room to write.
   * A view preference: global, remembered, never in the
   * document, so the phone never sees it.
   */
  beatRailHidden: boolean;
  /**
   * Words or pages: what the toolbar's stat and the chapter's count show. One
   * device pref for both (Ray, round 2), saved in the shell beside the theme,
   * never in the document. Read as words while the project's page details are
   * off (`pageSetup.show`), so the choice comes back when they go on.
   */
  countUnit: CountUnit;
  /** Page setup (`PageSetupModal`), opened from Settings. */
  showPageSetup: boolean;
  /**
   * The prose as it was before the last reconciliation, for a single undo.
   * `previous` is `undefined` when the chapter had never been written in — that
   * is a real state to go back to, and pulling text in from another version is
   * exactly when someone wants it back.
   */
  /**
   * The one-shot undo behind a manuscript pull. It carries the chapter's `words`
   * and `target` as well as its prose, because the pull recomputes both — and an
   * undo that put the text back while leaving the count where the pull moved it
   * would be the same lie in reverse. `syncChapterWords` cannot rebuild them: a
   * chapter that had no prose before the pull has nothing to recount.
   */
  manuscriptUndo: {
    chapterId: string;
    previous: string | undefined;
    previousWords: number;
    previousTarget: number | undefined;
    label: string;
  } | null;
  /**
   * The notice after a change of form: "Saved a copy of … before …". Transient
   * and not persisted; it names where the copy went and goes away.
   */
  savedNotice: { title: string; reason: SavedCopyReason } | null;
  /** Which change-of-form dialog is open, if any. Transient. */
  formDialog: FormDialog | null;
  /**
   * Anthology sections added on the board that have no piece yet. Transient:
   * a section is the name its pieces carry (`Chapter.section`), so an empty one
   * exists only until a piece is added or dragged into it.
   */
  pendingSections: string[];
  /** The Add a piece dialog, and the section it adds into. Transient. */
  addPieceDialog: { section: string } | null;
  /** The piece whose "Make its own project" dialog is open. Transient. */
  takeOutDialog: string | null;
  /** A mark picked in the footer, for the editor to land on. View state only. */
  proofJump: { chId: string; anchor: ProofAnchor } | null;
}

/** The three change-of-form dialogs. See `components/modals/FormChangeModal.tsx`. */
export type FormDialog = "expand" | "collapse" | "series" | "anthology" | "book";

/** A pending confirmation prompt (e.g. before a destructive delete). */
export interface ConfirmRequest {
  message: string;
  detail?: string;
  confirmLabel?: string;
  /** A second answer beside the confirm. Taking it closes the dialog. */
  altAction?: { label: string; onClick: () => void };
  /** Defaults to "Cancel". */
  cancelLabel?: string;
  /** Rewords the question from the document as it is now, so a sync that lands
   *  while the dialog is open cannot leave it quoting old numbers. */
  live?: () => { message: string; detail?: string };
  danger?: boolean;
  onConfirm: () => void;
  /**
   * An action offered *beside* the choice, which does not answer it — the
   * dialog stays open afterwards.
   *
   * It exists because "export it first" is useless advice when the thing
   * raising the prompt is a full-screen overlay with the toolbar underneath it.
   * If a confirm tells someone to save first, saving has to be on the confirm.
   */
  extraAction?: { label: string; onClick: () => void };
}

/** Lightweight descriptor for the project library list. */
export interface ProjectMeta {
  id: string;
  title: string;
  isSeries: boolean;
  /** A single piece rather than a book. */
  isPiece: boolean;
  /** An anthology: its chapters are pieces (`lib/anthology.ts`). */
  isAnthology: boolean;
  /** "Short story", "Poetry collection" — see `formLabel`. `null` for a plain book. */
  label: string | null;
  books: number;
  chapters: number;
  /** Parts in a single piece (its scenes, sections or stanzas). */
  parts: number;
  /** What a piece's parts are called follows its kind. */
  kind?: PieceKind;
  /** The active version's word total, from the stored counts. */
  words: number;
  /** Present on a saved copy, which the projects list shows apart. */
  savedCopy?: SavedCopyInfo;
}

interface StoreState extends UiState {
  doc: StoryDoc;
  /** Full docs for inactive projects, keyed by StoryDoc.id. */
  projectStash: Record<string, StoryDoc>;

  // ---- camera ----
  setCamera: (cam: Partial<Camera>) => void;
  zoomIn: () => void;
  zoomOut: () => void;

  // ---- project ----
  setProjectTitle: (title: string) => void;
  /** This project's byline and title-page contact block. */
  setAuthorDetails: (details: AuthorDetails) => void;
  /** Save details as the default every new project starts with. */
  setAuthorDefault: (details: AuthorDetails) => void;
  /** Give this project the saved default, but only if it has no details of its own. */
  fillAuthorFromDefault: () => void;
  listProjects: () => ProjectMeta[];
  switchProject: (id: string) => void;
  /** `piece` starts a single piece of that kind instead of a book. */
  newProject: (opts: { series: boolean; keepCurrent: boolean; piece?: PieceKind }) => void;
  /** Change what a single piece is (a label: wording and a few defaults). */
  setPieceKind: (kind: PieceKind) => void;
  setKeepLineBreaks: (keep: boolean) => void;
  /**
   * Change this project's page setup (`lib/pages.ts`). Writes the whole setup,
   * defaults filled in, the first time anything changes; until then the file
   * has no `pageSetup` at all.
   */
  setPageSetup: (patch: Partial<Pick<PageSetup, "show" | "preset" | "numbering">>) => void;
  /** Words ↔ pages, for the toolbar stat and the chapter count together. */
  toggleCountUnit: () => void;
  /** Piece → book. Saves a copy first. */
  expandIntoBook: (grownInto: GrownInto) => void;
  /** Standalone book → piece. Saves a copy first. */
  turnIntoPiece: (kind: PieceKind, join: ChapterJoin) => void;
  /** Bring a saved copy back as an ordinary project, and open it. */
  openSavedCopy: (id: string) => void;
  dismissSavedNotice: () => void;
  /** Two tabs wrote the same thing: where the other version went. Transient, stays until closed. */
  tabNotice: TabNotice | null;
  dismissTabNotice: () => void;
  /**
   * Write a just-made saved copy to the Estoria folder, note the file on the
   * copy, then trim that project's oldest browser copies past
   * `SAVED_COPIES_KEPT` (only ones whose file is in the folder).
   */
  fileSavedCopy: (copy: StoryDoc) => Promise<void>;
  /** After a trim: which project, and how many browser copies went. Transient. */
  trimNotice: { title: string; n: number } | null;
  dismissTrimNotice: () => void;
  setFormDialog: (d: FormDialog | null) => void;
  openDoc: (doc: StoryDoc) => void;
  deleteProject: (id: string) => void;
  mergeProjectIntoSeries: (sourceId: string, targetId: string) => void;

  // ---- anthology (lib/anthology.ts, docs/PLAN-anthology.md) ----
  /** Standalone book → anthology. Saves a copy first. */
  makeAnthology: () => void;
  /** Anthology → ordinary book. Saves a copy first. */
  makeBook: () => void;
  /** A blank piece of this kind at the end of `section`, then open it. */
  addPiece: (kind: PieceKind, section: string) => void;
  /** Move a single-piece project in as a piece. Saves a copy of it first. */
  bringInPiece: (projectId: string, section: string) => void;
  /** A piece as its own single-piece project; "move" saves a copy of the anthology first. */
  takeOutPiece: (chId: string, how: "move" | "copy") => void;
  movePiece: (id: string, targetId: string | null, after: boolean, section: string) => void;
  /** Several pieces as one block, in their current order. */
  movePieces: (ids: string[], targetId: string | null, after: boolean, section: string) => void;
  renameSection: (from: string, to: string) => void;
  moveSection: (name: string, dir: -1 | 1) => void;
  removeSection: (name: string) => void;
  addPendingSection: () => void;
  setChapterKind: (chId: string, kind: PieceKind) => void;
  setChapterLineBreaks: (chId: string, keep: boolean) => void;
  setAddPieceDialog: (d: { section: string } | null) => void;
  setTakeOutDialog: (chId: string | null) => void;

  // ---- confirmation ----
  confirm: ConfirmRequest | null;
  askConfirm: (req: ConfirmRequest) => void;
  closeConfirm: () => void;

  // ---- chapters ----
  moveChapter: (id: string, x: number, y: number) => void;
  reorderChapter: (id: string, targetId: string, after: boolean) => void;
  /** Reorder several chapters as one block, before or after `targetId`. */
  reorderChapters: (ids: string[], targetId: string, after: boolean) => void;
  /** Delete several chapters at once. Refused if it would empty the book. */
  deleteChapters: (ids: string[]) => void;
  /** Copy chapters and put the copies, as one block, after the last one picked. */
  duplicateChapters: (ids: string[]) => void;
  /** Add a chapter, or a Prologue / Interlude / Coda / Epilogue, in its place. */
  addChapter: (role?: ChapterRole) => void;
  /** Mark a chapter with a role, or back to an ordinary chapter (null), and move it where that label belongs. */
  setChapterRole: (id: string, role: ChapterRole | null) => void;
  deleteChapter: (id: string) => void;
  autoArrangeBoard: () => void;
  setBoardSize: (w: number, h: number) => void;
  setChapterAct: (id: string, act: number) => void;
  bumpChapterAct: (id: string, delta: number) => void;
  patchChapter: (id: string, patch: Partial<Chapter>) => void;
  editChapterText: (id: string, patch: { title?: string; summary?: string }) => void;
  toggleChapterChar: (id: string, charId: string) => void;
  toggleChapterWorld: (id: string, worldId: string) => void;

  // ---- scenes ----
  addScene: (chId: string, cols?: number) => void;
  insertScene: (chId: string, atIdx: number, cols?: number) => void;
  updateScene: (chId: string, idx: number, text: string) => void;
  deleteScene: (chId: string, idx: number) => void;
  /** Delete the given scene indices as one block. Emptying a chapter leaves it
   *  the single blank scene a fresh chapter starts with, never zero. */
  deleteScenes: (chId: string, indices: number[], cols?: number) => void;
  reorderScene: (chId: string, fromIdx: number, toIdx: number, cols?: number) => void;
  /** Move the given scene indices out of one chapter into another, inserted (in
   *  order) at `atIdx` in the destination's scene list (defaults to the end). */
  moveScenesToChapter: (
    fromChId: string,
    toChId: string,
    indices: number[],
    atIdx?: number,
    cols?: number
  ) => void;
  /** Reorder the given scene indices as a block within one chapter. `atIdx`
   *  counts against the scenes *remaining* once the selection is lifted out. */
  moveScenesWithin: (chId: string, indices: number[], atIdx?: number, cols?: number) => void;

  // ---- manuscript (chapter prose) ----
  /** Write a chapter's prose. The writer's own keystrokes go through here. */
  setManuscript: (chId: string, text: string) => void;
  /** Refresh `words` from the prose. Debounced by its caller, not by itself. */
  recomputeWords: (chId: string) => void;
  undoManuscript: () => void;

  // ---- chapter refs (pure links into the shared asset pool) ----
  addChapterRef: (chId: string, kind: RefKind, refId?: string) => void;
  deleteChapterRef: (chId: string, refId: string) => void;
  /** Content edit on a pin, written through to the asset it links (see impl). */
  updateChapterRefAsset: (chId: string, refId: string, patch: Partial<Asset>) => void;
  /** Move a pin within this chapter's order — independent of library order. */
  reorderChapterRef: (chId: string, refId: string, toIdx: number) => void;
  linkAssetToChapter: (chId: string, assetId: string) => void;

  // ---- notes ----
  setStoryNotes: (notes: string) => void;

  // ---- templates / import ----
  applyTemplate: (tplId: string, mode: "insert" | "replace") => void;
  /** A book template's Insert / Replace button: Replace asks first. */
  chooseTemplate: (tplId: string, mode: "insert" | "replace") => void;
  /** A short story's template: beats become scenes (`lib/shortStoryTemplates.ts`). */
  applyStoryTemplate: (tplId: string, mode: "insert" | "replace") => void;
  /** The window's Use button: applies at once, or asks first when there are written scenes. */
  chooseStoryTemplate: (tplId: string) => void;
  /** Counts story templates applied, so the scene canvas can drop its selection. Not saved. */
  storyTemplateSeq: number;
  replaceDoc: (doc: StoryDoc) => void;
  applyRemoteDoc: (doc: StoryDoc) => void;
  adoptLibrary: (next: Library) => void;
  /** Read only: Auto-arrange this window only; `doc` is never touched (lib/tempArrange.ts). */
  tempArrangeBoard: () => void;
  tempArrangeSeries: () => void;
  /** "Show saved layout". */
  clearTempLayout: () => void;
  /** Hide the note only; the window-only layout stays. */
  dismissTempNote: () => void;

  // ---- Pace (lib/paceLog.ts) ----
  /** Fold another copy's Pace log into this project's, cell by cell, without reloading anything. */
  mergePace: (pace: PaceLog | undefined) => void;
  /** Fold another copy's proofread marks in (`mergePace`'s twin). */
  mergeProofread: (log: ProofLog | undefined) => void;
  openProofMark: (anchor: ProofAnchor) => void;
  /** The File switch. Off hides marks and keeps them. */
  setProofreadOn: (on: boolean) => void;
  /** "My place": block `pos` of a chapter, one per book and version. */
  setProofPlace: (chId: string, pos: number) => void;
  removeProofPlace: () => void;
  /** "Come back to this". */
  addProofFlag: (chId: string, pos: number) => void;
  removeProofFlag: (id: string) => void;
  /** Typing has settled in `chId`: move its marks' anchors to the prose as it reads now. */
  refreshProofAnchors: (chId: string) => void;
  setPaceSettings: (settings: Omit<PaceSettings, "at">) => void;
  /** Declare the draft finished today: typing stops booking and Pace shows the run. */
  markDraftDone: () => void;
  /** Undo "draft done": a newer "open" block, so tracking and the outlook carry on. */
  reopenDraft: () => void;

  // ---- books / series ----
  toggleSeriesMode: () => void;
  makeSeries: () => void;
  switchBook: (id: string) => void;
  enterBook: (id: string) => void;
  goToSeries: () => void;
  setLevel: (level: Level) => void;
  addBook: () => void;
  updateBook: (id: string, patch: Partial<StoryDoc["books"][number]>) => void;
  deleteBook: (id: string) => void;
  moveBook: (id: string, x: number, y: number) => void;
  reorderBook: (id: string, targetId: string, after: boolean) => void;
  autoArrangeSeries: () => void;
  addBookLink: (fromId: string, toId: string) => void;
  updateBookLink: (id: string, label: string) => void;
  deleteBookLink: (id: string) => void;

  // ---- characters ----
  // "+ Add character" starts a DRAFT — a blank card that isn't in the document.
  // The record is created by the first keystroke (`updateCharDraft`), so nothing
  // is ever saved, listed or castable until it has content.
  startCharDraft: () => void;
  updateCharDraft: (patch: Partial<Character>) => void;
  discardCharDraft: () => void;
  updateCharacter: (id: string, patch: Partial<Character>) => void;
  deleteCharacter: (id: string) => void;

  // ---- relationships (`lib/relationships.ts`) ----
  /** Add a tie between two characters; returns its id. A pair that already has one is left alone. */
  addRelationship: (r: Omit<Relationship, "id">) => string | null;
  updateRelationship: (id: string, patch: Partial<Omit<Relationship, "id" | "a" | "b">>) => void;
  removeRelationship: (id: string) => void;
  /** Replace the project's kinds. Ties whose kind is gone become "No kind". */
  setRelationshipKinds: (kinds: RelationshipKind[]) => void;
  setRelationshipKindsDefault: (kinds: RelationshipKind[] | null) => void;
  /** Copy the saved default into a project with no kinds and no relationships yet. */
  fillKindsFromDefault: () => void;
  /** Where a character was dragged on the chart, as fractions of its size. */
  moveOnChart: (id: string, pos: ChartPos) => void;
  /** Forget every chart position: everyone goes back on the ring. */
  arrangeChart: () => void;
  setCharsView: (v: "roster" | "chart") => void;
  setChartFocus: (id: string | null) => void;
  /** Retire from the roster, keeping every casting. See the archive rule in `types.ts`. */
  /** Move a character among the roster. `toIdx` counts non-archived characters. */
  reorderCharacter: (id: string, toIdx: number) => void;
  archiveCharacter: (id: string) => void;
  unarchiveCharacter: (id: string) => void;

  // ---- world ----
  startWorldDraft: () => void;
  updateWorldDraft: (patch: Partial<WorldEntry>) => void;
  discardWorldDraft: () => void;
  updateWorldEntry: (id: string, patch: Partial<WorldEntry>) => void;
  deleteWorldEntry: (id: string) => void;
  /** Retire from the world list, keeping every chapter reference. */
  /** Move a world entry among the live entries. `toIdx` counts non-archived ones. */
  reorderWorldEntry: (id: string, toIdx: number) => void;
  archiveWorldEntry: (id: string) => void;
  unarchiveWorldEntry: (id: string) => void;
  /** `refId` lets the caller pre-assign the link id it already rendered a draft under. */
  addWorldRef: (wId: string, kind: RefKind, refId?: string) => void;
  deleteWorldRef: (wId: string, refId: string) => void;
  updateWorldRefAsset: (wId: string, refId: string, patch: Partial<Asset>) => void;
  reorderWorldRef: (wId: string, refId: string, toIdx: number) => void;
  linkAssetToWorld: (wId: string, assetId: string) => void;

  // ---- shared assets ----
  addAsset: (kind: RefKind, id?: string) => string;
  updateAsset: (id: string, patch: Partial<Asset>) => void;
  deleteAsset: (id: string) => void;
  /** Move an asset within the library order; `toIdx` counts non-archived assets. */
  reorderAsset: (id: string, toIdx: number) => void;
  /** Retire from the library, keeping every pin. Reversible via `unarchiveAsset`. */
  archiveAsset: (id: string) => void;
  unarchiveAsset: (id: string) => void;

  // ---- drafts / versions ----
  addDraft: (name?: string, opts?: { copyProse?: boolean }) => void;
  /**
   * Copy one chapter's prose in from another version — the way back out of a
   * fork you are abandoning. Not a merge: it replaces, behind a confirm, with
   * one undo.
   */
  pullManuscriptFrom: (chId: string, fromDraftId: string) => void;
  setActiveDraft: (id: string) => void;
  renameDraft: (id: string, name: string) => void;
  deleteDraft: (id: string) => void;
  /** Move the "main"/canonical marker to another version of the active book. */
  setMainDraft: (id: string) => void;

  // ---- ui ----
  /** Light, Dark or Auto. Auto applies the clock's theme at once. */
  setThemeMode: (mode: ThemeMode) => void;
  /** Auto: re-check the clock. App calls this about once a minute and when the tab comes back. */
  tickAutoTheme: () => void;
  /** The Background dropdown in Settings, for the theme on screen. Pairs and shuffles as `lib/look.ts` says. */
  chooseScene: (choice: SceneChoice) => void;
  setView: (v: View) => void;
  setOrient: (o: TimelineOrient) => void;
  setTimelinePane: (p: TimelinePane) => void;
  setDragId: (id: string | null) => void;
  openChapter: (id: string) => void;
  openChapterAtScene: (id: string, index: number) => void;
  clearFocusScene: () => void;
  /**
   * Open a chapter that may live in another book or version — the "jump to where
   * this note is pinned" path. Switches book/version through the normal stashing
   * actions first, closing any open panel on the way.
   */
  jumpToChapter: (bookId: string, draftId: string, chapterId: string) => void;
  /** Open the World panel with one entry expanded (the world-pin equivalent). */
  jumpToWorldEntry: (worldId: string) => void;
  closeChapter: () => void;
  toggleNewMenu: () => void;
  closeNewMenu: () => void;
  setPanel: (panel: PanelKey, open: boolean) => void;
  toggleScenesCollapsed: () => void;
  /** Open a reference tab, or pass the open one to close it. */
  setChapterTab: (tab: ChapterTab | null) => void;
  /** Swap the open chapter between its story map and its manuscript. */
  setChapterMode: (mode: ChapterMode) => void;
  toggleTextarea: (key: TextareaKey) => void;
  setBeatRailHidden: (hidden: boolean) => void;
  selectChar: (id: string | null) => void;
  selectWorld: (id: string | null) => void;
  selectBook: (id: string | null) => void;
  openLightbox: (src: string) => void;
  closeLightbox: () => void;

  // ---- onboarding ----
  /** Dismiss the chooser and keep the document that's already loaded. */
  keepCurrent: () => void;
  useSample: () => void;
  startFresh: () => void;
}

export type PanelKey =
  | "showChars"
  | "showWorld"
  | "showNotes"
  | "showExport"
  | "showTemplates"
  | "showImport"
  | "showSeries"
  | "showNewBook"
  | "showProjects"
  | "showBackups"
  | "showAbout"
  | "showInstall"
  | "showAuthor"
  | "showPace"
  | "showPageSetup";

const ZOOM_MIN = 0.34;
const ZOOM_MAX = 1.8;
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/** A copy of the saved default kinds put into a new project, or the project as it was. */
function withKindsDefault(doc: StoryDoc, def: RelationshipKind[] | null): StoryDoc {
  return def ? { ...doc, relationshipKinds: def.map((k) => ({ ...k })) } : doc;
}

/** Drop blank optional fields from a tie, so the file only carries what was written. */
function cleanTie(r: Relationship): Relationship {
  const out: Relationship = { id: r.id, a: r.a, b: r.b };
  if (r.kind) out.kind = r.kind;
  for (const k of ["label", "aView", "bView", "notes"] as const) {
    if (r[k] && r[k]!.trim()) out[k] = r[k];
  }
  return out;
}

const CHAR_PALETTE = [
  "oklch(0.60 0.12 145)",
  "oklch(0.58 0.13 255)",
  "oklch(0.62 0.13 20)",
  "oklch(0.60 0.12 325)",
  "oklch(0.60 0.11 100)",
];

/** A fresh, contentless asset of the given kind (a to-do starts with no lines). */
const blankAsset = (id: string, kind: RefKind): Asset => ({
  id,
  kind,
  label: "",
  ...(kind === "NOTE" ? { body: "" } : {}),
  ...(kind === "TODO" ? { items: [] } : {}),
});

/** Move the item with `id` to `toIdx`, clamped. Returns the same array if it can't. */
const moveById = <T extends { id: string }>(arr: T[], id: string, toIdx: number): T[] => {
  const from = arr.findIndex((x) => x.id === id);
  if (from === -1) return arr;
  const to = Math.max(0, Math.min(Math.floor(toIdx), arr.length - 1));
  if (to === from) return arr;
  const next = arr.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

/**
 * Reorder a list the user sees with its archived items hidden. `toIdx` counts
 * the visible items only (that is the list being dragged in), and archived
 * items keep their exact slots in the array, so archiving never reshuffles the
 * order around them and restoring puts an item back near where it was.
 * Returns the same array when nothing moves.
 */
const moveAmongVisible = <T extends { id: string; archived?: boolean }>(
  list: T[],
  id: string,
  toIdx: number
): T[] => {
  const slots = list.reduce<number[]>((acc, x, i) => (x.archived ? acc : acc.concat(i)), []);
  const visible = slots.map((i) => list[i]);
  const moved = moveById(visible, id, toIdx);
  if (moved === visible) return list;
  const next = list.slice();
  slots.forEach((slot, k) => (next[slot] = moved[k]));
  return next;
};

const dedupeById = <T extends { id: string }>(arr: T[]): T[] => {
  const seen = new Set<string>();
  return arr.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
};

/**
 * Flip the archive flag on one record of a roster (characters, world, assets).
 * Restoring *removes* the key rather than writing `archived: false`, so a
 * restored record is byte-identical to one that was never archived — otherwise
 * archive-then-restore would leave a diff behind and dirty the sync fingerprint
 * for a round trip that changed nothing.
 */
const setArchived = <T extends { id: string; archived?: boolean }>(
  arr: T[],
  id: string,
  archived: boolean
): T[] =>
  arr.map((x) => {
    if (x.id !== id) return x;
    if (archived) return { ...x, archived: true };
    const { archived: _drop, ...rest } = x;
    return rest as T;
  });

/**
 * The three right-hand panels: they hold the "+ Add …" buttons that open a blank
 * card the user may never fill in, and only one of them is ever open at a time.
 */
const EDITING_PANEL_LIST = ["showChars", "showWorld", "showNotes"] as const satisfies readonly PanelKey[];
const EDITING_PANELS = new Set<PanelKey>(EDITING_PANEL_LIST);

/**
 * State patch that sweeps records with no content left in them (see
 * `lib/prune.ts`). Returns `null` when there's nothing to prune, so a close that
 * changes nothing leaves the doc reference — and with it the autosave and the
 * sync fingerprint — untouched.
 */
const prunedState = (s: StoreState): Partial<StoreState> | null => {
  const doc = pruneEmptyEntries(s.doc);
  if (doc === s.doc) return null;
  return {
    doc,
    // A pruned record must not stay selected — the panel would reopen on nothing.
    selChar: doc.characters.some((c) => c.id === s.selChar) ? s.selChar : null,
    selWorld: doc.world.some((w) => w.id === s.selWorld) ? s.selWorld : null,
  };
};

/** The proofread spot at block `pos` of a chapter in the working set, or null. */
function spotIn(doc: StoryDoc, chId: string, pos: number): ProofSpot | null {
  const text = doc.chapters.find((c) => c.id === chId)?.manuscript;
  return text === undefined ? null : spotAt(chId, text, pos);
}

/** The record with `chId`'s anchors moved to its prose as it reads now; ends that chapter's burst. */
function settledProof(doc: StoryDoc, chId: string): ProofLog | undefined {
  const text = doc.chapters.find((c) => c.id === chId)?.manuscript;
  if (text === undefined) return doc.proofread;
  const before = proofBurst(doc, chId);
  if (!isReadOnly()) endProofBurst(doc, chId);
  return refreshAnchors(doc.proofread, doc.activeBookId, doc.activeDraftId, chId, text, Date.now(), before);
}

/** The state patch for a changed proofread record; nothing when it did not change. */
const withProof = (doc: StoryDoc, proofread: ProofLog | undefined) =>
  proofread === doc.proofread ? {} : { doc: { ...doc, proofread } };

/** Snapshot the active book's full board (all versions) for stashing in `bookData`. */
const stashActiveBook = (doc: StoryDoc): BookData => ({
  chapters: doc.chapters,
  links: doc.links,
  storyNotes: doc.storyNotes,
  drafts: doc.drafts,
  activeDraftId: doc.activeDraftId,
  mainDraftId: doc.mainDraftId,
  draftData: doc.draftData,
});

const emptyBookData = (): BookData => ({
  chapters: [],
  links: [],
  storyNotes: "",
  drafts: [{ id: MAIN_DRAFT_ID, name: "Main draft" }],
  activeDraftId: MAIN_DRAFT_ID,
  mainDraftId: MAIN_DRAFT_ID,
  draftData: {},
});

/**
 * Prefs this app no longer has, stripped from a stored shell on hydrate.
 *
 * All three were size toggles, retired on 2026-11-26 when Characters / World /
 * Notes and both faces of the chapter modal became expand-only:
 * `panelExpanded` (the 460px side panel when `false`), `sceneFlowExpanded` (the
 * 980px story map) and `manuscriptExpanded` (the 980px manuscript). A shell
 * written before then may still hold a `false`. Nothing reads
 * them any more and `partialize` no longer writes them, so they would drop out
 * on the next save anyway; stripping them here keeps them out of state in the
 * meantime. UI prefs only: no document field is involved, so no schema bump.
 */
export const RETIRED_PREFS = [
  "panelExpanded",
  "sceneFlowExpanded",
  "manuscriptExpanded",
  // The see-through cards experiment's slider (2026-11-27); cards settled at a fixed 40%.
  "sceneSolidA",
] as const;

/** Renumber chapters sequentially (1..n) after add/delete. */
/** Estimated visible scene-canvas width for the chapter modal — used to lay
 *  out chapters whose modal isn't (or isn't yet) open, e.g. on open and for a
 *  scene-move destination. `expanded: false` is the retired 980px modal, still
 *  estimated so `scenePosCompact` keeps being written (see `scenePosBoth`). */
const sceneBoxWidthEstimate = (expanded: boolean) => {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1500;
  // The modal fills the window less the scrim's 16px margin each side (`Scrim`'s
  // `fill`).
  const modalW = expanded ? vw - 32 : Math.min(980, vw);
  return modalW - 44;
};

/**
 * Scene positions for BOTH layouts the file carries.
 *
 * The scene flow used to have an expanded and a collapsed size, each with its
 * own layout (`scenePos` / `scenePosCompact`, schema v6). Since 2026-11-26 the
 * story map modal is always expanded, so `scenePos` is the one on screen (laid
 * out with the column count the caller measured). `scenePosCompact` is still
 * written, from an estimate of the old 980px canvas, because it is document
 * data: the phone carries it (and its round-trip test checks it), and an older
 * web build that still has the collapsed view reads it. Files written now look
 * exactly like files written before with the modal expanded.
 */
const scenePosBoth = (
  scenes: string[],
  cols?: number
): Pick<Chapter, "scenePos" | "scenePosCompact"> => ({
  scenePos: sceneAutoArrange(scenes, 0, cols),
  scenePosCompact: sceneAutoArrange(
    scenes,
    0,
    sceneColumnsForWidth(scenes.length, sceneBoxWidthEstimate(false))
  ),
});

/**
 * Take an ordered subset of a chapter's scenes, keeping each link that joined
 * two scenes still adjacent after the subset.
 *
 * Links are **positional** — a link is the gap between two scenes, not a
 * property of either — so pulling scene 3 out of 1·2·3·4 leaves 1·2·4 and the
 * gap that used to sit between 2 and 3 is gone. A gap that closes over removed
 * scenes cannot inherit a meaning from either side, so it opens as `"none"`.
 *
 * Before v9 that seam got a "therefore" instead, for want of anything better —
 * which quietly asserted a causal link between two scenes that had never been
 * adjacent. `"none"` says what is actually true: they are in this order, and
 * nobody has yet said why. Links the subset *keeps* are untouched; only the
 * seams this function opens are unlabeled.
 *
 * Shared by both scene moves, within a chapter and across two, so the two
 * cannot disagree about what happens to the links.
 */
const sceneSubset = (scenes: string[], links: ConnType[], keep: number[]) => {
  const sorted = [...keep].sort((a, b) => a - b);
  const outLinks: ConnType[] = [];
  for (let j = 0; j < sorted.length - 1; j++) {
    const a = sorted[j];
    outLinks.push(sorted[j + 1] === a + 1 ? links[a] ?? "none" : "none");
  }
  return { scenes: sorted.map((i) => scenes[i]), sceneLinks: outLinks };
};

/**
 * Splice a block of scenes into a list at `p`, re-joining whatever the
 * insertion splits apart with an unlabeled `"none"` on each new seam — the app
 * opened those two seams, not the writer, so it has nothing to say about them
 * (see `sceneSubset`). The block's own internal links ride along intact.
 */
const spliceSceneBlock = (
  scenes: string[],
  links: ConnType[],
  block: { scenes: string[]; sceneLinks: ConnType[] },
  p: number
) => {
  const at = Math.max(0, Math.min(p, scenes.length));
  const left = scenes.slice(0, at);
  const right = scenes.slice(at);
  const outScenes = left.concat(block.scenes, right);
  const leftLinks = links.slice(0, Math.max(0, at - 1));
  const rightLinks = links.slice(at);
  const outLinks = ([] as ConnType[]).concat(
    leftLinks,
    left.length > 0 && block.scenes.length > 0 ? (["none"] as ConnType[]) : [],
    block.sceneLinks,
    right.length > 0 && block.scenes.length > 0 ? (["none"] as ConnType[]) : [],
    rightLinks
  );
  return { scenes: outScenes, sceneLinks: outLinks };
};

const renumber = (chapters: Chapter[]): Chapter[] =>
  chapters.map((c, i) => ({ ...c, num: i + 1 }));

/** The chapter chain in board order, keeping the type of any adjacency that already existed. */
const rechain = (chapters: Chapter[], old: ChapterLink[]): ChapterLink[] => {
  const prevType = new Map(old.map((l) => [`${l.fromId}>${l.toId}`, l.type]));
  return chapters.slice(0, -1).map((c, i) => ({
    fromId: c.id,
    toId: chapters[i + 1].id,
    type: prevType.get(`${c.id}>${chapters[i + 1].id}`) ?? ("therefore" as const),
  }));
};

/** Every `id` anywhere in a project: all versions and books, and what is nested in them. */
const idsIn = (value: unknown, out = new Set<string>()): Set<string> => {
  if (value && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if (key === "id" && typeof v === "string") out.add(v);
      else idsIn(v, out);
    }
  }
  return out;
};

/** A spot for a card inserted mid-book that covers no other: beside its neighbor, else below it. */
const freeSpot = (chapters: Chapter[], x: number, belowX: number, belowY: number): Vec2 => {
  const taken = (p: Vec2) => chapters.some((c) => Math.abs(c.x - p.x) < CARD_W && Math.abs(c.y - p.y) < CARD_H);
  if (!taken({ x, y: belowY })) return { x, y: belowY };
  let spot = { x: belowX, y: belowY + CARD_H + GRID_GAP_Y };
  while (taken(spot)) spot = { x: spot.x, y: spot.y + CARD_H + GRID_GAP_Y };
  return spot;
};

const initialUi: UiState = {
  theme: "light",
  themeMode: "light",
  sceneLight: "plain",
  sceneDark: "plain",
  shufflePicks: freshShufflePicks(),
  view: "board",
  level: "book",
  timelineOrient: "vertical",
  timelinePane: "scenes",
  zoom: 0.66,
  panX: 34,
  panY: 28,
  arrangeN: 0,
  seriesArrangeN: 0,
  tempLayout: null,
  tempNoteDismissed: false,
  boardW: 0,
  boardH: 0,
  dragId: null,
  openCh: null,
  focusScene: null,
  sceneArrangeN: 0,
  newMenu: false,
  showChars: false,
  showWorld: false,
  showNotes: false,
  showExport: false,
  showTemplates: false,
  showImport: false,
  showSeries: false,
  showNewBook: false,
  showProjects: false,
  showBackups: false,
  showAbout: false,
  showInstall: false,
  showAuthor: false,
  showPace: false,
  authorDefault: {},
  relationshipKindsDefault: null,
  charsView: "roster",
  chartFocus: null,
  selChar: null,
  selWorld: null,
  selBook: null,
  charDraft: null,
  worldDraft: null,
  lightbox: null,
  onboarded: false,
  scenesCollapsed: false,
  chapterTab: null,
  chapterMode: "map",
  textareaExpanded: { storyNotes: false, chapterNotes: false, worldDesc: false, worldNotes: false },
  beatRailHidden: false,
  countUnit: "words",
  showPageSetup: false,
  manuscriptUndo: null,
  savedNotice: null,
  pendingSections: [],
  addPieceDialog: null,
  proofJump: null,
  takeOutDialog: null,
  formDialog: null,
};

/**
 * Is there anything in this document worth a confirmation prompt?
 *
 * The reference check comes first and does most of the work: on a real first
 * launch the store still holds the very `sampleStory` object it was created
 * with, so "has content" is true but "has anything of yours" is not.
 *
 * Exported because the welcome screen asks the same question for the opposite
 * reason: to offer a way *not* to destroy what it found.
 */
export function docHasContent(doc: StoryDoc): boolean {
  if (doc === sampleStory) return false;
  return (
    doc.chapters.length > 0 ||
    doc.characters.length > 0 ||
    doc.world.length > 0 ||
    doc.assets.length > 0 ||
    doc.storyNotes.trim().length > 0 ||
    doc.books.length > 1 ||
    Object.keys(doc.bookData).length > 0
  );
}

/** Run `apply`, behind a confirm when it would discard real work. */
function guardReplace(get: () => StoreState, message: string, apply: () => void): void {
  const doc = get().doc;
  if (!docHasContent(doc)) return apply();
  get().askConfirm({
    message,
    detail: `"${doc.projectTitle}" is open and has work in it. This replaces it. Download a copy first if you want to keep it.`,
    confirmLabel: "Replace",
    danger: true,
    onConfirm: apply,
    // The prompt carries the escape rather than pointing at one. Raised from
    // the welcome screen, the File menu it would otherwise be telling you to
    // use is underneath a full-screen overlay.
    extraAction: { label: "Download a copy", onClick: () => downloadProjectFile(doc) },
  });
}

export const useStore = create<StoreState>()(
  persist(
    (rawSet, get) => {
      // Read only (lib/readOnly.ts): while it is on, an update that would change
      // the project (or the saved copies kept beside it) is dropped whole.
      // Dropping the whole update, not just `doc`, keeps selections and the
      // project from disagreeing. The one way through is `applyRemoteDoc`.
      // Hydration and view-only state (`doc` untouched) are not affected.
      const set: typeof rawSet = ((partial: unknown, replace?: unknown) => {
        if (isReadOnly() && !isApplyingRemote()) {
          const cur = get();
          const next = typeof partial === "function" ? (partial as (s: StoreState) => unknown)(cur) : partial;
          if (next && typeof next === "object") {
            const n = next as Partial<StoreState>;
            if (("doc" in n && n.doc !== cur.doc) || ("projectStash" in n && n.projectStash !== cur.projectStash)) return;
          }
          return (rawSet as (p: unknown, r?: unknown) => void)(next, replace);
        }
        return (rawSet as (p: unknown, r?: unknown) => void)(partial, replace);
      }) as typeof rawSet;
      return {
      ...initialUi,
      doc: sampleStory,
      projectStash: {},

      // ---- camera ----
      setCamera: (cam) => set((s) => ({ ...s, ...cam })),
      zoomIn: () => set((s) => ({ zoom: clampZoom(s.zoom * 1.15) })),
      zoomOut: () => set((s) => ({ zoom: clampZoom(s.zoom / 1.15) })),

      // ---- project ----
      // A piece's title lives on the project; its one chapter carries the same
      // title so the phone, which shows a piece as a one-chapter book, reads it.
      // Outside a series the project is the one book, so its book record follows
      // the rename too (in a series the project title is the series' own).
      setProjectTitle: (title) =>
        set((s) => {
          if (!isPiece(s.doc)) {
            const books = s.doc.seriesMode
              ? s.doc.books
              : s.doc.books.map((b) => (b.id === s.doc.activeBookId ? { ...b, title } : b));
            return { doc: { ...s.doc, projectTitle: title, books } };
          }
          const retitle = (chs: Chapter[]) => chs.map((c, i) => (i === 0 ? { ...c, title } : c));
          return {
            doc: {
              ...s.doc,
              projectTitle: title,
              books: s.doc.books.map((b) => (b.id === s.doc.activeBookId ? { ...b, title } : b)),
              chapters: retitle(s.doc.chapters),
              draftData: Object.fromEntries(
                Object.entries(s.doc.draftData).map(([id, v]) => [id, { ...v, chapters: retitle(v.chapters) }])
              ),
            },
          };
        }),

      setAuthorDetails: (details) => set((s) => ({ doc: withAuthor(s.doc, details) })),

      setAuthorDefault: (details) => set({ authorDefault: cleanAuthor(details) }),

      fillAuthorFromDefault: () =>
        set((s) =>
          hasAuthor(authorOf(s.doc)) || !hasAuthor(s.authorDefault)
            ? s
            : { doc: withAuthor(s.doc, s.authorDefault) }
        ),

      listProjects: () => {
        const s = get();
        const metaOf = (d: StoryDoc): ProjectMeta => ({
          id: d.id,
          title: d.projectTitle || "Untitled",
          isSeries: d.seriesMode,
          isPiece: isPiece(d),
          isAnthology: isAnthology(d),
          label: formLabel(d),
          books: d.books.length,
          chapters:
            numberedCount(d, d.chapters) +
            Object.values(d.bookData || {}).reduce((a, b) => a + numberedCount(d, b.chapters ?? []), 0),
          parts: d.chapters[0]?.scenes.length ?? 0,
          kind: d.kind,
          words: d.chapters.reduce((a, c) => a + c.words, 0),
          savedCopy: d.savedCopy,
        });
        return [metaOf(s.doc), ...Object.values(s.projectStash).map(metaOf)];
      },

      switchProject: (id) =>
        set((s) => {
          if (id === s.doc.id) return { showProjects: false } as Partial<StoreState>;
          const target = s.projectStash[id];
          if (!target) return s;
          const stash = { ...s.projectStash, [s.doc.id]: s.doc };
          delete stash[id];
          return {
            doc: target,
            projectStash: stash,
            level: target.seriesMode ? "series" : "book",
            view: "board",
            openCh: null,
            arrangeN: 0,
            showProjects: false,
          };
        }),

      newProject: ({ series, keepCurrent, piece }) =>
        set((s) => {
          const fresh = withKindsDefault(
            withAuthor(piece ? newPiece(piece) : emptyStory(), s.authorDefault),
            s.relationshipKindsDefault
          );
          if (series && !piece) {
            fresh.seriesMode = true;
          }
          const stash = { ...s.projectStash };
          if (keepCurrent) stash[s.doc.id] = s.doc;
          return {
            doc: fresh,
            projectStash: stash,
            onboarded: true,
            level: series ? "series" : "book",
            view: "board",
            openCh: null,
            showNewBook: false,
            showProjects: false,
            // Offer a way to begin a book or a short story. Other pieces start
            // on their map with one blank part: the templates are narrative.
            showTemplates: opensTemplatesOnNew(series, piece),
            chapterMode: piece ? "map" : s.chapterMode,
          };
        }),

      setPieceKind: (kind) =>
        set((s) => {
          if (!isPiece(s.doc)) return s;
          // Poems keep their line breaks by default; moving to a poem turns that
          // on, and moving away leaves whatever the writer had.
          const keepLineBreaks = kind === "poem" ? true : s.doc.keepLineBreaks;
          return { doc: { ...s.doc, kind, keepLineBreaks } };
        }),

      setKeepLineBreaks: (keep) =>
        set((s) => ({ doc: { ...s.doc, keepLineBreaks: keep ? true : undefined } })),
      setPageSetup: (patch) =>
        set((s) => {
          const cur = pageSetupOf(s.doc);
          const next: PageSetup = {
            // A newer app's fields ride along untouched.
            ...s.doc.pageSetup,
            show: patch.show ?? cur.show,
            // As written, so a format only a newer app knows is not overwritten by a show toggle.
            preset: patch.preset ?? s.doc.pageSetup?.preset ?? cur.preset.id,
            numbering: patch.numbering ?? cur.numbering,
          };
          // Compared with what is in effect, so re-picking the current choice leaves an old file untouched.
          const was = s.doc.pageSetup;
          const curPreset = was?.preset ?? cur.preset.id;
          if (next.show === cur.show && next.preset === curPreset && next.numbering === cur.numbering) return s;
          return { doc: { ...s.doc, pageSetup: next } };
        }),
      toggleCountUnit: () => set((s) => ({ countUnit: s.countUnit === "pages" ? "words" : "pages" })),

      expandIntoBook: (grownInto) => {
        const before = get().doc;
        if (!isPiece(before)) return;
        const copy = makeSavedCopy(before, "expand");
        set((s) => ({
          doc: reconcileWords(expandToBook(s.doc, grownInto)),
          projectStash: { ...s.projectStash, [copy.id]: copy },
          savedNotice: { title: before.projectTitle, reason: "expand" },
          level: "book",
          view: "board",
          openCh: null,
          arrangeN: 0,
          newMenu: false,
        }));
        void get().fileSavedCopy(copy);
      },

      turnIntoPiece: (kind, join) => {
        const before = get().doc;
        if (isPiece(before) || before.seriesMode) return;
        const copy = makeSavedCopy(before, "collapse");
        set((s) => ({
          doc: reconcileWords(collapseToPiece(s.doc, kind, join)),
          projectStash: { ...s.projectStash, [copy.id]: copy },
          savedNotice: { title: before.projectTitle, reason: "collapse" },
          level: "book",
          view: "board",
          openCh: null,
          chapterMode: "map",
          newMenu: false,
        }));
        void get().fileSavedCopy(copy);
      },

      openSavedCopy: (id) => {
        const s = get();
        const target = s.projectStash[id];
        if (!target?.savedCopy) return;
        // Coming back next to the project it was copied from, it would share a
        // title — and a title is what names the sync file. Say which one it is.
        const taken = new Set(
          [s.doc, ...Object.values(s.projectStash)]
            .filter((d) => d.id !== id && !d.savedCopy)
            .map((d) => d.projectTitle)
        );
        const date = shortDate(target.savedCopy.savedAt);
        const title = taken.has(target.projectTitle)
          ? `${target.projectTitle} (${date || "saved copy"})`
          : target.projectTitle;
        const { savedCopy: _copy, ...rest } = target;
        set((st) => ({ projectStash: { ...st.projectStash, [id]: { ...rest, projectTitle: title } } }));
        get().switchProject(id);
      },

      dismissSavedNotice: () => set({ savedNotice: null }),
      dismissTabNotice: () => set({ tabNotice: null }),

      trimNotice: null,
      tabNotice: null,
      dismissTrimNotice: () => set({ trimNotice: null }),
      fileSavedCopy: async (copy) => {
        if (isReadOnly()) return;
        const file = await writeSavedCopyFile(copy);
        if (file) {
          set((s) => {
            const here = s.projectStash[copy.id];
            if (!here?.savedCopy) return s;
            const stash = { ...s.projectStash, [copy.id]: { ...here, savedCopy: { ...here.savedCopy, file } } };
            const trim = savedCopiesToTrim(stash, here.savedCopy.fromId);
            for (const d of trim) delete stash[d.id];
            return {
              projectStash: stash,
              ...(trim.length ? { trimNotice: { title: copy.projectTitle || "Untitled", n: trim.length } } : {}),
            };
          });
        }
        void refreshStorageUse();
      },
      setFormDialog: (d) => set({ formDialog: d, newMenu: false }),

      openDoc: (incoming) =>
        set((s) => {
          dropTyping();
          dropProofBursts();
          // Stash the current project, then make the incoming one active.
          // Give it a fresh id if it would collide with an existing project.
          const stash = { ...s.projectStash, [s.doc.id]: s.doc };
          let id = incoming.id || uid("story");
          if (id === s.doc.id || stash[id]) id = uid("story");
          delete stash[id];
          // Same reason as `replaceDoc`: an opened file's counts are only as
          // good as whatever last wrote them, and the board is about to show them.
          const doc: StoryDoc = reconcileWords(
            withMainDraft({ ...incoming, id, schemaVersion: SCHEMA_VERSION })
          );
          return {
            doc,
            projectStash: stash,
            onboarded: true,
            level: doc.seriesMode ? ("series" as Level) : ("book" as Level),
            view: "board" as View,
            openCh: null,
            arrangeN: 0,
            showImport: false,
            showProjects: false,
            showNewBook: false,
          };
        }),

      deleteProject: (id) =>
        set((s) => {
          // Deleting the active project: fall back to any stashed one.
          if (id === s.doc.id) {
            const others = Object.values(s.projectStash);
            if (others.length === 0) return s; // never leave zero projects
            const [next, ...rest] = others;
            const stash: Record<string, StoryDoc> = {};
            rest.forEach((d) => (stash[d.id] = d));
            return {
              doc: next,
              projectStash: stash,
              level: next.seriesMode ? "series" : "book",
              view: "board",
              openCh: null,
            };
          }
          const stash = { ...s.projectStash };
          delete stash[id];
          return { projectStash: stash };
        }),

      mergeProjectIntoSeries: (sourceId, targetId) =>
        set((s) => {
          if (sourceId === targetId) return s;
          const getDoc = (id: string) => (id === s.doc.id ? s.doc : s.projectStash[id]);
          const original = getDoc(sourceId);
          const target = getDoc(targetId);
          if (!original || !target) return s;
          // Records the two projects both hold by id but that differ come in as
          // second records, so neither version is lost (lib/join.ts).
          const { source } = reconcileIncoming(target, original);

          // Each source book + its board data (active book lives at the top level).
          const sourceBooks = source.books.map((b) => ({
            meta: b,
            data:
              b.id === source.activeBookId
                ? stashActiveBook(source)
                : source.bookData[b.id] ?? emptyBookData(),
          }));

          const newBookData = { ...target.bookData };
          const addedMetas = sourceBooks.map(({ meta, data }, i) => {
            const nid = uid("b");
            newBookData[nid] = {
              chapters: data.chapters,
              links: data.links,
              storyNotes: data.storyNotes,
              drafts: data.drafts ?? [{ id: MAIN_DRAFT_ID, name: "Main draft" }],
              activeDraftId: data.activeDraftId ?? MAIN_DRAFT_ID,
              mainDraftId: resolveMainDraftId(data.drafts, data.mainDraftId),
              draftData: data.draftData ?? {},
            };
            return {
              ...meta,
              id: nid,
              subtitle: meta.subtitle || `Book ${target.books.length + i + 1}`,
            };
          });

          // Proofread marks follow each moved book, version by version.
          let proofread = target.proofread;
          if (!proofread?.view && source.proofread?.view) proofread = { ...proofread, view: source.proofread.view };
          sourceBooks.forEach(({ meta, data }, i) => {
            const drafts = new Set([data.activeDraftId ?? MAIN_DRAFT_ID, ...Object.keys(data.draftData ?? {})]);
            for (const draft of drafts) {
              proofread = copyMarks(
                source.proofread,
                { book: meta.id, draft },
                proofread,
                { book: addedMetas[i].id, draft },
                Date.now()
              );
            }
          });

          const mergedTarget: StoryDoc = {
            ...target,
            ...(proofread ? { proofread } : {}),
            seriesMode: true,
            books: target.books.concat(addedMetas),
            bookData: newBookData,
            characters: dedupeById(target.characters.concat(source.characters)),
            world: dedupeById(target.world.concat(source.world)),
            assets: dedupeById(target.assets.concat(source.assets)),
            // The book that moves in brings its relationships, kinds and chart positions.
            ...unionRelationshipFields(target, source),
          };

          const stash = { ...s.projectStash };
          delete stash[sourceId];
          delete stash[targetId];
          // Keep any other currently-active project in the library.
          if (s.doc.id !== sourceId && s.doc.id !== targetId) stash[s.doc.id] = s.doc;
          // A merge changes two projects — the book that moves in disappears,
          // and the series gains a book — so both are saved as they were.
          for (const d of [original, target]) {
            const copy = makeSavedCopy(d, "merge");
            stash[copy.id] = copy;
            void get().fileSavedCopy(copy);
          }

          return {
            doc: mergedTarget,
            projectStash: stash,
            savedNotice: { title: source.projectTitle, reason: "merge" as SavedCopyReason },
            level: "series" as Level,
            view: "board" as View,
            openCh: null,
            showProjects: false,
          };
        }),

      // ---- anthology ----
      makeAnthology: () => {
        const before = get().doc;
        if (!canMakeAnthology(before)) return;
        const copy = makeSavedCopy(before, "anthology");
        set((s) => ({
          doc: toAnthology(s.doc),
          projectStash: { ...s.projectStash, [copy.id]: copy },
          savedNotice: { title: before.projectTitle, reason: "anthology" as SavedCopyReason },
          level: "book" as Level,
          view: "board" as View,
          openCh: null,
          pendingSections: [],
          newMenu: false,
        }));
        void get().fileSavedCopy(copy);
      },

      makeBook: () => {
        const before = get().doc;
        if (!isAnthology(before)) return;
        const copy = makeSavedCopy(before, "book");
        set((s) => ({
          doc: fromAnthology(s.doc),
          projectStash: { ...s.projectStash, [copy.id]: copy },
          savedNotice: { title: before.projectTitle, reason: "book" as SavedCopyReason },
          view: "board" as View,
          openCh: null,
          pendingSections: [],
          arrangeN: 0,
          newMenu: false,
        }));
        void get().fileSavedCopy(copy);
      },

      addPiece: (kind, section) => {
        if (!isAnthology(get().doc)) return;
        const piece = newPieceChapter(kind, section);
        set((s) => ({
          doc: { ...s.doc, chapters: insertPiece(s.doc.chapters, piece) },
          pendingSections: s.pendingSections.filter((n) => n !== section),
          addPieceDialog: null,
          openCh: piece.id,
          chapterMode: "map" as ChapterMode,
          focusScene: null,
        }));
      },

      bringInPiece: (projectId, section) => {
        const s0 = get();
        const source = s0.projectStash[projectId];
        if (!isAnthology(s0.doc) || !source || !canBringIn(source)) return;
        const copy = makeSavedCopy(source, "bringin");
        set((s) => {
          const stash = { ...s.projectStash, [copy.id]: copy };
          delete stash[projectId];
          return {
            doc: reconcileWords(bringIn(s.doc, source, section)),
            projectStash: stash,
            pendingSections: s.pendingSections.filter((n) => n !== section),
            savedNotice: { title: source.projectTitle, reason: "bringin" as SavedCopyReason },
            addPieceDialog: null,
          };
        });
        void get().fileSavedCopy(copy);
      },

      takeOutPiece: (chId, how) => {
        const before = get().doc;
        if (!isAnthology(before)) return;
        // An anthology keeps at least one piece; the last one can only be copied out.
        if (how === "move" && before.chapters.length <= 1) return;
        const out = takeOut(before, chId);
        if (!out) return;
        const project = reconcileWords(out);
        const copy = how === "move" ? makeSavedCopy(before, "takeout") : null;
        set((s) => {
          const stash = { ...s.projectStash, [project.id]: project, ...(copy ? { [copy.id]: copy } : {}) };
          // A move takes it out of every version, not only the one being viewed.
          return {
            doc: how === "move" ? removePiece(s.doc, chId) : s.doc,
            projectStash: stash,
            takeOutDialog: null,
            openCh: how === "move" && s.openCh === chId ? null : s.openCh,
            ...(copy ? { savedNotice: { title: before.projectTitle, reason: "takeout" as SavedCopyReason } } : {}),
            // The list is where the new project shows up, so show it.
            showProjects: true,
          };
        });
        if (copy) void get().fileSavedCopy(copy);
      },

      movePiece: (id, targetId, after, section) =>
        set((s) => ({
          doc: { ...s.doc, chapters: movePieceIn(s.doc.chapters, id, targetId, after, section) },
          pendingSections: s.pendingSections.filter((n) => n !== section),
        })),

      movePieces: (ids, targetId, after, section) =>
        set((s) => ({
          doc: { ...s.doc, chapters: movePiecesIn(s.doc.chapters, ids, targetId, after, section) },
          pendingSections: s.pendingSections.filter((n) => n !== section),
        })),

      renameSection: (from, to) =>
        set((s) => {
          const name = to.trim();
          if (s.pendingSections.includes(from)) {
            if (!name || sectionNames(s.doc.chapters).includes(name) || s.pendingSections.includes(name)) return s;
            return { pendingSections: s.pendingSections.map((n) => (n === from ? name : n)) };
          }
          if (s.pendingSections.includes(name)) return s;
          return { doc: { ...s.doc, chapters: renameSectionIn(s.doc.chapters, from, to) } };
        }),

      moveSection: (name, dir) =>
        set((s) => ({ doc: { ...s.doc, chapters: moveSectionIn(s.doc.chapters, name, dir) } })),

      removeSection: (name) =>
        set((s) =>
          s.pendingSections.includes(name)
            ? { pendingSections: s.pendingSections.filter((n) => n !== name) }
            : { doc: { ...s.doc, chapters: removeSectionIn(s.doc.chapters, name) } }
        ),

      addPendingSection: () =>
        set((s) => {
          // The first section takes the pieces already there as "Section 1",
          // so they never sit in a band with no heading; the new one follows.
          if (!sectionNames(s.doc.chapters).length && s.doc.chapters.length && !s.pendingSections.length) {
            return {
              doc: { ...s.doc, chapters: startSections(s.doc.chapters, "Section 1") },
              pendingSections: ["Section 2"],
            };
          }
          const taken = new Set([...sectionNames(s.doc.chapters), ...s.pendingSections]);
          let n = taken.size + 1;
          while (taken.has(`Section ${n}`)) n++;
          return { pendingSections: [...s.pendingSections, `Section ${n}`] };
        }),

      setChapterKind: (chId, kind) =>
        set((s) => ({
          doc: {
            ...s.doc,
            // As with a single piece: moving to a poem turns line breaks on;
            // moving away leaves whatever the writer had.
            chapters: s.doc.chapters.map((c) =>
              c.id === chId ? { ...c, kind, ...(kind === "poem" ? { keepLineBreaks: true } : {}) } : c
            ),
          },
        })),

      setChapterLineBreaks: (chId, keep) =>
        set((s) => ({
          doc: { ...s.doc, chapters: s.doc.chapters.map((c) => (c.id === chId ? { ...c, keepLineBreaks: keep } : c)) },
        })),

      setAddPieceDialog: (d) => set({ addPieceDialog: d, newMenu: false }),
      setTakeOutDialog: (chId) => set({ takeOutDialog: chId }),

      // ---- confirmation ----
      confirm: null,
      storyTemplateSeq: 0,
      askConfirm: (req) => set({ confirm: req }),
      closeConfirm: () => set({ confirm: null }),

      // ---- chapters ----
      moveChapter: (id, x, y) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) => (c.id === id ? { ...c, x, y } : c)),
          },
        })),

      // Dropping a chapter card onto another reorders the underlying sequence
      // (num badges, timeline order). The connector chain is rebuilt to follow
      // the new order so the threads track the reorder instead of staying wired
      // to the old sequence and crossing over each other — chapter links are a
      // consecutive therefore-chain with no board UI to retype them, so a fresh
      // chain loses no user intent (any existing type on an unchanged adjacent
      // pair is carried over).
      reorderChapter: (id, targetId, after) =>
        set((s) => {
          const chapters = s.doc.chapters.slice();
          const fromIdx = chapters.findIndex((c) => c.id === id);
          if (fromIdx === -1) return s;
          const place = dropPlace(s.doc, s.doc.chapters, [id], targetId, after);
          if (!place) return s;
          const [moved] = chapters.splice(fromIdx, 1);
          let toIdx = chapters.findIndex((c) => c.id === place.targetId);
          if (toIdx === -1) toIdx = chapters.length;
          else if (place.after) toIdx += 1;
          chapters.splice(toIdx, 0, moved);
          const ordered = renumber(chapters);
          const prevType = new Map(s.doc.links.map((l) => [`${l.fromId}>${l.toId}`, l.type]));
          const links = ordered.slice(0, -1).map((c, i) => ({
            fromId: c.id,
            toId: ordered[i + 1].id,
            type: prevType.get(`${c.id}>${ordered[i + 1].id}`) ?? ("therefore" as const),
          }));
          return { doc: { ...s.doc, chapters: ordered, links } };
        }),

      /**
       * Reorder a block of chapters to sit before or after `targetId`.
       *
       * The single-card version cannot be looped: each hop renumbers and
       * re-chains everything, so "move 2 and 5 after 7" would depend on the
       * order the hops ran in and could land the second one relative to a
       * sequence the first already changed. The block is lifted out whole and
       * dropped in one place, keeping the order the chapters were already in.
       *
       * A target inside the selection is meaningless — the block cannot land
       * relative to itself — so it is refused rather than guessed at.
       */
      reorderChapters: (ids, targetId, after) =>
        set((s) => {
          const moving = new Set(ids);
          if (moving.size === 0 || moving.has(targetId)) return s;
          const rest = s.doc.chapters.filter((c) => !moving.has(c.id));
          const block = s.doc.chapters.filter((c) => moving.has(c.id));
          if (block.length === 0) return s;
          const place = dropPlace(s.doc, s.doc.chapters, ids, targetId, after);
          if (!place) return s;
          let toIdx = rest.findIndex((c) => c.id === place.targetId);
          if (toIdx === -1) toIdx = rest.length;
          else if (place.after) toIdx += 1;
          const spliced = rest.slice();
          spliced.splice(toIdx, 0, ...block);
          const ordered = renumber(spliced);
          const prevType = new Map(s.doc.links.map((l) => [`${l.fromId}>${l.toId}`, l.type]));
          const links = ordered.slice(0, -1).map((c, i) => ({
            fromId: c.id,
            toId: ordered[i + 1].id,
            type: prevType.get(`${c.id}>${ordered[i + 1].id}`) ?? ("therefore" as const),
          }));
          return { doc: { ...s.doc, chapters: ordered, links } };
        }),

      /**
       * Delete several chapters at once.
       *
       * Not a loop over `deleteChapter` either: that one bridges the gap it
       * leaves by wiring its two neighbours together, and running it per chapter
       * would build and rebuild bridges across chapters that are themselves
       * about to go. Here the survivors are re-chained once, at the end.
       *
       * **A book always keeps a chapter.** Deleting every one of them is refused
       * rather than silently leaving an empty board with no way back.
       */
      deleteChapters: (ids) =>
        set((s) => {
          const gone = new Set(ids);
          const chapters = s.doc.chapters.filter((c) => !gone.has(c.id));
          if (chapters.length === 0 || chapters.length === s.doc.chapters.length) return s;
          const ordered = renumber(chapters);
          const prevType = new Map(s.doc.links.map((l) => [`${l.fromId}>${l.toId}`, l.type]));
          const links = ordered.slice(0, -1).map((c, i) => ({
            fromId: c.id,
            toId: ordered[i + 1].id,
            type: prevType.get(`${c.id}>${ordered[i + 1].id}`) ?? ("therefore" as const),
          }));
          return {
            doc: { ...s.doc, chapters: ordered, links },
            openCh: s.openCh && gone.has(s.openCh) ? null : s.openCh,
          };
        }),

      /**
       * Duplicate chapters (docs/SPECS.md, "Multi-select chapters"). The copies
       * go together after the last picked chapter in story order, keeping their
       * own order, and take its act (and, in an anthology, its section, so no
       * section is split in two). Everything a chapter holds is copied, status
       * included, so a copy can be cut down into the second half of a split.
       * Proofread marks stay behind: they are keyed by chapter id, so a new id
       * carries none. Only the version on screen changes. A book's board is then
       * auto-arranged, which moves every card, hand-placed ones included.
       */
      duplicateChapters: (ids) =>
        set((s) => {
          if (isPiece(s.doc)) return s;
          const picked = new Set(ids);
          const list = isAnthology(s.doc) ? inOrder(s.doc.chapters) : s.doc.chapters;
          const sources = list.filter((c) => picked.has(c.id));
          if (sources.length === 0) return s;
          const anchor = sources[sources.length - 1];
          const at = list.indexOf(anchor) + 1;
          const placed = list.slice();
          let prev = anchor;
          // `uid` can repeat within a millisecond, and two chapters on one id
          // share one saved text: draw again until it is new.
          const taken = idsIn(s.doc);
          const freshId = (prefix: string) => {
            let id = uid(prefix);
            while (taken.has(id)) id = uid(prefix);
            taken.add(id);
            return id;
          };
          const copies = sources.map((source) => {
            const filled = filledTitle(s.doc, source.id);
            // A title that only names the role is a default, like an empty one.
            const role = usesRoles(s.doc) ? roleOf(source) : null;
            const keepTitle = !source.title.trim() || (!!role && isRoleTitle(source.title, role));
            // The whole record, so fields this build doesn't know come too and
            // nothing is shared with the original.
            const copy: Chapter = {
              ...structuredClone(source),
              id: freshId("c"),
              act: anchor.act,
              title: keepTitle ? source.title : `${source.title} (copy)`,
              ...freeSpot(placed, prev.x + CARD_W + 72, prev.x, prev.y),
            };
            copy.refs = copy.refs.map((r) => ({ ...r, id: freshId("r") }));
            if (isAnthology(s.doc)) {
              if (anchor.section === undefined) delete copy.section;
              else copy.section = anchor.section;
            }
            if (filled !== undefined && filled === copy.title) rememberFilledTitle(s.doc, copy.id, filled);
            placed.push(copy);
            prev = copy;
            return copy;
          });
          const chapters = renumber([...list.slice(0, at), ...copies, ...list.slice(at)]);
          const links = rechain(chapters, s.doc.links);
          // An anthology's board is laid out from the order; it has no Auto-arrange.
          if (isAnthology(s.doc)) return { doc: { ...s.doc, chapters, links } };
          // A book's board is auto-arranged in the same update, so the copies
          // sit in their place and no in-between layout is ever saved.
          const cols = bestColumns(chapters.length, s.boardW, s.boardH);
          const arranged = autoArrange(chapters, s.arrangeN, cols);
          return { doc: { ...s.doc, chapters: arranged.chapters, links }, arrangeN: arranged.arrangeN };
        }),

      addChapter: (role) =>
        set((s) => {
          const list = s.doc.chapters;
          const at = insertIndex(s.doc, list, role ?? null);
          const atEnd = at === list.length;
          // The chapter it follows; a Prologue goes first and follows nothing.
          const prev = list[at - 1];
          const near = prev ?? list[0];
          const nc: Chapter = {
            id: uid("c"),
            num: at + 1,
            act: near ? near.act : 1,
            status: "idea",
            title: role ? ROLE_NAMES[role] : "",
            ...(role ? { role } : {}),
            summary: "",
            words: 0,
            ...(atEnd
              ? { x: prev ? prev.x + CARD_W + 72 : 60, y: prev ? prev.y : 90 }
              : freeSpot(list, prev ? prev.x + CARD_W + 72 : list[0].x - CARD_W - 72, near.x, near.y)),
            chars: [],
            scenes: [""],
            sceneLinks: [],
            refs: [],
          };
          if (role) rememberFilledTitle(s.doc, nc.id, nc.title);
          if (atEnd) {
            const links = prev
              ? s.doc.links.concat({ fromId: prev.id, toId: nc.id, type: "therefore" })
              : s.doc.links;
            return { doc: { ...s.doc, chapters: list.concat(nc), links }, view: "board", arrangeN: 0 };
          }
          const chapters = renumber([...list.slice(0, at), nc, ...list.slice(at)]);
          return {
            doc: { ...s.doc, chapters, links: rechain(chapters, s.doc.links) },
            view: "board",
            arrangeN: 0,
          };
        }),

      setChapterRole: (id, role) =>
        set((s) => {
          const target = s.doc.chapters.find((c) => c.id === id);
          if (!target || roleOf(target) === role) return s;
          const filled = filledTitle(s.doc, id);
          const next = relabel(s.doc, s.doc.chapters, id, role, filled);
          // Remember a title filled over a blank or an earlier fill, never one
          // that replaced something typed.
          if (role && (!target.title.trim() || target.title === filled))
            rememberFilledTitle(s.doc, id, next.chapters.find((c) => c.id === id)!.title);
          else forgetFilledTitle(s.doc, id);
          if (!next.moved) return { doc: { ...s.doc, chapters: next.chapters } };
          // Label, place and board change together, as one step. The view is
          // left alone: the chapter window stays open where it was.
          const cols = bestColumns(next.chapters.length, s.boardW, s.boardH);
          const { chapters, arrangeN } = autoArrange(next.chapters, s.arrangeN, cols);
          return {
            doc: { ...s.doc, chapters, links: rechain(next.chapters, s.doc.links) },
            arrangeN,
          };
        }),

      deleteChapter: (id) =>
        set((s) => {
          const idx = s.doc.chapters.findIndex((c) => c.id === id);
          if (idx === -1) return s;
          const prev = s.doc.chapters[idx - 1];
          const next = s.doc.chapters[idx + 1];
          const chapters = renumber(s.doc.chapters.filter((c) => c.id !== id));
          let links = s.doc.links.filter((l) => l.fromId !== id && l.toId !== id);
          // Bridge the neighbors so deleting a middle chapter doesn't leave a
          // permanent gap in the therefore-chain; keep the incoming link's type.
          if (prev && next && !links.some((l) => l.fromId === prev.id && l.toId === next.id)) {
            const carried =
              s.doc.links.find((l) => l.fromId === prev.id && l.toId === id)?.type ?? "therefore";
            links = links.concat({ fromId: prev.id, toId: next.id, type: carried });
          }
          return {
            doc: { ...s.doc, chapters, links },
            openCh: s.openCh === id ? null : s.openCh,
          };
        }),

      autoArrangeBoard: () =>
        set((s) => {
          // Size the grid to the visible board so the result fills the space
          // (more columns on a wide screen) instead of a fixed 4-wide grid.
          const cols = bestColumns(s.doc.chapters.length, s.boardW, s.boardH);
          const { chapters, arrangeN } = autoArrange(s.doc.chapters, s.arrangeN, cols);
          return { doc: { ...s.doc, chapters }, arrangeN, view: "board" };
        }),

      // Read only: arrange this window without touching `doc` (see lib/tempArrange.ts).
      tempArrangeBoard: () =>
        set((s) => {
          const t = s.tempLayout;
          const same = appliesToBoard(t, s.doc.id, s.doc.activeBookId);
          return {
            tempLayout: {
              kind: "board",
              n: same ? t.n + 1 : 1,
              cols: bestColumns(s.doc.chapters.length, s.boardW, s.boardH),
              docId: s.doc.id,
              bookId: s.doc.activeBookId,
            },
            tempNoteDismissed: false,
            view: "board",
          };
        }),
      tempArrangeSeries: () =>
        set((s) => {
          const t = s.tempLayout;
          const same = appliesToSeries(t, s.doc.id);
          return {
            tempLayout: {
              kind: "series",
              n: same ? t.n + 1 : 1,
              cols: bestBookColumns(s.doc.books.length, s.boardW, s.boardH),
              docId: s.doc.id,
              bookId: s.doc.activeBookId,
            },
            tempNoteDismissed: false,
          };
        }),
      clearTempLayout: () => set((s) => (s.tempLayout ? { tempLayout: null, tempNoteDismissed: false } : s)),
      dismissTempNote: () => set({ tempNoteDismissed: true }),

      setBoardSize: (w, h) => set({ boardW: w, boardH: h }),

      setChapterAct: (id, act) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) =>
              c.id === id ? { ...c, act: Math.max(1, Math.floor(act) || 1) } : c
            ),
          },
        })),

      bumpChapterAct: (id, delta) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) =>
              c.id === id ? { ...c, act: Math.max(1, (c.act || 1) + delta) } : c
            ),
          },
        })),

      patchChapter: (id, patch) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
          },
        })),

      // Versions are standalone forks, so text edits always write the chapter
      // directly — only the active version's board is loaded.
      editChapterText: (id, patch) =>
        set((s) => {
          // Once the title field is typed in, the title is the writer's.
          if (patch.title !== undefined) forgetFilledTitle(s.doc, id);
          return {
            doc: {
              ...s.doc,
              chapters: s.doc.chapters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
            },
          };
        }),

      toggleChapterChar: (id, charId) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) => {
              if (c.id !== id) return c;
              const has = c.chars.includes(charId);
              return {
                ...c,
                chars: has ? c.chars.filter((x) => x !== charId) : c.chars.concat(charId),
              };
            }),
          },
        })),

      toggleChapterWorld: (id, worldId) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) => {
              if (c.id !== id) return c;
              const cur = c.worldRefs ?? [];
              const has = cur.includes(worldId);
              return {
                ...c,
                worldRefs: has ? cur.filter((x) => x !== worldId) : cur.concat(worldId),
              };
            }),
          },
        })),

      // ---- scenes ----
      //
      // The actions that change how many scenes a chapter has, or their order,
      // all leave the prose exactly where it is. The manuscript is not bound to
      // the scenes: adding, deleting or reordering a beat changes the map and
      // moves not one word. See the "The beats are a guide, not a structure"
      // row in docs/SPECS.md — the map never mutates the manuscript.
      addScene: (chId, cols) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) => {
              if (c.id !== chId) return c;
              const scenes = c.scenes.concat("");
              const sceneLinks =
                c.scenes.length > 0
                  ? c.sceneLinks.concat("none")
                  : c.sceneLinks;
              return {
                ...c,
                scenes,
                sceneLinks,
                ...scenePosBoth(scenes, cols),
              };
            }),
          },
        })),

      insertScene: (chId, atIdx, cols) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) => {
              if (c.id !== chId) return c;
              const idx = Math.max(0, Math.min(atIdx, c.scenes.length));
              const scenes = c.scenes.slice();
              scenes.splice(idx, 0, "");
              const sceneLinks = c.sceneLinks.slice();
              if (scenes.length > 1) {
                // The new scene splits a seam in two. The existing link stays
                // on the left half; the right half is the new seam, and takes
                // its type from the seam it split.
                const at = Math.min(idx, sceneLinks.length);
                sceneLinks.splice(at, 0, "none");
              }
              return {
                ...c,
                scenes,
                sceneLinks,
                ...scenePosBoth(scenes, cols),
              };
            }),
          },
        })),

      updateScene: (chId, idx, text) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) => {
              if (c.id !== chId) return c;
              const scenes = c.scenes.slice();
              scenes[idx] = text;
              return { ...c, scenes };
            }),
          },
        })),

      deleteScene: (chId, idx) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) => {
              if (c.id !== chId) return c;
              const scenes = c.scenes.filter((_, i) => i !== idx);
              // Both layouts drop the deleted slot, so neither goes out of step
              // with the scene list (a mismatch re-arranges on next open).
              const scenePos = (c.scenePos || []).filter((_, i) => i !== idx);
              const scenePosCompact = (c.scenePosCompact || []).filter((_, i) => i !== idx);
              const links = c.sceneLinks.slice();
              if (links.length) links.splice(Math.min(idx, links.length - 1), 1);
              return { ...c, scenes, scenePos, scenePosCompact, sceneLinks: links };
            }),
          },
        })),

      /**
       * Delete a block of scenes in one go.
       *
       * Not a loop over `deleteScene`: every single delete renumbers each scene
       * after it, so a caller deleting 2 and 5 would have to track the shift
       * itself and would get a different result depending on which order the
       * two ran in — the same reason `moveScenesWithin` exists rather than
       * repeated `reorderScene`. Here the indices are all read against the list
       * as the writer sees it, and resolved once.
       *
       * Links go through `sceneSubset`, so a seam that closes over deleted
       * scenes comes back unlabeled: the app closed that gap, and only the
       * writer can say what the new adjacency means.
       *
       * Positions are filtered rather than re-arranged, so the scenes that
       * survive stay where they were put — deleting from the middle of a
       * hand-arranged canvas leaves a hole, which is what the single delete
       * does too, and is undone by Auto-arrange.
       */
      deleteScenes: (chId, indices, cols) =>
        set((s) => {
          const ch = s.doc.chapters.find((c) => c.id === chId);
          if (!ch || indices.length === 0) return {};

          const cut = new Set(indices.filter((i) => i >= 0 && i < ch.scenes.length));
          if (cut.size === 0) return {};

          const keep = ch.scenes.map((_, i) => i).filter((i) => !cut.has(i));
          const next = sceneSubset(ch.scenes, ch.sceneLinks, keep);

          // A chapter never drops below one scene. Clearing every scene leaves
          // the blank one a fresh chapter starts with — the same state an
          // emptied source chapter is left in by `moveScenesToChapter` — rather
          // than a chapter the markdown round-trip could not represent.
          const emptied = next.scenes.length === 0;

          return {
            doc: {
              ...s.doc,
              chapters: s.doc.chapters.map((c) =>
                c.id !== chId
                  ? c
                  : emptied
                  ? {
                      ...c,
                      scenes: [""],
                      sceneLinks: [],
                      ...scenePosBoth([""], cols),
                    }
                  : {
                      ...c,
                      scenes: next.scenes,
                      sceneLinks: next.sceneLinks,
                      scenePos: (c.scenePos || []).filter((_, i) => !cut.has(i)),
                      scenePosCompact: (c.scenePosCompact || []).filter((_, i) => !cut.has(i)),
                    }
              ),
            },
          };
        }),

      reorderScene: (chId, fromIdx, toIdx, cols) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) => {
              if (c.id !== chId || fromIdx < 0 || fromIdx >= c.scenes.length) return c;
              const scenes = c.scenes.slice();
              const [moved] = scenes.splice(fromIdx, 1);
              const to = Math.max(0, Math.min(toIdx, scenes.length));
              scenes.splice(to, 0, moved);

              // Links are positional (the gap between adjacent scenes), so a
              // reorder drops the gap at the scene's old slot and opens a
              // fresh one at its new slot rather than trying to carry a
              // "meaning" along with the moved scene. The fresh seam is
              // unlabeled: the move rearranged the story, and only the writer
              // knows what the new adjacency means.
              const sceneLinks = c.sceneLinks.slice();
              if (sceneLinks.length) sceneLinks.splice(Math.min(fromIdx, sceneLinks.length - 1), 1);
              if (scenes.length > 1) sceneLinks.splice(Math.min(to, sceneLinks.length), 0, "none");

              return { ...c, scenes, sceneLinks, ...scenePosBoth(scenes, cols) };
            }),
          },
        })),

      moveScenesToChapter: (fromChId, toChId, indices, atIdx, cols) =>
        set((s) => {
          if (fromChId === toChId || indices.length === 0) return {};
          const from = s.doc.chapters.find((c) => c.id === fromChId);
          const to = s.doc.chapters.find((c) => c.id === toChId);
          if (!from || !to) return {};

          const moveSet = new Set(indices.filter((i) => i >= 0 && i < from.scenes.length));
          if (moveSet.size === 0) return {};
          const keepIdx = from.scenes.map((_, i) => i).filter((i) => !moveSet.has(i));
          const moveIdx = from.scenes.map((_, i) => i).filter((i) => moveSet.has(i));

          const remaining = sceneSubset(from.scenes, from.sceneLinks, keepIdx);
          const moved = sceneSubset(from.scenes, from.sceneLinks, moveIdx);

          // An emptied source keeps one blank placeholder scene — the same
          // state a freshly created chapter starts in. Chapters never drop
          // below one scene (delete enforces this too, and the markdown
          // importer backfills, so 0 scenes wouldn't round-trip).
          const srcScenes = remaining.scenes.length > 0 ? remaining.scenes : [""];
          const srcLinks = remaining.scenes.length > 0 ? remaining.sceneLinks : [];

          const dest = spliceSceneBlock(
            to.scenes,
            to.sceneLinks,
            moved,
            atIdx ?? to.scenes.length
          );
          const toScenes = dest.scenes;
          const toLinks = dest.sceneLinks;

          return {
            doc: {
              ...s.doc,
              chapters: s.doc.chapters.map((c) => {
                if (c.id === fromChId)
                  return {
                    ...c,
                    scenes: srcScenes,
                    sceneLinks: srcLinks,
                    ...scenePosBoth(srcScenes, cols),
                  };
                if (c.id === toChId)
                  return {
                    ...c,
                    scenes: toScenes,
                    sceneLinks: toLinks,
                    // Width-fitted like openChapter, so the destination doesn't
                    // keep a cramped count-heuristic grid when later opened.
                    ...scenePosBoth(
                      toScenes,
                      sceneColumnsForWidth(toScenes.length, sceneBoxWidthEstimate(true))
                    ),
                  };
                return c;
              }),
            },
          };
        }),

      /**
       * Reorder a block of scenes *within* one chapter.
       *
       * `reorderScene` already moves a single scene, but repeating it per scene
       * is not the same operation: each hop renumbers everything after it, so
       * "move 2 and 5 to the front" needs the caller to track shifting indices
       * and the result depends on the order the hops are applied in.
       *
       * **`atIdx` counts against the scenes that are left after the selection is
       * lifted out**, not against the original list. That is the only reading
       * that is unambiguous — an index into the original list can point at a
       * scene that is itself being moved — and it is what "beginning / middle /
       * end" mean to someone looking at the chapter.
       */
      moveScenesWithin: (chId, indices, atIdx, cols) =>
        set((s) => {
          const ch = s.doc.chapters.find((c) => c.id === chId);
          if (!ch || indices.length === 0) return {};

          const moveSet = new Set(indices.filter((i) => i >= 0 && i < ch.scenes.length));
          // Moving every scene is a no-op by definition: there is nothing left
          // to position them against.
          if (moveSet.size === 0 || moveSet.size === ch.scenes.length) return {};

          const all = ch.scenes.map((_, i) => i);
          const remaining = sceneSubset(
            ch.scenes,
            ch.sceneLinks,
            all.filter((i) => !moveSet.has(i))
          );
          const moved = sceneSubset(
            ch.scenes,
            ch.sceneLinks,
            all.filter((i) => moveSet.has(i))
          );

          const next = spliceSceneBlock(
            remaining.scenes,
            remaining.sceneLinks,
            moved,
            atIdx ?? remaining.scenes.length
          );

          return {
            doc: {
              ...s.doc,
              chapters: s.doc.chapters.map((c) =>
                c.id === chId
                  ? {
                      ...c,
                      scenes: next.scenes,
                      sceneLinks: next.sceneLinks,
                      ...scenePosBoth(next.scenes, cols),
                    }
                  : c
              ),
            },
          };
        }),

      // ---- manuscript (chapter prose) ----
      // Deliberately the plainest action in the store: prose is one string on
      // the chapter, written through the same persist path as everything else.
      // Versions get it for free — `cloneVersionData` is a `structuredClone`, so
      // a fork deep-copies the prose exactly as it deep-copies the scenes.
      // `withManuscript` because the first keystroke is the one moment a planned
      // count can be told apart from a written one.
      setManuscript: (chId, text) => {
        if (isReadOnly()) return; // before the Pace baseline below opens
        // The Pace word log's baseline: the prose as it stood before this
        // burst (see `lib/paceLog.ts`). Read off `words` rather than counted,
        // because this runs inside a keystroke: a burst only opens once the last
        // one settled, so with a manuscript `words` is already its count, and
        // without one it is a plan and the prose starts from zero.
        const before = get().doc;
        noteTyping(before, chId, () => {
          const c = before.chapters.find((x) => x.id === chId);
          return c?.manuscript === undefined ? 0 : c.words;
        });
        noteProofBurst(before, chId, before.chapters.find((x) => x.id === chId)?.manuscript ?? "");
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) => (c.id === chId ? withManuscript(c, text) : c)),
          },
        }));
      },

      /**
       * `words` as a cache of the manuscript, for the chapter being typed in.
       * The rules live in `syncChapterWords` — this is the debounced caller, and
       * every other path that can change prose calls the same function, so no
       * two of them can drift apart.
       */
      recomputeWords: (chId) =>
        set((s) => {
          const c = s.doc.chapters.find((x) => x.id === chId);
          if (!c) return {};
          const next = syncChapterWords(c);
          // Typing settled: book the burst's net change to today in the Pace
          // log, in the same write as the count. A recompute that no keystroke
          // opened finds no baseline and books nothing. While the draft is
          // marked done the burst is still settled (so its baseline goes) but
          // not booked: Ray chose to pause the log until the draft is reopened.
          const settled = next.manuscript !== undefined ? settleTyping(s.doc, chId, next.words) : null;
          const delta = draftDoneOn(s.doc.pace) ? null : settled;
          // The same settling moves the chapter's proofread anchors.
          const proofread = settledProof(s.doc, chId);
          if (next === c && !delta && proofread === s.doc.proofread) return {};
          const now = new Date();
          return {
            doc: {
              ...s.doc,
              ...(proofread !== s.doc.proofread ? { proofread } : {}),
              chapters: next === c ? s.doc.chapters : s.doc.chapters.map((x) => (x.id === chId ? next : x)),
              ...(delta ? { pace: addWords(s.doc.pace, deviceId(), toDayKey(now), delta, now.getTime()) } : {}),
            },
          };
        }),

      pullManuscriptFrom: (chId, fromDraftId) =>
        set((s) => {
          dropTyping();
          dropProofBursts();
          // Chapter ids survive a fork, so the same chapter is findable in every
          // version without any matching heuristic.
          const src = s.doc.draftData[fromDraftId]?.chapters.find((c) => c.id === chId);
          const text = src?.manuscript;
          if (text === undefined) return {};
          const name = s.doc.drafts.find((d) => d.id === fromDraftId)?.name ?? "another version";
          const before = s.doc.chapters.find((c) => c.id === chId);
          return {
            manuscriptUndo: {
              chapterId: chId,
              previous: before?.manuscript,
              previousWords: before?.words ?? 0,
              previousTarget: before?.target,
              label: `This chapter's writing was pulled from ${name}.`,
            },
            doc: {
              ...s.doc,
              // A whole manuscript arriving is exactly the event the count has to
              // follow, and nothing else recomputes it on this path. Into a chapter
              // that had none, it is also the first prose, so the plan is promoted.
              chapters: s.doc.chapters.map((c) =>
                c.id === chId ? syncChapterWords(withManuscript(c, text)) : c
              ),
            },
          };
        }),

      undoManuscript: () =>
        set((s) => {
          dropTyping();
          dropProofBursts();
          const u = s.manuscriptUndo;
          if (!u) return {};
          return {
            manuscriptUndo: null,
            doc: {
              ...s.doc,
              chapters: s.doc.chapters.map((c) =>
                c.id === u.chapterId
                  ? {
                      ...c,
                      manuscript: u.previous,
                      words: u.previousWords,
                      ...(u.previousTarget === undefined
                        ? { target: undefined }
                        : { target: u.previousTarget }),
                    }
                  : c
              ),
            },
          };
        }),


      // ---- chapter refs (pure links into the shared asset pool) ----
      // Adding a note/image creates a shared Asset first, then pins a link to it
      // — one pool of linkable content, no orphan per-chapter copies.
      addChapterRef: (chId, kind, refId) =>
        set((s) => {
          const assetId = uid("a");
          return {
            doc: {
              ...s.doc,
              assets: s.doc.assets.concat(blankAsset(assetId, kind)),
              chapters: s.doc.chapters.map((c) =>
                c.id === chId ? { ...c, refs: c.refs.concat({ id: refId ?? uid("r"), assetId }) } : c
              ),
            },
          };
        }),

      // Unlink only — the asset survives in the library.
      deleteChapterRef: (chId, refId) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) =>
              c.id === chId ? { ...c, refs: c.refs.filter((r) => r.id !== refId) } : c
            ),
          },
        })),

      /**
       * Edit the asset a chapter's pin links to, resolving `refId → assetId`
       * **inside** `set` — i.e. against current state.
       *
       * This has to be the store's job. A caller resolving the link from its own
       * render closure dropped keystrokes typed in the moments right after
       * "+ Note" / "+ To-do" committed a draft: the brand-new link doesn't exist
       * in the render those events were dispatched against, so the lookup missed
       * and the edit went nowhere.
       */
      updateChapterRefAsset: (chId, refId, patch) =>
        set((s) => {
          const link = s.doc.chapters.find((c) => c.id === chId)?.refs.find((r) => r.id === refId);
          if (!link) return s;
          return {
            doc: {
              ...s.doc,
              assets: s.doc.assets.map((a) => (a.id === link.assetId ? { ...a, ...patch } : a)),
            },
          };
        }),

      // A chapter's pin order is its own `refs` array, independent of the shared
      // library's order — the same note can sit first here and last there.
      reorderChapterRef: (chId, refId, toIdx) =>
        set((s) => ({
          doc: {
            ...s.doc,
            chapters: s.doc.chapters.map((c) =>
              c.id === chId ? { ...c, refs: moveById(c.refs, refId, toIdx) } : c
            ),
          },
        })),

      linkAssetToChapter: (chId, assetId) =>
        set((s) => {
          if (!s.doc.assets.some((a) => a.id === assetId)) return s;
          return {
            doc: {
              ...s.doc,
              chapters: s.doc.chapters.map((c) => {
                if (c.id !== chId) return c;
                if (c.refs.some((r) => r.assetId === assetId)) return c; // already linked
                return { ...c, refs: c.refs.concat({ id: uid("r"), assetId }) };
              }),
            },
          };
        }),

      // ---- notes ----
      setStoryNotes: (notes) => set((s) => ({ doc: { ...s.doc, storyNotes: notes } })),

      // ---- templates / import ----
      applyTemplate: (tplId, mode) =>
        set((s) => {
          const tpl = TEMPLATES.find((t) => t.id === tplId);
          if (!tpl) return s;
          const cols = 4;
          const gapX = 72;
          const gapY = 82;
          const m = 46;
          // Insert lands before a closing Coda / Epilogue. Replace keeps the
          // role chapters around the new ones and removes the rest.
          const list = s.doc.chapters;
          const at = appendIndex(s.doc, list);
          const kept = splitForReplace(s.doc, list);
          const head = mode === "replace" ? kept.before : list.slice(0, at);
          const tail = mode === "replace" ? kept.after : list.slice(at);
          const startNum = head.length;
          const spot = (idx: number) => ({
            x: m + (idx % cols) * (CARD_W + gapX),
            y: m + Math.floor(idx / cols) * (142 + gapY),
          });
          const made: Chapter[] = tpl.beats.map(([title, act, summary], i) => {
            const idx = startNum + i;
            return {
              id: uid("c"),
              num: idx + 1,
              act,
              status: "idea",
              title,
              summary: summary ?? "",
              words: 0,
              ...spot(idx),
              chars: [],
              scenes: [""],
              sceneLinks: [],
              refs: [],
            };
          });
          // Kept cards move on the grid with the new ones, so none lands on another.
          const place = (c: Chapter, idx: number) => ({ ...c, ...spot(idx), rot: 0 });
          const chapters = renumber([
            ...(mode === "replace" ? head.map(place) : head),
            ...made,
            ...tail.map((c, i) => place(c, startNum + made.length + i)),
          ]);
          // Rebuild the chain but keep the type of any adjacency that already
          // existed — inserting a template must not reset but/and links.
          const links = rechain(chapters, s.doc.links);
          return {
            doc: { ...s.doc, chapters, links },
            view: "board",
            arrangeN: 0,
            showTemplates: false,
            newMenu: false,
          };
        }),

      chooseTemplate: (tplId, mode) => {
        const tpl = TEMPLATES.find((t) => t.id === tplId);
        if (!tpl || isReadOnly()) return;
        const apply = () => get().applyTemplate(tplId, mode);
        const { doc } = get();
        const question = mode === "replace" ? replaceQuestion(doc, doc.chapters, tpl.name) : null;
        if (!question) return apply();
        get().askConfirm({ ...question, confirmLabel: "Replace", danger: true, onConfirm: apply });
      },

      applyStoryTemplate: (tplId, mode) =>
        set((s) => {
          const tpl = SHORT_STORY_TEMPLATES.find((t) => t.id === tplId);
          if (!tpl || !takesStoryTemplates(s.doc) || s.doc.chapters.length === 0) return s;
          const next = applySceneTemplate(s.doc.chapters[0], tpl.scenes, mode);
          return {
            doc: {
              ...s.doc,
              chapters: s.doc.chapters.map((c, i) =>
                i === 0 ? { ...c, ...next, ...scenePosBoth(next.scenes) } : c
              ),
            },
            // Show what landed, as applying to a book switches to its board.
            chapterMode: "map",
            scenesCollapsed: false,
            focusScene: null,
            showTemplates: false,
            newMenu: false,
            // Selection is by index: it must not carry onto the new scenes.
            storyTemplateSeq: s.storyTemplateSeq + 1,
          };
        }),

      chooseStoryTemplate: (tplId) => {
        const tpl = SHORT_STORY_TEMPLATES.find((t) => t.id === tplId);
        if (!tpl || !takesStoryTemplates(get().doc)) return;
        const apply = (mode: "insert" | "replace") => get().applyStoryTemplate(tplId, mode);
        const written = () => writtenSceneCount(get().doc.chapters[0]?.scenes ?? []);
        // With nothing written there is nothing to lose: straight in.
        if (!written()) return apply("replace");
        const question = () => templateQuestion(written(), tpl.scenes.length);
        get().askConfirm({
          ...question(),
          live: question,
          altAction: { label: "Insert", onClick: () => apply("insert") },
          confirmLabel: "Replace",
          danger: true,
          onConfirm: () => apply("replace"),
        });
      },

      // Sync pulls and backup restores land here. `reconcileWords` because the
      // file's counts were written by whatever wrote the file — another device,
      // the Android app, a hand edit — against prose this app is about to show.
      //
      // `keepRecords`: whatever arrives can add Pace history and proofread marks
      // but never take them away, so an older app that dropped them, or a backup
      // from before, cannot erase them.
      mergePace: (pace) =>
        set((s) => {
          const merged = unionPace(s.doc.pace, pace);
          return merged === s.doc.pace || samePace(merged, s.doc.pace) ? {} : { doc: { ...s.doc, pace: merged } };
        }),

      setPaceSettings: (settings) =>
        set((s) => ({ doc: { ...s.doc, pace: withSettings(s.doc.pace, settings, Date.now()) } })),

      markDraftDone: () =>
        set((s) => {
          const now = new Date();
          // Draft done turns Proofread on; reopening leaves it as it is.
          const proofread = setProofreadOn(s.doc.proofread, true, now.getTime());
          return { doc: { ...s.doc, pace: markDraftDone(s.doc, toDayKey(now), now.getTime()), proofread } };
        }),

      reopenDraft: () => set((s) => ({ doc: { ...s.doc, pace: reopenDraft(s.doc.pace, Date.now()) } })),

      mergeProofread: (log) =>
        set((s) => {
          const merged = unionProofread(s.doc.proofread, log);
          return sameProofread(merged, s.doc.proofread) ? {} : { doc: { ...s.doc, proofread: merged } };
        }),

      // Each of these goes through the guarded `set`, so Read only drops them.
      setProofreadOn: (on) => set((s) => withProof(s.doc, setProofreadOn(s.doc.proofread, on, Date.now()))),

      setProofPlace: (chId, pos) =>
        set((s) => {
          const spot = spotIn(s.doc, chId, pos);
          if (!spot) return {};
          // Settled first, so an open burst can't carry the new mark off later.
          const settled = settledProof(s.doc, chId);
          return withProof(s.doc, setPlace(settled, s.doc.activeBookId, s.doc.activeDraftId, spot, Date.now()));
        }),

      removeProofPlace: () =>
        set((s) =>
          withProof(s.doc, removePlace(s.doc.proofread, s.doc.activeBookId, s.doc.activeDraftId, Date.now()))
        ),

      addProofFlag: (chId, pos) =>
        set((s) => {
          const spot = spotIn(s.doc, chId, pos);
          if (!spot) return {};
          const { activeBookId, activeDraftId } = s.doc;
          const settled = settledProof(s.doc, chId);
          return withProof(s.doc, addFlag(settled, uid("pf"), activeBookId, activeDraftId, spot, Date.now()));
        }),

      removeProofFlag: (id) => set((s) => withProof(s.doc, removeFlag(s.doc.proofread, id, Date.now()))),

      refreshProofAnchors: (chId) => set((s) => withProof(s.doc, settledProof(s.doc, chId))),

      replaceDoc: (doc) => {
        // A pulled document may carry titles typed elsewhere.
        forgetFilledTitles();
        dropTyping();
        dropProofBursts();
        set((s) => ({
          doc: reconcileWords(withMainDraft({ ...keepRecords(doc, s.doc), schemaVersion: SCHEMA_VERSION })),
          view: "board",
          arrangeN: 0,
          openCh: null,
          showImport: false,
          showSeries: false,
        }));
      },

      // Another tab's saved changes (store/tabMerge.ts). Only the projects move:
      // the view, the open chapter, dialogs and the camera stay as they are.
      adoptLibrary: (next) => {
        const s = get();
        const doc = next.docs.get(next.activeId) ?? s.doc;
        const projectStash = Object.fromEntries([...next.docs].filter(([id]) => id !== doc.id));
        const textOf = (d: StoryDoc) => d.chapters.find((c) => c.id === s.manuscriptUndo?.chapterId)?.manuscript;
        dropTyping();
        dropProofBursts();
        keepCaret(() =>
          whileApplyingRemote(() =>
            set({
              doc,
              projectStash,
              ...(s.openCh !== null && !doc.chapters.some((c) => c.id === s.openCh)
                ? { openCh: null, view: "board" as View }
                : {}),
              // An undo of text another tab has since changed would take that with it.
              ...(s.manuscriptUndo && textOf(doc) !== textOf(s.doc) ? { manuscriptUndo: null } : {}),
            })
          )
        );
      },

      // Read only: a newer copy from the file replaces this window's project.
      // The one action the read-only guard lets through. Unlike `replaceDoc`
      // it leaves the person where they are (the view, the open chapter) when
      // that chapter still exists, because it runs on every window focus.
      applyRemoteDoc: (doc) => {
        dropTyping();
        dropProofBursts();
        whileApplyingRemote(() =>
          set((s) => {
            const next = reconcileWords(withMainDraft({ ...keepRecords(doc, s.doc), schemaVersion: SCHEMA_VERSION }));
            const stay = s.openCh !== null && next.chapters.some((c) => c.id === s.openCh);
            return {
              doc: next,
              ...(stay ? {} : { view: "board" as View, openCh: null }),
              arrangeN: 0,
              showImport: false,
              showSeries: false,
            };
          })
        );
      },

      // ---- books / series ----
      toggleSeriesMode: () => set((s) => ({ doc: { ...s.doc, seriesMode: !s.doc.seriesMode } })),

      // Promote a standalone book to a series: the name the user gave the story
      // stays on the (now-first) book, and the series itself starts as "Untitled
      // Series" for them to rename.
      makeSeries: () =>
        set((s) => {
          // A piece or an anthology never goes straight into a series.
          if (s.doc.seriesMode || s.doc.form) return s;
          const copy = makeSavedCopy(s.doc, "series");
          void get().fileSavedCopy(copy);
          const books = s.doc.books.map((b) =>
            b.id === s.doc.activeBookId ? { ...b, title: s.doc.projectTitle || b.title } : b
          );
          return {
            doc: { ...s.doc, seriesMode: true, projectTitle: "Untitled Series", books },
            projectStash: { ...s.projectStash, [copy.id]: copy },
            savedNotice: { title: s.doc.projectTitle, reason: "series" as SavedCopyReason },
          };
        }),

      switchBook: (id) =>
        set((s) => {
          if (id === s.doc.activeBookId) return { showSeries: false };
          const stash = { ...s.doc.bookData, [s.doc.activeBookId]: stashActiveBook(s.doc) };
          const load = stash[id] ?? emptyBookData();
          const rest = { ...stash };
          delete rest[id];
          return {
            doc: {
              ...s.doc,
              activeBookId: id,
              chapters: load.chapters,
              links: load.links,
              storyNotes: load.storyNotes,
              drafts: load.drafts ?? [{ id: MAIN_DRAFT_ID, name: "Main draft" }],
              activeDraftId: load.activeDraftId ?? MAIN_DRAFT_ID,
              mainDraftId: resolveMainDraftId(load.drafts, load.mainDraftId),
              draftData: load.draftData ?? {},
              bookData: rest,
            },
            openCh: null,
            view: "board",
            level: "book",
            arrangeN: 0,
            showSeries: false,
          };
        }),

      enterBook: (id) => {
        useStore.getState().switchBook(id);
        set({ level: "book" });
      },
      goToSeries: () => set({ level: "series", openCh: null }),
      setLevel: (level) => set({ level }),

      addBook: () =>
        set((s) => {
          const id = uid("b");
          const stash = { ...s.doc.bookData, [s.doc.activeBookId]: stashActiveBook(s.doc) };
          const lastX = Math.max(80, ...s.doc.books.map((b) => b.x ?? 80));
          return {
            doc: {
              ...s.doc,
              seriesMode: true,
              books: s.doc.books.concat({
                id,
                title: "Untitled Book",
                subtitle: `Book ${s.doc.books.length + 1}`,
                status: "idea",
                premise: "",
                arc: "",
                notes: "",
                x: lastX + 380,
                y: 90,
              }),
              activeBookId: id,
              chapters: [],
              links: [],
              storyNotes: "",
              drafts: [{ id: MAIN_DRAFT_ID, name: "Main draft" }],
              activeDraftId: MAIN_DRAFT_ID,
              mainDraftId: MAIN_DRAFT_ID,
              draftData: {},
              bookData: stash,
            },
            openCh: null,
            view: "board",
            level: "book",
            newMenu: false,
            showSeries: false,
            showNewBook: false,
          };
        }),

      updateBook: (id, patch) =>
        set((s) => ({
          doc: { ...s.doc, books: s.doc.books.map((b) => (b.id === id ? { ...b, ...patch } : b)) },
        })),

      deleteBook: (id) =>
        set((s) => {
          if (s.doc.books.length <= 1 || id === s.doc.activeBookId) return s;
          const rest = { ...s.doc.bookData };
          delete rest[id];
          return {
            doc: {
              ...s.doc,
              books: s.doc.books.filter((b) => b.id !== id),
              bookLinks: (s.doc.bookLinks ?? []).filter((l) => l.fromId !== id && l.toId !== id),
              bookData: rest,
            },
          };
        }),

      moveBook: (id, x, y) =>
        set((s) => ({
          doc: { ...s.doc, books: s.doc.books.map((b) => (b.id === id ? { ...b, x, y } : b)) },
        })),

      // Same reorder-on-drop as reorderChapter: books keep their free position,
      // only the sequence (Book N badge, timeline order) changes.
      reorderBook: (id, targetId, after) =>
        set((s) => {
          const books = s.doc.books.slice();
          const fromIdx = books.findIndex((b) => b.id === id);
          if (fromIdx === -1) return s;
          const [moved] = books.splice(fromIdx, 1);
          let toIdx = books.findIndex((b) => b.id === targetId);
          if (toIdx === -1) toIdx = books.length;
          else if (after) toIdx += 1;
          books.splice(toIdx, 0, moved);
          return { doc: { ...s.doc, books } };
        }),

      // Lay books out on a reading-order grid sized to the series-map viewport.
      // Bumps seriesArrangeN so the map re-fits its camera to the result.
      autoArrangeSeries: () =>
        set((s) => {
          const cols = bestBookColumns(s.doc.books.length, s.boardW, s.boardH);
          return {
            doc: { ...s.doc, books: bookAutoArrange(s.doc.books, cols) },
            seriesArrangeN: s.seriesArrangeN + 1,
          };
        }),

      addBookLink: (fromId, toId) =>
        set((s) => {
          if (fromId === toId) return s;
          return {
            doc: {
              ...s.doc,
              bookLinks: (s.doc.bookLinks ?? []).concat({ id: uid("bl"), fromId, toId }),
            },
          };
        }),

      updateBookLink: (id, label) =>
        set((s) => ({
          doc: {
            ...s.doc,
            bookLinks: (s.doc.bookLinks ?? []).map((l) => (l.id === id ? { ...l, label } : l)),
          },
        })),

      deleteBookLink: (id) =>
        set((s) => ({
          doc: { ...s.doc, bookLinks: (s.doc.bookLinks ?? []).filter((l) => l.id !== id) },
        })),

      // ---- characters ----
      // The draft is held outside `doc` and carries the id it will keep, so the
      // keystroke that commits it doesn't remount the card being typed into.
      startCharDraft: () =>
        set((s) => {
          const id = uid("p");
          const draft: Character = {
            id,
            name: "",
            role: "",
            type: "",
            initials: "",
            color: CHAR_PALETTE[s.doc.characters.length % CHAR_PALETTE.length],
            desc: "",
            bio: "",
            traits: [],
            goals: [],
            motivations: "",
            want: "",
            need: "",
            notes: "",
          };
          // Opened from the chapter modal as well as the panel itself, so it
          // closes the other two rather than stacking on one of them.
          return { charDraft: draft, selChar: id, showChars: true, showWorld: false, showNotes: false };
        }),

      // Still blank → keep editing the draft. First real content → it becomes a
      // character, appended last, which is where the draft card already renders.
      updateCharDraft: (patch) =>
        set((s) => {
          if (!s.charDraft) return s;
          const merged = { ...s.charDraft, ...patch };
          if (isCharacterEmpty(merged)) return { charDraft: merged };
          return {
            charDraft: null,
            doc: { ...s.doc, characters: s.doc.characters.concat(merged) },
            selChar: merged.id,
          };
        }),

      discardCharDraft: () =>
        set((s) => ({
          charDraft: null,
          selChar: s.selChar === s.charDraft?.id ? null : s.selChar,
        })),

      updateCharacter: (id, patch) =>
        set((s) => ({
          doc: {
            ...s.doc,
            characters: s.doc.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
          },
        })),

      deleteCharacter: (id) =>
        set((s) => ({
          doc: deleteCharacterDoc(s.doc, id),
          selChar: s.selChar === id ? null : s.selChar,
          chartFocus: s.chartFocus === id ? null : s.chartFocus,
        })),

      // ---- relationships ----
      addRelationship: (r) => {
        const s = get();
        const list = s.doc.relationships ?? [];
        if (r.a === r.b || list.some((x) => pairKey(x.a, x.b) === pairKey(r.a, r.b))) return null;
        const id = uid("rel");
        set({ doc: { ...s.doc, relationships: [...list, cleanTie({ ...r, id })] } });
        return id;
      },
      updateRelationship: (id, patch) =>
        set((s) => ({
          doc: {
            ...s.doc,
            relationships: (s.doc.relationships ?? []).map((r) => (r.id === id ? cleanTie({ ...r, ...patch }) : r)),
          },
        })),
      removeRelationship: (id) =>
        set((s) => {
          const kept = (s.doc.relationships ?? []).filter((r) => r.id !== id);
          const doc: StoryDoc = { ...s.doc, relationships: kept };
          if (!kept.length) delete doc.relationships;
          return { doc };
        }),
      setRelationshipKinds: (kinds) =>
        set((s) => {
          const ids = new Set(kinds.map((k) => k.id));
          // A removed kind never deletes a tie: it just stops naming one.
          const relationships = s.doc.relationships?.map((r) =>
            r.kind && !ids.has(r.kind) ? cleanTie({ ...r, kind: undefined }) : r
          );
          return {
            doc: {
              ...s.doc,
              relationshipKinds: kinds.map((k) => ({ ...k })),
              ...(relationships ? { relationships } : {}),
            },
          };
        }),
      setRelationshipKindsDefault: (kinds) =>
        set({ relationshipKindsDefault: kinds ? kinds.map((k) => ({ ...k })) : null }),
      fillKindsFromDefault: () =>
        set((s) =>
          s.doc.relationshipKinds || s.doc.relationships?.length || !s.relationshipKindsDefault
            ? s
            : { doc: withKindsDefault(s.doc, s.relationshipKindsDefault) }
        ),
      moveOnChart: (id, pos) =>
        set((s) => ({
          doc: {
            ...s.doc,
            relationshipLayout: {
              ...s.doc.relationshipLayout,
              [id]: { x: Math.min(1, Math.max(0, pos.x)), y: Math.min(1, Math.max(0, pos.y)) },
            },
          },
        })),
      arrangeChart: () =>
        set((s) => {
          if (!s.doc.relationshipLayout) return s;
          const doc = { ...s.doc };
          delete doc.relationshipLayout;
          return { doc };
        }),
      setCharsView: (v) => set({ charsView: v }),
      setChartFocus: (id) => set({ chartFocus: id }),

      // Retire from the roster without touching a single `chapter.chars` — the
      // castings are the record of who was in the scene, and keeping them is
      // what makes Restore lossless (the archive rule in `types.ts`). Collapse
      // the card on the way out so it doesn't land on the shelf still expanded.
      // Same rule as `reorderAsset`: archived characters keep their slots, so
      // restoring one puts it back near where it was, not at the end.
      reorderCharacter: (id, toIdx) =>
        set((s) => {
          const next = moveAmongVisible(s.doc.characters, id, toIdx);
          return next === s.doc.characters ? s : { doc: { ...s.doc, characters: next } };
        }),

      archiveCharacter: (id) =>
        set((s) => ({
          doc: { ...s.doc, characters: setArchived(s.doc.characters, id, true) },
          selChar: s.selChar === id ? null : s.selChar,
        })),

      unarchiveCharacter: (id) =>
        set((s) => ({
          doc: { ...s.doc, characters: setArchived(s.doc.characters, id, false) },
        })),

      // ---- world ----
      // Same deferred-creation shape as the character draft above.
      startWorldDraft: () =>
        set(() => {
          const id = uid("w");
          return {
            worldDraft: { id, cat: "Lore", name: "", desc: "", notes: "", refs: [] },
            selWorld: id,
            showWorld: true,
            showChars: false,
            showNotes: false,
          };
        }),

      updateWorldDraft: (patch) =>
        set((s) => {
          if (!s.worldDraft) return s;
          const merged = { ...s.worldDraft, ...patch };
          if (isWorldEntryEmpty(merged)) return { worldDraft: merged };
          return {
            worldDraft: null,
            doc: { ...s.doc, world: s.doc.world.concat(merged) },
            selWorld: merged.id,
          };
        }),

      discardWorldDraft: () =>
        set((s) => ({
          worldDraft: null,
          selWorld: s.selWorld === s.worldDraft?.id ? null : s.selWorld,
        })),

      updateWorldEntry: (id, patch) =>
        set((s) => ({
          doc: { ...s.doc, world: s.doc.world.map((w) => (w.id === id ? { ...w, ...patch } : w)) },
        })),

      deleteWorldEntry: (id) =>
        set((s) => ({
          doc: deleteWorldEntryDoc(s.doc, id),
          selWorld: s.selWorld === id ? null : s.selWorld,
        })),

      // Same rule as `archiveCharacter`: the chapters that reference this entry
      // keep referencing it, dimmed, and its own pinned refs stay pinned to it.
      reorderWorldEntry: (id, toIdx) =>
        set((s) => {
          const next = moveAmongVisible(s.doc.world, id, toIdx);
          return next === s.doc.world ? s : { doc: { ...s.doc, world: next } };
        }),

      archiveWorldEntry: (id) =>
        set((s) => ({
          doc: { ...s.doc, world: setArchived(s.doc.world, id, true) },
          selWorld: s.selWorld === id ? null : s.selWorld,
        })),

      unarchiveWorldEntry: (id) =>
        set((s) => ({
          doc: { ...s.doc, world: setArchived(s.doc.world, id, false) },
        })),

      // World-entry refs mirror chapter refs: create the shared asset, pin a link.
      addWorldRef: (wId, kind, refId) =>
        set((s) => {
          const assetId = uid("a");
          return {
            doc: {
              ...s.doc,
              assets: s.doc.assets.concat(blankAsset(assetId, kind)),
              world: s.doc.world.map((w) =>
                w.id === wId ? { ...w, refs: w.refs.concat({ id: refId ?? uid("r"), assetId }) } : w
              ),
            },
          };
        }),

      // Unlink only — the asset survives in the library.
      deleteWorldRef: (wId, refId) =>
        set((s) => ({
          doc: {
            ...s.doc,
            world: s.doc.world.map((w) =>
              w.id === wId ? { ...w, refs: w.refs.filter((r) => r.id !== refId) } : w
            ),
          },
        })),

      // Same fresh-state lookup as `updateChapterRefAsset`, for world entries.
      updateWorldRefAsset: (wId, refId, patch) =>
        set((s) => {
          const link = s.doc.world.find((w) => w.id === wId)?.refs.find((r) => r.id === refId);
          if (!link) return s;
          return {
            doc: {
              ...s.doc,
              assets: s.doc.assets.map((a) => (a.id === link.assetId ? { ...a, ...patch } : a)),
            },
          };
        }),

      reorderWorldRef: (wId, refId, toIdx) =>
        set((s) => ({
          doc: {
            ...s.doc,
            world: s.doc.world.map((w) =>
              w.id === wId ? { ...w, refs: moveById(w.refs, refId, toIdx) } : w
            ),
          },
        })),

      linkAssetToWorld: (wId, assetId) =>
        set((s) => {
          if (!s.doc.assets.some((a) => a.id === assetId)) return s;
          return {
            doc: {
              ...s.doc,
              world: s.doc.world.map((w) => {
                if (w.id !== wId) return w;
                if (w.refs.some((r) => r.assetId === assetId)) return w; // already linked
                return { ...w, refs: w.refs.concat({ id: uid("r"), assetId }) };
              }),
            },
          };
        }),

      // ---- shared assets ----
      addAsset: (kind, presetId) => {
        const id = presetId ?? uid("a");
        set((s) => ({
          doc: { ...s.doc, assets: s.doc.assets.concat(blankAsset(id, kind)) },
        }));
        return id;
      },

      updateAsset: (id, patch) =>
        set((s) => ({
          doc: { ...s.doc, assets: s.doc.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) },
        })),

      /**
       * Reorder the shared library. `toIdx` counts the *visible* (non-archived)
       * assets, because that's the list the user is dragging in — archived assets
       * keep their exact slots in the array, so archiving something never
       * silently reshuffles the library order around it.
       */
      reorderAsset: (id, toIdx) =>
        set((s) => {
          const next = moveAmongVisible(s.doc.assets, id, toIdx);
          return next === s.doc.assets ? s : { doc: { ...s.doc, assets: next } };
        }),

      /**
       * Archiving retires a note/image/to-do from the library and the link
       * picker, but leaves its pins alone — see the archive rule in `types.ts`.
       * Restoring is therefore lossless, so neither direction needs a sweep.
       */
      archiveAsset: (id) =>
        set((s) => ({ doc: { ...s.doc, assets: setArchived(s.doc.assets, id, true) } })),

      unarchiveAsset: (id) =>
        set((s) => ({ doc: { ...s.doc, assets: setArchived(s.doc.assets, id, false) } })),

      // Deleting a library asset unpins it EVERYWHERE — active board, stashed
      // versions, stashed books and their versions, and world entries — then
      // drops the asset. Missing a location would leave dangling links (the
      // same lesson SPECS §9 item 5 records for deleteCharacter).
      deleteAsset: (id) =>
        set((s) => {
          const swept = removeAssetLinks(s.doc, id);
          return { doc: { ...swept, assets: swept.assets.filter((a) => a.id !== id) } };
        }),

      // ---- drafts / versions ----
      // Each version is a standalone fork of the board: creating one deep-copies
      // the board you're reading — branching off an experiment you're in the
      // middle of is the common case, so the fork follows your eyes rather than
      // the star. Switching stashes/restores whole boards (same pattern as
      // switchBook). Edits never leak between versions.
      addDraft: (name, opts) =>
        set((s) => {
          const id = uid("d");
          const n = s.doc.drafts.length;
          const fork = cloneVersionData(activeVersionData(s.doc));
          // Structure only: the fork gets the map and none of the writing, which
          // is what makes a re-arrangement experiment free rather than something
          // that doubles the manuscript on disk to try. The counts come out with
          // the prose — `withoutProse` zeroes what was written and keeps what was
          // only ever planned.
          const chapters =
            opts?.copyProse === false ? fork.chapters.map(withoutProse) : fork.chapters;
          // Proofread marks go with the prose they point into, or not at all.
          const scope = { book: s.doc.activeBookId, draft: s.doc.activeDraftId };
          const proofread =
            opts?.copyProse === false
              ? s.doc.proofread
              : copyMarks(s.doc.proofread, scope, s.doc.proofread, { ...scope, draft: id }, Date.now());
          return {
            doc: {
              ...s.doc,
              ...(proofread ? { proofread } : {}),
              drafts: s.doc.drafts.concat({ id, name: name || `Version ${n}` }),
              activeDraftId: id,
              // The fork becomes the active board; the old active version keeps
              // the original objects in the stash.
              chapters,
              links: fork.links,
              storyNotes: fork.storyNotes,
              draftData: { ...s.doc.draftData, [s.doc.activeDraftId]: activeVersionData(s.doc) },
            },
          };
        }),

      setActiveDraft: (id) =>
        set((s) => {
          if (id === s.doc.activeDraftId || !s.doc.drafts.some((d) => d.id === id)) return s;
          const stash = { ...s.doc.draftData, [s.doc.activeDraftId]: activeVersionData(s.doc) };
          // A missing stash entry should never happen; keeping the current board
          // (old passthrough behaviour) beats showing an empty one.
          const load = stash[id] ?? activeVersionData(s.doc);
          delete stash[id];
          return {
            doc: {
              ...s.doc,
              activeDraftId: id,
              chapters: load.chapters,
              links: load.links,
              storyNotes: load.storyNotes,
              draftData: stash,
            },
            // Chapter ids survive a fork, so keep the modal open when it exists
            // in the loaded version too.
            openCh: s.openCh && load.chapters.some((c) => c.id === s.openCh) ? s.openCh : null,
          };
        }),

      renameDraft: (id, name) =>
        set((s) => ({
          doc: { ...s.doc, drafts: s.doc.drafts.map((d) => (d.id === id ? { ...d, name } : d)) },
        })),

      deleteDraft: (id) =>
        set((s) => {
          // The main version is the one that can't be deleted — whichever the
          // user has pointed `mainDraftId` at, not the seed id.
          const mainId = s.doc.mainDraftId;
          if (id === mainId) return s;
          const drafts = s.doc.drafts.filter((d) => d.id !== id);
          const draftData = { ...s.doc.draftData };
          delete draftData[id];
          if (s.doc.activeDraftId !== id) {
            return { doc: { ...s.doc, drafts, draftData } };
          }
          // Deleting the active version: fall back to the main version's board.
          const load = draftData[mainId] ?? activeVersionData(s.doc);
          delete draftData[mainId];
          return {
            doc: {
              ...s.doc,
              drafts,
              activeDraftId: mainId,
              chapters: load.chapters,
              links: load.links,
              storyNotes: load.storyNotes,
              draftData,
            },
            openCh: s.openCh && load.chapters.some((c) => c.id === s.openCh) ? s.openCh : null,
          };
        }),

      // Moving the marker only re-labels which version is canonical — no board
      // is copied or swapped, and the version you're viewing doesn't change.
      // The version losing the marker becomes an ordinary, deletable fork.
      setMainDraft: (id) =>
        set((s) =>
          s.doc.drafts.some((d) => d.id === id) ? { doc: { ...s.doc, mainDraftId: id } } : s
        ),

      // ---- ui ----
      setThemeMode: (mode) =>
        set(() => ({ themeMode: mode, theme: mode === "auto" ? autoTheme(new Date()) : mode })),
      tickAutoTheme: () =>
        set((s) => {
          if (s.themeMode !== "auto") return s;
          const theme = autoTheme(new Date());
          return theme === s.theme ? s : { theme };
        }),
      chooseScene: (choice) =>
        set((s) => {
          const out = chooseScenePrefs(
            { sceneLight: s.sceneLight, sceneDark: s.sceneDark },
            s.shufflePicks,
            s.theme,
            choice,
          );
          return { ...out.prefs, shufflePicks: out.picks };
        }),
      setView: (v) => set({ view: v }),
      setOrient: (o) => set({ timelineOrient: o }),
      setTimelinePane: (p) => set({ timelinePane: p }),
      setDragId: (id) => set({ dragId: id }),
      openChapter: (id) =>
        set((s) => {
          // Read only: opening is view state. Seeding a stored scene layout
          // would write `doc` (dropped by the guard, so the chapter wouldn't
          // open), and the map lays itself out from the width anyway.
          if (isReadOnly()) return { openCh: id, sceneArrangeN: 0, proofJump: null };
          // Lay out whichever of the two canvas sizes has no usable layout yet
          // (a pre-v6 chapter has only the expanded one; a brand-new chapter has
          // neither), estimating each mode's visible width so it fills the space
          // — ~5 columns expanded, ~3 collapsed. An existing layout is left
          // exactly as the user arranged it.
          const layout = (scenes: string[], expanded: boolean) =>
            sceneAutoArrange(
              scenes,
              0,
              sceneColumnsForWidth(scenes.length, sceneBoxWidthEstimate(expanded))
            );
          return {
            openCh: id,
            sceneArrangeN: 0,
            proofJump: null,
            doc: {
              ...s.doc,
              chapters: s.doc.chapters.map((c) => {
                if (c.id !== id) return c;
                const laidOut = (p?: Vec2[]) => !!p && p.length === c.scenes.length;
                if (laidOut(c.scenePos) && laidOut(c.scenePosCompact)) return c;
                return {
                  ...c,
                  ...(laidOut(c.scenePos) ? null : { scenePos: layout(c.scenes, true) }),
                  ...(laidOut(c.scenePosCompact) ? null : { scenePosCompact: layout(c.scenes, false) }),
                };
              }),
            },
          };
        }),
      // Opening straight onto a scene (from the timeline's scene pane, or from a
      // beat in the manuscript's rail) goes through `openChapter` so the modal's
      // per-mode scene layouts are still seeded, then leaves a one-shot marker
      // for the modal to consume.
      //
      // It forces the story map on, because landing on a scene means landing on
      // the scene canvas: the manuscript's rail is a view of the beats and has
      // nothing to focus. This is also what makes a rail beat clickable — the
      // button only has to name the scene, not know about the mode.
      openChapterAtScene: (id, index) => {
        useStore.getState().openChapter(id);
        set({ chapterMode: "map", focusScene: { chapterId: id, index } });
      },
      clearFocusScene: () => set({ focusScene: null }),
      openProofMark: (anchor) => {
        useStore.getState().openChapter(anchor.ch);
        set({ chapterMode: "manuscript", proofJump: { chId: anchor.ch, anchor } });
      },
      // Jumping to a pin can cross a book and a version boundary, so it reuses
      // `switchBook`/`setActiveDraft` rather than reaching into the doc — those
      // are the actions that stash the board being left behind. Panels close
      // through `setPanel` so their blank-draft sweep still runs.
      jumpToChapter: (bookId, draftId, chapterId) => {
        const st = useStore.getState();
        for (const key of ["showNotes", "showWorld", "showChars"] as PanelKey[]) {
          if (st[key]) st.setPanel(key, false);
        }
        if (bookId !== useStore.getState().doc.activeBookId) {
          useStore.getState().switchBook(bookId);
        }
        if (draftId && draftId !== useStore.getState().doc.activeDraftId) {
          useStore.getState().setActiveDraft(draftId);
        }
        // A pin can go stale between render and click (another version deleted,
        // say) — land on the board rather than opening a modal on nothing.
        set({ level: "book", view: "board" });
        if (useStore.getState().doc.chapters.some((c) => c.id === chapterId)) {
          useStore.getState().openChapter(chapterId);
        }
      },

      jumpToWorldEntry: (worldId) => {
        // Through setPanel so the panel being left still gets its draft sweep,
        // and so the one-panel-at-a-time rule is applied in one place.
        useStore.getState().setPanel("showWorld", true);
        set({ selWorld: worldId });
      },

      // Closing the chapter drops any note/image ref left with nothing in it.
      closeChapter: () => {
        const s = get();
        const open = s.doc.chapters.find((c) => c.id === s.openCh);
        const role = open && usesRoles(s.doc) ? roleOf(open) : null;
        if (open && role && !open.title.trim()) {
          s.editChapterText(open.id, { title: ROLE_NAMES[role] });
          rememberFilledTitle(s.doc, open.id, ROLE_NAMES[role]);
        }
        set((s) => ({ openCh: null, focusScene: null, ...(isReadOnly() ? null : prunedState(s)) }));
      },
      toggleNewMenu: () => set((s) => ({ newMenu: !s.newMenu })),
      closeNewMenu: () => set({ newMenu: false }),
      setPanel: (panel, open) =>
        set((s) => {
          const editing = EDITING_PANELS.has(panel);
          // One editing panel at a time. The scrim already makes a second one
          // unreachable by pointer (it covers the toolbar), so this is here to
          // keep the invariant true for the paths that open a panel from *inside*
          // another surface — a draft started from the chapter modal, a pin jump
          // handing off from Notes to World.
          const closeOthers =
            open && editing ? { showChars: false, showWorld: false, showNotes: false } : null;
          // Leaving an editing panel drops its untouched draft card, and sweeps
          // any record that was emptied out (or predates deferred creation).
          // Only when a panel that WAS open is now closing — re-opening the panel
          // you're already in must not throw away the draft you're typing into.
          const left = editing
            ? open
              ? EDITING_PANEL_LIST.some((k) => k !== panel && s[k])
              : s[panel]
            : false;
          return {
            ...closeOthers,
            [panel]: open,
            newMenu: false,
            ...(left ? { charDraft: null, worldDraft: null, ...(isReadOnly() ? null : prunedState(s)) } : null),
          } as Partial<StoreState>;
        }),
      toggleScenesCollapsed: () => set((s) => ({ scenesCollapsed: !s.scenesCollapsed })),

      // Passing the tab that is already open closes it, so one control both
      // shows and hides — the behaviour the collapsible sections had.
      setChapterTab: (tab) => set((s) => ({ chapterTab: s.chapterTab === tab ? null : tab })),
      setChapterMode: (mode) => set({ chapterMode: mode }),
      toggleTextarea: (key) =>
        set((s) => ({
          textareaExpanded: { ...s.textareaExpanded, [key]: !s.textareaExpanded[key] },
        })),
      setBeatRailHidden: (hidden) => set({ beatRailHidden: hidden }),
      selectChar: (id) => set((s) => ({ selChar: s.selChar === id ? null : id })),
      selectWorld: (id) => set((s) => ({ selWorld: s.selWorld === id ? null : id })),
      selectBook: (id) => set((s) => ({ selBook: s.selBook === id ? null : id })),
      openLightbox: (src) => set({ lightbox: src }),
      closeLightbox: () => set({ lightbox: null }),

      // ---- onboarding ----
      //
      // All three are reached from the one screen that shows when the app
      // doesn't think there is a document. `keepCurrent` is the answer when it
      // is wrong about that — and the whole point of the load lock is that it
      // can be. The other two replace the open document outright, so they go
      // through `guardReplace`: on a genuine first launch the doc is still the
      // untouched default and it waves them through, and otherwise the confirm
      // is what stands between a bad load and a lost manuscript.
      keepCurrent: () => set({ onboarded: true, level: "book", view: "board" }),
      useSample: () =>
        guardReplace(get, "Replace the open project with the sample story?", () =>
          set((s) => {
            // The sample ships on a fixed 4-column arrange (data/sampleStory.ts).
            // Lay it out again on load with the same auto-arrange the toolbar
            // button uses, sized to *this* window, so it opens as a map that
            // fills the screen.
            //
            // Bumping `arrangeN` is also what makes the Board fit the result to
            // the screen (see its arrange effect), so this needs no camera work.
            const cols = bestColumns(sampleStory.chapters.length, s.boardW, s.boardH);
            const { chapters, arrangeN } = autoArrange(sampleStory.chapters, s.arrangeN, cols);

            // "Alt ending" is a standalone fork of this same board, so it takes
            // the same positions: switching versions compares two endings, and
            // it shouldn't rearrange the map underneath that comparison.
            const placed = new Map(chapters.map((c) => [c.id, c]));
            const draftData = Object.fromEntries(
              Object.entries(sampleStory.draftData).map(([id, v]) => [
                id,
                {
                  ...v,
                  chapters: v.chapters.map((c) => {
                    const p = placed.get(c.id);
                    return p ? { ...c, x: p.x, y: p.y, rot: p.rot } : c;
                  }),
                },
              ])
            );

            return {
              doc: { ...sampleStory, chapters, draftData },
              arrangeN,
              onboarded: true,
              level: "book",
              view: "board",
            };
          })
        ),
      startFresh: () =>
        guardReplace(get, "Start a new, empty project?", () =>
          set((s) => ({
            doc: withKindsDefault(withAuthor(emptyStory(), s.authorDefault), s.relationshipKindsDefault),
            onboarded: true,
            level: "book",
            view: "board",
            openCh: null,
            // A single piece or a book: the New project chooser asks, and a
            // book goes on to the templates from there.
            showNewBook: true,
            showTemplates: false,
          }))
        ),
      };
    },
    {
      name: "estoria:store:v1",
      version: SCHEMA_VERSION,
      storage: zustandStorage,
      partialize: (s) => ({
        doc: s.doc,
        projectStash: s.projectStash,
        theme: s.theme,
        // themeMode, sceneLight, sceneDark; never the Shuffle picks (lib/look.ts).
        ...lookPrefsToStore(s),
        authorDefault: s.authorDefault,
        relationshipKindsDefault: s.relationshipKindsDefault,
        charsView: s.charsView,
        view: s.view,
        timelineOrient: s.timelineOrient,
        timelinePane: s.timelinePane,
        onboarded: s.onboarded,
        scenesCollapsed: s.scenesCollapsed,
        chapterTab: s.chapterTab,
        chapterMode: s.chapterMode,
        textareaExpanded: s.textareaExpanded,
        beatRailHidden: s.beatRailHidden,
        countUnit: s.countUnit,
      }),
      // zustand's default merge (stored state over the defaults), less the
      // retired prefs.
      merge: (persisted, current) => {
        const p = { ...((persisted as Record<string, unknown> | undefined) ?? {}) };
        for (const k of RETIRED_PREFS) delete p[k];
        // The look prefs are read back defensively (see readLookPrefs). Under
        // Auto the stored theme may be stale (a reload across 6:00 or 18:00),
        // so the clock decides it before the first paint.
        const look = readLookPrefs(p);
        // Read defensively, like the look prefs: anything but "pages" is words.
        p.countUnit = p.countUnit === "pages" ? "pages" : "words";
        const merged = { ...current, ...p, ...look } as StoreState;
        return look.themeMode === "auto" ? { ...merged, theme: autoTheme(new Date()) } : merged;
      },
      // A library stored under an older schema was converted as it was read, one
      // project at a time, so that one that fails is set aside (`wholeDoc` in
      // store/persistence.ts). Passing through here is what has it saved again.
      migrate: (persisted) => persisted as never,
    }
  )
);

// Saving merges with what other tabs of this browser saved (store/persistence.ts).
bindStore({
  read: () => useStore.getState() as unknown as PersistedShape,
  adopt: (next) => useStore.getState().adoptLibrary(next),
  touch: () => useStore.setState({}),
});

onTabNotice((tabNotice) => useStore.setState({ tabNotice }));

// Persist reads the store back asynchronously (see store/hydration.ts). Both
// lines are needed: the callback for the normal case, and the check for the
// race where hydration finished before this module got here.
useStore.persist.onFinishHydration(() => {
  markHydrated();
  afterLoad();
});
if (useStore.persist.hasHydrated()) markHydrated();

// Read only's window-only arrangement (lib/tempArrange.ts) belongs to one
// project and book in one Read only session: drop it when any of those change.
// Filled-in titles are remembered for one project at a time.
useStore.subscribe((s, prev) => {
  if (s.doc.id !== prev.doc.id) forgetFilledTitles();
});

useStore.subscribe((s, prev) => {
  if (s.tempLayout && (s.doc.id !== prev.doc.id || s.doc.activeBookId !== prev.doc.activeBookId)) {
    useStore.setState({ tempLayout: null, tempNoteDismissed: false });
  }
});
let stopWatchingReadOnly: (() => void) | null = null;
/** Clear the window-only arrangement when Read only goes off (re-callable: tests reset the listeners). */
export function watchReadOnlyForTempLayout(): void {
  stopWatchingReadOnly?.();
  stopWatchingReadOnly = subscribeReadOnly(() => {
    if (!isReadOnly() && useStore.getState().tempLayout) useStore.setState({ tempLayout: null, tempNoteDismissed: false });
  });
}
watchReadOnlyForTempLayout();

/**
 * THE way to read card positions for display and hit-testing: the chapters of
 * the open book with this window's temporary arrangement applied when one is
 * active (Read only), else exactly `doc.chapters`.
 */
export const selectLayoutChapters = (s: StoreState): Chapter[] =>
  layoutChapters(s.doc.chapters, s.tempLayout, s.doc.id, s.doc.activeBookId);
/** The same for the series map's books. */
export const selectLayoutBooks = (s: StoreState): BookMeta[] =>
  layoutBooks(s.doc.books, s.tempLayout, s.doc.id);
