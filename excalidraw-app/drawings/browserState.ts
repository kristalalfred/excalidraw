import type { AppState } from "@excalidraw/excalidraw/types";

import type { StoredScene } from "../../drawings-server/src/types";

type View = Pick<AppState, "scrollX" | "scrollY" | "zoom">;

export type Draft = StoredScene & { version: number };

const viewKey = (id: string) => `excalidraw-view:${id}`;
const draftKey = (id: string) => `excalidraw-draft:${id}`;

const read = <T>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch (error) {
    console.error(error);
    return null;
  }
};

const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
};

export const loadView = (id: string) => read<View>(viewKey(id));

export const saveView = (id: string, { scrollX, scrollY, zoom }: AppState) => {
  write(viewKey(id), { scrollX, scrollY, zoom });
};

export const loadDraft = (id: string) => read<Draft>(draftKey(id));

/** @returns whether it fit in the browser's storage */
export const saveDraft = (id: string, draft: Draft) => {
  const saved = write(draftKey(id), draft);
  if (!saved) {
    clearDraft(id);
  }
  return saved;
};

export const clearDraft = (id: string) => {
  localStorage.removeItem(draftKey(id));
};

export const clearBrowserState = (id: string) => {
  clearDraft(id);
  localStorage.removeItem(viewKey(id));
};
