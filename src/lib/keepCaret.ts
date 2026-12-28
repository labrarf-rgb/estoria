/**
 * A textarea whose value is replaced under it puts the caret at the end. Call
 * before the change; the returned function puts it back, moved along by however
 * much was added or removed above it.
 */
export function keepCaret(): () => void {
  const el = typeof document === "undefined" ? null : document.activeElement;
  if (!el || el.tagName !== "TEXTAREA") return () => {};
  const ta = el as HTMLTextAreaElement;
  const { value: was, selectionStart, selectionEnd, scrollTop } = ta;
  return () => {
    // After React has written the new value.
    setTimeout(() => {
      const now = ta.value;
      if (now === was || document.activeElement !== ta) return;
      let same = 0;
      while (same < was.length && was[same] === now[same]) same++;
      const at = (p: number) => (p <= same ? p : Math.max(same, p + now.length - was.length));
      ta.setSelectionRange(at(selectionStart), at(selectionEnd));
      ta.scrollTop = scrollTop;
    }, 0);
  };
}
