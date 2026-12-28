import { useMemo } from "react";
import { proofMarks, proofreadOn } from "@/lib/proofread";
import { useStore } from "@/store/useStore";
import { Flag } from "./MarkButton";

/** The chapter or piece that carries the "Stopped here" ribbon, if one does. */
export function useStoppedChapter(): string | null {
  return useStore((s) => (proofreadOn(s.doc.proofread) ? (proofMarks(s.doc).place?.anchor.ch ?? null) : null));
}

/**
 * "Stopped here" and "N to come back to" on a chapter or piece card. The card
 * must be positioned: the ribbon hangs from its top edge.
 *
 * `ribbon` is its length in px. Each card sets the longest that reaches past
 * its character circles and still stops short of the title below them.
 */
export function CardMarks({ id, ribbon }: { id: string; ribbon: number }) {
  const on = useStore((s) => proofreadOn(s.doc.proofread));
  const doc = useStore((s) => s.doc);
  const marks = useMemo(() => (on ? proofMarks(doc) : null), [on, doc]);
  if (!marks) return null;
  const here = marks.place?.anchor.ch === id;
  const n = marks.flags.filter((f) => f.anchor.ch === id).length;
  if (!here && !n) return null;
  return (
    <>
      {here && (
        <svg
          aria-hidden
          viewBox={`0 0 18 ${ribbon}`}
          style={{ height: ribbon }}
          className="pointer-events-none absolute right-[14px] top-[-1px] w-[18px] fill-therefore"
        >
          <path d={`M0 0h18v${ribbon}l-9-7-9 7z`} />
        </svg>
      )}
      <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[2px] text-[11px] font-semibold">
        {here && <span className="text-therefore">Stopped here</span>}
        {n > 0 && (
          <span className="flex items-center gap-[5px] text-soft">
            <Flag className="h-[12px] w-[10px]" />
            {n} to come back to
          </span>
        )}
      </div>
    </>
  );
}
