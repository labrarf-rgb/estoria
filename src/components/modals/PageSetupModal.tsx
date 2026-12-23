import { labelOf } from "@/lib/chapterRoles";
import { useMemo } from "react";
import { useStore } from "@/store/useStore";
import { Scrim, stop, CloseButton } from "@/components/ui/Overlay";
import {
  PRESETS,
  PRESET_GROUPS,
  bookPages,
  charsPerLine,
  geometry,
  pageSetupOf,
  pagesBefore,
  presetSummary,
  wordsPerPage,
} from "@/lib/pages";
import type { PageNumbering } from "@/types";

/**
 * Settings → Page setup: how this project's pages are estimated, and how its
 * .docx is laid out (the approved mockup, docs/pagecount/mockup/).
 *
 *  - **Show page details** hides every page addition when off: the toolbar,
 *    the chapter count, the markers and the status bar read words exactly as
 *    they did before pages existed. Format and numbering stay live, because
 *    they also set the .docx; only the estimate beside them dims.
 *  - **Format** is a preset in two groups, manuscript submission by region and
 *    print book trim sizes. Each fixes trim, margins, body size and leading;
 *    the quiet line under it lists them. No custom format (Ray can ask).
 *  - **Page numbering**: restart each chapter or continuous. A manuscript .docx
 *    numbers straight through whatever this says, as standard format asks.
 *
 * Saved with the project (`StoryDoc.pageSetup`), the one per-project item in a
 * Settings menu of device prefs, which is why the subtitle says so. A centred
 * Scrim like Author details, so under a scene it follows the small-dialog rule
 * (88% frame, the layer behind blurred, scene paused) with no styles of its own.
 */
