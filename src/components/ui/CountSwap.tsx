import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useStore, type CountUnit } from "@/store/useStore";
import { useHydrated } from "@/store/hydration";
import { pageSetupOf, type ResolvedPageSetup } from "@/lib/pages";

/**
 * Words or pages, wherever a count can show either (the toolbar stat, the
 * chapter count, the status bar).
 *
 * `unit` is what to show: the device pref, but words whenever this project's
 * page details are off, so with the switch off every count reads exactly as it
 * did before pages existed. `toggle` flips the one pref every count shares.
 */
export function useCountUnit(): { setup: ResolvedPageSetup; unit: CountUnit; toggle: () => void } {
  // The stored object, not a resolved copy: a selector must return the same
  // value while nothing changed, or every store update re-renders.
  const stored = useStore((s) => s.doc.pageSetup);
  const setup = useMemo(() => pageSetupOf({ pageSetup: stored }), [stored]);
  const pref = useStore((s) => s.countUnit);
  const toggle = useStore((s) => s.toggleCountUnit);
  return { setup, unit: setup.show ? pref : "words", toggle };
}

/** How long typing has to pause before page estimates catch up. */
export const PAGE_SETTLE_MS = 150;

/**
 * `value` as of the last pause in its changes, for page estimates: laying out
 * a long chapter costs milliseconds, and a page count only moves at paragraph
 * scale, so it is not worth doing on every keystroke. A new `id` (another
 * chapter, another project), another draft version or series book, and the
 * project read back on launch take the value at once, as does the first
 * render. Off (`on` false) it is just `value`, with no timer and no extra
 * render.
 */
export function useSettled<T>(value: T, on: boolean, id?: string): T {
  // The stored project arrives after the first render (persist reads it back
  // asynchronously): that arrival is not typing, so it shows at once rather
  // than after a pause (no "~0 pages" flash on a reload).
  const hydrated = useHydrated();
  // Another draft version (or book of a series) is another text: shown at once.
  const draft = useStore((s) => s.doc.activeDraftId);
  const bookId = useStore((s) => s.doc.activeBookId);
  const key = `${id ?? ""}|${hydrated ? 1 : 0}|${draft ?? ""}|${bookId ?? ""}`;
  const [held, setHeld] = useState({ value, key, on });
  useEffect(() => {
    if (!on || Object.is(held.value, value)) return;
    const t = window.setTimeout(() => setHeld({ value, key, on }), PAGE_SETTLE_MS);
    return () => clearTimeout(t);
  }, [on, value, key, held.value]);
  // Switched on, or onto another chapter: start from the value as it is now.
  // (State set during render, React's pattern for state derived from props.)
  if (on && (!held.on || !Object.is(held.key, key))) {
    setHeld({ value, key, on });
    return value;
  }
  if (!on && held.on) setHeld({ value, key, on });
  return on ? held.value : value;
}

/**
 * Both readings in one grid cell, only `on` visible. The hidden one keeps its
 * room (`visibility: hidden`, out of the accessibility tree), so the slot is as
 * wide as the wider reading and nothing beside it moves when the unit swaps
 * (Ray, round 2). `align` says which edge holds still.
 */
export function Slot({
  on,
  children,
  align = "start",
  itemClassName = "",
}: {
  on: number;
  children: ReactNode[];
  align?: "start" | "end";
  itemClassName?: string;
}) {
  return (
    <span className="inline-grid align-baseline" style={{ justifyItems: align }}>
      {children.map((c, i) => (
        <span
          key={i}
          // The hidden reading can hold a control (the planned-words input),
          // which must not take focus or clicks.
          inert={i !== on}
          aria-hidden={i === on ? undefined : true}
          className={`${i === on ? "" : "invisible"} ${itemClassName}`}
          style={{ gridArea: "1 / 1" }}
        >
          {c}
        </span>
      ))}
    </span>
  );
}
