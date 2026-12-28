import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { scanBlocks } from "@/lib/manuscript";
import type { PageMark } from "@/lib/pages";
import { PageMarkerFace } from "@/components/ProsePane";
import { useSettled } from "@/components/ui/CountSwap";
import { useReadOnly } from "@/lib/useReadOnly";
import type { Chapter } from "@/types";
import { toggleMark, useChapterMarks } from "./marks";
import { markLabel, MarkIcons, MarkMenu } from "./MarkButton";

/**
 * What Edit draws around the textarea: page markers behind it (the same
 * hairline and "p. N" as View), and, with Proofread on, a narrow strip of
 * buttons over its left padding, one beside each paragraph. The textarea stays
 * the real input: caret, selection, spellcheck, IME and scrolling are its own.
 *
 * A textarea can't hold markup, so a hidden **mirror** lays the same text out
 * with the textarea's own computed typography and width; an empty span at each
 * point of interest gives that line's top. Both layers move with the textarea's
 * scroll by one transform. Re-measured off the keystroke path (150ms after
 * typing stops), on resize (the rail folding, the window), and once the fonts
 * have loaded. A drift check compares the mirror's height with the textarea's
 * and measures again, once, on the next frame if they disagree.
 * (docs/pagecount/mockup/NOTES.md, "Inline markers over a textarea".)
 */

const COPIED = [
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
] as const;

/** Lay `text` out in `mirror` as the textarea does, with a span at each offset (sorted). */
function fill(mirror: HTMLElement, ta: HTMLTextAreaElement, text: string, offsets: number[]): HTMLSpanElement[] {
  const cs = getComputedStyle(ta);
  const m = mirror.style as unknown as Record<string, string>;
  for (const p of COPIED) m[p] = cs[p];
  // clientWidth leaves the scrollbar out, as the textarea's text does.
  m.width = `${ta.clientWidth}px`;
  const parts: (string | HTMLSpanElement)[] = [];
  const spans: HTMLSpanElement[] = [];
  let prev = 0;
  for (const at of offsets) {
    const s = document.createElement("span");
    spans.push(s);
    parts.push(text.slice(prev, at), s);
    prev = at;
  }
  // The trailing newline gives a last empty line its height, as the textarea does.
  parts.push(`${text.slice(prev)}\n`);
  mirror.replaceChildren(...parts);
  return spans;
}

const MIRROR = "invisible absolute left-0 top-0 box-border whitespace-pre-wrap [overflow-wrap:break-word]";

/** How far down the textarea's content the line holding `offset` starts. */
export function lineTop(ta: HTMLTextAreaElement, offset: number): number {
  const mirror = document.createElement("div");
  mirror.className = MIRROR;
  ta.parentElement!.append(mirror);
  const [span] = fill(mirror, ta, ta.value, [offset]);
  const top = span.offsetTop;
  mirror.remove();
  return top;
}

interface Box {
  start: number;
  top: number;
  height: number;
}

