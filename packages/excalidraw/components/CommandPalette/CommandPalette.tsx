import { useEffect, useMemo, useState } from "react";

import { EVENT } from "@excalidraw/common";

import { trackEvent } from "../../analytics";
import { useUIAppState } from "../../context/ui-appState";
import { atom, useAtom, useAtomValue } from "../../editor-jotai";
import { useStableCallback } from "../../hooks/useStableCallback";
import { libraryItemsAtom } from "../../data/library";
import {
  useApp,
  useAppProps,
  useExcalidrawActionManager,
  useExcalidrawSetAppState,
} from "../App.context";
import { Dialog } from "../Dialog";

import * as defaultItems from "./defaultCommandPaletteItems";
import { CommandPaletteContent, getCommandId } from "./CommandPaletteContent";
import { isCommandPaletteToggleShortcut } from "./shortcut";
import {
  getEditorCommands,
  getLibraryCommands,
  isCommandAvailable,
} from "./editorCommands";

import type { CommandData, CommandPaletteItem } from "./types";

/** how many recently used commands are remembered */
const RECENT_COMMANDS_LIMIT = 5;

/** ids of recently used commands, the most recent first */
const recentPaletteItemIdsAtom = atom<readonly string[]>([]);

type CommandPaletteProps = {
  customCommandPaletteItems?: CommandPaletteItem[];
};

export const CommandPalette = Object.assign(
  (props: CommandPaletteProps) => {
    const uiAppState = useUIAppState();
    const setAppState = useExcalidrawSetAppState();

    useEffect(() => {
      const commandPaletteShortcut = (event: KeyboardEvent) => {
        if (isCommandPaletteToggleShortcut(event)) {
          event.preventDefault();
          event.stopPropagation();
          setAppState((appState) => {
            const nextState =
              appState.openDialog?.name === "commandPalette"
                ? null
                : ({ name: "commandPalette" } as const);

            if (nextState) {
              trackEvent("command_palette", "open", "shortcut");
            }

            return {
              openDialog: nextState,
            };
          });
        }
      };
      window.addEventListener(EVENT.KEYDOWN, commandPaletteShortcut, {
        capture: true,
      });
      return () =>
        window.removeEventListener(EVENT.KEYDOWN, commandPaletteShortcut, {
          capture: true,
        });
    }, [setAppState]);

    if (uiAppState.openDialog?.name !== "commandPalette") {
      return null;
    }

    return <CommandPaletteInner {...props} />;
  },
  {
    defaultItems,
  },
);

function CommandPaletteInner({
  customCommandPaletteItems,
}: CommandPaletteProps) {
  const app = useApp();
  const uiAppState = useUIAppState();
  const setAppState = useExcalidrawSetAppState();
  const appProps = useAppProps();
  const actionManager = useExcalidrawActionManager();
  const [recentIds, setRecentIds] = useAtom(recentPaletteItemIdsAtom);
  const { libraryItems } = useAtomValue(libraryItemsAtom);

  // labels and icons stay as they were when the palette opened
  const [editorCommands] = useState(() =>
    getEditorCommands({
      app,
      appProps,
      uiAppState,
      setAppState,
      actionManager,
    }),
  );
  const libraryCommands = useMemo(
    () => getLibraryCommands(app, libraryItems),
    [app, libraryItems],
  );
  const commands = useMemo(
    () => [
      ...editorCommands,
      ...(customCommandPaletteItems ?? []),
      ...libraryCommands,
    ],
    [editorCommands, customCommandPaletteItems, libraryCommands],
  );

  const closeCommandPalette = (cb?: () => void) => {
    setAppState({ openDialog: null }, cb);
  };

  const executeCommand = (
    command: CommandPaletteItem,
    event: CommandData["event"],
    text?: string,
  ) => {
    if (uiAppState.openDialog?.name === "commandPalette") {
      event.stopPropagation();
      event.preventDefault();
      document.body.classList.add("excalidraw-animations-disabled");
      closeCommandPalette(() => {
        try {
          // the scene may have changed while the palette was open
          // (e.g. a collaborator deleted the selected element)
          if (isCommandAvailable(command, app.state, { app, appProps })) {
            command.perform({ actionManager, event, text });
            const id = getCommandId(command);
            setRecentIds((ids) =>
              [id, ...ids.filter((recentId) => recentId !== id)].slice(
                0,
                RECENT_COMMANDS_LIMIT,
              ),
            );
          }
        } finally {
          requestAnimationFrame(() => {
            document.body.classList.remove("excalidraw-animations-disabled");
          });
        }
      });
    }
  };

  return (
    <Dialog
      onCloseRequest={() => closeCommandPalette()}
      closeOnClickOutside
      title={false}
      size={720}
      autofocus
      className="command-palette-dialog"
    >
      <CommandPaletteContent
        commands={commands}
        recentIds={recentIds}
        isCommandAvailable={useStableCallback((command) =>
          isCommandAvailable(command, uiAppState, { app, appProps }),
        )}
        availabilityKey={`${app.scene.getSceneNonce()}:${
          uiAppState.viewModeEnabled
        }:${Object.keys(uiAppState.selectedElementIds).join()}`}
        onExecute={executeCommand}
        showShortcuts={app.editorInterface.formFactor !== "phone"}
        appState={uiAppState}
      />
    </Dialog>
  );
}
