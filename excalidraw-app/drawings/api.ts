import type {
  Drawing,
  DrawingChanges,
  DrawingInfo,
  DrawingList,
  NewDrawing,
  Project,
  SceneUpdate,
} from "../../drawings-server/src/types";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const request = async <T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> => {
  const response = await fetch(`/api${path}`, {
    method,
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const reply = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, reply?.error ?? response.statusText);
  }
  return reply;
};

const path = (id: string) => `/drawings/${encodeURIComponent(id)}`;

export const listDrawings = () => request<DrawingList>("GET", "/drawings");

export const createDrawing = (drawing: NewDrawing) =>
  request<DrawingInfo>("POST", "/drawings", drawing);

export const getDrawing = (id: string) => request<Drawing>("GET", path(id));

export const getDrawingVersion = async (id: string) =>
  (await request<{ version: number }>("GET", `${path(id)}/version`)).version;

export const changeDrawing = (id: string, changes: DrawingChanges) =>
  request<DrawingInfo>("PATCH", path(id), changes);

export const duplicateDrawing = (id: string, name: string) =>
  request<DrawingInfo>("POST", `${path(id)}/duplicate`, { name });

export const deleteDrawing = (id: string) => request("DELETE", path(id));

export const saveScene = async (id: string, update: SceneUpdate) =>
  (await request<{ version: number }>("PUT", `${path(id)}/scene`, update))
    .version;

export const saveThumbnail = (
  id: string,
  version: number,
  image: string | null,
) => request("PUT", `${path(id)}/thumbnail`, { version, image });

export const getThumbnailUrl = (drawing: DrawingInfo) =>
  `/api${path(drawing.id)}/thumbnail?v=${drawing.thumbnailVersion}`;

export const createProject = (name: string) =>
  request<Project>("POST", "/projects", { name });

export const renameProject = (id: string, name: string) =>
  request<Project>("PATCH", `/projects/${encodeURIComponent(id)}`, { name });

export const deleteProject = (id: string) =>
  request("DELETE", `/projects/${encodeURIComponent(id)}`);

export const getFile = <T>(id: string) =>
  request<T>("GET", `/files/${encodeURIComponent(id)}`);

export const saveFile = (id: string, file: unknown) =>
  request("PUT", `/files/${encodeURIComponent(id)}`, file);