export function EditLayer({
  taRef,
  ch,
  text,
  markers,
  offset,
  flash,
}: {
  taRef: React.RefObject<HTMLTextAreaElement | null>;
  ch: Chapter;
  text: string;
  /** Estimated page breaks, when page details are showing. */
  markers?: Map<number, PageMark[]>;
  /** Added to each marker's page for the label. */
  offset: number;
  /** A paragraph just landed on: lit once. A new object lights it again. */
  flash: { pos: number } | null;
}) {
  const mirrorRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<{ y: number; label: number }[]>([]);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [edges, setEdges] = useState({ left: 0, right: 0 });
  const readOnly = useReadOnly();
  // Marks are placed against the same settled text the boxes are measured on.
  const settled = useSettled(text, true, ch.id);
  const marks = useChapterMarks(ch, settled);
  const proof = !!marks;
  const [menu, setMenu] = useState<number | null>(null);
  const [caretAt, setCaretAt] = useState(-1);

  const shift = (ta: HTMLTextAreaElement) => {
    for (const el of [layerRef.current, stripRef.current]) {
      if (el) el.style.transform = `translateY(${-ta.scrollTop}px)`;
    }
  };

  // The one repeat a drift check may have waiting. Every measure replaces it.
  const again = useRef(0);
  const measure = useRef<(repeat?: boolean) => void>(() => {});
  measure.current = (repeat = false) => {
    cancelAnimationFrame(again.current);
    const ta = taRef.current;
    const mirror = mirrorRef.current;
    if (!ta || !mirror) return;
    const value = ta.value;
    const blocks = scanBlocks(value);
    // Where each page marker goes: a paragraph's start, or for a break inside
    // a long paragraph, the start of the line it falls on.
    const points = [...(markers?.entries() ?? [])]
      .flatMap(([k, list]) =>
        list.map((m) => ({ at: m.inside ? m.offset : blocks[k]?.start, inside: m.inside, label: m.page + offset }))
      )
      .filter((p): p is { at: number; inside: boolean; label: number } => p.at != null && p.at <= value.length);
    const wanted = points.map((p) => p.at);
    if (proof) for (const b of blocks) wanted.push(b.start, b.end);
    const sorted = [...new Set(wanted)].sort((a, b) => a - b);
    const spans = fill(mirror, ta, value, sorted);
    const at = new Map(sorted.map((o, i) => [o, spans[i]]));
    const cs = getComputedStyle(ta);
    const lh = parseFloat(cs.lineHeight) || 0;

    setPages(
      points.map((p) => {
        const s = at.get(p.at)!;
        // Inside a paragraph: on the boundary above the line, in the leading
        // between two lines of text (the span's middle is its line's middle).
        if (p.inside) return { y: s.offsetTop + s.offsetHeight / 2 - lh / 2, label: p.label };
        // In markdown's blank line above the paragraph when there is one, so
        // the marker sits in empty space and never crosses text.
        const blankAbove = value.slice(Math.max(0, p.at - 2), p.at) === "\n\n";
        return { y: s.offsetTop - (blankAbove ? lh / 2 : 0), label: p.label };
      })
    );
    setBoxes(
      proof
        ? blocks.map((b) => {
            const top = at.get(b.start)!;
            const end = at.get(b.end)!;
            return { start: b.start, top: top.offsetTop, height: end.offsetTop + end.offsetHeight - top.offsetTop };
          })
        : []
    );
    setEdges({
      left: parseFloat(cs.paddingLeft) || 0,
      right: (parseFloat(cs.paddingRight) || 0) + (ta.offsetWidth - ta.clientWidth),
    });
    shift(ta);
    // Drift: if the mirror's height disagrees with the textarea's, something
    // (a font arriving, a scrollbar appearing) moved; measure once more. Once
    // only: a difference that stays would otherwise be measured every frame.
    // The two round each line's height apart by up to 1/64px, which adds up.
    const rounding = lh > 0 ? ta.scrollHeight / lh / 64 : 0;
    if (
      !repeat &&
      Math.abs(mirror.scrollHeight - ta.scrollHeight) > 2 + rounding &&
      ta.scrollHeight > ta.clientHeight
    ) {
      again.current = requestAnimationFrame(() => measure.current(true));
    }
    mirror.replaceChildren();
  };

  // Off the keystroke path: estimates and margins only move at paragraph scale.
  useEffect(() => {
    const t = window.setTimeout(() => measure.current(), 150);
    return () => clearTimeout(t);
  }, [text, markers, offset]);

  // Another chapter, or the strip switched on: at once, or the old boxes show.
  useLayoutEffect(() => {
    measure.current();
    setMenu(null);
  }, [ch.id, proof]);

  useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    measure.current();
    const onScroll = () => {
      shift(ta);
      setMenu(null);
    };
    ta.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(() => measure.current());
    ro.observe(ta);
    let live = true;
    document.fonts?.ready.then(() => live && measure.current());
    return () => {
      live = false;
      cancelAnimationFrame(again.current);
      ta.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, [taRef]);

  // The paragraph holding the cursor shows an empty ribbon beside it.
  const boxesNow = useRef(boxes);
  boxesNow.current = boxes;
  useEffect(() => {
    if (!proof || readOnly) return;
    const read = () => {
      const ta = taRef.current;
      if (!ta || document.activeElement !== ta) return;
      let i = -1;
      while (i + 1 < boxesNow.current.length && boxesNow.current[i + 1].start <= ta.selectionStart) i++;
      setCaretAt(i);
    };
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, [proof, readOnly, taRef]);

  // The strip lies over the textarea, so wheel and finger are passed on to it.
  const touchY = useRef(0);
  const scrollBy = (dy: number) => {
    if (taRef.current) taRef.current.scrollTop += dy;
  };

  const has = (i: number) => ({ place: marks?.place === i, flagged: !!marks?.flags.has(i) });
  const button = (i: number) => stripRef.current?.querySelector<HTMLButtonElement>(`[data-pos="${i}"]`);
  const ta = taRef.current;
  const menuBox = menu === null ? undefined : boxes[menu];

  return (
    <>
      <div ref={boxRef} aria-hidden className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        <div ref={mirrorRef} className={MIRROR} />
        <div ref={layerRef} className="absolute inset-x-0 top-0">
          {pages.map((mk) => (
            <div
              key={mk.label}
              className="absolute flex h-0 items-center gap-[10px]"
              style={{ top: mk.y, left: edges.left, right: edges.right }}
            >
              <PageMarkerFace label={mk.label} />
            </div>
          ))}
          {flash && boxes[flash.pos] && (
            <div
              key={`${flash.pos}-${boxes[flash.pos].top}`}
              className="proof-flash absolute rounded-md"
              style={{
                top: boxes[flash.pos].top,
                height: boxes[flash.pos].height,
                left: edges.left - 4,
                right: edges.right - 4,
              }}
            />
          )}
        </div>
      </div>
      {marks && (
        <div
          className="pointer-events-auto absolute bottom-0 left-0 top-0 z-[2] touch-none overflow-hidden"
          style={{ width: edges.left }}
          onWheel={(e) => scrollBy(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? e.currentTarget.clientHeight : 1))}
          onTouchStart={(e) => (touchY.current = e.touches[0].clientY)}
          onTouchMove={(e) => {
            scrollBy(touchY.current - e.touches[0].clientY);
            touchY.current = e.touches[0].clientY;
          }}
        >
          <div ref={stripRef} className="absolute inset-x-0 top-0">
            {boxes.map((b, i) => {
              const { place, flagged } = has(i);
              const marked = place || flagged;
              if (readOnly && !marked) return null;
              const inner = <MarkIcons place={place} flagged={flagged} hint={!readOnly && caretAt === i} />;
              const cls = "group absolute inset-x-0 flex flex-col items-center gap-[3px] overflow-hidden rounded-md pt-[4px]";
              const style = { top: b.top, height: Math.max(b.height, marked ? 40 : 0) || undefined };
              return readOnly ? (
                <div key={i} role="img" aria-label={markLabel(place, flagged)} className={cls} style={style}>
                  {inner}
                </div>
              ) : (
                <button
                  key={i}
                  data-pos={i}
                  data-mark-button
                  // Only marked paragraphs are tab stops; Cmd+Enter covers the rest.
                  tabIndex={marked ? 0 : -1}
                  aria-label={markLabel(place, flagged)}
                  // Keeps the caret, and so the scroll, where it was.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setMenu(menu === i ? null : i)}
                  className={cls}
                  style={style}
                >
                  {inner}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {menu !== null && menuBox && ta && !readOnly && (
        <MarkMenu
          key={menu}
          {...has(menu)}
          style={{
            left: Math.max(6, edges.left - 4),
            top: Math.max(6, Math.min(menuBox.top - ta.scrollTop, ta.clientHeight - 92)),
          }}
          onPick={(kind) => {
            // Against the text as it is now, which the settled boxes may trail.
            toggleMark(kind, ch.id, menu);
            setMenu(null);
            button(menu)?.focus({ preventScroll: true });
          }}
          onClose={(refocus) => {
            setMenu(null);
            if (refocus) button(menu)?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}
