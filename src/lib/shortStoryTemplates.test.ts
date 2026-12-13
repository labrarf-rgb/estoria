import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/lib/templates";
import { newPiece } from "@/lib/piece";
import { SCENE_TEXT_MAX } from "@/lib/sceneFit";
import {
  applySceneTemplate,
  opensTemplatesOnNew,
  perSceneLabel,
  SCENE_PROMPTS,
  SHORT_STORY_TEMPLATES,
  STORY_TEMPLATE_GROUPS,
  takesStoryTemplates,
  templateQuestion,
  wordsPerScene,
  writtenSceneCount,
} from "@/lib/shortStoryTemplates";

const byId = (id: string) => SHORT_STORY_TEMPLATES.find((t) => t.id === id)!;
const inGroup = (g: string) => SHORT_STORY_TEMPLATES.filter((t) => t.group === g).map((t) => t.id);
const none = (n: number) => new Array(n).fill("none");

describe("the story template list", () => {
  it("is Blank, then 16 templates", () => {
    expect(SHORT_STORY_TEMPLATES).toHaveLength(17);
    expect(SHORT_STORY_TEMPLATES[0].id).toBe("blank");
    expect(SHORT_STORY_TEMPLATES[0].scenes).toEqual([""]);
  });

  it("puts each template in exactly one of Structure and Genre", () => {
    expect(STORY_TEMPLATE_GROUPS).toEqual(["Structure", "Genre"]);
    expect(inGroup("Structure")).toEqual([
      "blank", "jo-ha-kyu", "panchasandhi", "story-grid", "three-act", "kishotenketsu", "story-circle", "time-loop",
    ]);
    expect(inGroup("Genre")).toEqual([
      "mr-domestic", "mr-urban-dream", "mr-haunting", "romance", "mystery", "first-contact", "thriller", "heist", "horror",
    ]);
    expect(new Set(SHORT_STORY_TEMPLATES.map((t) => t.id)).size).toBe(17);
  });

  it("leaves out the dropped templates, the long structures and the life stories", () => {
    const offered = new Set(SHORT_STORY_TEMPLATES.map((t) => t.id));
    for (const id of ["fantasy-scifi", "adventure", "dystopian", "mr-generational", "stc", "hero-vogler", "hero-campbell", "propp"]) {
      expect(offered.has(id), id).toBe(false);
    }
    expect([...offered].some((id) => id.startsWith("bio-"))).toBe(false);
  });

  it("leaves the book list as it was", () => {
    expect(TEMPLATES).toHaveLength(34);
    expect(TEMPLATES.find((t) => t.id === "three-act")!.beats[0][2]).toMatch(/^Open on a snapshot/);
  });
});

describe("scene text", () => {
  it("is the beat name and prompt, within the scene cap", () => {
    for (const t of SHORT_STORY_TEMPLATES) {
      if (t.id === "blank") continue;
      const beats = TEMPLATES.find((b) => b.id === t.id)!.beats;
      expect(t.scenes).toHaveLength(beats.length);
      t.scenes.forEach((s, i) => {
        expect(s.startsWith(`${beats[i][0]}: `), s).toBe(true);
        expect(s.length, s).toBeLessThanOrEqual(SCENE_TEXT_MAX);
        expect(s).not.toMatch(/chapter|—/i);
      });
    }
  });

  it("rewords every beat of the eight short templates, and only theirs", () => {
    expect(Object.keys(SCENE_PROMPTS).sort()).toEqual([
      "jo-ha-kyu", "kishotenketsu", "mystery", "panchasandhi", "romance", "story-circle", "story-grid", "three-act",
    ]);
    for (const [id, prompts] of Object.entries(SCENE_PROMPTS)) {
      const names = TEMPLATES.find((t) => t.id === id)!.beats.map((b) => b[0]);
      expect(Object.keys(prompts)).toEqual(names);
    }
    const heist = TEMPLATES.find((t) => t.id === "heist")!.beats[0];
    expect(byId("heist").scenes[0]).toBe(`${heist[0]}: ${heist[2]}`);
  });
});

