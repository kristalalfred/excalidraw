import {
  FONT_FAMILY,
  sceneCoordsToViewportCoords,
  STROKE_WIDTH,
} from "@excalidraw/common";
import {
  convertToExcalidrawElements,
  getCommonBounds,
  getVisibleSceneBounds,
} from "@excalidraw/element";
import { exportScene } from "@excalidraw/excalidraw";
import { actionDeleteSelected } from "@excalidraw/excalidraw/actions/actionDeleteSelected";
import { getCommandId } from "@excalidraw/excalidraw/components/CommandPalette/CommandPaletteContent";
import { flushSync } from "react-dom";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";
import type { ActionManager } from "@excalidraw/excalidraw/actions/manager";
import type { CommandPaletteItem } from "@excalidraw/excalidraw/components/CommandPalette/types";
import type {
  AppClassProperties,
  AppState,
} from "@excalidraw/excalidraw/types";

import { describeElements } from "./describe";
import { addElements, changeElements, getElement } from "./editElements";

import type { ElementStyle } from "./editElements";
import type { ToolHandlers } from "./types";

const PICTURE_SIZE = 1400;
const DIAGRAM_GAP = 120;

type Editor = {
  app: AppClassProperties;
  actionManager: ActionManager;
  getCommands: () => CommandPaletteItem[];
};

const afterRender = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 50));

const isInView = (
  app: AppClassProperties,
  elements: readonly NonDeletedExcalidrawElement[],
) => {
  const [left, top, right, bottom] = getVisibleSceneBounds(app.state);
  const [minX, minY, maxX, maxY] = getCommonBounds(elements);
  return minX >= left && minY >= top && maxX <= right && maxY <= bottom;
};

const moveView = (
  app: AppClassProperties,
  target: NonDeletedExcalidrawElement[],
) =>
  app.viewport.setViewport({
    target,
    fit: "scale-down",
    animation: true,
    offsets: { ui: true },
  });

const toPicture = async (
  app: AppClassProperties,
  elements: readonly NonDeletedExcalidrawElement[],
) => {
  const canvas = await exportScene({
    type: "canvas",
    data: { elements, appState: app.state, files: app.files },
    config: { maxWidthOrHeight: PICTURE_SIZE, padding: 24 },
  });
  return canvas.toDataURL("image/png").split(",")[1];
};

const addMermaid = async (
  app: AppClassProperties,
  definition: string,
  center: { x?: number; y?: number },
) => {
  const { parseMermaidToExcalidraw } = await import(
    "@excalidraw/mermaid-to-excalidraw"
  );
  const { elements: skeletons, files = {} } = await parseMermaidToExcalidraw(
    definition,
  );
  const elements = convertToExcalidrawElements(skeletons, {
    regenerateIds: true,
    renderEnvironment: app.renderEnvironment,
  });
  const existing = app.scene.getNonDeletedElements();
  const [minX, , maxX] = getCommonBounds(elements);
  const [, top, right, bottom] = existing.length
    ? getCommonBounds(existing)
    : [0, 0, 0, 0];
  const { x, y } = center;
  const isPlaced = x !== undefined && y !== undefined;

  const toClient = (sceneX: number, sceneY: number) => {
    const { x, y } = sceneCoordsToViewportCoords({ sceneX, sceneY }, app.state);
    return { clientX: x, clientY: y };
  };
  app.addElementsFromPasteOrLibrary({
    elements,
    files,
    position: isPlaced
      ? toClient(x, y)
      : existing.length
      ? toClient(right + DIAGRAM_GAP + (maxX - minX) / 2, (top + bottom) / 2)
      : "center",
    fit: "scale-down",
  });
  const existingIds = new Set(existing.map(({ id }) => id));
  return app.scene
    .getNonDeletedElements()
    .filter(({ id }) => !existingIds.has(id));
};

const toDefaults = (style: ElementStyle): Partial<AppState> => {
  const {
    strokeWidth,
    fontFamily,
    startArrowhead,
    endArrowhead,
    ...sameNames
  } = style;
  const widthKey = Object.entries(STROKE_WIDTH).find(
    ([, width]) => width === strokeWidth,
  )?.[0];
  const defaults = {
    ...Object.fromEntries(
      Object.entries(sameNames).map(([key, value]) => [
        `currentItem${key[0].toUpperCase()}${key.slice(1)}`,
        value,
      ]),
    ),
    currentItemStrokeWidthKey: widthKey,
    currentItemFontFamily: fontFamily && FONT_FAMILY[fontFamily],
    currentItemStartArrowhead:
      startArrowhead === "none" ? null : startArrowhead,
    currentItemEndArrowhead: endArrowhead === "none" ? null : endArrowhead,
  };
  return Object.fromEntries(
    Object.entries(defaults).filter(([, value]) => value !== undefined),
  ) as Partial<AppState>;
};

