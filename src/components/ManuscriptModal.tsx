import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@/store/useStore";
import { flushNow } from "@/store/persistence";
import { Scrim, stop, CloseButton } from "@/components/ui/Overlay";
import { ChapterMetaRow, ChapterModeTabs } from "@/components/ChapterMeta";
import { countWords, scanBlocks, shortCount } from "@/lib/manuscript";
import { ProseChapter, PageMarkerFace } from "@/components/ProsePane";
import { Slot, useCountUnit, useSettled } from "@/components/ui/CountSwap";
import {
  bookPages,
  layoutChapter,
  markerSlots,
  pageAt,
  pagesBefore,
  shownPage,
  uncountedHeading,
  type PageMark,
} from "@/lib/pages";
import type { Chapter } from "@/types";
import { isAnthology, pieceLineBreaks, pieceNouns } from "@/lib/anthology";
import type { ReactNode } from "react";

/**
 * Manuscript mode — the writing pane, with the chapter's beats in a rail beside
 * it. One of the chapter's two modals; the other is `ChapterDetail`, and
 * `ChapterModal` decides which one you get.
 *
 * The point of the feature is not the editor. Any text box can hold prose; what
 * no writing app can do is show you the beats you planned while you draft them,
 * because no writing app has the beats. So the editor is deliberately plain —
 * one textarea, markdown, no formatting toolbar — and the beats beside it are
 * the part that is worth building.
 *
 * **Why this is a modal and not a section of the chapter modal.** It was a
 * section, and a writing surface and a planning surface competing for one
 * scrolling column produced four separate complaints that all had one cause:
 * beat cards too tall, the controls scrolling out of reach, an empty sheet
 * making the modal scroll with no visible scrollbar, and moving between the
 * canvas and the prose feeling messy. Each was patched; the cause was not. The
 * shapes that fix it are here and are worth not undoing:
 *
 *  - **The modal is a fixed height** (the whole window less a 16px margin; it
 *    was `h-[92vh]` collapsed until 2026-11-26), not a maximum. An empty chapter and a finished one
 *    are the same size, so nothing reflows under you and there is no page
 *    scroll for a scrollbar to go missing from.
 *  - **The rail and the prose scroll side by side**, not nested. Neither needs
 *    to be sticky, which is what removes all three sticky layers at once.
 *  - **The rail's cards may grow downwards.** The horizontal strip's could not:
 *    a card that grew down made the guide as tall as its wordiest beat and
 *    pushed the writing off the screen. A rail has the room, so a beat at the
 *    200-character cap shows whole rather than in one of three width steps.
 *    It also folds to a slim strip (`beatRailHidden`) when the prose wants the
 *    room, which is why the mode tabs are not on it.
 *
 * **The beats are a guide, not a structure the prose has to satisfy.** An
 * earlier version bound them together with `***` scene breaks, tracked which
 * beat the caret was in, and raised a drift bar whenever the two disagreed. It
 * was dropped: see the note at the top of `lib/manuscript.ts` for why, and what
 * went with it.
 */

/** The rail's width. Enough for a beat at the 200-character cap in a few lines. */
const RAIL_W = 284;

/**
 * `page` is a single piece: the writing surface fills the window under the
 * toolbar rather than floating over a board, and the chrome that only means
 * something for a chapter among chapters (number, arrows, close) is not drawn.
 */
