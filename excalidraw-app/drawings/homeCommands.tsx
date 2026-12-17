import { THEME } from "@excalidraw/common";
import {
  gridIcon,
  LoadIcon,
  MoonIcon,
  PlusIcon,
  SunIcon,
  TrashIcon,
  usersIcon,
} from "@excalidraw/excalidraw/components/icons";

import type { Theme } from "@excalidraw/element/types";
import type { CommandPaletteItem } from "@excalidraw/excalidraw/components/CommandPalette/types";

import { doCommand } from "../do/Do";

import { HOME_URL, TRASH_URL } from "./location";
import { getOpenCommands } from "./openCommands";

import type { DrawingList, User } from "../../drawings-server/src/types";

const CATEGORY = "App";

export const getHomeCommands = ({
  user,
  list,
  isDark,
  open,
  createDrawing,
  createProject,
  importDrawings,
  showPeople,
  setTheme,
}: {
  user: User;
  list: DrawingList | null;
  isDark: boolean;
  open: (url: string) => void;
  createDrawing: () => void;
  createProject: (name: string) => void;
  importDrawings: () => void;
  showPeople: () => void;
  setTheme: (theme: Theme) => void;
}): CommandPaletteItem[] => [
  doCommand,
  {
    label: "New drawing",
    category: CATEGORY,
    icon: PlusIcon,
    keywords: ["create", "blank"],
    perform: createDrawing,
  },
  {
    label: "New folder",
    category: CATEGORY,
    icon: PlusIcon,
    keywords: ["create", "project"],
    prompt: { placeholder: "Name" },
    perform: ({ text }) => text && createProject(text),
  },
  {
    label: "Import drawings",
    category: CATEGORY,
    icon: LoadIcon,
    keywords: ["open", "load", "file"],
    perform: importDrawings,
  },
  {
    label: "All drawings",
    category: CATEGORY,
    icon: gridIcon,
    keywords: ["home"],
    perform: () => open(HOME_URL),
  },
  {
    label: "Trash",
    category: CATEGORY,
    icon: TrashIcon,
    keywords: ["deleted"],
    perform: () => open(TRASH_URL),
  },
  {
    label: "People",
    category: CATEGORY,
    icon: usersIcon,
    keywords: ["accounts", "invite", "users"],
    predicate: user.isOwner,
    perform: showPeople,
  },
  {
    id: "theme",
    label: isDark ? "Light mode" : "Dark mode",
    category: CATEGORY,
    icon: isDark ? SunIcon : MoonIcon,
    keywords: ["theme", "toggle"],
    perform: () => setTheme(isDark ? THEME.LIGHT : THEME.DARK),
  },
  ...(list ? getOpenCommands(list, open) : []),
];
