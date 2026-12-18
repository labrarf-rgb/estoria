import { useEffect, useRef, useSyncExternalStore } from "react";
import { useStore } from "@/store/useStore";
import { useReadOnly } from "@/lib/useReadOnly";
import { enterReadOnly, leaveReadOnly, leaveReadOnlyOffline } from "@/lib/readOnlyMode";
import { docPort } from "@/lib/readOnlyPort";
import {
  consumeReadOnlyFocus,
  getReadOnlyNotice,
  isSwitchBlocked,
  setSwitching,
  subscribeBusy,
  isNoticeFresh,
  setReadOnlyNotice,
  subscribeReadOnlyNotice,
} from "@/lib/readOnlyUi";

/** The row's copy, in one place. */
export const READ_ONLY_COPY = {
  title: "Read only mode",
  hint: "This browser only. Never saves.",
};

/**
 * The Read only switch, in Settings under the Background dropdown. It is a
 * setting of this browser only (never saved in the project or the file), and
 * the hint says so. It runs the same flows the footer switch used:
 * enterReadOnly (flush or refuse), leaveReadOnly (pull first) and the offline
 * confirm. Every outcome is shown right under the switch.
 */
export function ReadOnlySetting() {
  const readOnly = useReadOnly();
  const askConfirm = useStore((s) => s.askConfirm);
  const blocked = useSyncExternalStore(subscribeBusy, isSwitchBlocked, () => false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const stored = useSyncExternalStore(subscribeReadOnlyNotice, getReadOnlyNotice, () => null);
  const notice = isNoticeFresh(stored) ? stored : null;

  // Opened from the footer label: land on the switch.
  useEffect(() => {
    if (!consumeReadOnlyFocus()) return;
    const go = () => {
      btnRef.current?.scrollIntoView({ block: "nearest" });
      btnRef.current?.focus();
    };
    const raf = requestAnimationFrame(go);
    const t = setTimeout(go, 80); // after the popover's own first-focus
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, []);

  const toggle = async () => {
    if (isSwitchBlocked()) return;
    setSwitching(true);
    setReadOnlyNotice(null);
    try {
      const r = readOnly ? await leaveReadOnly(docPort) : await enterReadOnly(docPort);
      if (!r.ok && r.canLeaveOffline) {
        // Nothing here differs from the last saved version: the person decides.
        askConfirm({
          message: "Turn off Read only without checking for newer edits?",
          detail: `${r.message} Nothing here has changed since it was last saved, and Estoria still won't overwrite newer work in the file.`,
          confirmLabel: "Turn off anyway",
          onConfirm: () =>
            void leaveReadOnlyOffline(docPort).then((o) =>
              setReadOnlyNotice(
                o.ok
                  ? { text: "Read only is off. This window may be out of date until you press Sync." }
                  : { text: o.message, error: true }
              )
            ),
        });
        setReadOnlyNotice({ text: r.message, error: true });
        return;
      }
      setReadOnlyNotice(
        r.ok
          ? r.note
            ? { text: r.note, error: true }
            : {
                text: readOnly
                  ? "Read only is off. This window is up to date and can edit again."
                  : "Read only is on. This window won't change the project or the file.",
              }
          : { text: r.message, error: true }
      );
    } catch (e) {
      setReadOnlyNotice({ text: e instanceof Error ? e.message : "Couldn't change Read only. Nothing was changed.", error: true });
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className="px-[11px] pb-[6px] pt-[7px]">
      <button
        ref={btnRef}
        role="switch"
        aria-checked={readOnly}
        aria-describedby="read-only-hint"
        onClick={() => void toggle()}
        disabled={blocked}
        title={
          readOnly
            ? "Turn off Read only: this window catches up with the file, then can edit again"
            : "Turn on Read only: this window only views the project and never changes it or the file"
        }
        className="flex w-full items-center justify-between gap-[10px] rounded-lg py-[3px] text-left hover:text-ink disabled:opacity-60"
      >
        <span className="text-[12.5px] font-semibold text-ink">{READ_ONLY_COPY.title}</span>
        <span
          className="relative inline-block h-[14px] w-[26px] shrink-0 rounded-full transition-colors"
          style={{ background: readOnly ? "var(--soft)" : "var(--rule)" }}
          aria-hidden
        >
          <span
            className="absolute top-[2px] h-[10px] w-[10px] rounded-full bg-card transition-all"
            style={{ left: readOnly ? 14 : 2 }}
          />
        </span>
      </button>
      <p id="read-only-hint" className="mt-[1px] text-[11px] font-normal text-soft">
        {READ_ONLY_COPY.hint}
      </p>
      {notice && (
        <p
          role={notice.error ? "alert" : "status"}
          className="mt-[5px] text-[11px] font-medium leading-snug"
          style={notice.error ? { color: "var(--but)" } : { color: "var(--soft)" }}
        >
          {notice.text}
        </p>
      )}
    </div>
  );
}

