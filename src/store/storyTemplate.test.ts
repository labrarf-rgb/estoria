import { beforeEach, describe, expect, it } from "vitest";
import type { Chapter, PieceKind } from "@/types";
import { newPiece } from "@/lib/piece";
import { SHORT_STORY_TEMPLATES } from "@/lib/shortStoryTemplates";
import { useStore } from "@/store/useStore";

/**
 * The story-template action end to end: the window's Use button, the
 * Cancel / Insert / Replace question and what lands in the document.
 */

const store = () => useStore.getState();
const chapter = () => store().doc.chapters[0];
const dialog = () => store().confirm!;
const block = SHORT_STORY_TEMPLATES.find((t) => t.id === "three-act")!.scenes;

/** Opens a single piece with the given scenes, the templates window showing. */
function open(scenes: string[] = [""], kind: PieceKind = "story", over: Partial<Chapter> = {}) {
  const doc = newPiece(kind);
  const sceneLinks = scenes.slice(1).map(() => "but" as const);
  useStore.setState({
    doc: { ...doc, chapters: [{ ...doc.chapters[0], scenes, sceneLinks, ...over }] },
    confirm: null,
    showTemplates: true,
    chapterMode: "manuscript",
  });
}

/** Scenes, seams and both layouts agree, and the window has closed on the Map. */
function expectLanded(scenes: string[]) {
  const ch = chapter();
  expect(ch.scenes).toEqual(scenes);
  expect(ch.sceneLinks).toHaveLength(scenes.length - 1);
  expect(ch.scenePos).toHaveLength(scenes.length);
  expect(ch.scenePosCompact).toHaveLength(scenes.length);
  expect(store().showTemplates).toBe(false);
  expect(store().chapterMode).toBe("map");
}

describe("using a story template", () => {
  beforeEach(() => open());

  it("goes straight into a new story, and tells the canvas to drop its selection", () => {
    const seq = store().storyTemplateSeq;
    store().chooseStoryTemplate("three-act");
    expect(store().confirm).toBeNull();
    expectLanded(block);
    expect(store().storyTemplateSeq).toBe(seq + 1);
  });

  it("Blank goes straight into a new story as one empty scene", () => {
    store().chooseStoryTemplate("blank");
    expect(store().confirm).toBeNull();
    expectLanded([""]);
  });

  it("asks when there are written scenes, and Cancel changes nothing", () => {
    open(["The shop", "The tide table"]);
    const before = store().doc;
    store().chooseStoryTemplate("three-act");
    expect(dialog().message).toBe("Your story already has 2 scenes");
    store().closeConfirm();
    expect(store().doc).toBe(before);
    expect(store().showTemplates).toBe(true);
  });

  it("Insert adds after the writer's scenes, without their trailing blank cards", () => {
    open(["The shop", "", "The tide table", "", "  "]);
    store().chooseStoryTemplate("three-act");
    dialog().altAction!.onClick();
    expectLanded(["The shop", "", "The tide table", ...block]);
    expect(chapter().sceneLinks.slice(0, 3)).toEqual(["but", "but", "none"]);
  });

  it("Replace leaves the prose, its counts and the other chapters", () => {
    open(["The shop"], "story", { manuscript: "The bell rang.", words: 3, target: 5000 });
    const extra = { ...chapter(), id: "from-phone", num: 2, scenes: ["Kept"], sceneLinks: [] };
    useStore.setState((s) => ({ doc: { ...s.doc, chapters: [...s.doc.chapters, extra] } }));
    store().chooseStoryTemplate("three-act");
    dialog().onConfirm();
    expectLanded(block);
    expect(chapter()).toMatchObject({ manuscript: "The bell rang.", words: 3, target: 5000 });
    expect(store().doc.chapters[1]).toEqual(extra);
  });

  it("Blank can be inserted or can replace", () => {
    open(["The shop", ""]);
    store().chooseStoryTemplate("blank");
    dialog().altAction!.onClick();
    expectLanded(["The shop", ""]);

    open(["The shop", "The tide table"]);
    store().chooseStoryTemplate("blank");
    dialog().onConfirm();
    expectLanded([""]);
  });

  it("the open question counts the scenes as they are now, not as they were", () => {
    open(["The shop"]);
    store().chooseStoryTemplate("three-act");
    // A sync pull lands under the dialog.
    const doc = store().doc;
    store().replaceDoc({ ...doc, chapters: [{ ...doc.chapters[0], scenes: ["The shop", "From the phone"], sceneLinks: ["none"] }] });
    expect(dialog().live!().message).toBe("Your story already has 2 scenes");
    dialog().altAction!.onClick();
    expectLanded(["The shop", "From the phone", ...block]);
  });

  it("does nothing on an essay or poem, or with no chapter", () => {
    for (const kind of ["essay", "poem"] as const) {
      open(["A line"], kind);
      const before = store().doc;
      store().chooseStoryTemplate("three-act");
      store().applyStoryTemplate("three-act", "replace");
      expect(store().doc).toBe(before);
      expect(store().confirm).toBeNull();
    }
    useStore.setState({ doc: { ...newPiece("story"), chapters: [] } });
    const empty = store().doc;
    store().applyStoryTemplate("three-act", "replace");
    expect(store().doc).toBe(empty);
  });
});
