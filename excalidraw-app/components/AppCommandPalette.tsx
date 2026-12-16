import { CommandPalette } from "@excalidraw/excalidraw";
import {
  useApp,
  useAppProps,
  useExcalidrawActionManager,
  useExcalidrawSetAppState,
} from "@excalidraw/excalidraw/components/App.context";
import {
  getEditorCommands,
  getLibraryCommands,
  isCommandAvailable,
} from "@excalidraw/excalidraw/components/CommandPalette/editorCommands";
import { FreedrawIcon } from "@excalidraw/excalidraw/components/icons";
import { useUIAppState } from "@excalidraw/excalidraw/context/ui-appState";
import { libraryItemsAtom } from "@excalidraw/excalidraw/data/library";
import { useAtomValue } from "@excalidraw/excalidraw/editor-jotai";
import { useStableCallback } from "@excalidraw/excalidraw/hooks/useStableCallback";
import { useEffect, useMemo, useState } from "react";

import type { Theme } from "@excalidraw/element/types";
import type { CommandPaletteItem } from "@excalidraw/excalidraw/components/CommandPalette/types";

import { doCommand, DoStatus } from "../do/Do";
import { doSession } from "../do/DoSession";
import { describeEditor, getEditorTools } from "../do/editorTools";
import { getLibraryTools } from "../do/libraryTools";
import { listDrawings } from "../drawings/api";
import { getProjectUrl } from "../drawings/location";
import { getOpenCommands } from "../drawings/openCommands";

import type { DrawingList } from "../../drawings-server/src/types";
import type { DrawingSession } from "../drawings/DrawingSession";
import type { DrawingActions } from "../drawings/useDrawingActions";

const NO_DRAWINGS: DrawingList = { projects: [], drawings: [] };

const useDrawingList = (isNeeded: boolean) => {
  const [list, setList] = useState(NO_DRAWINGS);

  useEffect(() => {
    if (isNeeded) {
      listDrawings().then(setList, console.error);
    }
  }, [isNeeded]);

  return list;
};

/** Everything the editor can do, for the person and for Claude. */
export const AppCommandPalette = ({
  commands,
  drawing,
  drawingActions,
  setTheme,
}: {
  commands: CommandPaletteItem[];
  drawing: DrawingSession;
  drawingActions: DrawingActions;
  setTheme: (theme: Theme | "system") => void;
}) => {
  const app = useApp();
  const appProps = useAppProps();
  const setAppState = useExcalidrawSetAppState();
  const actionManager = useExcalidrawActionManager();
  const { openDialog, isLoading } = useUIAppState();
  const { libraryItems } = useAtomValue(libraryItemsAtom);
  const list = useDrawingList(openDialog?.name === "commandPalette");
  const { name, goTo, rename } = drawingActions;

  const openCommands = useMemo(
    () =>
      getOpenCommands(
        {
          ...list,
          drawings: list.drawings.filter(({ id }) => id !== drawing.info.id),
        },
        goTo,
      ),
    [list, drawing, goTo],
  );

  const getCommands = useStableCallback(() =>
    [
      ...getEditorCommands({
        app,
        appProps,
        uiAppState: app.state,
        setAppState,
        actionManager,
      }),
      ...commands,
      ...getLibraryCommands(app, libraryItems),
    ].filter((command) =>
      isCommandAvailable(command, app.state, { app, appProps }),
    ),
  );

  const getContext = useStableCallback(
    () =>
      `The person has the drawing "${name}" open (id ${
        drawing.info.id
      }, project id ${drawing.info.projectId ?? "none"}).\n${describeEditor(
        app,
      )}`,
  );

  useEffect(() => {
    if (isLoading) {
      return;
    }
    const { id } = drawing.info;
    const editorTools = getEditorTools({ app, actionManager, getCommands });
    const libraryTools = getLibraryTools({
      go: (url) => {
        const { pathname, searchParams } = new URL(url, window.location.href);
        if (pathname !== window.location.pathname) {
          return { leave: () => goTo(url) };
        }
        const elementId = searchParams.get("element");
        if (elementId) {
          editorTools.select_elements({ ids: [elementId] });
        }
        return {};
      },
      onChange: async () => {},
      setTheme,
    });

    return doSession.enter({
      handlers: {
        ...libraryTools,
        ...editorTools,
        change_drawing: async (input) => {
          const output = await libraryTools.change_drawing(input);
          if (input.id !== id) {
            return output;
          }
          if (input.name) {
            await rename(input.name);
          }
          if (input.project_id !== undefined) {
            drawing.info.projectId = input.project_id;
          }
          return input.trashed
            ? {
                text: "Moved to the trash",
                leave: () => goTo(getProjectUrl(drawing.info.projectId)),
              }
            : output;
        },
      },
      getContext,
    });
  }, [
    isLoading,
    app,
    actionManager,
    drawing,
    getCommands,
    getContext,
    goTo,
    rename,
    setTheme,
  ]);

  return (
    <>
      <CommandPalette
        customCommandPaletteItems={[
          doCommand,
          ...commands,
          {
            label: "Rename drawing",
            category: "App",
            icon: FreedrawIcon,
            keywords: ["name", "title"],
            prompt: { placeholder: name },
            perform: ({ text }) => text && rename(text),
          },
          ...openCommands,
        ]}
      />
      <DoStatus />
    </>
  );
};
