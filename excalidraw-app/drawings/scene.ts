import {
  cleanAppStateForExport,
  getDefaultAppState,
} from "@excalidraw/excalidraw/appState";
import {
  restoreAppState,
  restoreElements,
} from "@excalidraw/excalidraw/data/restore";
import {
  getNonDeletedElements,
  hashElementsVersion,
  isInitializedImageElement,
} from "@excalidraw/element";

import type {
  ExcalidrawElement,
  FileId,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";

import type { StoredScene } from "../../drawings-server/src/types";

export type Scene = {
  elements: readonly OrderedExcalidrawElement[];
  appState: Required<ReturnType<typeof cleanAppStateForExport>>;
};

export const toScene = (
  elements: readonly OrderedExcalidrawElement[],
  appState: Partial<AppState>,
): Scene => ({
  elements: getNonDeletedElements(
    elements,
  ) as readonly OrderedExcalidrawElement[],
  appState: cleanAppStateForExport({
    ...getDefaultAppState(),
    ...appState,
  }) as Scene["appState"],
});

export const restoreScene = (stored: StoredScene): Scene =>
  toScene(
    restoreElements(stored.elements as ExcalidrawElement[], null, {
      repairBindings: true,
      deleteInvisibleElements: true,
    }),
    restoreAppState(stored.appState as Partial<AppState>, null),
  );

export const toStoredScene = (scene: Scene): StoredScene => ({
  elements: [...scene.elements],
  appState: { ...scene.appState },
});

export const getSceneKey = ({ elements, appState }: Scene) =>
  JSON.stringify([
    elements.length,
    hashElementsVersion(elements),
    Object.entries(appState).sort(([a], [b]) => a.localeCompare(b)),
  ]);

export const getFileIds = (
  elements: readonly ExcalidrawElement[],
): FileId[] => [
  ...new Set(
    elements.filter(isInitializedImageElement).map(({ fileId }) => fileId),
  ),
];
