import { describe, expect, it } from "vitest";
import { fileMenuRows, type FileRow } from "./fileMenu";
import { emptyStory } from "@/data/emptyStory";
import type { StoryDoc } from "@/types";

const doc = (over: Partial<StoryDoc> = {}): StoryDoc => ({ ...emptyStory(), ...over });
/** One string per row: an item id, "group[items]", or "-" for a separator. */
const shape = (rows: FileRow[]) =>
  rows.map((r) => (r.kind === "sep" ? "-" : r.kind === "item" ? r.id : `${r.id}[${r.items.join(" ")}]`));
const rows = (d: StoryDoc, opts: Partial<{ onSeriesMap: boolean; backups: boolean }> = {}) =>
  shape(fileMenuRows(d, { onSeriesMap: false, backups: true, ...opts }));

const tail = ["-", "files[import save backups]", "-", "pace", "proofread", "-", "author"];

describe("fileMenuRows", () => {
  it("gives a standalone book a Change form submenu", () => {
    expect(rows(doc())).toEqual(["open", "new", "form[collapse anthology series]", "template", ...tail]);
  });

  it("shows a single piece's one change of form as its own row", () => {
    expect(rows(doc({ form: "piece", kind: "story" }))).toEqual(["open", "new", "expand", "template", ...tail]);
    // Only a short story takes templates.
    expect(rows(doc({ form: "piece", kind: "poem" }))).toEqual(["open", "new", "expand", ...tail]);
  });

  it("shows an anthology's one change of form as its own row", () => {
    expect(rows(doc({ form: "anthology" }))).toEqual(["open", "new", "book", ...tail]);
  });

  it("gives a book in a series no change of form, and no template on the series map", () => {
    const series = doc({ seriesMode: true });
    expect(rows(series)).toEqual(["open", "new", "template", ...tail]);
    expect(rows(series, { onSeriesMap: true })).toEqual(["open", "new", ...tail]);
  });

  it("keeps Import and save a submenu without backups", () => {
    expect(rows(doc(), { backups: false })).toContain("files[import save]");
  });
});
