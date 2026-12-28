import { canMakeAnthology, isAnthology } from "@/lib/anthology";
import { canCollapse, isPiece } from "@/lib/piece";
import { takesStoryTemplates } from "@/lib/shortStoryTemplates";
import type { StoryDoc } from "@/types";

/**
 * Which rows the File menu has for a project, in order. Labels and actions live
 * in `Toolbar`; the conditions live here so they can be tested.
 */

export type FileItemId =
  | "open"
  | "new"
  | "expand"
  | "collapse"
  | "anthology"
  | "book"
  | "series"
  | "template"
  | "import"
  | "save"
  | "backups"
  | "pace"
  | "proofread"
  | "author";

/** The submenus that open in place: "Change form" and "Import and save". */
export type FileGroupId = "form" | "files";

export type FileRow =
  | { kind: "item"; id: FileItemId }
  | { kind: "group"; id: FileGroupId; items: FileItemId[] }
  | { kind: "sep" };

/** A submenu needs two or more items. One is its own row; none is nothing. */
function group(id: FileGroupId, items: FileItemId[]): FileRow[] {
  if (items.length > 1) return [{ kind: "group", id, items }];
  return items.map((item) => ({ kind: "item", id: item }));
}

export function fileMenuRows(
  doc: StoryDoc,
  { onSeriesMap, backups }: { onSeriesMap: boolean; backups: boolean }
): FileRow[] {
  const piece = isPiece(doc);
  const anth = isAnthology(doc);
  const item = (id: FileItemId): FileRow => ({ kind: "item", id });
  const only = (when: boolean, id: FileItemId): FileItemId[] => (when ? [id] : []);
  const sep: FileRow = { kind: "sep" };

  const form = [
    ...only(piece, "expand"),
    ...only(canCollapse(doc), "collapse"),
    ...only(canMakeAnthology(doc), "anthology"),
    ...only(anth, "book"),
    ...only(!doc.form && !doc.seriesMode, "series"),
  ];
  const template = (!piece && !anth && !onSeriesMap) || takesStoryTemplates(doc);
  const files: FileItemId[] = ["import", "save", ...only(backups, "backups")];

  return [
    item("open"),
    item("new"),
    ...group("form", form),
    ...(template ? [item("template")] : []),
    sep,
    ...group("files", files),
    sep,
    item("pace"),
    item("proofread"),
    sep,
    item("author"),
  ];
}