export function PageSetupModal() {
  const show = useStore((s) => s.showPageSetup);
  const doc = useStore((s) => s.doc);
  const openCh = useStore((s) => s.openCh);
  const setPanel = useStore((s) => s.setPanel);
  const setPageSetup = useStore((s) => s.setPageSetup);

  const setup = useMemo(() => pageSetupOf(doc), [doc]);
  const p = setup.preset;
  const g = geometry(p);
  const book = useMemo(() => (show ? bookPages(doc, p) : null), [show, doc, p]);
  const wpp = useMemo(() => (show ? wordsPerPage(doc, p) : 0), [show, doc, p]);

  if (!show || !book) return null;
  const close = () => setPanel("showPageSetup", false);

  const noun = doc.form === "anthology" ? "piece" : "chapter";
  const open = doc.chapters.find((c) => c.id === openCh);
  const numHint =
    setup.numbering === "book"
      ? open && doc.form !== "piece"
        ? `Numbers run on through the book. ${noun === "piece" ? "This piece" : labelOf(doc, doc.chapters, open).long} starts on p. ${pagesBefore(doc, book, open.id) + 1}.`
        : "Numbers run on through the book."
      : p.group === "ms"
        ? `Each ${noun} starts at p. 1 here. The .docx numbers straight through, as manuscripts do.`
        : `Each ${noun} starts at p. 1, here and in the .docx.`;

  // The sheet, to scale: a right-hand page, inside margin on the left. One
  // scale for every format (15px an inch), shrunk only where a sheet's longer
  // side would not fit the column (168px across, 180px down): the Coffee Table.
  const scale = Math.min(15, 168 / p.w, 180 / p.h);
  const lineGap = Math.max(1, (p.h - p.m.t - p.m.b) * scale) / g.lpp;

  const segBtn = (on: boolean) =>
    `flex h-[27px] items-center justify-center rounded-[7px] text-[11.5px] ${
      on ? "bg-card font-semibold text-ink" : "font-medium text-soft hover:text-ink"
    }`;
  const label = "text-[11px] font-semibold uppercase tracking-wider text-faint";

  return (
    <Scrim onClose={close} z={70} center>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-setup-title"
        onMouseDown={stop}
        className="flex max-h-[86vh] w-[min(600px,100%)] flex-col overflow-hidden rounded-2xl border border-rule bg-panel shadow-[0_30px_90px_rgba(0,0,0,0.5)]"
      >
        <div className="flex items-start gap-3 border-b border-rule px-[24px] py-5">
          <div className="flex-1">
            <div id="page-setup-title" className="font-serif text-[18px] font-semibold text-ink">
              Page setup
            </div>
            <div className="mt-[3px] text-[12px] font-medium text-soft">
              How this project's pages are estimated and exported. Saved with the project, not this device.
            </div>
          </div>
          <CloseButton onClick={close} />
        </div>

        <div className="flex items-start justify-between gap-[14px] border-b border-rule px-[24px] py-[14px]">
          <div>
            <div id="page-setup-show" className="text-[12.5px] font-semibold text-ink">
              Show page details
            </div>
            <div id="page-setup-show-hint" className="mt-[2px] text-[11px] leading-[1.4] text-faint">
              Page counts in the toolbar and the chapter, and page markers in the text.
            </div>
          </div>
          <button
            role="switch"
            aria-checked={setup.show}
            aria-labelledby="page-setup-show"
            aria-describedby="page-setup-show-hint"
            onClick={() => setPageSetup({ show: !setup.show })}
            className="relative h-[20px] w-[34px] flex-none cursor-pointer rounded-full transition-colors duration-200"
            style={{ background: setup.show ? "var(--therefore)" : "var(--line)" }}
          >
            <span
              className="absolute top-[3px] h-[14px] w-[14px] rounded-full bg-card transition-[left] duration-200"
              style={{ left: setup.show ? 17 : 3 }}
            />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-[1fr_196px] gap-[22px] overflow-auto px-[24px] py-[18px]">
          <div className="flex flex-col gap-[13px]">
            <div className="flex flex-col gap-[6px]">
              <label htmlFor="page-setup-format" className={label}>
                Format
              </label>
              <div className="relative">
                <select
                  id="page-setup-format"
                  value={doc.pageSetup?.preset && PRESETS.some((x) => x.id === doc.pageSetup?.preset) ? doc.pageSetup.preset : p.id}
                  onChange={(e) => setPageSetup({ preset: e.target.value })}
                  className="w-full cursor-pointer appearance-none rounded-lg border border-rule bg-card py-[7px] pl-[10px] pr-[28px] text-[13px] font-medium text-ink hover:border-faint"
                >
                  {PRESET_GROUPS.map((grp) => (
                    <optgroup key={grp.group} label={grp.label}>
                      {PRESETS.filter((x) => x.group === grp.group).map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-[12px] top-1/2 mt-[-5px] h-[6px] w-[6px] rotate-45 border-b-[1.5px] border-r-[1.5px] border-soft"
                />
              </div>
              <span className="font-mono text-[10.5px] leading-[1.5] text-faint">{presetSummary(p, wpp)}</span>
            </div>

            <div className="flex flex-col gap-[6px]">
              <span id="page-setup-numbering" className={label}>
                Page numbering
              </span>
              <div
                role="radiogroup"
                aria-labelledby="page-setup-numbering"
                className="grid grid-cols-2 gap-[2px] rounded-[9px] bg-chip p-[3px]"
              >
                {(
                  [
                    ["chapter", `Restart each ${noun}`],
                    ["book", "Continuous"],
                  ] as [PageNumbering, string][]
                ).map(([v, text]) => (
                  <button
                    key={v}
                    role="radio"
                    aria-checked={setup.numbering === v}
                    onClick={() => setPageSetup({ numbering: v })}
                    className={segBtn(setup.numbering === v)}
                  >
                    {text}
                  </button>
                ))}
              </div>
              <span className="text-[11px] leading-[1.4] text-faint">{numHint}</span>
            </div>
          </div>

          {/* The estimate. Dims with page details off; the format still sets the export. */}
          <div
            className="flex flex-col items-center gap-[12px] border-l border-rule pl-[22px] transition-opacity"
            style={{ opacity: setup.show ? 1 : 0.42 }}
          >
            <div className="flex h-[180px] items-end justify-center">
              <div
                className="relative border border-rule bg-card shadow-[var(--shadow)]"
                style={{ width: p.w * scale, height: p.h * scale }}
              >
                <div
                  className="absolute overflow-hidden"
                  style={{ left: p.m.i * scale, right: p.m.o * scale, top: p.m.t * scale, bottom: p.m.b * scale }}
                >
                  {Array.from({ length: g.lpp }, (_, i) => (
                    <i
                      key={i}
                      className="block h-[1.5px] rounded-[1px] bg-line"
                      style={{
                        marginBottom: Math.max(0, lineGap - 1.5),
                        width: i % 7 === 6 ? "55%" : i % 7 === 0 ? "88%" : "100%",
                        marginLeft: i % 7 === 0 ? "12%" : undefined,
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div className="w-full text-center">
              {/* The verb comes first, and the unit sits on the number's line, so it reads as words, not pages. */}
              <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">Each page holds</div>
              <div className="mt-[6px] flex items-baseline justify-center gap-[6px] whitespace-nowrap">
                <span className="font-serif text-[30px] font-light leading-none text-ink">~{Math.round(wpp)}</span>
                <span className="font-serif text-[15px] text-soft">words</span>
              </div>
              <div className="mt-[10px] border-t border-rule pt-[8px] font-mono text-[10.5px] leading-[1.55] text-faint">
                about {charsPerLine(p)} characters a line
                <br />
                {g.lpp} lines a page
                <br />
                this {doc.form === "piece" ? "piece" : "book"}: ~{book.total.toLocaleString()}{" "}
                {book.total === 1 ? "page" : "pages"}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-[10px] border-t border-rule px-[24px] py-[14px]">
          <span className="text-[11.5px] font-medium text-faint">
            {setup.show
              ? "The format also sets the .docx in Save to file."
              : "Page counts are hidden in this project. The format still sets the .docx in Save to file."}
          </span>
          <div className="flex justify-end">
            <button onClick={close} className="rounded-[9px] bg-ink px-4 py-[8px] text-[12.5px] font-semibold text-bg">
              Done
            </button>
          </div>
        </div>
      </div>
    </Scrim>
  );
}
