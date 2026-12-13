import type { Chapter, ConnType, PieceKind, StoryDoc } from "@/types";
import { TEMPLATES } from "@/lib/templates";

/**
 * Templates for a short story (a single piece of kind "story").
 *
 * A book template makes one chapter per beat. A story has no chapters, so each
 * beat becomes a **scene**: its name and prompt are the scene's text, which the
 * writer types over. Nothing new is stored, and the template's acts are dropped.
 *
 * The list is a subset of `TEMPLATES`, so names, tags, blurbs and beats have one
 * source. Left out: the structures and genre sheets that span more than a short
 * story holds, and the life-story arcs. Books keep every template.
 */

export const STORY_TEMPLATE_GROUPS = ["Structure", "Genre"] as const;
export type StoryTemplateGroup = (typeof STORY_TEMPLATE_GROUPS)[number];

export interface ShortStoryTemplate {
  id: string;
  name: string;
  tag: string;
  blurb: string;
  group: StoryTemplateGroup;
  /** Scene texts, in order. */
  scenes: string[];
}

/** In display order, after Blank. */
const OFFERED: Record<StoryTemplateGroup, string[]> = {
  Structure: ["jo-ha-kyu", "panchasandhi", "story-grid", "three-act", "kishotenketsu", "story-circle", "time-loop"],
  Genre: [
    "mr-domestic",
    "mr-urban-dream",
    "mr-haunting",
    "romance",
    "mystery",
    "first-contact",
    "thriller",
    "heist",
    "horror",
  ],
};

/**
 * The book prompts describe a stretch of chapters. These templates are short
 * enough to be written a scene a beat, so their prompts are reworded for one
 * scene, keyed by beat name. A template not listed here uses the book's prompts.
 */
export const SCENE_PROMPTS: Record<string, Record<string, string>> = {
  "jo-ha-kyu": {
    "Jo (slow beginning)": "Open slowly. Give the place its rhythm before anything moves.",
    "Ha (the break, accelerating)": "Break the rhythm. Shorter beats, one disruption after another.",
    "Kyu (rapid climax)": "Rush to the end and stop fast, sooner than the reader expects.",
  },
  panchasandhi: {
    "Mukha (Opening / seed)": "Plant the seed: what they hope for, and the first hint of the question.",
    "Pratimukha (Progression)": "The hope takes shape, then slips out of reach.",
    "Garbha (Development)": "They go after it in earnest, with the outcome still hidden.",
    "Vimarsha (Pause / crisis)": "Stop on a moment of doubt or setback where it looks lost.",
    "Nirvahana (Conclusion)": "Let the seed bear fruit and tie the threads in one scene.",
  },
  "story-grid": {
    "Inciting Incident": "Something knocks life off balance. Let the reader feel the question it raises.",
    "Progressive Complications": "Close one option at a time. Each try should leave fewer ways out.",
    "Turning Point": "One action or revelation that means they have to decide now.",
    "Crisis (best bad / irreconcilable)": "Two bad choices, or two good ones they cannot both have. Let them weigh it.",
    Climax: "They choose, in action. What they do shows who they are.",
    Resolution: "Show briefly what the choice changed, and leave a little open.",
  },
  "three-act": {
    "Opening Image": "One ordinary moment that sets the tone and hints at what has to change.",
    "Inciting Incident": "One thing happens that they cannot ignore. Name the problem it opens.",
    "Plot Point I": "They choose to act. End the scene where turning back gets hard.",
    "Rising Action": "One obstacle, harder than the last. Let it cost them something they wanted to keep.",
    Midpoint: "A win or a discovery that turns out wrong. The stakes go up.",
    "Plot Point II": "The lowest moment. The plan is gone. Show what they still hold.",
    Climax: "They face it head on. Let one action decide it.",
    Resolution: "One last image of what is different now. Stop before you explain it.",
  },
  kishotenketsu: {
    "Ki (Introduction)": "Set the people and the place, quietly. No hint of trouble yet.",
    "Sho (Development)": "Stay with it. Let the detail deepen without raising the tension.",
    "Ten (Twist)": "Bring in something that seems unrelated. Do not explain it yet.",
    "Ketsu (Reconciliation)": "Show how it connects, so the first two scenes read differently.",
  },
  "story-circle": {
    "You (comfort zone)": "Show them at home in a small routine they have stopped noticing.",
    "Need (a want)": "One small moment that shows what they are missing. No speeches.",
    "Go (cross the threshold)": "They step somewhere unfamiliar. Make the step visible.",
    "Search (adapt)": "They try, get it wrong, and learn one rule of this new place.",
    "Find (get what they wanted)": "They get what they came for, though not in the shape they pictured.",
    "Take (pay the price)": "Show what it costs. Let them give something up to keep it.",
    "Return (back to the familiar)": "They head back, carrying something they did not have before.",
    "Change (transformed)": "Put them back in the first routine and let one action show the change.",
  },
  romance: {
    "Meet Cute": "Put the two in one place. Let friction or charm start something.",
    "No Way / Adhesion": "Show why it cannot work, then what keeps them close anyway.",
    "Falling in Love": "One shared moment where a guard comes down.",
    "Midpoint of Love": "A high point that makes clear what they both stand to lose.",
    "The Rupture": "The secret, the lie or the outside force comes out. They pull apart.",
    "Dark Moment": "One of them alone with the loss, sure it is over.",
    "Grovel / Grand Gesture": "One of them risks pride or safety to show they have changed.",
    "Happily Ever After": "End on one shared, ordinary act that could not have happened at the start.",
  },
  mystery: {
    "The Crime": "Show the crime, or someone finding it. Leave one clear question.",
    "Detective Enters": "Bring in the one who will look, how they look, and why this one matters to them.",
    "First Clues": "The detective notices two details. One will matter; neither looks like it yet.",
    "Red Herring": "A suspect or theory that fits too well. Let them follow it.",
    Complication: "Raise the cost: a second harm, a hostile witness or a suspect gone.",
    "Midpoint Twist": "One fact turns the whole theory over.",
    "The Breakthrough": "They see the detail everyone missed. Let the reader see it too.",
    Confrontation: "They face the culprit and force the last piece out.",
    "The Reveal": "Say who, how and why, briefly, so the clues click into place.",
  },
};

