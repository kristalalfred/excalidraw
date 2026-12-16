import type {
  Drawing,
  DrawingChanges,
  DrawingInfo,
  DrawingList,
  DrawingText,
  NewDrawing,
  Person,
  Project,
  ProjectChanges,
  SceneUpdate,
  Session,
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

export const listDrawingTexts = () =>
  request<DrawingText[]>("GET", "/drawings/text");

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

export const changeProject = (id: string, changes: ProjectChanges) =>
  request<Project>("PATCH", `/projects/${encodeURIComponent(id)}`, changes);

export const deleteProject = (id: string) =>
  request("DELETE", `/projects/${encodeURIComponent(id)}`);

export const getFile = <T>(id: string) =>
  request<T>("GET", `/files/${encodeURIComponent(id)}`);

export const saveFile = (id: string, file: unknown) =>
  request("PUT", `/files/${encodeURIComponent(id)}`, file);

export const getSession = () => request<Session>("GET", "/session");

export const signIn = (name: string, password: string) =>
  request("POST", "/session", { name, password });

export const signOut = () => request("DELETE", "/session");

export const createAccount = (
  name: string,
  password: string,
  invite: string | null,
) => request("POST", "/accounts", { name, password, invite });

export const resetPassword = (password: string, invite: string) =>
  request("PUT", "/password", { password, invite });

/** @returns whose password the invite resets, or null for a new account */
export const getInvitedName = async (invite: string) =>
  (
    await request<{ name: string | null }>("POST", "/invites/lookup", {
      invite,
    })
  ).name;

/** @param userId whose password to reset, instead of adding someone */
export const createInviteLink = async (userId?: string) => {
  const { invite } = await request<{ invite: string }>("POST", "/invites", {
    userId,
  });
  return `${window.location.origin}/#invite=${invite}`;
};

export const listPeople = () => request<Person[]>("GET", "/people");

export const setPersonRemoved = (id: string, removed: boolean) =>
  request("PATCH", `/people/${encodeURIComponent(id)}`, { removed });
