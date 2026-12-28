import { labelOf } from "@/lib/chapterRoles";
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStore } from "@/store/useStore";
import { inlineTokens, type InlineToken } from "@/lib/inline";
import { parseBlocks, taskItem, type Block } from "@/lib/manuscript";
import { pieceLineBreaks } from "@/lib/anthology";
import type { Chapter } from "@/types";
import { useReadOnly } from "@/lib/useReadOnly";
import { toggleMark, useChapterMarks } from "@/components/proof/marks";
import { markLabel, MarkIcons, MarkMenu } from "@/components/proof/MarkButton";
import type { PageMark } from "@/lib/pages";

/**
 * One chapter's prose, rendered as markdown.
 *
 * This is the **View** half of the editor's Edit/View toggle, and it is also
 * what the timeline reads the book with. You write markdown; View shows you
 * markdown — bold, italic, headings, quotes, lists.
 *
 * Nothing here knows anything about scenes. An earlier version drew a labelled
 * `Therefore` / `But` / `And` rule between them, which coupled the reading view
 * to the map and put the causality method in the middle of the prose, where it
 * is not what you are trying to read.
 */

export function ProseChapter({
  ch,
  width,
  maxWidth = 660,
  onOpen,
  markers,
  pageOffset = 0,
  proof = false,
  flash = null,
}: {
  /** Proofread marks beside the paragraphs: the editor's View only. */
  proof?: boolean;
  /** A paragraph just landed on: lit once. */
  flash?: { pos: number } | null;
  /**
   * Estimated page breaks (`lib/pages.ts` `markerSlots`): block index → the
   * marks at or in that block. Passed only by the editor's View; the timeline
   * reads without them. Screen only: never printed, so Print/PDF is unchanged.
   */
  markers?: Map<number, PageMark[]>;
  /** Added to each marker's page for the label (Continuous numbering). */
  pageOffset?: number;
  ch: Chapter;
  width?: number;
  /**
   * Given by the timeline: click the prose to go and write it. Omitted by the
   * editor's own View mode, which is already in the chapter.
   */
  onOpen?: () => void;
  /**
   * The reading measure. 660px suits the timeline, where the prose is one column
   * inside a much wider pane. The editor's own View mode passes `"none"`, because
   * there the column *is* the pane.
   */
  maxWidth?: number | "none";
}) {
  const openChapter = useStore((s) => s.openChapter);
  const setChapterMode = useStore((s) => s.setChapterMode);

  const text = ch.manuscript ?? "";
  const blocks = useMemo(() => parseBlocks(text), [text]);
  const marks = useChapterMarks(ch, text, proof);
  const readOnly = useReadOnly();
  const [menu, setMenu] = useState<number | null>(null);
  // Per piece in an anthology, the project's anywhere else.
  const keepLines = useStore((s) => pieceLineBreaks(s.doc, ch));

  /**
   * A press that doesn't move is a click; a press that moves is a text
   * selection. The same rule the board uses for cards, and the reason the prose
   * can be both a way in and something you can still select and copy out of.
   */
  const press = useRef<{ x: number; y: number } | null>(null);
  const openTitle = useStore((s) => {
    const l = labelOf(s.doc, s.doc.chapters, ch);
    return `Open ${l.role ? `the ${l.long}` : `chapter ${l.n}`} and write`;
  });

  // Every hook above this line, because the line itself is conditional: an
  // empty chapter returns early, and a hook below the return would be skipped
  // on that render. Stepping from a written chapter to an unwritten one keeps
  // the same component mounted, so React saw the hook count drop and tore the
  // whole app down to a blank page.
  if (blocks.length === 0) {
    return (
      <div
        // Nothing to print for a chapter nobody has written yet: a dashed
        // "start here" box is a screen affordance, not part of the book.
        data-print-skip
        className="flex items-center justify-center rounded-xl border border-dashed border-line px-[20px] py-[34px]"
        style={{ width }}
      >
        <button
          onClick={() => {
            setChapterMode("manuscript");
            openChapter(ch.id);
          }}
          className="text-[12.5px] font-medium text-faint hover:text-soft"
        >
          Nothing written yet, open the chapter to start
        </button>
      </div>
    );
  }

  return (
    <div
      data-print-chapter
      className={`mx-auto ${onOpen ? "cursor-pointer" : ""}`}
      style={{ width, maxWidth }}
      title={onOpen ? openTitle : undefined}
      onMouseDown={onOpen ? (e) => (press.current = { x: e.clientX, y: e.clientY }) : undefined}
      onMouseUp={
        onOpen
          ? (e) => {
              const p = press.current;
              press.current = null;
              if (!p) return;
              if (Math.abs(e.clientX - p.x) > 4 || Math.abs(e.clientY - p.y) > 4) return;
              onOpen();
            }
          : undefined
      }
    >
      {blocks.map((b, i) => {
        const list = markers?.get(i) ?? [];
        const edge = list.find((m) => !m.inside);
        const inside = list.filter((m) => m.inside);
        let view: ReactNode = <BlockView block={b} keepLines={keepLines} />;
        if (marks) {
          const place = marks.place === i;
          const flagged = marks.flags.has(i);
          const icons = <MarkIcons place={place} flagged={flagged} hint={false} />;
          const cls =
            "group absolute bottom-0 left-[-20px] top-0 flex w-[20px] flex-col items-center gap-[3px] rounded-md pt-[4px]";
          view = (
            <div data-block={i} className={`relative ${flash?.pos === i ? "proof-flash rounded-md" : ""}`}>
              {view}
              {!readOnly ? (
                <button
                  data-print-skip
                  data-mark-button
                  aria-label={markLabel(place, flagged)}
                  onClick={() => setMenu(menu === i ? null : i)}
                  className={cls}
                >
                  {icons}
                </button>
              ) : (
                (place || flagged) && (
                  <div data-print-skip role="img" aria-label={markLabel(place, flagged)} className={cls}>
                    {icons}
                  </div>
                )
              )}
              {menu === i && !readOnly && (
                <MarkMenu
                  place={place}
                  flagged={flagged}
                  style={{ left: 0, top: 0 }}
                  onPick={(kind) => {
                    toggleMark(kind, ch.id, i);
                    setMenu(null);
                  }}
                  onClose={() => setMenu(null)}
                />
              )}
            </div>
          );
        }
        return (
          <Fragment key={i}>
            {edge && <PageMarker n={edge.page} label={edge.page + pageOffset} />}
            {inside.length ? (
              <MarkedBlock marks={inside} pageOffset={pageOffset}>
                {view}
              </MarkedBlock>
            ) : (
              view
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

/**
 * An estimated page break: a hairline and "p. N" in the gap between two
 * paragraphs. The editor's Edit mode draws the same one (`EditPageMarkers`).
 * `data-page` is the page within the chapter, for the status bar's reading of
 * the page at the top of the scroll.
 */
export function PageMarker({ n, label }: { n: number; label: number }) {
  return (
    <div
      data-print-skip
      data-page={n}
      role="separator"
      aria-label={`Page ${label}`}
      className="mb-[16px] mt-[2px] flex items-center gap-[10px]"
    >
      <PageMarkerFace label={label} />
    </div>
  );
}

/**
 * A block with page breaks inside it (a paragraph or stanza that runs past a
 * page): each marker on the boundary between two of its lines, the one the
 * estimate puts the break on, measured off the rendered block. The wrapper has
 * no box of its own, so the block's margins and spacing are as they were.
 */
function MarkedBlock({ marks, pageOffset, children }: { marks: PageMark[]; pageOffset: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tops, setTops] = useState<number[]>([]);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () => {
      const el = (box.firstElementChild as HTMLElement | null) ?? box;
      const lh = parseFloat(getComputedStyle(el).lineHeight) || 0;
      const h = box.offsetHeight;
      const lines = lh > 0 ? Math.max(1, Math.round(h / lh)) : 1;
      setTops(
        marks.map((m) =>
          lh > 0 ? Math.min(lines - 1, Math.max(1, Math.round(m.frac * lines))) * lh : m.frac * h
        )
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [marks]);
  return (
    <div ref={ref} className="relative">
      {children}
      {marks.map((m, i) => (
        <div
          key={m.page}
          data-print-skip
          data-page={m.page}
          role="separator"
          aria-label={`Page ${m.page + pageOffset}`}
          className="pointer-events-none absolute inset-x-0 flex h-0 items-center gap-[10px]"
          style={{ top: tops[i] ?? 0 }}
        >
          <PageMarkerFace label={m.page + pageOffset} />
        </div>
      ))}
    </div>
  );
}

/** The marker's look, shared with Edit's layer so the two cannot drift. */
export function PageMarkerFace({ label }: { label: number }) {
  return (
    <>
      <span aria-hidden className="h-0 flex-1 border-t border-line opacity-80" />
      <span aria-hidden className="font-mono text-[10px] font-medium tracking-[0.02em] text-faint">
        p. {label}
      </span>
    </>
  );
}

/**
 * `keepLines`: single line breaks inside a paragraph are kept as typed (a poem)
 * rather than joined, which is all `whitespace-pre-line` does — the parser
 * already keeps them in the text.
 */
function BlockView({ block, keepLines }: { block: Block; keepLines: boolean }) {
  switch (block.kind) {
    case "hr":
      return <hr className="my-[26px] border-0 border-t" style={{ borderColor: "var(--rule)" }} />;
    case "h": {
      // Six real sizes, not three: `####` parsed correctly but looked exactly
      // like `###`, which makes a hierarchy you cannot see.
      const size = [22, 19, 17, 15.5, 14.5, 13.5][block.level - 1] ?? 15.5;
      return (
        <div
          className="mb-[10px] mt-[22px] font-serif font-semibold text-ink"
          style={{ fontSize: size, lineHeight: 1.3 }}
        >
          <Inline text={block.text} />
        </div>
      );
    }
    case "quote":
      return (
        <blockquote
          className={`mb-[14px] border-l-2 pl-[14px] font-serif text-[15.5px] italic leading-[1.85] text-soft ${
            keepLines ? "whitespace-pre-line" : ""
          }`}
          style={{ borderColor: "var(--line)" }}
        >
          <Inline text={block.text} />
        </blockquote>
      );
    case "ul":
      return (
        <ul
          className={`mb-[14px] pl-[24px] font-serif text-[15.5px] leading-[1.85] text-ink ${
            block.items.every((it) => taskItem(it)) ? "list-none pl-[6px]" : "list-disc"
          }`}
        >
          {block.items.map((it, i) => {
            const task = taskItem(it);
            return (
              <li key={i} className="mb-[4px]">
                {task ? (
                  <span className="flex items-start gap-[8px]">
                    <span
                      aria-hidden
                      className="mt-[6px] flex h-[13px] w-[13px] shrink-0 items-center justify-center rounded-[3px] border text-[9px] font-bold leading-none text-bg"
                      style={{
                        borderColor: task.done ? "var(--therefore)" : "var(--faint)",
                        background: task.done ? "var(--therefore)" : "transparent",
                      }}
                    >
                      {task.done ? "✓" : ""}
                    </span>
                    <span className={task.done ? "text-soft line-through" : undefined}>
                      <Inline text={task.text} />
                    </span>
                  </span>
                ) : (
                  <Inline text={it} />
                )}
              </li>
            );
          })}
        </ul>
      );
    case "ol":
      return (
        <ol className="mb-[14px] list-decimal pl-[24px] font-serif text-[15.5px] leading-[1.85] text-ink">
          {block.items.map((it, i) => (
            <li key={i} className="mb-[4px]">
              <Inline text={it} />
            </li>
          ))}
        </ol>
      );
    default:
      return (
        <p
          className={`font-serif text-[15.5px] leading-[1.85] text-ink ${
            keepLines ? "mb-[22px] whitespace-pre-line" : "mb-[14px]"
          }`}
        >
          <Inline text={block.text} />
        </p>
      );
  }
}

/** Inline markdown, through the tokenizer the `.docx` export also uses. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {inlineTokens(text).map((t: InlineToken, i: number) => {
        if (t.code)
          return (
            <code key={i} className="rounded bg-chip px-[4px] font-mono text-[13px]">
              {t.text}
            </code>
          );
        let node: React.ReactNode = t.text;
        if (t.strike) node = <s>{node}</s>;
        if (t.italic) node = <em>{node}</em>;
        if (t.bold) node = <strong>{node}</strong>;
        return <span key={i}>{node}</span>;
      })}
    </>
  );
}
