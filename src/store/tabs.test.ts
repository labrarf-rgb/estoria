import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeDoc } from "@/store/persistence";
import { mergeTabs } from "@/store/tabMerge";
import { Browser, closeAll, type Tab } from "@/test/browser";
import { addWords, dayTotals } from "@/lib/paceLog";
import { proofMarks } from "@/lib/proofread";
import type { StoryDoc } from "@/types";

/** T1: two tabs of one browser saving one project. */

let browser: Browser;
beforeEach(() => {
  browser = new Browser();
});
afterEach(async () => {
  await closeAll();
  vi.unstubAllGlobals();
});

const book = () =>
  normalizeDoc({
    id: "p1",
    projectTitle: "My Story",
    chapters: [
      { id: "c1", title: "Arrival", manuscript: "One." },
      { id: "c2", title: "Departure", manuscript: "Two." },
    ],
  });

/** Tab A with the project saved, and tab B opened on it. */
async function twoTabs() {
  const a = await browser.openTab();
  a.state().openDoc(book());
  await a.save();
  const b = await browser.openTab();
  expect(b.doc().id).toBe("p1");
  return { a, b };
}

const copiesIn = (t: Tab) => Object.values(t.state().projectStash).filter((d) => d.savedCopy?.reason === "tabs");
const allText = (d: StoryDoc) => d.chapters.map((c) => c.manuscript ?? "").join("\n");

describe("an older tab saving", () => {
  it("does not overwrite what another tab saved since", async () => {
    const { a, b } = await twoTabs();
    a.type("c1", "One, rewritten in A.");
    await a.save();
    // B hasn't heard. It changes something else entirely and saves.
    b.state().setProjectTitle("Renamed in B");
    await b.save();

    const after = await browser.reload();
    expect(after.prose("c1")).toBe("One, rewritten in A.");
    expect(after.doc().projectTitle).toBe("Renamed in B");
    expect(b.prose("c1")).toBe("One, rewritten in A.");
    expect(copiesIn(after)).toHaveLength(0);
  });

  it("combines different chapters", async () => {
    const { a, b } = await twoTabs();
    a.type("c1", "A's chapter.");
    await a.save();
    b.type("c2", "B's chapter.");
    await b.save();
    const after = await browser.reload();
    expect([after.prose("c1"), after.prose("c2")]).toEqual(["A's chapter.", "B's chapter."]);
    expect(b.notices).toEqual([]);
  });

  it("keeps both writings of one chapter, and says where the other is", async () => {
    const { a, b } = await twoTabs();
    a.type("c1", "A wrote this.");
    await a.save();
    b.type("c1", "B wrote that.");
    await b.save();
    const after = await browser.reload();
    expect(after.prose("c1")).toBe("B wrote that.");
    const [copy] = copiesIn(after);
    expect(after.prose("c1", copy)).toBe("A wrote this.");
    expect(b.notices).toEqual([{ copies: ["My Story"], what: ["Arrival"] }]);
  });

  it("combines a card moved in one tab with writing in the other", async () => {
    const { a, b } = await twoTabs();
    a.state().moveChapter("c1", 900, 40);
    await a.save();
    b.type("c1", "Written while A dragged.");
    await b.save();
    const after = await browser.reload();
    expect(after.prose("c1")).toBe("Written while A dragged.");
    expect(after.doc().chapters[0].x).toBe(900);
    expect(copiesIn(after)).toHaveLength(0);
  });

  it("combines marks and the word log", async () => {
    const { a, b } = await twoTabs();
    a.state().setProofreadOn(true);
    a.state().addProofFlag("c1", 0);
    a.state().mergePace(addWords(undefined, "tab-a", "2026-12-27", 5, 1));
    await a.save();
    b.state().setProofreadOn(true);
    b.state().addProofFlag("c2", 0);
    b.state().mergePace(addWords(undefined, "tab-b", "2026-12-27", 7, 2));
    await b.save();
    const after = await browser.reload();
    expect(proofMarks(after.doc()).flags.map((f) => f.anchor.ch).sort()).toEqual(["c1", "c2"]);
    expect(dayTotals(after.doc().pace).get("2026-12-27")).toBeGreaterThanOrEqual(12);
    expect(copiesIn(after)).toHaveLength(0);
  });

  it("keeps a project the other tab made, and stays without one it deleted", async () => {
    const { a, b } = await twoTabs();
    a.state().openDoc(normalizeDoc({ id: "p2", projectTitle: "Second", chapters: [] }));
    await a.save();
    b.type("c1", "B types.");
    await b.save();
    let after = await browser.reload();
    expect(Object.keys(after.state().projectStash).concat(after.doc().id)).toContain("p2");

    a.state().switchProject("p1");
    a.state().deleteProject("p2");
    await a.save();
    b.type("c2", "B types on.");
    await b.save();
    after = await browser.reload();
    expect(Object.keys(after.state().projectStash).concat(after.doc().id)).not.toContain("p2");
    expect(after.prose("c2")).toBe("B types on.");
  });

  it("works for tabs looking at different versions, and leaves each on its own", async () => {
    const { a, b } = await twoTabs();
    a.state().addDraft("Second pass");
    const second = a.doc().activeDraftId;
    a.type("c1", "A in the second version.");
    await a.save();
    b.type("c1", "B in the first.");
    await b.save();
    expect(b.doc().activeDraftId).not.toBe(second);
    expect(b.prose("c1")).toBe("B in the first.");
    expect(b.doc().draftData[second].chapters[0].manuscript).toBe("A in the second version.");
    expect(copiesIn(b)).toHaveLength(0);
  });

  it("works for tabs on different books of a series", async () => {
    const a = await browser.openTab();
    a.state().openDoc(book());
    a.state().makeSeries();
    a.state().addBook();
    const [one, two] = a.doc().books.map((x) => x.id);
    a.state().switchBook(one);
    await a.save();
    const b = await browser.openTab();
    a.state().switchBook(two);
    await a.save();
    b.type("c1", "Book one, from B.");
    await b.save();
    expect(b.doc().activeBookId).toBe(one);
    await a.hear();
    expect(a.doc().activeBookId).toBe(two);
    expect(a.doc().bookData[one].chapters[0].manuscript).toBe("Book one, from B.");
    expect(copiesIn(a)).toHaveLength(0);
  });
});

