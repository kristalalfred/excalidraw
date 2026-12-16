import { EVENT, KEYS } from "@excalidraw/common";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { changeDrawing, createDrawing } from "./api";
import { importFiles, pickFiles } from "./importFiles";
import { getDrawingUrl, getProjectUrl } from "./location";

import type { DrawingSession } from "./DrawingSession";

export const useDrawingActions = (
  drawing: DrawingSession,
  excalidrawAPI: ExcalidrawImperativeAPI | null,
) => {
  const { id } = drawing.info;
  const [name, setName] = useState(drawing.info.name);

  useEffect(() => {
    document.title = name;
  }, [name]);

  const save = useCallback(async () => {
    if (excalidrawAPI && !excalidrawAPI.getAppState().isLoading) {
      drawing.save(
        excalidrawAPI.getSceneElementsIncludingDeleted(),
        excalidrawAPI.getAppState(),
        excalidrawAPI.getFiles(),
        () => {},
      );
    }
    await drawing.settle();
  }, [drawing, excalidrawAPI]);

  const attempt = useCallback(
    async (action: () => Promise<unknown>) => {
      try {
        await action();
      } catch (error: any) {
        console.error(error);
        excalidrawAPI?.updateScene({
          appState: { errorMessage: error.message },
        });
      }
    },
    [excalidrawAPI],
  );

  const leaveTo = useCallback(
    async (url: string) => {
      await save();
      window.location.assign(url);
    },
    [save],
  );

  const actions = useMemo(
    () => ({
      rename: (newName: string) =>
        attempt(async () => {
          setName((await changeDrawing(id, { name: newName })).name);
        }),
      goTo: leaveTo,
      showAll: () => leaveTo(getProjectUrl(drawing.info.projectId)),
      createNew: () =>
        attempt(async () => {
          const created = await createDrawing({
            name: "Untitled",
            projectId: drawing.info.projectId,
          });
          await leaveTo(getDrawingUrl(created.id));
        }),
      importFiles: () =>
        attempt(async () => {
          const { projectId } = drawing.info;
          const { imported, failed } = await importFiles(
            await pickFiles(),
            projectId,
          );
          if (failed.length) {
            throw new Error(`Not an Excalidraw drawing: ${failed.join(", ")}`);
          }
          if (imported.length === 1) {
            await leaveTo(getDrawingUrl(imported[0].id));
          } else if (imported.length) {
            await leaveTo(getProjectUrl(projectId));
          }
        }),
    }),
    [attempt, leaveTo, id, drawing],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event[KEYS.CTRL_OR_CMD] || event.shiftKey || event.altKey) {
        return;
      }
      if (event.key.toLowerCase() === KEYS.O) {
        event.preventDefault();
        actions.importFiles();
      } else if (event.key.toLowerCase() === KEYS.S) {
        event.preventDefault();
        save();
      }
    };
    window.addEventListener(EVENT.KEYDOWN, onKeyDown, true);
    return () => window.removeEventListener(EVENT.KEYDOWN, onKeyDown, true);
  }, [actions, save]);

  return useMemo(() => ({ ...actions, name }), [actions, name]);
};

export type DrawingActions = ReturnType<typeof useDrawingActions>;
