import { useMemo } from "react";
import type { Chapter, ProofFlag, StoryDoc } from "@/types";
import { proofBurst, proofMarks, proofreadOn, refreshAnchors } from "@/lib/proofread";
import { useStore } from "@/store/useStore";

/** What a chapter's blocks carry, by block index. */
export interface ChapterMarks {
  place: number | null;
  flags: Map<number, string[]>;
}

/**
 * The marks on one chapter, placed against `text` as it reads now, so they move
 * with the writing before the anchors are saved.
 */
export function chapterMarks(doc: StoryDoc, ch: string, text: string): ChapterMarks {
  const shown = refreshAnchors(
    doc.proofread,
    doc.activeBookId,
    doc.activeDraftId,
    ch,
    text,
    0,
    proofBurst(doc, ch)
  );
  const { place, flags } = proofMarks(shown === doc.proofread ? doc : { ...doc, proofread: shown });
  const out: ChapterMarks = { place: place?.anchor.ch === ch ? place.anchor.pos : null, flags: new Map() };
  for (const f of flags) {
    if (f.anchor.ch !== ch) continue;
    out.flags.set(f.anchor.pos, [...(out.flags.get(f.anchor.pos) ?? []), f.id]);
  }
  return out;
}

/** `chapterMarks`, kept current; null while Proofread is off. */
export function useChapterMarks(ch: Chapter, text: string, wanted = true): ChapterMarks | null {
  const on = useStore((s) => wanted && proofreadOn(s.doc.proofread));
  const log = useStore((s) => s.doc.proofread);
  const book = useStore((s) => s.doc.activeBookId);
  const draft = useStore((s) => s.doc.activeDraftId);
  return useMemo(
    () => (on ? chapterMarks(useStore.getState().doc, ch.id, text) : null),
    [on, log, book, draft, ch.id, text]
  );
}

/** Put a place or flag on block `pos`, or take off the one of that kind already there. */
export function toggleMark(kind: "place" | "flag", ch: string, pos: number): void {
  const s = useStore.getState();
  const text = s.doc.chapters.find((c) => c.id === ch)?.manuscript ?? "";
  const marks = chapterMarks(s.doc, ch, text);
  if (kind === "place") {
    if (marks.place === pos) s.removeProofPlace();
    else s.setProofPlace(ch, pos);
    return;
  }
  const there = marks.flags.get(pos);
  if (there) there.forEach((id) => s.removeProofFlag(id));
  else s.addProofFlag(ch, pos);
}

export type ListedFlag = ProofFlag & { id: string };
