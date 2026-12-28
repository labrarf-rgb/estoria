import { useMemo, useRef, useState } from "react";
import { labelOf } from "@/lib/chapterRoles";
import { isAnthology } from "@/lib/anthology";
import { isPiece } from "@/lib/piece";
import { proofMarks, proofreadOn } from "@/lib/proofread";
import { useStore } from "@/store/useStore";
import type { Chapter } from "@/types";
import { Popover } from "@/components/ui/Popover";
import { Flag } from "./MarkButton";

/** A paragraph's first words, without its markdown. */
const firstWords = (text: string) => {
  // A list is one block, so its later markers are inside the text too.
  const listed = /^([-+*]|\d+[.)])\s/.test(text) ? text.replace(/(^|\s)([-+*]|\d+[.)])(?=\s)/g, "$1") : text;
  const words = listed.replace(/^[#>\s]+/, "").replace(/[*_`~]/g, "").trim().split(/\s+/);
  return words.slice(0, 6).join(" ") + (words.length > 6 ? "…" : "");
};

/** The footer's "Stopped in Chapter 3" and "N to come back to". */
export function FooterMarks() {
  const doc = useStore((s) => s.doc);
  const level = useStore((s) => s.level);
  const openProofMark = useStore((s) => s.openProofMark);
  const listButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const on = proofreadOn(doc.proofread) && !(doc.seriesMode && level === "series");
  const marks = useMemo(() => (on ? proofMarks(doc) : null), [on, doc]);
  if (!marks || (!marks.place && !marks.flags.length)) return null;

  const byId = new Map(doc.chapters.map((c) => [c.id, c]));
  const named = isAnthology(doc) || isPiece(doc);
  const short = (c: Chapter) => (named ? c.title || "Untitled piece" : labelOf(doc, doc.chapters, c).long);
  const long = (c: Chapter) => {
    const s = short(c);
    return named || !c.title || c.title === s ? s : `${s}: ${c.title}`;
  };
  const button =
    "flex min-w-0 items-center gap-[6px] rounded-md border border-soft bg-card px-[9px] py-[2px] text-[11px] font-semibold text-ink hover:border-ink";

  return (
    <span className="flex min-w-0 items-center gap-[6px] sm:shrink-0">
      {marks.place && (
        <button className={`${button} sm:max-w-[240px]`} onClick={() => openProofMark(marks.place!.anchor)} title="Go to where I left off">
          <span className="truncate">Stopped in {short(byId.get(marks.place.anchor.ch)!)}</span>
        </button>
      )}
      {marks.flags.length > 0 && (
        <button
          ref={listButton}
          className={`${button} shrink-0 whitespace-nowrap`}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <Flag className="h-[12px] w-[10px]" />
          {marks.flags.length} to come back to
        </button>
      )}
      <Popover
        open={open && marks.flags.length > 0}
        anchorRef={listButton}
        onClose={() => setOpen(false)}
        side="above"
        width={Math.min(330, window.innerWidth - 24)}
        label="To come back to"
        navigable
      >
          {marks.flags.map((f) => (
            <button
              key={f.id}
              onClick={() => {
                setOpen(false);
                openProofMark(f.anchor);
              }}
              className="flex items-start gap-[10px] rounded-lg px-[10px] py-[8px] text-left hover:bg-chip focus-visible:bg-chip"
            >
              <Flag className="mt-[2px] h-[16px] w-[13px]" />
              <span className="min-w-0">
                <span className="block text-[12.5px] font-semibold text-ink">{long(byId.get(f.anchor.ch)!)}</span>
                <span className="block font-serif text-[13px] text-soft">{firstWords(f.anchor.text)}</span>
              </span>
            </button>
          ))}
      </Popover>
    </span>
  );
}
