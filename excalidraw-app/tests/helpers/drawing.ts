import { vi } from "vitest";

import * as api from "../../drawings/api";
import { DrawingSession } from "../../drawings/DrawingSession";

import type { Drawing, StoredScene } from "../../../drawings-server/src/types";

export const createDrawingData = (
  scene: StoredScene = { elements: [], appState: {} },
): Drawing => ({
  id: "test",
  name: "Test",
  projectId: null,
  version: 1,
  updatedAt: new Date(0).toISOString(),
  trashedAt: null,
  thumbnailVersion: null,
  isShared: false,
  isProjectShared: false,
  canManage: true,
  scene,
});

export const createTestDrawing = () => {
  vi.spyOn(api, "saveScene").mockImplementation(
    async (_, { baseVersion }) => baseVersion + 1,
  );
  vi.spyOn(api, "saveThumbnail").mockResolvedValue(null);
  localStorage.removeItem("excalidraw-draft:test");
  return new DrawingSession(createDrawingData());
};
