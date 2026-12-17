import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "@/test/memoryDir";

/** Another window of the same browser flipping the switch (the `storage` event). */

let win: EventTarget;
const flip = (value: string | null) =>
  win.dispatchEvent(Object.assign(new Event("storage"), { key: "estoria:readOnly", newValue: value }));

async function fresh() {
  vi.resetModules();
  return import("@/lib/readOnly");
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  win = new EventTarget();
  vi.stubGlobal("window", win);
});

describe("a flip from another tab", () => {
  it("goes to the handler, and is not adopted until the handler adopts it", async () => {
    const ro = await fresh();
    const seen: boolean[] = [];
    ro.onExternalReadOnly((want) => seen.push(want));
    flip("1");
    expect(seen).toEqual([true]);
    expect(ro.isReadOnly()).toBe(false);
    ro.setReadOnly(true);
    expect(ro.isReadOnly()).toBe(true);
  });

  it("is adopted directly when nothing handles it", async () => {
    const ro = await fresh();
    flip("1");
    expect(ro.isReadOnly()).toBe(true);
  });

  it("a refused flip is put back, and two refusing tabs don't trade reverts", async () => {
    const ro = await fresh();
    const seen: boolean[] = [];
    ro.onExternalReadOnly((want) => seen.push(want));
    expect(ro.isReadOnly()).toBe(false); // this tab has read its own state
    localStorage.setItem("estoria:readOnly", "1");
    flip("1");
    ro.revertSharedFlag();
    expect(localStorage.getItem("estoria:readOnly")).toBeNull();
    // the other tab's counter-revert arrives straight after: ignored
    flip("1");
    expect(seen).toEqual([true]);
  });
});