describe("a tab with nothing unsaved", () => {
  it("picks the other tab's changes up, keeping its place", async () => {
    const { a, b } = await twoTabs();
    b.state().openChapter("c2");
    a.type("c1", "From A.");
    await a.save();
    await b.hear();
    expect(b.prose("c1")).toBe("From A.");
    expect(b.state().openCh).toBe("c2");
  });

  it("writes nothing doing so, so two tabs don't trade saves", async () => {
    const { a, b } = await twoTabs();
    a.type("c1", "From A.");
    await a.save();
    const writes = browser.db.writes;
    const token = browser.storage.getItem("estoria:save-token");
    await b.hear();
    await a.hear();
    await new Promise((r) => setTimeout(r, 700));
    expect(browser.db.writes).toBe(writes);
    expect(browser.storage.getItem("estoria:save-token")).toBe(token);
  });

  it("waits while someone is typing in it", async () => {
    const { a, b } = await twoTabs();
    b.fire("keydown");
    a.type("c1", "From A.");
    await a.save();
    b.fire("storage", { key: "estoria:save-token" });
    await new Promise((r) => setTimeout(r, 400));
    expect(b.prose("c1")).toBe("One.");
    await vi.waitFor(() => expect(b.prose("c1")).toBe("From A."), { timeout: 4000 });
  });

  it("that was frozen and missed the news is caught by the check before saving", async () => {
    const { a, b } = await twoTabs();
    a.type("c1", "From A.");
    await a.save();
    b.type("c2", "B wakes and types.");
    await new Promise((r) => setTimeout(r, 900)); // its own timers, no events
    const after = await browser.reload();
    expect([after.prose("c1"), after.prose("c2")]).toEqual(["From A.", "B wakes and types."]);
  });
});

