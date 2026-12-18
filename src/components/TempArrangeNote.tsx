import { useStore } from "@/store/useStore";
import { useReadOnly } from "@/lib/useReadOnly";
import { TEMP_ARRANGE_COPY, tempLayoutShown } from "@/lib/tempArrange";

/**
 * The note after a Read only Auto-arrange: it says the arrangement is for this
 * window only, and offers the way back to the saved layout. Same pill as
 * `UpdateToast`. It can be dismissed (the layout stays; the toolbar's More menu
 * still has "Show saved layout"), and a new Auto-arrange shows it again. Hidden
 * when the arrangement doesn't apply to what is on screen.
 */
export function TempArrangeNote() {
  const readOnly = useReadOnly();
  const shown = useStore((s) =>
    tempLayoutShown(
      s.tempLayout,
      s.doc.id,
      s.doc.activeBookId,
      s.doc.seriesMode && s.level === "series",
      s.view
    )
  );
  const dismissed = useStore((s) => s.tempNoteDismissed);
  const clear = useStore((s) => s.clearTempLayout);
  const dismiss = useStore((s) => s.dismissTempNote);
  if (!shown || !readOnly || dismissed) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[92px] z-[90] flex justify-center px-[12px]">
      <div
        role="status"
        className="pointer-events-auto flex max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-x-[12px] gap-y-[6px] rounded-full border border-rule bg-card px-[16px] py-[9px] shadow-[var(--shadow)]"
      >
        <span className="text-[12.5px] text-ink">{TEMP_ARRANGE_COPY.note}</span>
        <button onClick={clear} className="rounded-lg bg-ink px-[11px] py-[5px] text-[12px] font-semibold text-bg">
          {TEMP_ARRANGE_COPY.action}
        </button>
        <button
          onClick={dismiss}
          aria-label="Dismiss"
          title="Dismiss"
          className="text-[13px] leading-none text-soft hover:text-ink"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
