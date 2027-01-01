/**
 * A hidden copy of a textarea's text, laid out as the textarea lays it out, to
 * measure where its lines are (`components/proof/EditLayer.tsx`).
 */

const COPIED = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "fontKerning",
  "fontFeatureSettings",
  "fontVariantLigatures",
  "lineHeight",
  "letterSpacing",
  "wordSpacing",
  "textTransform",
  "tabSize",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
] as const;

/** Lay `text` out in `mirror` as the textarea does, with a span at each offset (sorted). */
export function fill(mirror: HTMLElement, ta: HTMLTextAreaElement, text: string, offsets: number[]): HTMLSpanElement[] {
  const cs = getComputedStyle(ta);
  const m = mirror.style as unknown as Record<string, string>;
  for (const p of COPIED) m[p] = cs[p];
  // clientWidth leaves the scrollbar out, as the textarea's text does.
  m.width = `${ta.clientWidth}px`;
  const parts: (string | HTMLSpanElement)[] = [];
  const spans: HTMLSpanElement[] = [];
  let prev = 0;
  for (const at of offsets) {
    const s = document.createElement("span");
    spans.push(s);
    parts.push(text.slice(prev, at), s);
    prev = at;
  }
  // The trailing newline gives a last empty line its height, as the textarea does.
  parts.push(`${text.slice(prev)}\n`);
  mirror.replaceChildren(...parts);
  return spans;
}

export const MIRROR = "invisible absolute left-0 top-0 box-border whitespace-pre-wrap [overflow-wrap:break-word]";

/** How far down the textarea's content the line holding `offset` starts, were `text` in it. */
export function lineTop(ta: HTMLTextAreaElement, offset: number, text = ta.value): number {
  const mirror = document.createElement("div");
  mirror.className = MIRROR;
  ta.parentElement!.append(mirror);
  const [span] = fill(mirror, ta, text, [offset]);
  const top = span.offsetTop;
  mirror.remove();
  return top;
}