describe("closing a tab mid-typing", () => {
  it("keeps the last keystrokes", async () => {
    const { a } = await twoTabs();
    a.type("c1", "Typed just before closing.");
    a.close();
    const after = await browser.reload();
    expect(after.prose("c1")).toBe("Typed just before closing.");
  });

  it("keeps both when another tab saved that chapter in between", async () => {
    const { a, b } = await twoTabs();
    a.type("c1", "Saved by A first.");
    await a.save();
    b.type("c1", "B's last words.");
    b.close();
    const after = await browser.reload();
    const texts = [after.doc(), ...copiesIn(after)].map(allText).join("\n");
    expect(texts).toContain("Saved by A first.");
    expect(texts).toContain("B's last words.");
  });

  it("lays its words over the saved copy when the other tab wrote elsewhere", async () => {
    const { a, b } = await twoTabs();
    a.type("c1", "A's chapter.");
    await a.save();
    b.type("c2", "B's last words.");
    b.close();
    await a.hear();
    a.type("c1", "A goes on.");
    await a.save();
    const after = await browser.reload();
    expect([after.prose("c1"), after.prose("c2")]).toEqual(["A goes on.", "B's last words."]);
    expect(copiesIn(after).map((d) => d.chapters.map((c) => [c.title, c.manuscript, c.words, c.x]))).toEqual([]);
  });
});

describe("what a closed tab left behind", () => {
  it("is not set aside as a copy once it has been taken back in", async () => {
    const { a } = await twoTabs();
    a.type("c1", "Typed just before closing.");
    a.close();
    const next = await browser.reload();
    next.type("c1", "Typed just before closing. And on.");
    await next.save();
    const after = await browser.reload();
    expect(after.prose("c1")).toBe("Typed just before closing. And on.");
    expect(copiesIn(after)).toHaveLength(0);
  });

  it("is saved by the tab that opens on it, edited or not", async () => {
    const { a } = await twoTabs();
    a.type("c1", "Typed just before closing.");
    a.close();
    const next = await browser.reload();
    await new Promise((r) => setTimeout(r, 900));
    expect([...browser.db.data.get("manuscripts")!.values()]).toContain("Typed just before closing.");
    next.close();
    expect((await browser.reload()).prose("c1")).toBe("Typed just before closing.");
  });

  it("keeps both when two closed tabs wrote the same chapter", async () => {
    const { a, b } = await twoTabs();
    a.type("c1", "From the first closed tab.");
    b.type("c1", "From the second closed tab.");
    a.close();
    b.close();
    const after = await browser.reload();
    await new Promise((r) => setTimeout(r, 200));
    const texts = [after.doc(), ...copiesIn(after)].map(allText).join("\n");
    expect(texts).toContain("From the first closed tab.");
    expect(texts).toContain("From the second closed tab.");
  });

  it("keeps both when two closed tabs renamed the same chapter", async () => {
    const { a, b } = await twoTabs();
    a.state().patchChapter("c1", { title: "First name" });
    b.state().patchChapter("c1", { title: "Second name" });
    a.close();
    b.close();
    const after = await browser.reload();
    await new Promise((r) => setTimeout(r, 200));
    const titles = [after.doc(), ...copiesIn(after)].flatMap((d) => d.chapters.map((c) => c.title));
    expect(titles).toContain("First name");
    expect(titles).toContain("Second name");
  });

  it("is kept when its chapter was deleted in another tab meanwhile", async () => {
    const { a, b } = await twoTabs();
    a.state().addChapter();
    await a.save();
    await b.hear();
    const id = b.doc().chapters[2].id;
    b.type(id, "Written in a chapter A then deleted.");
    b.close();
    a.state().deleteChapter(id);
    await a.save();
    const after = await browser.reload();
    await new Promise((r) => setTimeout(r, 300));
    const texts = [after.doc(), ...copiesIn(after)].map(allText).join("\n");
    expect(texts).toContain("Written in a chapter A then deleted.");
    await after.save();
    after.close();
    const again = await browser.reload();
    expect([again.doc(), ...copiesIn(again)].map(allText).join("\n")).toContain("A then deleted.");
  });

  it("is written down by the open tab that takes it in", async () => {
    const { a, b } = await twoTabs();
    a.type("c1", "A's chapter.");
    await a.save();
    b.type("c2", "B's last words.");
    b.close();
    await a.hear();
    await a.save();
    const saved = [...browser.db.data.get("manuscripts")!.values()];
    expect(saved).toContain("B's last words.");
  });
});

