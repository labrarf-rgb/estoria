import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import type { Chapter } from "@/types";

/**
 * How often `EditLayer` lays the chapter out again. Its drift check once
 * repeated on every frame for as long as a long chapter stayed open, and each
 * pause in typing started another such loop. The real component runs here, on a
 * few hooks and elements that stand in for React and the page.
 */

type Effect = { deps?: unknown[]; cleanup?: void | (() => void) };
const hooks = vi.hoisted(() => ({
  slots: [] as unknown[],
  at: 0,
  layout: [] as (() => void)[],
  passive: [] as (() => void)[],
}));

vi.mock("react", async (orig) => {
  const slot = <T,>(make: () => T): T => {
    const i = hooks.at++;
    if (!(i in hooks.slots)) hooks.slots[i] = make();
    return hooks.slots[i] as T;
  };
  const effect = (queue: (() => void)[]) => (run: () => void | (() => void), deps?: unknown[]) => {
    const e = slot<Effect>(() => ({}));
    if (e.deps && deps?.every((d, i) => Object.is(d, e.deps![i]))) return;
    e.deps = deps;
    queue.push(() => {
      e.cleanup?.();
      e.cleanup = run();
    });
  };
  return {
    ...(await orig<typeof import("react")>()),
    useRef: (v: unknown) => slot(() => ({ current: v })),
    useState: (v: unknown) => {
      const s = slot(() => ({ v }));
      return [s.v, (next: unknown) => (s.v = next)];
    },
    useLayoutEffect: effect(hooks.layout),
    useEffect: effect(hooks.passive),
  };
});
vi.mock("@/components/ProsePane", () => ({ PageMarkerFace: () => null }));
vi.mock("@/components/ui/CountSwap", () => ({ useSettled: (v: unknown) => v }));
vi.mock("@/lib/useReadOnly", () => ({ useReadOnly: () => false }));
vi.mock("./marks", () => ({ toggleMark: () => {}, useChapterMarks: () => ({ place: null, flags: new Map() }) }));
vi.mock("./MarkButton", () => ({ markLabel: () => "", MarkIcons: () => null, MarkMenu: () => null }));

const { EditLayer } = await import("./EditLayer");

const LINE = 27.9;
let lines = 0;
/** How much taller the hidden copy comes out than the textarea. */
let gap = 0;
let measured = 0;
let frames = new Map<number, () => void>();
let frameId = 0;
let resized = () => {};
let fontsReady = () => {};

const element = () => ({
  style: {} as Record<string, string>,
  offsetTop: 0,
  offsetHeight: LINE,
  get scrollHeight() {
    return Math.round(lines * LINE + gap);
  },
  replaceChildren(...parts: unknown[]) {
    if (parts.length) measured++;
  },
});
const textarea = () => ({
  value: "",
  scrollTop: 0,
  clientWidth: 1000,
  offsetWidth: 1010,
  clientHeight: 700,
  get scrollHeight() {
    return Math.round(lines * LINE);
  },
  addEventListener: () => {},
  removeEventListener: () => {},
});

const taRef = { current: textarea() };
const markers = new Map();
let open = { id: "c1", text: "One.\n\nTwo." };

function attach(node: unknown): void {
  if (Array.isArray(node)) return node.forEach(attach);
  if (!node || typeof node !== "object" || !("props" in node)) return;
  const { ref, children } = (node as ReactElement<{ ref?: { current: unknown }; children?: unknown }>).props;
  if (ref && !ref.current) ref.current = element();
  attach(children);
}

function render(next: Partial<typeof open> = {}): void {
  open = { ...open, ...next };
  taRef.current.value = open.text;
  hooks.at = 0;
  attach(
    EditLayer({
      taRef: taRef as unknown as React.RefObject<HTMLTextAreaElement>,
      ch: { id: open.id } as Chapter,
      text: open.text,
      markers,
      offset: 0,
      flash: null,
    })
  );
  hooks.layout.splice(0).forEach((run) => run());
  hooks.passive.splice(0).forEach((run) => run());
}

const unmount = () => hooks.slots.forEach((s) => (s as Effect | null)?.cleanup?.());

/** Run `n` frames; how many times the chapter was laid out in them. */
function idle(n: number): number {
  const before = measured;
  for (let i = 0; i < n; i++) {
    const due = [...frames.values()];
    frames.clear();
    due.forEach((run) => run());
  }
  return measured - before;
}

const pause = (text: string) => {
  render({ text });
  vi.advanceTimersByTime(200);
};

beforeEach(() => {
  vi.useFakeTimers();
  hooks.slots.length = 0;
  frames = new Map();
  measured = 0;
  open = { id: "c1", text: "One.\n\nTwo." };
  taRef.current = textarea();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => (frames.set(++frameId, run), frameId));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("getComputedStyle", () => ({ lineHeight: `${LINE}px`, paddingLeft: "40px", paddingRight: "40px" }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(run: () => void) {
        resized = run;
      }
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal("document", {
    createElement: element,
    addEventListener: () => {},
    removeEventListener: () => {},
    fonts: { ready: { then: (run: () => void) => (fontsReady = run) } },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a chapter the copy never quite matches", () => {
  // Further off than rounding explains, and it stays that way.
  beforeEach(() => {
    lines = 500;
    gap = 60;
  });

  it("stops measuring once nothing changes", () => {
    render();
    vi.advanceTimersByTime(200);
    idle(3);
    expect(idle(100)).toBe(0);
  });

  it("repeats once after a pause, however many pauses came before", () => {
    render();
    vi.advanceTimersByTime(200);
    idle(3);
    for (let i = 0; i < 30; i++) {
      pause(`${open.text}e`);
      expect(frames.size).toBe(1);
      expect(idle(5)).toBe(1);
    }
    expect(idle(100)).toBe(0);
  });

  it("keeps one repeat waiting when several changes land in one frame", () => {
    render();
    resized();
    fontsReady();
    vi.advanceTimersByTime(200);
    expect(frames.size).toBe(1);
    expect(idle(5)).toBe(1);
  });

  it("drops the waiting repeat for another chapter, and on closing", () => {
    render();
    const [first] = frames.keys();
    render({ id: "c2", text: "Another." });
    expect(frames.has(first)).toBe(false);
    expect(frames.size).toBe(1);
    unmount();
    expect(frames.size).toBe(0);
  });
});

it("a long chapter's rounding is not drift", () => {
  for (const n of [99, 146, 284, 471, 575, 2000]) {
    hooks.slots.length = 0;
    lines = n;
    gap = n / 64;
    render();
    vi.advanceTimersByTime(200);
    expect(frames.size, `${n} lines`).toBe(0);
  }
});

it("a line's difference is measured again, on opening, resizing and a font arriving", () => {
  lines = 575;
  gap = LINE;
  render();
  expect(idle(5)).toBe(1);
  resized();
  expect(idle(5)).toBe(1);
  fontsReady();
  expect(idle(5)).toBe(1);
});
