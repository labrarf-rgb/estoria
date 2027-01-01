import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryDoc } from "@/types";
import { memoryStorage } from "@/test/memoryDir";

/**
 * Another tab's save taken in while this one is being written in (the store's
 * `adoptLibrary`): the caret, and what is typed next, stay where they were.
 */

vi.stubGlobal("localStorage", memoryStorage());
vi.mock("@/lib/textMirror", () => ({
  // One line per paragraph, 10px each.
  lineTop: (ta: { value: string }, at: number, text = ta.value) => (text.slice(0, at).split("\n").length - 1) * 10,
}));
const { useStore } = await import("@/store/useStore");
const { normalizeDoc } = await import("@/store/persistence");

const PARAS = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} holds words of its own.`);
const TEXT = PARAS.join("\n");
const doc = (manuscript: string, other = "Another chapter.") =>
  normalizeDoc({
    id: "p1",
    projectTitle: "Synthetic",
    chapters: [
      { id: "c1", title: "One", manuscript },
      { id: "c2", title: "Two", manuscript: other },
    ],
  } as unknown as StoryDoc);

/** The textarea as the browser and React keep it: a new value puts the caret at the end. */
class Area {
  tagName = "TEXTAREA";
  text = TEXT;
  selectionStart = 0;
  selectionEnd = 0;
  selectionDirection = "none";
  scrollTop = 0;
  clientHeight = 100;
  get value() {
    return this.text;
  }
  setSelectionRange(a: number, b: number) {
    this.selectionStart = a;
    this.selectionEnd = b;
  }
  draw(value: string) {
    if (value === this.text) return;
    this.text = value;
    this.setSelectionRange(value.length, value.length);
  }
  key(k: string) {
    this.text = this.text.slice(0, this.selectionStart) + k + this.text.slice(this.selectionEnd);
    this.setSelectionRange(this.selectionStart + k.length, this.selectionStart + k.length);
    useStore.getState().setManuscript("c1", this.text);
  }
}

let ta: Area;
let off: () => void;
const place = (words: string) => ta.setSelectionRange(TEXT.indexOf(words), TEXT.indexOf(words));
const after = () => ta.value.slice(ta.selectionStart, ta.selectionStart + 12);
function arrives(next: StoryDoc) {
  useStore.getState().adoptLibrary({
    docs: new Map([["p1", next]]),
    activeId: "p1",
    changed: true,
    dirty: new Set(),
    copies: [],
    made: [],
    clashes: [],
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  ta = new Area();
  vi.stubGlobal("document", { activeElement: ta });
  useStore.setState({ doc: doc(TEXT), openCh: "c1" });
  off = useStore.subscribe((s) => ta.draw(s.doc.chapters[0].manuscript ?? ""));
});
afterEach(() => {
  off();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.stubGlobal("localStorage", memoryStorage());
});

describe("another tab's save taken in while writing", () => {
  it("in another chapter: letters typed right then stay in order", () => {
    place("Paragraph 20");
    arrives(doc(TEXT, "Changed in the other tab."));
    ta.key("a");
    vi.runAllTimers();
    ta.key("b");
    expect(ta.value).toBe(TEXT.replace("Paragraph 20", "abParagraph 20"));
  });

  it("in another chapter: a letter typed over a selection isn't left selected", () => {
    place("Paragraph 20");
    ta.selectionEnd += "Paragraph".length;
    arrives(doc(TEXT, "Changed in the other tab."));
    ta.key("a");
    vi.runAllTimers();
    ta.key("b");
    expect(ta.value).toBe(TEXT.replace("Paragraph 20", "ab 20"));
  });

  it("in this chapter: the caret is never at the end, so the next letter isn't typed there", () => {
    place("Paragraph 20");
    arrives(doc(`New first line.\n${TEXT}`));
    expect(after()).toBe("Paragraph 20");
    ta.key("a");
    vi.runAllTimers();
    ta.key("b");
    expect(ta.value).toBe(`New first line.\n${TEXT.replace("Paragraph 20", "abParagraph 20")}`);
  });

  it("changed above and below: the caret stays by the same words", () => {
    place("Paragraph 20");
    arrives(doc(`Up.\n${TEXT}\n${"A long new ending. ".repeat(60)}`.replace("Paragraph 30", "Reworked 30")));
    vi.runAllTimers();
    expect(after()).toBe("Paragraph 20");
  });

  it("the words around the caret stay put on screen", () => {
    place("Paragraph 20");
    ta.scrollTop = 150;
    arrives(doc(`One.\nTwo.\nThree.\n${TEXT}`));
    vi.runAllTimers();
    expect(ta.scrollTop).toBe(180);
  });

  it("scrolled away from the caret, the scroll is left alone", () => {
    place("Paragraph 35");
    ta.scrollTop = 0;
    arrives(doc(TEXT.replace("Paragraph 30", "Three\nmore\nlines\nParagraph 30")));
    vi.runAllTimers();
    expect(ta.scrollTop).toBe(0);
    expect(after()).toBe("Paragraph 35");
  });
});