describe("applying to a story", () => {
  const block = byId("jo-ha-kyu").scenes;
  const written = { scenes: ["The shop", "The tide table"], sceneLinks: ["but" as const] };

  it("fills a new story without leaving its blank card", () => {
    const fresh = newPiece("story").chapters[0];
    for (const mode of ["insert", "replace"] as const) {
      expect(applySceneTemplate(fresh, block, mode)).toEqual({ scenes: block, sceneLinks: none(2) });
    }
  });

  it("insert keeps the writer's scenes first, with their seams", () => {
    expect(applySceneTemplate(written, block, "insert")).toEqual({
      scenes: ["The shop", "The tide table", ...block],
      sceneLinks: ["but", "none", "none", "none"],
    });
  });

  it("replace leaves only the template's scenes", () => {
    expect(applySceneTemplate(written, block, "replace")).toEqual({ scenes: block, sceneLinks: none(2) });
  });

  it("Blank replaces with one empty scene, or adds one", () => {
    const blank = byId("blank").scenes;
    expect(applySceneTemplate(written, blank, "replace")).toEqual({ scenes: [""], sceneLinks: [] });
    expect(applySceneTemplate(written, blank, "insert").scenes).toEqual(["The shop", "The tide table", ""]);
  });

  it("counts only scenes with text, which is what raises the question", () => {
    expect(writtenSceneCount([""])).toBe(0);
    expect(writtenSceneCount(["", "  \n", ""])).toBe(0);
    expect(writtenSceneCount(["", "A letter"])).toBe(1);
  });

  it("words the question for one scene, several, and Blank", () => {
    expect(templateQuestion(3, 8)).toEqual({
      message: "Your story already has 3 scenes",
      detail: "Insert keeps them and adds these 8 after. Replace deletes them and their text. Your writing in Write stays either way.",
    });
    expect(templateQuestion(1, 1).message).toBe("Your story already has 1 scene");
    expect(templateQuestion(1, 1).detail).toMatch(/^Insert keeps it and adds one blank scene after\. Replace deletes it and its text\./);
  });
});

describe("where templates are offered", () => {
  it("only on a short story among single pieces", () => {
    expect(takesStoryTemplates(newPiece("story"))).toBe(true);
    expect(takesStoryTemplates({ form: "piece" })).toBe(true);
    for (const kind of ["essay", "poem", "other"] as const) expect(takesStoryTemplates(newPiece(kind))).toBe(false);
    expect(takesStoryTemplates({})).toBe(false);
    expect(takesStoryTemplates({ form: "anthology", kind: "story" })).toBe(false);
  });

  it("the window opens for a new book or short story, not a series or other piece", () => {
    expect(opensTemplatesOnNew(false)).toBe(true);
    expect(opensTemplatesOnNew(false, "story")).toBe(true);
    expect(opensTemplatesOnNew(true)).toBe(false);
    expect(opensTemplatesOnNew(false, "poem")).toBe(false);
  });
});

describe("words per scene", () => {
  it("splits the target evenly, to the nearest ten", () => {
    expect(wordsPerScene(5000, 8)).toBe(630);
    expect(wordsPerScene(5000, 3)).toBe(1670);
    expect(wordsPerScene(500, 9)).toBe(56);
  });

  it("says \"word\" for one and \"words\" otherwise", () => {
    expect(perSceneLabel(1)).toBe("~1 word");
    expect(perSceneLabel(2)).toBe("~2 words");
    expect(perSceneLabel(630)).toBe("~630 words");
  });

  it("says nothing without a target", () => {
    expect(wordsPerScene(undefined, 8)).toBeNull();
    expect(wordsPerScene(0, 8)).toBeNull();
    expect(wordsPerScene(5000, 0)).toBeNull();
  });
});