export function ManuscriptModal({ ch, page = false }: { ch: Chapter; page?: boolean }) {
  const doc = useStore((s) => s.doc);
  const setProjectTitle = useStore((s) => s.setProjectTitle);
  const setDocLineBreaks = useStore((s) => s.setKeepLineBreaks);
  const setChapterLineBreaks = useStore((s) => s.setChapterLineBreaks);
  // In an anthology the title, and the line breaks, are this piece's own.
  const anth = isAnthology(doc);
  const titleIsProject = page && !anth;
  const keepLines = pieceLineBreaks(doc, ch);
  const setKeepLineBreaks = (keep: boolean) => (anth ? setChapterLineBreaks(ch.id, keep) : setDocLineBreaks(keep));
  const closeChapter = useStore((s) => s.closeChapter);
  const openChapter = useStore((s) => s.openChapter);
  const editChapterText = useStore((s) => s.editChapterText);
  const setManuscript = useStore((s) => s.setManuscript);
  const railHidden = useStore((s) => s.beatRailHidden);

  const taRef = useRef<HTMLTextAreaElement>(null);

  /**
   * Edit / View. Local, and always starts on Edit: unlike the mode itself, this
   * one has a wrong side to land on — opening the manuscript unable to type
   * because a previous session left it in View is a trap, not a preference.
   */
  const [view, setView] = useState<"edit" | "read">("edit");

  const text = ch.manuscript ?? "";
  // Memoized because this component re-renders on every keystroke and the count
  // is a full regex sweep of the chapter: 3.3ms on a 10k-word chapter, spent
  // again for each character typed into it.
  const proseWords = useMemo(() => (text ? countWords(text) : 0), [text]);
  // Lines, for writing that keeps its line breaks: a poem is measured in them.
  const proseLines = useMemo(
    () => (keepLines && text ? text.split("\n").filter((l) => l.trim()).length : 0),
    [keepLines, text]
  );

  /**
   * Words in whatever is highlighted right now, for the chip beside the total.
   *
   * One `selectionchange` listener covers both halves of the sheet, because the
   * two halves report a selection differently: a textarea's is its own
   * `selectionStart`/`selectionEnd` (the document selection does not reach
   * inside one), and reading mode's is the window selection — but only when it
   * lives inside the prose, or highlighting the chapter title or a beat in the
   * rail would count as manuscript.
   *
   * Counted with `countWords` like every other number in the app, so half a
   * paragraph of `**bold**` does not read longer than it is.
   */
  const readRef = useRef<HTMLDivElement>(null);
  const [selWords, setSelWords] = useState(0);
  // Where the caret is, for the status bar's "Page 2 of 4" in Edit. Only
  // followed while pages are showing, so with them off a caret move renders
  // nothing (`trackCaret` is set below, once the page setup is read).
  const [caret, setCaret] = useState(0);
  const trackCaret = useRef(false);
  useEffect(() => {
    const read = () => {
      const ta = taRef.current;
      if (ta && document.activeElement === ta) {
        const { selectionStart: a, selectionEnd: b } = ta;
        const picked = a === b ? "" : ta.value.slice(a, b);
        setSelWords(picked ? countWords(picked) : 0);
        if (trackCaret.current) setCaret(b);
        return;
      }
      const sel = window.getSelection();
      const inProse =
        !!sel && !sel.isCollapsed && !!sel.anchorNode && !!readRef.current?.contains(sel.anchorNode);
      const picked = inProse ? sel.toString() : "";
      setSelWords(picked ? countWords(picked) : 0);
    };
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, []);
  // A selection belongs to the text it was made in. Changing chapter or side of
  // the toggle would otherwise leave a count standing with nothing lit under it.
  useEffect(() => setSelWords(0), [ch.id, view]);

  /*
   * Pages (`lib/pages.ts`): the chapter's estimated pages, where it starts in
   * the book, and its page markers, all from the one estimator. Nothing is
   * computed with page details off, and every page addition below is gated on
   * the same switch, so the sheet is then exactly as it was.
   */
  const { setup, unit } = useCountUnit();
  const caretOn = setup.show && view === "edit";
  trackCaret.current = caretOn;
  // Turned on (pages shown in Edit, or page details switched on): read where
  // the caret already is, so the status bar is right before it next moves.
  useEffect(() => {
    if (caretOn && taRef.current) setCaret(taRef.current.selectionEnd);
  }, [caretOn, ch.id]);
  // In Edit, laid out from the text as of the last pause in typing
  // (`useSettled`), not on every keystroke; another chapter takes effect at
  // once. In View nothing is typed, so the text is used as it is: the markers
  // then index exactly the text `ProseChapter` renders (`ch.manuscript`, which
  // `text` is), never a copy a keystroke behind it.
  const pageText = useSettled(text, setup.show && view === "edit", ch.id);
  const pageChapters = useSettled(doc.chapters, setup.show, ch.id);
  const layout = useMemo(
    () => (setup.show && pageText.trim() ? layoutChapter(pageText, setup.preset, keepLines, ch.id) : null),
    [setup.show, setup.preset, pageText, keepLines, ch.id]
  );
  const book = useMemo(
    () =>
      setup.show
        ? bookPages({ form: doc.form, chapters: pageChapters, keepLineBreaks: doc.keepLineBreaks }, setup.preset)
        : null,
    [setup.show, setup.preset, pageChapters, doc.form, doc.keepLineBreaks]
  );
  const before = book ? pagesBefore({ form: doc.form, chapters: pageChapters }, book, ch.id) : 0;
  // A piece the count hasn't reached yet may open a section: its heading page.
  const headingAdds = book ? uncountedHeading({ form: doc.form, chapters: pageChapters }, book, ch.id).adds : 0;
  const offset = setup.numbering === "book" ? before : 0;
  const markers = useMemo(() => (layout ? markerSlots(pageText, layout) : undefined), [layout, pageText]);
  // The page at the top of View's scroll, read off the markers drawn there.
  const [topPage, setTopPage] = useState(1);
  useEffect(() => setTopPage(1), [ch.id, view]);
  const onReadScroll = () => {
    const box = readRef.current;
    if (!box || !layout) return;
    const top = box.getBoundingClientRect().top;
    let p = 1;
    box.querySelectorAll<HTMLElement>("[data-page]").forEach((el) => {
      if (el.getBoundingClientRect().top - top <= 8) p = Number(el.dataset.page);
    });
    setTopPage(p);
  };
  const wordsReading =
    `${proseWords.toLocaleString()} ${proseWords === 1 ? "word" : "words"}` +
    (ch.target ? ` of ${ch.target.toLocaleString()}` : "") +
    (keepLines ? ` · ${proseLines.toLocaleString()} ${proseLines === 1 ? "line" : "lines"}` : "");
  const herePage = view === "read" ? topPage : layout ? pageAt(layout.starts, caret) : 1;
  const pagesReading = !layout
    ? "0 pages"
    : setup.numbering === "book"
      ? `Page ${shownPage(herePage, before, "book")} of ${(
          (book?.total ?? 0) -
          (book?.chapters.get(ch.id)?.pages ?? 0) +
          headingAdds +
          layout.pages
        ).toLocaleString()}`
      : `Page ${herePage} of ${layout.pages}`;

  // Leaving a chapter forces the prose out, and so does leaving for the story
  // map: the chapter you just left is the one nobody is going to notice losing.
  useEffect(() => flushNow, [ch.id]);

  /**
   * Land in the text, at the end of it. The surface exists to be written in,
   * and the alternative is a writer who has to click before they can type.
   * The caret goes to the end rather than the start because opening a chapter
   * you have already written means carrying on from where it stops, not
   * typing into the front of your first sentence. Re-runs per chapter so the
   * prev/next arrows keep the caret where it is wanted, and per view so
   * switching back from View is not a dead end.
   */
  useEffect(() => {
    if (view !== "edit") return;
    const ta = taRef.current;
    if (!ta) return;
    ta.focus();
    // Read the live value, not `text`: this runs on the same tick the
    // textarea mounts with the chapter's prose, and the end is wherever that
    // ends. Setting the selection alone does not always scroll the caret into
    // view, so the scroll is explicit.
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.scrollTop = ta.scrollHeight;
  }, [ch.id, view]);

  /**
   * `Cmd+S` does not save — saving is automatic — but it must not do *nothing*
   * either. Writers press it reflexively, and silence reads as failure, so it
   * forces everything out to disk now and says so.
   */
  const [confirmed, setConfirmed] = useState(false);
  const confirmTimer = useRef<number | null>(null);
  useEffect(() => () => void (confirmTimer.current && clearTimeout(confirmTimer.current)), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s")) return;
      e.preventDefault();
      flushNow();
      setConfirmed(true);
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      confirmTimer.current = window.setTimeout(() => setConfirmed(false), 1800);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A single click on a card opens this modal, so the second click of a
  // double-click lands on the backdrop that just appeared. The same 400ms guard
  // the story map modal has, for the same habit.
  const openedAt = useRef(0);
  useEffect(() => {
    openedAt.current = Date.now();
  }, [ch.id]);
  const closeFromScrim = () => {
    if (Date.now() - openedAt.current < 400) return;
    closeChapter();
  };

  const chIdx = doc.chapters.findIndex((c) => c.id === ch.id);
  const prevCh = chIdx > 0 ? doc.chapters[chIdx - 1] : null;
  const nextCh = chIdx >= 0 && chIdx < doc.chapters.length - 1 ? doc.chapters[chIdx + 1] : null;

  const draftId = doc.activeDraftId;
  const draftName = doc.drafts.find((d) => d.id === draftId)?.name ?? "Main draft";

  return (
    <Shell page={page} onClose={closeFromScrim}>
      <div
        onMouseDown={stop}
        // A fixed height, not a maximum. See the note at the top of the file:
        // sizing to the content is what made an empty chapter scroll. A piece
        // takes the height the page gives it, for the same reason, and so does
        // a chapter, which fills the window as a piece fills the page (always,
        // since 2026-11-26: the 980px collapsed size and its toggle are gone).
        className={
          page
            ? "scene-sheet flex min-h-0 flex-1 flex-col overflow-hidden bg-panel"
            : "flex flex-col overflow-hidden rounded-2xl border border-rule bg-panel shadow-[0_30px_90px_rgba(0,0,0,0.5)] min-w-0 flex-1"
        }
      >
        {/* Header. Not sticky, because nothing scrolls past it: the modal itself
            does not scroll, only the two columns below do.
            A grid so the meta line can run under the buttons as well as the
            title: inside the title's column it stopped where the buttons began,
            and the folded rail's tabs wrapped to a line of their own beside
            plenty of empty header. */}
        <div
          className={`scene-sheet-head grid shrink-0 items-start gap-x-[14px] border-b border-rule bg-panel px-[26px] py-[22px] ${
            page ? "grid-cols-[minmax(240px,1fr)_auto]" : "grid-cols-[auto_minmax(240px,1fr)_auto]"
          }`}
        >
          {!page && (
            <span className="mt-[6px] rounded-[7px] bg-ink px-[9px] py-[4px] font-mono text-[13px] font-semibold text-bg">
              {String(ch.num).padStart(2, "0")}
            </span>
          )}
          {/* A floor under the title (the 240px in the grid), so a crowded
              header wraps its buttons rather than clipping the chapter name. */}
          <div className="min-w-0">
            <input
              value={titleIsProject ? doc.projectTitle : ch.title}
              onChange={(e) =>
                titleIsProject ? setProjectTitle(e.target.value) : editChapterText(ch.id, { title: e.target.value })
              }
              placeholder={page ? "Title" : "Chapter title"}
              className="w-full bg-transparent font-serif text-[24px] font-semibold leading-tight text-ink outline-none placeholder:text-faint"
            />
            {draftId !== doc.mainDraftId && (
              <div className="mt-[4px] text-[10.5px] font-semibold uppercase tracking-wide text-but">
                Editing {draftName} · changes stay in this version
              </div>
            )}
          </div>
          {/* Wraps rather than squeezing the title in a narrow window. */}
          <div className="flex flex-wrap items-center justify-end gap-[6px]">
            {confirmed && (
              <span
                className="mr-[2px] rounded-full px-[8px] py-[2px] text-[10px] font-semibold uppercase tracking-wide"
                style={{ color: "var(--therefore)", border: "1px solid var(--therefore)" }}
              >
                Saved
              </span>
            )}
            {!page && (
            <>
            {/* One unit, so a wrapping header never splits the arrows apart. */}
            <div className="flex items-center gap-[6px]">
            <button
              onClick={() => prevCh && openChapter(prevCh.id)}
              disabled={!prevCh}
              title={prevCh ? `Previous chapter · ${prevCh.title}` : "No previous chapter"}
              className="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-rule bg-card text-[16px] font-medium text-ink hover:border-faint disabled:cursor-default disabled:opacity-40 disabled:hover:border-rule"
            >
              ‹
            </button>
            <button
              onClick={() => nextCh && openChapter(nextCh.id)}
              disabled={!nextCh}
              title={nextCh ? `Next chapter · ${nextCh.title}` : "No next chapter"}
              className="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-rule bg-card text-[16px] font-medium text-ink hover:border-faint disabled:cursor-default disabled:opacity-40 disabled:hover:border-rule"
            >
              ›
            </button>
            <CloseButton onClick={closeChapter} />
            </div>
            </>
            )}
          </div>
          {/* Drafting sheds the planning chrome: the summary and the act
              stepper are things you set once, so neither is here. The words
              chip and the status are the two you watch while writing, and they
              come with the shared row.
              The row also carries the mode tabs, after the status, and the
              controls for the page itself (Edit / View, the size) at its right
              end, so the line above is only the chapter's name and the way
              between chapters. The tabs live here rather than at the head of
              the beat rail so they stay put when the rail is folded. */}
          <div className={page ? "col-span-2" : "col-span-2 col-start-2"}>
            <ChapterMetaRow
              ch={ch}
              trail={
                <>
                  <ChapterModeTabs />
                  <div className="ml-auto flex items-center gap-[6px]">
                    <SheetViewToggle view={view} onChange={setView} />
                  </div>
                </>
              }
            />
          </div>
        </div>

        {/* Rail beside prose, each scrolling on its own. `min-h-0` on both is
            what lets a flex child scroll rather than grow the row. */}
        <div className="flex min-h-0 flex-1">
          {railHidden ? <FoldedRail count={ch.scenes.length} ch={ch} /> : <BeatRail ch={ch} />}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {view === "read" ? (
              <div
                ref={readRef}
                data-print-root
                onScroll={layout ? onReadScroll : undefined}
                className="min-h-0 flex-1 overflow-y-auto px-[clamp(20px,4%,56px)] py-[26px]"
              >
                <ProseChapter ch={ch} maxWidth={page ? 720 : "none"} markers={markers} pageOffset={offset} />
              </div>
            ) : (
              // A box for the page markers to sit in behind the textarea, which
              // keeps its own size and stays the real input.
              <div className="relative flex min-h-0 flex-1 flex-col">
              <textarea
                ref={taRef}
                value={text}
                onChange={(e) => setManuscript(ch.id, e.target.value)}
                // Write-through on blur. The prose debounce is short, but "I
                // stopped typing and clicked away" is the moment a writer
                // assumes their words are safe, and it costs nothing to make
                // that true.
                onBlur={flushNow}
                spellCheck
                placeholder={
                  page
                    ? "Write it here. Markdown works: **bold**, *italic*, # heading."
                    : "Write the chapter here. Markdown works: **bold**, *italic*, # heading."
                }
                className="relative z-[1] min-h-0 w-full flex-1 resize-none bg-transparent px-[clamp(20px,4%,56px)] py-[26px] font-serif text-[15.5px] leading-[1.8] text-ink outline-none placeholder:text-faint"
              />
              {/* After the textarea, so its ref is attached before the layer's
                  layout effect reads it (refs attach in tree order). Stacked
                  behind it by z-index. */}
              {layout && markers && (
                <EditPageMarkers taRef={taRef} text={text} markers={markers} offset={offset} />
              )}
              </div>
            )}
            {/* Counted off the prose in front of you, so it moves as you type.
                The chip in the header is the saved cache, which follows on the
                save rhythm; a writer watching a target wants the live one. The
                selection count sits to its left and appears only while
                something is highlighted — this bar is thin enough already. */}
            <div className="flex shrink-0 items-center justify-end gap-[9px] border-t border-rule px-[clamp(20px,4%,56px)] py-[7px] font-mono text-[10.5px] font-medium text-faint">
              {/* Markdown joins single line breaks into the paragraph, which is
                  right for prose and wrong for a poem. On by default for a poem;
                  any piece or book can turn it on. */}
              <button
                onClick={() => setKeepLineBreaks(!keepLines)}
                title={
                  keepLines
                    ? "Line breaks are kept as typed, in View and in exports"
                    : "Single line breaks join into the paragraph, as markdown does"
                }
                className="mr-auto flex items-center gap-[6px] font-sans text-[11px] font-medium text-soft hover:text-ink"
              >
                <span
                  className="relative h-[14px] w-[24px] rounded-full transition-colors"
                  style={{ background: keepLines ? "var(--therefore)" : "var(--line)" }}
                >
                  <span
                    className="absolute top-[2px] h-[10px] w-[10px] rounded-full bg-card transition-[left]"
                    style={{ left: keepLines ? 12 : 2 }}
                  />
                </span>
                Keep line breaks
              </button>
              {selWords > 0 && (
                <span className="rounded-full border border-rule px-[7px] py-[1px]">
                  {selWords.toLocaleString()} {selWords === 1 ? "word" : "words"} selected
                </span>
              )}
              {/* In pages, the page you're on and nothing else (no target, no
                  selection pages). A right-aligned slot as wide as the wider
                  reading, so the selection chip to its left holds still. */}
              {setup.show ? (
                <Slot on={unit === "pages" ? 1 : 0} align="end">
                  {[wordsReading, pagesReading]}
                </Slot>
              ) : (
                <span>{wordsReading}</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </Shell>
  );
}

/**
 * Page markers in Edit: the same hairline and "p. N" as View, in the blank line
 * between two paragraphs, drawn on a layer behind the textarea (which is
 * transparent, so the layer shows through, and stays the real input: caret,
 * selection, spellcheck and IME are untouched).
 *
 * A textarea can't hold markup, so a hidden **mirror** lays the same text out
 * with the textarea's own computed typography and width; an empty span at each
 * marked paragraph's start gives that line's top. The layer moves with the
 * textarea's scroll by one transform. Re-measured off the keystroke path
 * (150ms after typing stops), on resize (the rail folding, the window), and
 * once the fonts have loaded. A drift check compares the mirror's height with
 * the textarea's and measures again on the next frame if they disagree.
 * (docs/pagecount/mockup/NOTES.md, "Inline markers over a textarea".)
 */
function EditPageMarkers({
  taRef,
  text,
  markers,
  offset,
}: {
  taRef: React.RefObject<HTMLTextAreaElement | null>;
  text: string;
  markers: Map<number, PageMark[]>;
  offset: number;
}) {
  const mirrorRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [marks, setMarks] = useState<{ y: number; label: number }[]>([]);
  const [edges, setEdges] = useState({ left: 0, right: 0 });

  const measure = useRef<() => void>(() => {});
  measure.current = () => {
    const ta = taRef.current;
    const mirror = mirrorRef.current;
    if (!ta || !mirror) return;
    const cs = getComputedStyle(ta);
    const m = mirror.style;
    for (const p of [
      "fontFamily",
      "fontSize",
      "fontWeight",
      "fontStyle",
      "fontKerning",
      "fontFeatureSettings",
      "fontVariantLigatures",
      "lineHeight",
      "letterSpacing",
      "wordSpacing",
      "textTransform",
      "tabSize",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
    ] as const) {
      (m as unknown as Record<string, string>)[p] = cs[p];
    }
    // clientWidth leaves the scrollbar out, as the textarea's text does.
    m.width = `${ta.clientWidth}px`;

    const spans = scanBlocks(text);
    // Where each mark goes in the text: a paragraph's start, or for a break
    // inside a long paragraph, the start of the line it falls on.
    const points = [...markers.entries()]
      .flatMap(([k, list]) =>
        list.map((m) => ({ at: m.inside ? m.offset : spans[k]?.start, inside: m.inside, label: m.page + offset }))
      )
      .filter((p): p is { at: number; inside: boolean; label: number } => p.at != null && p.at <= text.length)
      .sort((a, b) => a.at - b.at);
    mirror.textContent = "";
    let prev = 0;
    points.forEach((p, i) => {
      mirror.append(text.slice(prev, p.at));
      const s = document.createElement("span");
      s.dataset.i = String(i);
      mirror.append(s);
      prev = p.at;
    });
    // The trailing newline gives a last empty line its height, as the textarea does.
    mirror.append(`${text.slice(prev)}\n`);

    const lh = parseFloat(cs.lineHeight) || 0;
    const next: { y: number; label: number }[] = [];
    mirror.querySelectorAll<HTMLSpanElement>("span[data-i]").forEach((s) => {
      const p = points[Number(s.dataset.i)];
      if (p.inside) {
        // Inside a paragraph: on the boundary above the line, in the leading
        // between two lines of text (the span's middle is its line's middle).
        next.push({ y: s.offsetTop + s.offsetHeight / 2 - lh / 2, label: p.label });
        return;
      }
      // In markdown's blank line above the paragraph when there is one, so the
      // marker sits in empty space and never crosses text.
      const blankAbove = text.slice(Math.max(0, p.at - 2), p.at) === "\n\n";
      next.push({ y: s.offsetTop - (blankAbove ? lh / 2 : 0), label: p.label });
    });
    setMarks(next);
    setEdges({
      left: parseFloat(cs.paddingLeft) || 0,
      right: (parseFloat(cs.paddingRight) || 0) + (ta.offsetWidth - ta.clientWidth),
    });
    if (layerRef.current) layerRef.current.style.transform = `translateY(${-ta.scrollTop}px)`;
    // Drift: if the mirror's height disagrees with the textarea's, something
    // (a font arriving, a scrollbar appearing) moved; measure once more.
    if (Math.abs(mirror.scrollHeight - ta.scrollHeight) > 2 && ta.scrollHeight > ta.clientHeight) {
      requestAnimationFrame(() => measure.current());
    }
  };

  // Off the keystroke path: the estimate only moves at paragraph scale.
  useEffect(() => {
    const t = window.setTimeout(() => measure.current(), 150);
    return () => clearTimeout(t);
  }, [text, markers, offset]);

  useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    measure.current();
    const onScroll = () => {
      if (layerRef.current) layerRef.current.style.transform = `translateY(${-ta.scrollTop}px)`;
    };
    ta.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(() => measure.current());
    ro.observe(ta);
    let live = true;
    document.fonts?.ready.then(() => live && measure.current());
    return () => {
      live = false;
      ta.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, [taRef]);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      <div
        ref={mirrorRef}
        className="invisible absolute left-0 top-0 box-border whitespace-pre-wrap [overflow-wrap:break-word]"
      />
      <div ref={layerRef} className="absolute inset-x-0 top-0">
        {marks.map((mk) => (
          <div
            key={mk.label}
            className="absolute flex h-0 items-center gap-[10px]"
            style={{ top: mk.y, left: edges.left, right: edges.right }}
          >
            <PageMarkerFace label={mk.label} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** A modal over the board, or, for a single piece, the page itself. */
function Shell({
  page,
  onClose,
  children,
}: {
  page: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  if (page) return <div className="flex min-h-0 flex-1 flex-col">{children}</div>;
  return (
    <Scrim onClose={onClose} z={50} center fill>
      {children}
    </Scrim>
  );
}

/**
 * The beats, as a guide, down the left.
 *
 * A rail rather than the strip this replaced. The strip had to be sticky (the
 * whole feature is *seeing your beats while you draft*, and a beat that scrolls
 * away the moment you start writing is the feature not happening) and its cards
 * had to keep a fixed height and grow sideways, or the guide became as tall as
 * its wordiest beat. A column beside the prose needs neither rule: it is always
 * on screen because it never scrolls with the text, and it has the vertical room
 * to show a beat whole.
 *
 * Left, not right, because the timeline's vertical rail is on the left and the
 * beats should not change sides depending on where you are in the app.
 */
function BeatRail({ ch }: { ch: Chapter }) {
  const openAtScene = useStore((s) => s.openChapterAtScene);
  const setRailHidden = useStore((s) => s.setBeatRailHidden);
  const doc = useStore((s) => s.doc);
  const nouns = pieceNouns(doc, ch);

  return (
    <aside className="scene-rail flex shrink-0 flex-col border-r border-rule bg-bg" style={{ width: RAIL_W }}>
      {/* The count and the fold. The mode tabs that used to head the rail are
          on the meta line, where folding the rail cannot move them. */}
      <div className="shrink-0 px-[16px] pb-[8px] pt-[14px]">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10.5px] font-medium text-faint">
            {ch.scenes.length} {ch.scenes.length === 1 ? nouns.one : nouns.many}
          </span>
          <button
            onClick={() => setRailHidden(true)}
            title={`Hide the ${nouns.many} for more room to write`}
            className="rounded-md border border-rule bg-card px-[7px] py-[2px] text-[11px] font-semibold text-soft hover:border-faint hover:text-ink"
          >
            ‹ Hide
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-[16px] pb-[16px]">
        {ch.scenes.length === 0 ? (
          <div className="rounded-[11px] border border-dashed border-line px-[12px] py-[18px] text-center text-[11.5px] font-medium text-faint">
            Nothing mapped yet. Plan some {nouns.many} on the map.
          </div>
        ) : (
          ch.scenes.map((s, i) => (
            <div key={i}>
              {i > 0 && (
                // Seams are plain lines: order, and nothing more.
                <div className="flex justify-center py-[6px]">
                  <span className="block h-[10px] w-px bg-line" />
                </div>
              )}
              <BeatCard num={i + 1} text={s} noun={nouns.one} onOpen={() => openAtScene(ch.id, i)} />
            </div>
          ))
        )}
      </div>

      {/* Pinned below the beats rather than inside their scroll: it is an action
          on the chapter, not one of them, and it must not be scrolled past. */}
      <PullFromVersion ch={ch} />
    </aside>
  );
}

/**
 * The rail, folded: a strip that keeps its place on the left, so the prose does
 * not jump sideways when it comes back, and says how many beats are behind it.
 */
function FoldedRail({ count, ch }: { count: number; ch: Chapter }) {
  const setRailHidden = useStore((s) => s.setBeatRailHidden);
  const doc = useStore((s) => s.doc);
  const nouns = pieceNouns(doc, ch);
  return (
    <aside className="scene-rail flex w-[38px] shrink-0 flex-col items-center gap-[12px] border-r border-rule bg-bg pt-[14px]">
      <button
        onClick={() => setRailHidden(false)}
        title={`Show the ${nouns.many}`}
        className="flex h-[24px] w-[24px] items-center justify-center rounded-md border border-rule bg-card text-[14px] font-semibold text-ink hover:border-faint"
      >
        ›
      </button>
      <span className="rotate-180 font-mono text-[10.5px] font-medium tracking-wide text-faint [writing-mode:vertical-rl]">
        {count} {count === 1 ? nouns.one : nouns.many}
      </span>
    </aside>
  );
}

/**
 * One beat. Reference material while you draft, so it is quiet, and it wraps.
 *
 * Clicking it goes to that scene on the story map rather than editing it here.
 * Two editing surfaces on one chapter is the pattern this restructure exists to
 * undo, and `openChapterAtScene` already lands on a scene, focuses it and
 * flashes it — so the card only has to name which one.
 */
function BeatCard({ num, text, noun, onOpen }: { num: number; text: string; noun: string; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      title={`Open this ${noun} on the map`}
      className="scene-solid block w-full rounded-[11px] border border-rule bg-card p-[8px_12px] text-left shadow-[var(--shadow)] hover:border-faint"
    >
      <span className="font-mono text-[9.5px] font-semibold tracking-wide text-faint">
        {noun.toUpperCase()} {num}
      </span>
      <div className="mt-[3px] text-[12px] leading-[1.45] text-ink">
        {text || <span className="text-faint">New {noun}</span>}
      </div>
    </button>
  );
}

/**
 * The way back out of a fork.
 *
 * Prose forks with the version, which is right — "version" keeps meaning a
 * version of the book — but it means writing done in a fork you then abandon is
 * stranded, with no path out. This is that path: per chapter, replace what is
 * here with what that version has, behind a confirm and with one undo.
 *
 * Deliberately not a merge engine. Merging prose is a genuinely hard problem and
 * a bad one to half-solve; "take that version's copy of this chapter" is
 * unambiguous, and it is what someone abandoning a fork actually wants.
 */
export function PullFromVersion({ ch }: { ch: Chapter }) {
  const doc = useStore((s) => s.doc);
  const pull = useStore((s) => s.pullManuscriptFrom);
  const undo = useStore((s) => s.manuscriptUndo);
  const undoManuscript = useStore((s) => s.undoManuscript);
  const askConfirm = useStore((s) => s.askConfirm);

  const myUndo = undo?.chapterId === ch.id ? undo : null;
  const elsewhere = doc.drafts
    .filter((d) => d.id !== doc.activeDraftId)
    .map((d) => {
      const text = doc.draftData[d.id]?.chapters.find((c) => c.id === ch.id)?.manuscript;
      return { id: d.id, name: d.name, words: text ? countWords(text) : 0 };
    })
    .filter((v) => v.words > 0);

  if (myUndo) {
    return (
      <div className="shrink-0 border-t border-rule px-[16px] py-[10px] text-[12px] font-medium text-ink">
        <div>{myUndo.label}</div>
        <button
          onClick={undoManuscript}
          className="mt-[7px] rounded-lg border border-rule bg-card px-3 py-[5px] text-[12px] font-medium text-ink hover:border-faint"
        >
          Undo
        </button>
      </div>
    );
  }

  if (elsewhere.length === 0) return null;

  return (
    <div className="shrink-0 border-t border-rule px-[16px] py-[10px]">
      <div className="text-[11px] font-medium text-faint">Also written in</div>
      <div className="mt-[6px] flex flex-wrap gap-[6px]">
        {elsewhere.map((v) => (
          <button
            key={v.id}
            onClick={() =>
              askConfirm({
                message: `Replace this chapter's writing with the copy from "${v.name}"?`,
                detail: `${v.words.toLocaleString()} words are copied in. What's here now can be put back with one undo, but only once.`,
                confirmLabel: "Pull it in",
                onConfirm: () => pull(ch.id, v.id),
              })
            }
            title={`Pull this chapter's text from "${v.name}"`}
            className="rounded-full border border-rule bg-card px-[9px] py-[3px] text-[11px] font-medium text-ink hover:border-faint"
          >
            {v.name} <span className="font-mono text-faint">{shortCount(v.words)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Edit / View — the editor's one and only mode switch. Both halves are the same
 * markdown; Edit is where you type it, View is where you see it rendered.
 */
export function SheetViewToggle({
  view,
  onChange,
}: {
  view: "edit" | "read";
  onChange: (v: "edit" | "read") => void;
}) {
  return (
    <div className="flex rounded-lg bg-chip p-[3px]">
      {(["edit", "read"] as const).map((v) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          title={v === "edit" ? "Write" : "See the markdown rendered"}
          className={`rounded-md px-[9px] py-[4px] text-[11px] font-medium ${
            view === v ? "bg-card text-ink" : "text-soft hover:bg-card"
          }`}
        >
          {v === "edit" ? "Edit" : "View"}
        </button>
      ))}
    </div>
  );
}
