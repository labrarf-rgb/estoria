import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * How see-through each surface is under a background scene (src/index.css).
 * These are Ray's decisions, so a change to one should be deliberate: this
 * test pins the values and which surface uses which.
 */
// Comments stripped, so only real rules and declarations count.
const css = readFileSync(new URL("../index.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const count = (re: RegExp) => [...css.matchAll(re)].length;

/** The declaration block of the first rule whose selector line matches. */
function block(selector: string): string {
  const at = css.indexOf(`${selector} {`);
  expect(at, `rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf("}", at));
}

describe("surfaces under a scene", () => {
  it("keeps the levels Ray chose, each declared once", () => {
    for (const [name, value] of [
      ["--scene-bar-a", "88%"],
      ["--scene-pop-a", "95%"],
      ["--scene-sheet-a", "40%"],
      ["--scene-solid-a", "40%"],
    ]) {
      expect(count(new RegExp(`${name}:\\s*[^;]+;`, "g")), `${name} declared once`).toBe(1);
      expect(css).toMatch(new RegExp(`${name}:\\s*${value};`));
    }
  });

  it("draws popovers and dropdown menus at the menu level, not the bar level", () => {
    // One rule for them, so no later rule can quietly take its place.
    expect(count(/\.scene-pop\b/g)).toBe(1);
    const pop = block(":root[data-scene] .scene-pop");
    expect(pop).toContain("var(--scene-pop-a)");
    expect(pop).not.toContain("var(--scene-bar-a)");
  });

  it("leaves the bars and small dialogs at 88%", () => {
    expect(block(":root[data-scene] .scene-bar")).toContain("var(--scene-bar-a)");
    expect(block(':root[data-scene] [data-scrim="center"] > *')).toContain("var(--scene-bar-a)");
  });

  it("only applies under a scene, so Plain is unchanged", () => {
    // The one .scene-pop rule (see above) is scoped to a scene.
    expect(css).toContain(":root[data-scene] .scene-pop {");
  });

  it("puts every popover and picker on the shared menu style", () => {
    expect(src("components/ui/Popover.tsx")).toMatch(/className="scene-pop /);
    expect(src("components/ui/AssetLinkPicker.tsx")).toMatch(/\bscene-pop\b/);
    // The chapter window's cast, world and move-to pickers.
    expect([...src("components/ChapterDetail.tsx").matchAll(/\bscene-pop\b/g)].length).toBe(3);
  });
});
