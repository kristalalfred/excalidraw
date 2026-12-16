import { file, gridIcon } from "@excalidraw/excalidraw/components/icons";

import type { CommandPaletteItem } from "@excalidraw/excalidraw/components/CommandPalette/types";

import { getDrawingUrl, getProjectUrl } from "./location";

import type { DrawingList } from "../../drawings-server/src/types";

/** Commands that open each project and drawing by name. */
export const getOpenCommands = (
  { projects, drawings }: DrawingList,
  open: (url: string) => void,
): CommandPaletteItem[] => {
  const projectNames = new Map(projects.map(({ id, name }) => [id, name]));
  return [
    ...projects.map(({ id, name }) => ({
      id: `project-${id}`,
      label: name,
      category: "Projects",
      searchOnly: true,
      icon: gridIcon,
      perform: () => open(getProjectUrl(id)),
    })),
    ...drawings
      .filter(({ trashedAt }) => !trashedAt)
      .map(({ id, name, projectId }) => ({
        id: `drawing-${id}`,
        label: name,
        category: "Drawings",
        searchOnly: true,
        icon: file,
        keywords: [projectNames.get(projectId ?? "") ?? ""],
        perform: () => open(getDrawingUrl(id)),
      })),
  ];
};
