export type User = {
  id: string;
  name: string;
  isOwner: boolean;
};

export type Person = User & { removed: boolean };

export type Session = {
  user: User | null;
  /** whether the first account can be created without an invite */
  isOpenForSetup: boolean;
};

export type Project = {
  id: string;
  name: string;
  isShared: boolean;
  isMine: boolean;
};

export type DrawingInfo = {
  id: string;
  name: string;
  projectId: string | null;
  version: number;
  updatedAt: string;
  trashedAt: string | null;
  thumbnailVersion: number | null;
  /** whether everyone with an account can open it, wherever it is */
  isShared: boolean;
  isProjectShared: boolean;
  /** whether the user can share, move and delete it */
  canManage: boolean;
};

export type DrawingList = {
  projects: Project[];
  drawings: DrawingInfo[];
};

/** what is written in a drawing */
export type DrawingText = {
  id: string;
  text: string;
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

export type ProjectChanges = {
  name?: string;
  isShared?: boolean;
};

export type DrawingChanges = {
  name?: string;
  projectId?: string | null;
  isShared?: boolean;
  trashed?: boolean;
};

export type SceneUpdate = {
  baseVersion: number;
  scene: StoredScene;
  fileIds: string[];
};