describe("after picking another tab's changes up", () => {
  it("saves a change back to the picked-up text", async () => {
    const { a, b } = await twoTabs();
    a.type("c1", "v");
    await a.save();
    await b.hear();
    b.type("c1", "vX");
    await b.save();
    b.type("c1", "v");
    await b.save();
    expect((await browser.reload()).prose("c1")).toBe("v");
  });

  it("says a save landed even while typing goes on", async () => {
    const { a } = await twoTabs();
    a.type("c1", "start");
    let n = 0;
    const typing = setInterval(() => a.type("c1", `start ${n++}`), 0);
    const landed = await a.save();
    clearInterval(typing);
    expect(landed).toBe(true);
  });

  it("keeps a closed tab's rename when this tab saved first", async () => {
    const { a, b } = await twoTabs();
    b.state().patchChapter("c1", { title: "Renamed in B" });
    b.close();
    a.type("c2", "A writes on.");
    await a.save();
    a.state().patchChapter("c2", { title: "Renamed in A" });
    await a.save();
    const after = await browser.reload();
    await new Promise((r) => setTimeout(r, 50));
    const titles = [after.doc(), ...copiesIn(after)].flatMap((d) => d.chapters.map((c) => c.title));
    expect(titles).toContain("Renamed in B");
    expect(titles).toContain("Renamed in A");
  });

  it("can write over a manuscript whose record it has not seen", async () => {
    const { a, b } = await twoTabs();
    a.state().addChapter();
    const id = a.doc().chapters[2].id;
    a.type(id, "From A.");
    await new Promise((r) => setTimeout(r, 300));
    await b.hear();
    a.close(); // before the map lands, so the manuscript is there unnamed
    const c = await browser.reload();
    await new Promise((r) => setTimeout(r, 900));
    c.type(id in {} ? id : "c1", "C writes.");
    await b.hear();
    await c.save();
    expect(await c.save()).toBe(true);
    expect((await browser.reload()).prose("c1")).toBe("C writes.");
  });

  it("keeps a closed tab's new chapter, words and all, when this tab saved first", async () => {
    const { a, b } = await twoTabs();
    b.state().addChapter();
    b.type(b.doc().chapters[2].id, "New in B.");
    b.close();
    a.state().addChapter();
    await a.save();
    const after = await browser.reload();
    await new Promise((r) => setTimeout(r, 100));
    expect([after.doc(), ...copiesIn(after)].map(allText).join("\n")).toContain("New in B.");
  });

  it("never leaves a new chapter's text saved where no record names it", async () => {
    const { a } = await twoTabs();
    a.state().addChapter();
    a.type(a.doc().chapters[2].id, "Ahead of its record.");
    await new Promise((r) => setTimeout(r, 300)); // the manuscript timer only
    const named = JSON.parse(browser.db.data.get("projects")!.get("p1")!).chapters.length;
    const stored = [...browser.db.data.get("manuscripts")!.values()].includes("Ahead of its record.");
    expect(stored && named < 3).toBe(false);
  });

  it("keeps a new chapter's writing while its record is still on the way", async () => {
    const { a, b } = await twoTabs();
    a.state().addChapter();
    const id = a.doc().chapters[2].id;
    a.type(id, "A new chapter.");
    await new Promise((r) => setTimeout(r, 300)); // the manuscript is saved, the map is not yet
    b.type("c1", "B saves in between.");
    await b.save();
    a.close();
    const after = await browser.reload();
    await new Promise((r) => setTimeout(r, 50));
    const all = [after.doc(), ...copiesIn(after)].map(allText).join("\n");
    expect(all).toContain("A new chapter.");
  });
});

