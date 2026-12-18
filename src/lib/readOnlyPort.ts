import { useStore } from "@/store/useStore";
import type { DocPort } from "@/lib/readOnlyMode";

/** The store, as the Read only logic (lib/readOnlyMode.ts) sees it. */
export const docPort: DocPort = {
  getDoc: () => useStore.getState().doc,
  applyRemote: (doc) => useStore.getState().applyRemoteDoc(doc),
};
