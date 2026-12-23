import type { ChapterLabel } from "@/lib/chapterRoles";

/** Box and type per place; a role swaps the filled number for an outlined name. */
const SIZES = {
  head: { box: "rounded-[7px] px-[9px] py-[4px]", num: "text-[13px]", role: "text-[11px]" },
  card: { box: "rounded-md px-[7px] py-[2px]", num: "text-[11px]", role: "text-[9.5px] leading-[1.6]" },
  chip: { box: "rounded px-[6px] py-[1px]", num: "text-[10px]", role: "text-[9px] leading-[1.55]" },
} as const;

/** The "03" / "PROLOGUE" badge. */
export function ChapterBadge({ label, size }: { label: ChapterLabel; size: keyof typeof SIZES }) {
  const s = SIZES[size];
  return (
    <span
      className={`shrink-0 whitespace-nowrap border ${s.box} font-semibold ${
        label.role
          ? `border-soft uppercase tracking-[0.1em] text-soft ${s.role}`
          : `border-ink bg-ink font-mono text-bg ${s.num}`
      }`}
    >
      {label.badge}
    </span>
  );
}
