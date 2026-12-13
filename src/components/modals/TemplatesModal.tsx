import { useState } from "react";
import { useStore } from "@/store/useStore";
import { Scrim, stop, CloseButton } from "@/components/ui/Overlay";
import { TEMPLATES, TEMPLATE_GROUPS } from "@/lib/templates";
import { isPiece } from "@/lib/piece";
import {
  SHORT_STORY_TEMPLATES,
  STORY_TEMPLATE_GROUPS,
  takesStoryTemplates,
  templateQuestion,
  writtenSceneCount,
  type ShortStoryTemplate,
} from "@/lib/shortStoryTemplates";

const BOOK_CARDS = TEMPLATES.map((t) => ({ ...t, count: t.beats.length }));
const STORY_CARDS = SHORT_STORY_TEMPLATES.map((t) => ({ ...t, groups: [t.group] as string[], count: t.scenes.length }));

export function TemplatesModal() {
  const show = useStore((s) => s.showTemplates);
  const setPanel = useStore((s) => s.setPanel);
  const applyTemplate = useStore((s) => s.applyTemplate);
  const applyStoryTemplate = useStore((s) => s.applyStoryTemplate);
  const askConfirm = useStore((s) => s.askConfirm);
  // The same window for a book and a short story; the list, the filters and the
  // buttons differ. No other single piece is offered templates.
  const story = useStore((s) => takesStoryTemplates(s.doc));
  const piece = useStore((s) => isPiece(s.doc));
  // Which facet is active in the filter bar; "All" shows every template. A book
  // and a story each remember their own.
  const [bookFilter, setBookFilter] = useState<string>("All");
  const [storyFilter, setStoryFilter] = useState<string>("All");
  if (!show || (piece && !story)) return null;
  const close = () => setPanel("showTemplates", false);

  const filter = story ? storyFilter : bookFilter;
  const setFilter = story ? setStoryFilter : setBookFilter;
  const filters = ["All", ...(story ? STORY_TEMPLATE_GROUPS : TEMPLATE_GROUPS)];
  const cards = story ? STORY_CARDS : BOOK_CARDS;
  const shown = filter === "All" ? cards : cards.filter((t) => t.groups.includes(filter));

  // A story with written scenes is asked what to do with them; otherwise there
  // is nothing to lose and the template goes straight in.
  const use = (t: ShortStoryTemplate) => {
    const written = writtenSceneCount(useStore.getState().doc.chapters[0]?.scenes ?? []);
    if (!written) return applyStoryTemplate(t.id, "replace");
    askConfirm({
      ...templateQuestion(written, t.scenes.length),
      altAction: { label: "Insert", onClick: () => applyStoryTemplate(t.id, "insert") },
      confirmLabel: "Replace",
      danger: true,
      onConfirm: () => applyStoryTemplate(t.id, "replace"),
    });
  };

  return (
    <Scrim onClose={close} z={60} center>
      <div
        onMouseDown={stop}
        className="flex max-h-[88vh] w-[min(980px,100%)] flex-col overflow-hidden rounded-2xl border border-rule bg-panel shadow-[0_30px_90px_rgba(0,0,0,0.5)]"
      >
        <div className="flex items-start gap-3 border-b border-rule px-[24px] py-5">
          <div className="flex-1">
            <div className="font-serif text-[19px] font-semibold text-ink">Start from a structure</div>
            <div className="mt-1 text-[12.5px] font-medium leading-[1.5] text-soft">
              {story
                ? "Start your scenes from a proven story skeleton. Your writing stays as it is."
                : "Insert a proven story skeleton as chapters, pre-sorted into acts. Insert adds to your board; Replace starts fresh."}
            </div>
          </div>
          <CloseButton onClick={close} />
        </div>
        {/* Facet filter bar. A plain flex-wrap row: sits on one line when the
            modal is wide, wraps on its own when it narrows. */}
        <div className="flex flex-wrap items-center gap-[7px] border-b border-rule px-[24px] py-[13px]">
          {filters.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-full border px-[13px] py-[6px] text-[12.5px] font-medium ${
                filter === f
                  ? "border-ink bg-ink text-bg"
                  : "border-rule text-soft hover:border-faint hover:text-ink"
              }`}
            >
              {f}
            </button>
          ))}
          <span className="ml-auto font-mono text-[11px] font-medium text-faint">
            {shown.length} {shown.length === 1 ? "template" : "templates"}
          </span>
        </div>
        {/* Responsive grid: auto-fill sizes columns to the modal width — 3 wide,
            2 at ~half screen, 1 on a phone — without any breakpoints. */}
        <div className="grid gap-[14px] overflow-auto px-[24px] py-5 [grid-template-columns:repeat(auto-fill,minmax(235px,1fr))]">
          {shown.map((t) => (
            <div
              key={t.id}
              className="flex flex-col gap-[9px] rounded-[13px] border border-rule bg-card p-[16px]"
            >
              {/* Name left, tag flush right. The tag is pinned rather than
                  trailing the name so it lands in the same place on every card;
                  `items-start` keeps it on the name's first line when the name
                  wraps, and `shrink-0` stops the pill breaking its own text
                  across two lines when the pair is wider than the column. */}
              <div className="flex items-start justify-between gap-[9px]">
                <span className="min-w-0 font-serif text-[16px] font-semibold leading-[1.25] text-ink">
                  {t.name}
                </span>
                <span className="mt-[2px] shrink-0 whitespace-nowrap rounded-full bg-chip px-[8px] py-[3px] text-[9.5px] font-semibold uppercase tracking-wide text-soft">
                  {t.tag}
                </span>
              </div>
              <div className="flex-1 text-[12.5px] leading-[1.5] text-soft">{t.blurb}</div>
              <div className="mt-[2px] flex items-center gap-2">
                <span className="flex-1 font-mono text-[11px] font-medium text-faint">
                  {t.count} {story && t.count === 1 ? "beat" : "beats"}
                </span>
                {story ? (
                  <button
                    onClick={() => use(SHORT_STORY_TEMPLATES.find((x) => x.id === t.id)!)}
                    className="rounded-lg bg-ink px-[14px] py-[7px] text-[12px] font-semibold text-bg"
                  >
                    Use
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => applyTemplate(t.id, "replace")}
                      className="rounded-lg border border-rule bg-panel px-3 py-[7px] text-[12px] font-medium text-ink hover:border-faint"
                    >
                      Replace
                    </button>
                    <button
                      onClick={() => applyTemplate(t.id, "insert")}
                      className="rounded-lg bg-ink px-[14px] py-[7px] text-[12px] font-semibold text-bg"
                    >
                      Insert
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Scrim>
  );
}
