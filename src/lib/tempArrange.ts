import type { Chapter, BookMeta } from "@/types";
import { autoArrange, bookAutoArrange } from "@/lib/layout";

/**
 * Window-only auto-arrange for Read only (docs/SPECS.md, "Read only").
 *
 * In Read only the project can't change, but Auto-arrange still works on this
 * window: it lays the cards out and keeps the result as view state OUTSIDE the
 * project (`tempLayout` in the store). It is never saved, never persisted and
 * never reaches the file. The layout is derived: it is re-run on the current
 * project whenever the project changes, so a pulled chapter gets a place too.
 */

/** Every user-facing string of this feature, in one place. No em dashes. */
export const TEMP_ARRANGE_COPY = {
  note: "Arranged in this window only. Your saved layout is unchanged.",
  action: "Show saved layout",
  tooltip: "Auto-arrange this window only (not saved)",
} as const;

/** What the window remembers: enough to re-run the arrange, not the positions. */
export interface TempLayout {
  kind: "board" | "series";
  /** How many times Auto-arrange has been clicked in this window (cycles the jitter). */
  n: number;
  /** Columns, fixed when the click happened so a resize doesn't reshuffle. */
  cols: number;
  /** The project (and, on the board, the book) it was made for. */
  docId: string;
  bookId: string;
}

let lastC: { chapters: Chapter[]; t: TempLayout; out: Chapter[] } | null = null;
let lastB: { books: BookMeta[]; t: TempLayout; out: BookMeta[] } | null = null;

/** Is this arrangement for the board of this book? */
export function appliesToBoard(t: TempLayout | null, docId: string, bookId: string): t is TempLayout {
  return !!t && t.kind === "board" && t.docId === docId && t.bookId === bookId;
}
export function appliesToSeries(t: TempLayout | null, docId: string): t is TempLayout {
  return !!t && t.kind === "series" && t.docId === docId;
}

/**
 * The chapters with this window's positions (x, y, rot) when an arrangement is
 * active for them, else the very same array. Cached on identity so selectors
 * stay stable between renders.
 */
export function layoutChapters(chapters: Chapter[], t: TempLayout | null, docId: string, bookId: string): Chapter[] {
  if (!appliesToBoard(t, docId, bookId)) return chapters;
  if (lastC && lastC.chapters === chapters && lastC.t === t) return lastC.out;
  const out = autoArrange(chapters, Math.max(0, t.n - 1), t.cols).chapters;
  lastC = { chapters, t, out };
  return out;
}

/** The same for the series map's books. */
export function layoutBooks(books: BookMeta[], t: TempLayout | null, docId: string): BookMeta[] {
  if (!appliesToSeries(t, docId)) return books;
  if (lastB && lastB.books === books && lastB.t === t) return lastB.out;
  const out = bookAutoArrange(books, t.cols);
  lastB = { books, t, out };
  return out;
}

/**
 * Does the active arrangement apply to what this window is showing? `onSeriesMap`
 * is the series map; otherwise the open book's board (view "board").
 */
export function tempLayoutShown(
  t: TempLayout | null,
  docId: string,
  bookId: string,
  onSeriesMap: boolean,
  view: string
): boolean {
  if (onSeriesMap) return appliesToSeries(t, docId);
  return view === "board" && appliesToBoard(t, docId, bookId);
}
