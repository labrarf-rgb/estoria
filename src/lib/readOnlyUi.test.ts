import { describe, expect, it, vi } from "vitest";
import {
  NOTICE_TTL_MS,
  FOCUS_TTL_MS,
  consumeReadOnlyFocus,
  isSwitchBlocked,
  setSwitching,
  setSyncBusy,
  subscribeBusy,
  getReadOnlyNotice,
  isNoticeFresh,
  registerSettingsOpener,
  requestReadOnlyFocus,
  setReadOnlyNotice,
  subscribeReadOnlyNotice,
} from "@/lib/readOnlyUi";

describe("Read only settings UI state", () => {
  it("the footer label opens Settings once and flags the switch for focus", () => {
    const open = vi.fn();
    registerSettingsOpener(open);
    requestReadOnlyFocus();
    expect(open).toHaveBeenCalledTimes(1);
    expect(consumeReadOnlyFocus()).toBe(true);
    expect(consumeReadOnlyFocus()).toBe(false);
    registerSettingsOpener(null);
  });

  it("keeps the last notice (so a refusal survives the menu closing) and expires it", () => {
    const seen = vi.fn();
    const off = subscribeReadOnlyNotice(seen);
    setReadOnlyNotice({ text: "Couldn't turn on Read only.", error: true }, 1000);
    expect(seen).toHaveBeenCalledTimes(1);
    const n = getReadOnlyNotice();
    expect(n?.error).toBe(true);
    expect(isNoticeFresh(n, 1000 + NOTICE_TTL_MS - 1)).toBe(true);
    expect(isNoticeFresh(n, 1000 + NOTICE_TTL_MS + 1)).toBe(false);
    setReadOnlyNotice(null);
    expect(getReadOnlyNotice()).toBeNull();
    off();
  });

  it("clears the notice on a timer and notifies subscribers; a new notice resets the timer", () => {
    vi.useFakeTimers();
    try {
      const seen = vi.fn();
      const off = subscribeReadOnlyNotice(seen);
      setReadOnlyNotice({ text: "one" });
      expect(seen).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(NOTICE_TTL_MS - 1000);
      setReadOnlyNotice({ text: "two" });
      expect(seen).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(NOTICE_TTL_MS - 1000); // past the first timer, not the second
      expect(getReadOnlyNotice()?.text).toBe("two");
      expect(seen).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(1000);
      expect(getReadOnlyNotice()).toBeNull();
      expect(seen).toHaveBeenCalledTimes(3);
      off();
    } finally {
      vi.useRealTimers();
    }
  });

  it("blocks the switch while switching or syncing, across remounts", () => {
    const seen = vi.fn();
    const off = subscribeBusy(seen);
    expect(isSwitchBlocked()).toBe(false);
    setSwitching(true);
    expect(isSwitchBlocked()).toBe(true);
    setSwitching(false);
    setSyncBusy(true);
    expect(isSwitchBlocked()).toBe(true);
    setSyncBusy(false);
    expect(isSwitchBlocked()).toBe(false);
    expect(seen).toHaveBeenCalledTimes(4);
    off();
  });

  it("an unclaimed focus request lapses", () => {
    vi.useFakeTimers();
    requestReadOnlyFocus();
    vi.advanceTimersByTime(FOCUS_TTL_MS + 1);
    expect(consumeReadOnlyFocus()).toBe(false);
    vi.useRealTimers();
  });
});
