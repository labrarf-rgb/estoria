import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "@/test/memoryDir";

vi.stubGlobal("localStorage", memoryStorage());
const { driveLine } = await import("@/lib/driveLine");
const unsent = await import("@/lib/unsent");
type State = Parameters<typeof driveLine>[0];

const NOW = new Date(2026, 11, 29, 9, 0, 0).getTime();
const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** An edit made `ago` still to go up, last backed up five minutes ago, nothing wrong. */
const line = (ago: number | null, more: Partial<State> = {}) =>
  driveLine({
    auth: "connected",
    paused: false,
    offline: false,
    mirror: "current",
    waiting: ago !== null,
    since: ago === null ? null : NOW - ago,
    backedUp: NOW - 5 * MINUTE,
    now: NOW,
    ...more,
  });

describe("waiting for Drive", () => {
  it("shows once an edit has waited more than a minute, and nothing before that", () => {
    expect(line(2 * SECOND).text).toBe("");
    expect(line(MINUTE).text).toBe("");
    expect(line(MINUTE + 1)).toEqual({ text: " · waiting for Drive", warn: false });
    expect(line(20 * MINUTE).text).toBe(" · waiting for Drive");
    expect(line(2 * MINUTE, { mirror: "unknown", backedUp: null }).text).toBe(" · waiting for Drive");
  });

  it("is gone once Drive has it", () => {
    expect(line(null).text).toBe(" · backed up to Drive 5 min ago");
  });

  it("isn't said of an upload that is only being checked", () => {
    expect(line(null, { waiting: true }).text).toBe("");
  });

  for (const [what, state, text] of [
    ["sign-in needed", { auth: "reconnect" }, "Google Drive needs reconnecting"],
    ["not connected", { auth: "not-connected" }, "Google Drive needs reconnecting"],
    ["paused", { paused: true }, "Drive backup paused"],
    ["changed elsewhere", { mirror: "behind" }, "changed elsewhere, press Sync"],
    ["unlinked", { mirror: "unlinked" }, "not backed up to Drive yet, press Sync"],
    ["trashed", { mirror: "missing" }, "can't see this project's Drive file"],
    ["another account", { mirror: "account-changed" }, "backed up under another account, press Sync"],
    ["Drive unreachable at sign-in", { auth: "offline" }, "Drive offline, will retry"],
    ["Drive unreachable at the last push", { mirror: "waiting" }, "Drive offline, will retry"],
    ["no network", { offline: true }, "Drive offline, will retry"],
    ["the 30-minute warning", { backedUp: NOW - 31 * MINUTE }, "not backed up to Drive for 31 min"],
  ] as [string, Partial<State>, string][])
    it(`gives way to ${what}`, () => {
      expect(line(10 * MINUTE, state).text).toBe(` · ${text}`);
    });
});

describe("how long an edit has waited", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    localStorage.clear();
    return () => vi.useRealTimers();
  });
  const seconds = (id: string) => {
    const since = unsent.waitingSince(id);
    return since === null ? null : Math.round((Date.now() - since) / SECOND);
  };
  const later = (s: number) => vi.setSystemTime(Date.now() + s * SECOND);

  it("counts from the oldest one, not the last key pressed", () => {
    for (let i = 0; i < 40; i++) {
      unsent.markEdited(["steady"]);
      later(2);
    }
    expect(seconds("steady")).toBe(80);
  });

  it("starts again from what was typed during a push", () => {
    unsent.markEdited(["pushed"]);
    later(50);
    const carried = unsent.lastEdit("pushed");
    later(20);
    unsent.markEdited(["pushed"]);
    later(10);
    unsent.markSent("pushed", carried);
    expect(seconds("pushed")).toBe(10);
    unsent.markSent("pushed", unsent.lastEdit("pushed"));
    expect(seconds("pushed")).toBeNull();
  });

  it("goes by the last edit after a reload", () => {
    localStorage.setItem("estoria:sync:lastEdit:reloaded", String(Date.now() + 0.5));
    later(90);
    expect(seconds("reloaded")).toBe(90);
  });
});
