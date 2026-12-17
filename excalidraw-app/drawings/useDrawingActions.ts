import { EVENT, KEYS } from "@excalidraw/common";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { changeDrawing, createDrawing, listDrawings } from "./api";
import { importFiles, pickFiles } from "./importFiles";
import { getDrawingUrl, getProjectUrl } from "./location";

import type { DrawingInfo } from "../../drawings-server/src/types";
import type { DrawingSession } from "./DrawingSession";

export const useDrawingActions = (
  drawing: DrawingSession,
  excalidrawAPI: ExcalidrawImperativeAPI | null,
) => {
  const { id } = drawing.info;
  const [info, setInfo] = useState(drawing.info);
  const { name } = info;

  useEffect(() => {
    document.title = name;
  }, [name]);

  const update = useCallback(
    (info: DrawingInfo) => {
      Object.assign(drawing.info, info);
      setInfo(info);
    },
    [drawing],
  );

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
        return true;
      } catch (error: any) {
        console.error(error);
        excalidrawAPI?.updateScene({
          appState: { errorMessage: error.message },
        });
        return false;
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
          update(await changeDrawing(id, { name: newName }));
        }),
      setShared: (isShared: boolean) =>
        attempt(async () => {
          update(await changeDrawing(id, { isShared }));
        }),
      refresh: () =>
        attempt(async () => {
          const { drawings } = await listDrawings();
          const latest = drawings.find((drawing) => drawing.id === id);
          if (latest) {
            update(latest);
          }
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
    [attempt, update, leaveTo, id, drawing],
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

  return useMemo(() => ({ ...actions, info, name }), [actions, info, name]);
};

export type DrawingActions = ReturnType<typeof useDrawingActions>;