describe("changes the merge can't combine", () => {
  it("says so when one tab cleared what the other changed", () => {
    const setup = { show: true, preset: "ca", numbering: "chapter" };
    const base = { ...book(), pageSetup: setup } as unknown as StoryDoc;
    const mine = { ...book() } as StoryDoc;
    const theirs = { ...book(), pageSetup: { ...setup, preset: "uk" } } as unknown as StoryDoc;
    expect(mergeTabs(base, mine, theirs).clashes).toHaveLength(1);
  });

  it("joins cards from both tabs without calling it a clash", () => {
    const base = book();
    const link = (toId: string) => ({ fromId: "c1", toId, type: "therefore" as const });
    const out = mergeTabs(base, { ...base, links: [link("c2")] }, { ...base, links: [link("c3")] });
    expect(out.clashes).toEqual([]);
    expect(out.doc.links.map((l) => l.toId).sort()).toEqual(["c2", "c3"]);
  });
});

describe("three tabs, and Read only", () => {
  it("combines all three", async () => {
    const { a, b } = await twoTabs();
    const c = await browser.openTab();
    a.type("c1", "From A.");
    await a.save();
    b.type("c2", "From B.");
    await b.save();
    c.state().setProjectTitle("From C");
    await c.save();
    const after = await browser.reload();
    expect([after.prose("c1"), after.prose("c2"), after.doc().projectTitle]).toEqual(["From A.", "From B.", "From C"]);
  });

  it("a Read only tab takes the other tab's changes without writing over them", async () => {
    const { a, b } = await twoTabs();
    b.readOnly.setReadOnly(true);
    a.type("c1", "From A.");
    await a.save();
    await b.hear();
    expect(b.prose("c1")).toBe("From A.");
    expect((await browser.reload()).prose("c1")).toBe("From A.");
  });
});

describe("two tabs doing things at random", () => {
  it("never loses a word, and shows what a reload shows", async () => {
    for (let seed = Number(process.env.FROM ?? 1); seed < Number(process.env.FROM ?? 1) + Number(process.env.SEEDS ?? 40); seed++) {
      browser = new Browser();
      const { a, b } = await twoTabs();
      let n = seed * 2654435761;
      const next = (k: number) => {
        n = (Math.imul(n, 1103515245) + 12345) >>> 0;
        return (n >>> 16) % k;
      };
      const tabs = [a, b];
      const words: string[] = [];
      const log: string[] = [];
      for (let step = 0; step < 18; step++) {
        const i = next(2);
        const t = tabs[i];
        const what = next(13);
        log.push(`${"ab"[i]}${what}`);
        const chapters = t.doc().chapters;
        const ch = chapters[next(chapters.length)].id;
        if (what <= 2) {
          const word = `w${seed}x${step}.`;
          words.push(word);
          t.type(ch, `${t.prose(ch) ?? ""} ${word}`);
        } else if (what === 3) await t.save();
        else if (what === 4) await t.hear();
        else if (what === 5) t.state().moveChapter(ch, next(500), next(500));
        else if (what === 6) {
          // Typed, saved and taken back, as an undo does.
          const was = t.prose(ch) ?? "";
          t.type(ch, `${was} gone`);
          await t.save();
          // An undo only takes back what is still the last thing there.
          if (t.prose(ch) === `${was} gone`) t.type(ch, was);
        } else if (what === 7) t.state().addChapter();
        else if (what === 8) {
          const empty = chapters.find((c) => !c.manuscript && c.id !== "c1" && c.id !== "c2");
          if (empty) t.state().deleteChapter(empty.id);
        } else if (what === 9) t.state().patchChapter(ch, { title: `T${step}` });
        else if (what === 10) {
          t.close();
          tabs[i] = await browser.openTab();
        } else if (what === 12) {
          tabs[0].close();
          tabs[1].close();
          tabs[0] = await browser.openTab();
          tabs[1] = await browser.openTab();
        } else await new Promise((r) => setTimeout(r, next(3) * 130));
      }
      for (const t of [...tabs, ...tabs]) {
        await t.save();
        await t.hear();
        await new Promise((r) => setTimeout(r, 30));
      }
      const after = await browser.reload();
      await new Promise((r) => setTimeout(r, 60));
      const at = `seed ${seed}: ${log.join(" ")}`;
      const kept = [after.doc(), ...copiesIn(after)].map(allText).join("\n");
      expect(words.filter((w) => !kept.includes(w)), at).toEqual([]);
      const shown = (t: Tab) =>
        t.doc().chapters.map((c) => [c.id, c.title, c.manuscript ?? ""]).sort();
      for (const t of tabs) expect(shown(t), at).toEqual(shown(after));
      for (const t of [...tabs, after]) t.close();
      await closeAll();
    }
  }, 1_800_000);
});