export const getEditorTools = ({
  app,
  actionManager,
  getCommands,
}: Editor): ToolHandlers => {
  const getShown = (ids?: string[]) =>
    ids?.length
      ? ids.map((id) => getElement(app, id))
      : app.scene.getNonDeletedElements();

  const describe = (elements: readonly NonDeletedExcalidrawElement[]) =>
    describeElements(app.scene.getNonDeletedElements(), elements);

  return {
    list_commands: async () =>
      getCommands()
        .map(({ label, category }) => `${category}: ${label}`)
        .join("\n"),

    run_command: async ({ name }) => {
      const wanted = name.split(": ").at(-1).trim().toLowerCase();
      const command = getCommands().find(
        (command) =>
          command.label.toLowerCase() === wanted ||
          getCommandId(command).toLowerCase() === wanted,
      );
      if (!command) {
        throw new Error(
          `There is no command "${name}" that applies right now. These do: ${getCommands()
            .map(({ label }) => label)
            .join(", ")}`,
        );
      }
      command.perform({
        actionManager,
        event: new KeyboardEvent("keydown"),
      });
      await afterRender();
      return "Done";
    },

    choose_tool: async ({ tool, keep }) => {
      app.setActiveTool({ type: tool, locked: !!keep });
      return "Done";
    },

    set_style: async ({ canvasColor, ...style }) => {
      app.syncActionResult({
        appState: {
          ...app.state,
          ...toDefaults(style),
          ...(canvasColor ? { viewBackgroundColor: canvasColor } : {}),
        },
        captureUpdate: "IMMEDIATELY",
      });
      return "Done";
    },

    read_elements: async ({ ids }) =>
      describe(getShown(ids)) || "The drawing is empty",

    look: async ({ ids }) => {
      const elements = getShown(ids);
      return elements.length
        ? { image: await toPicture(app, elements) }
        : "The drawing is empty";
    },

    draw: async ({ elements }) => {
      const ids = addElements(app, elements);
      const added = ids.map((id) => getElement(app, id));
      if (added.length && !isInView(app, added)) {
        moveView(app, added);
      }
      return describe(added);
    },

    draw_mermaid: async ({ definition, x, y }) =>
      describe(await addMermaid(app, definition, { x, y })),

    change_elements: async ({ changes }) => {
      changeElements(app, changes);
      return describe(
        changes.map(({ id }: { id: string }) => getElement(app, id)),
      );
    },

    delete_elements: async ({ ids }) => {
      const selectedElementIds = Object.fromEntries(
        getShown(ids).map(({ id }) => [id, true as const]),
      );
      flushSync(() =>
        app.setAppState({
          selectedElementIds,
          selectedGroupIds: {},
          editingGroupId: null,
          selectedLinearElement: null,
        }),
      );
      actionManager.executeAction(actionDeleteSelected);
      return "Deleted";
    },

    select_elements: async ({ ids, move_view: shouldMove = true }) => {
      const elements = getShown(ids);
      flushSync(() => app.api.selection.select(elements));
      if (shouldMove) {
        moveView(app, [...elements]);
      }
      return "Selected";
    },
  };
};

export const describeEditor = (app: AppClassProperties) => {
  const { state } = app;
  const elements = app.scene.getNonDeletedElements();
  const selected = elements.filter(({ id }) => state.selectedElementIds[id]);
  const [left, top, right, bottom] = getVisibleSceneBounds(state).map(
    Math.round,
  );
  return [
    `It has ${elements.length} elements${
      elements.length
        ? `, spanning x ${getCommonBounds(elements)
            .map(Math.round)
            .join(", ")
            .replace(/^(.*), (.*), (.*), (.*)$/, "$1 to $3, y $2 to $4")}`
        : ""
    }.`,
    `The visible area is x ${left} to ${right}, y ${top} to ${bottom}.`,
    `The active tool is ${state.activeTool.type}.`,
    state.viewModeEnabled && "View mode is on, so nothing can be changed.",
    selected.length
      ? `Selected:\n${describeElements(elements, selected)}`
      : "Nothing is selected.",
  ]
    .filter(Boolean)
    .join("\n");
};