const fromBook = (id: string, group: StoryTemplateGroup): ShortStoryTemplate => {
  const t = TEMPLATES.find((x) => x.id === id)!;
  return {
    id,
    name: t.name,
    tag: t.tag,
    blurb: t.blurb,
    group,
    scenes: t.beats.map(([title, , prompt]) => `${title}: ${SCENE_PROMPTS[id]?.[title] ?? prompt ?? ""}`),
  };
};

const BLANK: ShortStoryTemplate = {
  id: "blank",
  name: "Blank",
  tag: "Minimal",
  blurb: "Just one empty scene to start from scratch.",
  group: "Structure",
  scenes: [""],
};

export const SHORT_STORY_TEMPLATES: ShortStoryTemplate[] = [
  BLANK,
  ...STORY_TEMPLATE_GROUPS.flatMap((g) => OFFERED[g].map((id) => fromBook(id, g))),
];

/** Essays, poems and other pieces get no templates: the beats are about narrative. */
export const takesStoryTemplates = (doc: Pick<StoryDoc, "form" | "kind">): boolean =>
  doc.form === "piece" && (doc.kind ?? "story") === "story";

/** A new standalone book or short story opens the templates window on arrival. */
export const opensTemplatesOnNew = (series: boolean, piece?: PieceKind): boolean =>
  !series && (!piece || piece === "story");

/** Scenes the writer has put text in. An empty card is nothing to lose. */
export const writtenSceneCount = (scenes: string[]): number => scenes.filter((s) => s.trim()).length;

/**
 * A template's scenes laid into a story. "insert" adds them after the writer's,
 * dropping blank cards at the end of theirs so none is stranded mid-list; blanks
 * between written scenes stay. With nothing written there is nothing to add
 * after, so either mode gives just the template. Prose is not touched:
 * it is not divided by scenes (SPECS, "The beats are a guide").
 */
export function applySceneTemplate(
  ch: Pick<Chapter, "scenes" | "sceneLinks">,
  block: string[],
  mode: "insert" | "replace"
): { scenes: string[]; sceneLinks: ConnType[] } {
  // One past the last scene with text; 0 for none.
  const end = mode === "insert" ? ch.scenes.reduce((n, s, i) => (s.trim() ? i + 1 : n), 0) : 0;
  const keep = ch.scenes.slice(0, end);
  const scenes = keep.concat(block);
  const sceneLinks = Array.from({ length: Math.max(0, scenes.length - 1) }, (_, i): ConnType =>
    i < keep.length - 1 ? ch.sceneLinks[i] ?? "none" : "none"
  );
  return { scenes, sceneLinks };
}

/** The wording of the Cancel / Insert / Replace question. */
export function templateQuestion(written: number, adding: number): { message: string; detail: string } {
  const one = written === 1;
  const added = adding === 1 ? "one blank scene" : `these ${adding}`;
  return {
    message: `Your story already has ${written} ${one ? "scene" : "scenes"}`,
    detail: `Insert keeps ${one ? "it" : "them"} and adds ${added} after. Replace deletes ${
      one ? "it and its" : "them and their"
    } text. Your writing in Write stays either way.`,
  };
}

/**
 * The story's target split evenly across its scenes, for display only; `null`
 * without a target. Rounded to tens so it reads as the estimate it is.
 */
export function wordsPerScene(target: number | undefined, scenes: number): number | null {
  if (!target || target <= 0 || scenes <= 0) return null;
  const n = target / scenes;
  return n >= 100 ? Math.round(n / 10) * 10 : Math.max(1, Math.round(n));
}

/** The number above as a scene card prints it. */
export const perSceneLabel = (words: number): string =>
  `~${words.toLocaleString()} ${words === 1 ? "word" : "words"}`;