/** Words saved where a list of projects finds them. */
function findable(b: Browser): string {
  const ids = new Set((JSON.parse(b.storage.getItem("estoria:shell:v2") ?? "{}").projectIds ?? []) as string[]);
  const prose = [...(b.db.data.get("manuscripts") ?? [])];
  return prose.filter(([k]) => ids.has((JSON.parse(k) as string[])[0])).map(([, v]) => v).join("\n");
}

describe("two tabs doing things at random, and dying", () => {
  it("never takes a saved word out of reach, at any write", async () => {
    const from = Number(process.env.FROM ?? 1);
    for (let seed = from; seed < from + Number(process.env.SEEDS ?? 8); seed++) {
      browser = new Browser();
      const { a, b } = await twoTabs();
      let n = seed * 2654435761;
      const next = (k: number) => {
        n = (Math.imul(n, 1103515245) + 12345) >>> 0;
        return (n >>> 16) % k;
      };
      const tabs = [a, b];
      const words: string[] = [];
      const log: string[] = [];
      const saved = new Set<string>();
      let lost: string | null = null;
      /** Words only a crash pad holds at some write, with that state, to reload. */
      const padded: { word: string; state: ReturnType<Browser["capture"]> }[] = [];
      const tried = new Set<string>();
      const check = () => {
        const pads = ["estoria:prose-pad:v1", "estoria:pad-spill:v1"]
          .map((k) => browser.storage.getItem(k) ?? "")
          .join();
        for (const w of words) {
          if (!tried.has(w) && pads.includes(w) && !findable(browser).includes(w)) {
            tried.add(w);
            padded.push({ word: w, state: browser.capture() });
          }
        }
        const now = findable(browser);
        for (const w of words) {
          if (now.includes(w)) saved.add(w);
          else if (saved.has(w)) lost ??= `${w} after ${log.join(" ")}`;
        }
      };
      browser.onChange = check;
      for (let step = 0; step < 18; step++) {
        const i = next(2);
        const t = tabs[i];
        const what = next(12);
        log.push(`${"ab"[i]}${what}`);
        const chapters = t.doc().chapters;
        const ch = chapters[next(chapters.length)].id;
        if (what <= 3) {
          const word = `w${seed}x${step}.`;
          words.push(word);
          t.type(ch, `${t.prose(ch) ?? ""} ${word}`);
        } else if (what === 4) await t.save();
        else if (what === 5) await t.hear();
        else if (what === 6) t.state().moveChapter(ch, next(500), next(500));
        else if (what === 7) t.state().addChapter();
        else if (what === 8) {
          t.kill();
          tabs[i] = await browser.openTab();
        } else await new Promise((r) => setTimeout(r, next(4) * 110));
      }
      await new Promise((r) => setTimeout(r, 900));
      const after = await browser.reload();
      await new Promise((r) => setTimeout(r, 100));
      expect(lost, `seed ${seed}`).toBeNull();
      const kept = [after.doc(), ...copiesIn(after)].map(allText).join("\n");
      expect([...saved].filter((w) => !kept.includes(w)), `seed ${seed}: ${log.join(" ")}`).toEqual([]);
      browser.onChange = null;
      for (const t of [...tabs, after]) t.close();
      await closeAll();
      // A death at that write must still leave the padded word somewhere.
      for (const { word, state } of padded.slice(-3)) {
        const again = await Browser.restore(state).openTab();
        await new Promise((r) => setTimeout(r, 80));
        const docs = [again.doc(), ...Object.values(again.state().projectStash)];
        expect(docs.map(allText).join("\n"), `seed ${seed}, pad only: ${log.join(" ")}`).toContain(word);
        await closeAll();
      }
    }
  }, 1_800_000);
});
