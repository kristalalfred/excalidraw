import { exportScene } from "@excalidraw/excalidraw";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";

import { saveThumbnail } from "./api";

import type { Scene } from "./scene";

const THUMBNAIL_SIZE = 720;

export const updateThumbnail = async (
  drawing: { id: string; version: number },
  scene: Scene,
  files: BinaryFiles,
) => {
  let image: string | null = null;
  if (scene.elements.length) {
    const canvas = await exportScene({
      type: "canvas",
      data: {
        elements: scene.elements as readonly NonDeletedExcalidrawElement[],
        appState: scene.appState,
        files,
      },
      config: { maxWidthOrHeight: THUMBNAIL_SIZE, padding: 24 },
    });
    image = canvas.toDataURL("image/webp", 0.85);
  }
  await saveThumbnail(drawing.id, drawing.version, image);
};
