import { useSyncExternalStore } from "react";
import { isReadOnly, subscribeReadOnly } from "@/lib/readOnly";

/** True while this browser is in Read only mode (re-renders when it flips). */
export function useReadOnly(): boolean {
  return useSyncExternalStore(subscribeReadOnly, isReadOnly, () => false);
}
