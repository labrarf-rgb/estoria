/**
 * Titles the app filled in from a chapter's label ("Epilogue"), so that turning
 * it back into a Chapter can clear them. A title the writer typed is never one.
 *
 * Memory only, on purpose: the same string typed and filled can't be told apart
 * in the file, and the file gets no new field. A reload forgets (the module is
 * new), and so does a project switch or a pulled document (useStore).
 */
import type { StoryDoc } from "@/types";

const filled = new Map<string, string>();

/** Versions and books share chapter ids after a copy, so each is its own entry. */
const key = (doc: StoryDoc, id: string) => `${doc.id}|${doc.activeDraftId}|${doc.activeBookId}|${id}`;

export const filledTitle = (doc: StoryDoc, id: string): string | undefined => filled.get(key(doc, id));
export const rememberFilledTitle = (doc: StoryDoc, id: string, title: string): void => void filled.set(key(doc, id), title);
export const forgetFilledTitle = (doc: StoryDoc, id: string): void => void filled.delete(key(doc, id));
export const forgetFilledTitles = (): void => filled.clear();
