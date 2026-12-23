import { useRef, useState } from "react";
import { useStore } from "@/store/useStore";
import { Popover } from "@/components/ui/Popover";
import { ChapterBadge } from "@/components/ui/ChapterBadge";
import {
  CHAPTER_ROLES,
  ROLE_NAMES,
  labelOf,
  relabelHint,
  relabelQuestion,
  reorderDetail,
  roleOf,
  strayEnd,
  strayTarget,
  usesRoles,
} from "@/lib/chapterRoles";
import { rememberFilledTitle } from "@/lib/filledTitles";
import { useReadOnly } from "@/lib/useReadOnly";
import type { Chapter, ChapterRole } from "@/types";

/** A role chapter can't be left untitled: both apps would rename it "Chapter N". */
export function keepRoleTitle(chId: string): void {
  const { doc, editChapterText } = useStore.getState();
  const c = doc.chapters.find((x) => x.id === chId);
  const role = c && usesRoles(doc) ? roleOf(c) : null;
  if (c && role && !c.title.trim()) {
    editChapterText(c.id, { title: ROLE_NAMES[role] });
    rememberFilledTitle(doc, c.id, ROLE_NAMES[role]);
  }
}

/**
 * The number badge in a chapter's header, and the menu behind it: Chapter,
 * Prologue, Interlude, Coda, Epilogue. A choice that moves the chapter says so
 * and asks first. A Prologue, Coda or Epilogue left out of place also offers to
 * move there. A plain badge where roles don't apply or nothing can be edited.
 */
export function RoleBadge({ ch }: { ch: Chapter }) {
  const doc = useStore((s) => s.doc);
  const setChapterRole = useStore((s) => s.setChapterRole);
  const readOnly = useReadOnly();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const label = labelOf(doc, doc.chapters, ch);

  if (!usesRoles(doc) || readOnly)
    return (
      <span className="mt-[6px] flex">
        <ChapterBadge label={label} size="head" />
      </span>
    );

  const stray = strayEnd(doc, doc.chapters, ch.id);
  const moveStray = () => {
    setOpen(false);
    const s = useStore.getState();
    const { targetId, after } = strayTarget(s.doc, s.doc.chapters, ch.id);
    s.askConfirm({
      message: "Reorder chapters?",
      detail: reorderDetail(s.doc, s.doc.chapters, [ch.id], targetId, after, false),
      confirmLabel: "Reorder",
      onConfirm: () => {
        const st = useStore.getState();
        const view = st.view;
        st.reorderChapter(ch.id, targetId, after);
        st.autoArrangeBoard();
        // Auto-arrange shows the board; stay on the view this window opened from.
        useStore.setState({ view });
      },
    });
  };
  const pick = (role: ChapterRole | null) => {
    setOpen(false);
    const s = useStore.getState();
    const question = relabelQuestion(s.doc, s.doc.chapters, ch.id, role);
    if (!question) return setChapterRole(ch.id, role);
    s.askConfirm({
      ...question,
      live: () => {
        const { doc } = useStore.getState();
        return relabelQuestion(doc, doc.chapters, ch.id, role) ?? question;
      },
      confirmLabel: "Move",
      onConfirm: () => setChapterRole(ch.id, role),
    });
  };
  const current = roleOf(ch);
  const options: (ChapterRole | null)[] = [null, ...CHAPTER_ROLES];

  return (
    <span className="mt-[6px] flex">
      <button
        ref={anchor}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`${label.long}. Change what this is`}
        title="Change what this is"
        className="flex items-center gap-[4px] rounded-[7px] hover:opacity-80"
      >
        <ChapterBadge label={label} size="head" />
        <span className="text-[14px] leading-none text-soft">▾</span>
      </button>
      <Popover anchorRef={anchor} open={open} onClose={() => setOpen(false)} width={200} label="What this is" navigable>
        {options.map((role) => {
          const hint = relabelHint(doc, doc.chapters, ch.id, role);
          return (
            <button
              key={role ?? "chapter"}
              onClick={() => pick(role)}
              aria-pressed={current === role}
              className={`rounded-lg px-[11px] py-[7px] text-left text-[12.5px] font-medium text-ink hover:bg-chip focus-visible:bg-chip ${
                current === role ? "bg-chip" : ""
              }`}
            >
              {role ? ROLE_NAMES[role] : "Chapter"}
              {hint && <span className="block text-[10.5px] font-normal text-faint">{hint}</span>}
            </button>
          );
        })}
        {stray && (
          <>
            <div className="mx-[6px] my-1 h-px bg-rule" />
            <button
              onClick={moveStray}
              className="rounded-lg px-[11px] py-[7px] text-left text-[12.5px] font-medium text-ink hover:bg-chip focus-visible:bg-chip"
            >
              Move to the {stray}
            </button>
          </>
        )}
      </Popover>
    </span>
  );
}
