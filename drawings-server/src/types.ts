export type Project = {
  id: string;
  name: string;
};

export type DrawingInfo = {
  id: string;
  name: string;
  projectId: string | null;
  version: number;
  updatedAt: string;
  trashedAt: string | null;
  thumbnailVersion: number | null;
};

export type DrawingList = {
  projects: Project[];
  drawings: DrawingInfo[];
};

export type StoredScene = {
  elements: unknown[];
  appState: Record<string, unknown>;
};

export type Drawing = DrawingInfo & { scene: StoredScene };

export type NewDrawing = {
  name: string;
  projectId?: string | null;
  scene?: StoredScene;
  fileIds?: string[];
};

export type DrawingChanges = {
  name?: string;
  projectId?: string | null;
  trashed?: boolean;
};

export type SceneUpdate = {
  baseVersion: number;
  scene: StoredScene;
  fileIds: string[];
};
