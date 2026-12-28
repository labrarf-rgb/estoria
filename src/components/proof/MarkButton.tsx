import { useEffect, useRef, type CSSProperties } from "react";

/** The ribbon (left off here) and the flag (come back to this), one drawing each. */
export function Ribbon({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 13 19" className={`h-[19px] w-[13px] shrink-0 ${className}`}>
      <path d="M1.5 1.5h10v15.5l-5-3.8-5 3.8z" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function Flag({ className = "h-[16px] w-[13px]" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 13 16" className={`shrink-0 ${className}`} style={{ color: "var(--sw-1)" }}>
      <path d="M2 1v14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M2 2h9.5L9 5.2l2.5 3.3H2z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

export function markLabel(place: boolean, flagged: boolean): string {
  return `Bookmarks for this paragraph${place ? ", left off here" : ""}${flagged ? ", come back to this" : ""}`;
}

/** What a margin button shows: the marks, or an empty ribbon on hover, focus and the caret's paragraph. */
export function MarkIcons({ place, flagged, hint }: { place: boolean; flagged: boolean; hint: boolean }) {
  return (
    <>
      {place && <Ribbon className="fill-therefore stroke-therefore" />}
      {flagged && <Flag />}
      {!place && !flagged && (
        <Ribbon
          className={`fill-none stroke-faint group-hover:opacity-100 group-focus-visible:opacity-100 ${
            hint ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </>
  );
}

/** The two choices for one paragraph. */
export function MarkMenu({
  place,
  flagged,
  onPick,
  onClose,
  style,
}: {
  place: boolean;
  flagged: boolean;
  onPick: (kind: "place" | "flag") => void;
  /** `refocus`: closed from the keyboard, so focus goes back to the margin button. */
  onClose: (refocus: boolean) => void;
  style: CSSProperties;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    box.current?.querySelector("button")?.focus({ preventScroll: true });
    // In View the menu hangs below its paragraph: on the last one, bring it into sight.
    box.current?.scrollIntoView({ block: "nearest" });
    const outside = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!box.current?.contains(t) && !t.closest?.("[data-mark-button]")) close.current(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, []);
  const item =
    "flex items-center gap-[9px] rounded-lg px-[10px] py-[8px] text-left text-[12.5px] font-semibold text-ink hover:bg-chip focus-visible:bg-chip";
  return (
    <div
      ref={box}
      role="group"
      aria-label="Bookmark this paragraph"
      data-print-skip
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onClose(true);
      }}
      className="absolute z-[6] flex w-[206px] flex-col gap-[2px] rounded-[11px] border border-rule bg-card p-[6px] font-sans shadow-[0_16px_44px_rgba(0,0,0,0.28)]"
      style={style}
    >
      <button className={item} onClick={() => onPick("place")}>
        <Ribbon className="fill-therefore stroke-therefore" />
        {place ? 'Remove "Left off here"' : "Left off here"}
      </button>
      <button className={item} onClick={() => onPick("flag")}>
        <Flag />
        {flagged ? "Remove come-back flag" : "Come back to this"}
      </button>
    </div>
  );
}
