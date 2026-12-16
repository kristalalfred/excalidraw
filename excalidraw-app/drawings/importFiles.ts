import { loadFromBlob } from "@excalidraw/excalidraw/data/blob";
import { fileOpen } from "@excalidraw/excalidraw/data/filesystem";

import type { OrderedExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";

import { createDrawing } from "./api";
import { fileStorage } from "./fileStorage";
import { getFileIds, toScene, toStoredScene } from "./scene";
import { updateThumbnail } from "./thumbnail";

import type { DrawingInfo } from "../../drawings-server/src/types";
import type { Scene } from "./scene";

export const addDrawing = async (
  name: string,
  projectId: string | null,
  scene: Scene,
  files: BinaryFiles,
) => {
  const { erroredFiles } = await fileStorage.saveFiles({
    elements: scene.elements,
    files,
  });
  if (erroredFiles.size) {
    throw new Error("Some images couldn't be saved");
  }
  const drawing = await createDrawing({
    name,
    projectId,
    scene: toStoredScene(scene),
    fileIds: getFileIds(scene.elements),
  });
  await updateThumbnail(drawing, scene, files).catch(console.error);
  return drawing;
};

const getName = (file: File) =>
  file.name.replace(/(\.excalidraw)?(\.(png|svg|json))?$/i, "").trim() ||
  "Untitled";

export const importFiles = async (
  files: readonly File[],
  projectId: string | null,
) => {
  const imported: DrawingInfo[] = [];
  const failed: string[] = [];
  for (const file of files) {
    try {
      const data = await loadFromBlob(file, null, null);
      imported.push(
        await addDrawing(
          getName(file),
          projectId,
          toScene(
            data.elements as readonly OrderedExcalidrawElement[],
            data.appState,
          ),
          data.files,
        ),
      );
    } catch (error) {
      console.error(error);
      failed.push(file.name);
    }
  }
  return { imported, failed };
};

/** @returns the picked files, or none if the dialog was dismissed */
export const pickFiles = async () => {
  try {
    return await fileOpen({
      description: "Excalidraw files",
      multiple: true,
    });
  } catch (error: any) {
    if (error?.name === "AbortError") {
      return [];
    }
    throw error;
  }
};
