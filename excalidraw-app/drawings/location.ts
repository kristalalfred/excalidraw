import { APP_NAME } from "@excalidraw/common";

export const HOME_URL = "/";

export const TRASH_URL = "/?trash";

export const getDrawingUrl = (id: string, elementId?: string) =>
  elementId ? `/d/${id}?element=${encodeURIComponent(elementId)}` : `/d/${id}`;

export const getProjectUrl = (projectId: string | null) =>
  projectId ? `/?project=${projectId}` : HOME_URL;

export const getOpenDrawingId = () =>
  window.location.pathname.match(/^\/d\/([\w-]+)$/)?.[1] ?? null;

export const isExternalSceneHash = (hash: string) => /^#(json|url)=/.test(hash);

export const openAsNewDrawing = (hash: string) => {
  window.location.assign(`${HOME_URL}${hash}`);
};

export const clearLocationHash = () => {
  window.history.replaceState({}, APP_NAME, window.location.pathname);
};
