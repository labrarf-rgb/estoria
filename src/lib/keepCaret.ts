import { flushSync } from "react-dom";
import { lineTop } from "@/lib/textMirror";

/**
 * Make a change that may replace the text of the textarea being written in,
 * which puts its caret at the end. The page is redrawn and the caret put back
 * before this returns: left to a timer, a key pressed first is typed at the end
 * of the text, or has the caret put back on the wrong side of it.
 */
export function keepCaret(change: () => void): void {
  const el = typeof document === "undefined" ? null : document.activeElement;
  if (!el || el.tagName !== "TEXTAREA") return change();
  const ta = el as HTMLTextAreaElement;
  const { value: was, selectionStart, selectionEnd, selectionDirection, scrollTop } = ta;
  flushSync(change);
  const now = ta.value;
  if (now === was || document.activeElement !== ta) return;
  const at = samePlace(was, now, selectionStart);
  ta.setSelectionRange(at, samePlace(was, now, selectionEnd), selectionDirection);
  // A caret in view stays at the same height on screen.
  const before = lineTop(ta, selectionStart, was);
  const seen = before >= scrollTop && before < scrollTop + ta.clientHeight;
  ta.scrollTop = scrollTop + (seen ? lineTop(ta, at) - before : 0);
}

/** Where the place `p` of `was` is in `now`. */
export function samePlace(was: string, now: string, p: number): number {
  let head = 0;
  while (head < was.length && was[head] === now[head]) head++;
  if (p <= head) return p;
  const grown = now.length - was.length;
  let tail = 0;
  while (tail < Math.min(was.length, now.length) - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  if (p >= was.length - tail) return p + grown;
  // Changed both above and below it: go by the words around it, the most that still match.
  for (const n of [200, 60, 20]) {
    const from = Math.max(0, p - n);
    const around = was.slice(from, p + n);
    let best = -1;
    for (let i = now.indexOf(around, head - n); i !== -1; i = now.indexOf(around, i + 1)) {
      if (best === -1 || Math.abs(i - from) < Math.abs(best - from)) best = i;
    }
    if (best !== -1) return best + p - from;
  }
  return Math.min(now.length - tail, Math.max(head, p + grown));
}
