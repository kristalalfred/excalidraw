import { createStore, get, getMany, set } from "idb-keyval";

import type { BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";

import { STORAGE_KEYS } from "../app_constants";
import { importAppStateFromLocalStorage } from "../data/localStorage";

import { addDrawing } from "./importFiles";
import { getFileIds, restoreScene } from "./scene";

const ADOPTED_KEY = "adopted";

const adopt = async () => {
  const saved = localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS);
  if (!saved) {
    return;
  }
  // Claude: another tab's removal of the localStorage key can show up here late
  const adoptions = createStore("drawings-db", "adoptions");
  if (await get(ADOPTED_KEY, adoptions)) {
    return;
  }
  const scene = restoreScene({
    elements: JSON.parse(saved),
    appState: { ...importAppStateFromLocalStorage() },
  });
  if (scene.elements.length) {
    const fileIds = getFileIds(scene.elements);
    const stored: (BinaryFileData | undefined)[] = fileIds.length
      ? await getMany(fileIds, createStore("files-db", "files-store"))
      : [];
    const files: BinaryFiles = {};
    for (const file of stored) {
      if (file) {
        files[file.id] = file;
      }
    }
    await addDrawing("Earlier drawing", null, scene, files);
  }
  await set(ADOPTED_KEY, true, adoptions);
  localStorage.removeItem(STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS);
};

const adoptInOneTab = async () => {
  if (navigator.locks) {
    await navigator.locks.request("excalidraw-adopt-drawing", adopt);
  } else {
    await adopt();
  }
};

let adoption: Promise<void> | null = null;

/** Moves the one drawing this browser kept, from before there could be many,
 * in among the others */
export const adoptBrowserDrawing = () => (adoption ??= adoptInOneTab());
