import { createDrawing, listDrawings } from "./api";
import { getDrawingUrl } from "./location";

const LINK_NAMES: [hash: RegExp, name: string][] = [
  [/^#json=/, "Shared drawing"],
  [/^#room=/, "Live session"],
];

const getUrlName = (hash: string) => {
  const url = decodeURIComponent(hash.replace(/^#url=/, ""));
  return (
    url
      .split(/[?#]/)[0]
      .split("/")
      .pop()
      ?.replace(/\.excalidraw$/, "") || "Untitled"
  );
};

const getTarget = async (hash: string) => {
  if (hash.startsWith("#addLibrary=")) {
    const latest = (await listDrawings()).drawings.find(
      ({ trashedAt }) => !trashedAt,
    );
    return latest ?? createDrawing({ name: "Untitled" });
  }
  const name =
    LINK_NAMES.find(([pattern]) => pattern.test(hash))?.[1] ?? getUrlName(hash);
  return createDrawing({ name });
};

export const isLink = (hash: string) =>
  /^#(json|room|url|addLibrary)=/.test(hash);

let opening: Promise<void> | null = null;

/** Opens a shared scene, live session or library link in a drawing */
export const openLink = (hash: string) =>
  (opening ??= getTarget(hash).then(({ id }) => {
    window.location.replace(
      `${getDrawingUrl(id)}${window.location.search}${hash}`,
    );
  }));
