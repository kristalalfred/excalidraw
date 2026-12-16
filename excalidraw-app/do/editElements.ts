import {
  arrayToMap,
  FONT_FAMILY,
  randomId,
  ROUNDNESS,
} from "@excalidraw/common";
import {
  bindBindingElement,
  convertToExcalidrawElements,
  deepCopyElement,
  getBoundTextElement,
  getCommonBounds,
  isArrowElement,
  isBindableElement,
  isElbowArrow,
  isFrameLikeElement,
  isLinearElement,
  isTextElement,
  newFrameElement,
  newTextElement,
  redrawTextBoundingBox,
  resizeSingleElement,
  ShapeCache,
  unbindBindingElement,
  updateBoundElements,
} from "@excalidraw/element";
import { moveElement } from "@excalidraw/excalidraw/components/Stats/utils";
import { CaptureUpdateAction } from "@excalidraw/history";
import { degreesToRadians, pointFrom } from "@excalidraw/math";

import type { ExcalidrawElementSkeleton } from "@excalidraw/element";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import type { AppClassProperties } from "@excalidraw/excalidraw/types";
import type { Degrees, LocalPoint } from "@excalidraw/math";

export type ElementStyle = {
  strokeColor?: string;
  backgroundColor?: string;
  fillStyle?: ExcalidrawElement["fillStyle"];
  strokeWidth?: number;
  strokeStyle?: ExcalidrawElement["strokeStyle"];
  roughness?: number;
  opacity?: number;
  roundness?: "round" | "sharp";
  fontSize?: number;
  fontFamily?: keyof typeof FONT_FAMILY;
  textAlign?: "left" | "center" | "right";
  startArrowhead?: string;
  endArrowhead?: string;
};

type ElementFields = ElementStyle & {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  angle?: number;
  text?: string;
  points?: [number, number][];
  start?: string | null;
  end?: string | null;
  frame?: string | null;
  link?: string | null;
  locked?: boolean;
};

export type NewElement = ElementFields & {
  type:
    | "rectangle"
    | "ellipse"
    | "diamond"
    | "stickynote"
    | "text"
    | "arrow"
    | "line"
    | "freedraw"
    | "frame"
    | "embeddable";
  id?: string;
  children?: string[];
  elbowed?: boolean;
};

export type ElementChange = ElementFields & { id: string };

const FRAME_PADDING = 40;

const STYLE_FIELDS = [
  "strokeColor",
  "backgroundColor",
  "fillStyle",
  "strokeWidth",
  "strokeStyle",
  "roughness",
  "opacity",
  "link",
  "locked",
] as const;

const without = <T extends object>(values: T) =>
  Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined),
  ) as Partial<T>;

const pick = <T extends object, K extends keyof T>(
  values: T,
  keys: readonly K[],
) =>
  without(
    Object.fromEntries(keys.map((key) => [key, values[key]])) as Pick<T, K>,
  );

const toRadians = (degrees: number) => degreesToRadians(degrees as Degrees);

const toRoundness = (
  type: ExcalidrawElement["type"],
  roundness: ElementStyle["roundness"],
) =>
  roundness === "round"
    ? {
        type:
          type === "rectangle" || type === "embeddable"
            ? ROUNDNESS.ADAPTIVE_RADIUS
            : ROUNDNESS.PROPORTIONAL_RADIUS,
      }
    : null;

const toArrowhead = (arrowhead: string | undefined) =>
  arrowhead === undefined
    ? undefined
    : arrowhead === "none"
    ? null
    : (arrowhead as ExcalidrawArrowElement["endArrowhead"]);

const toPath = (points: [number, number][]) => {
  if (points.length < 2) {
    throw new Error("A line needs at least two points");
  }
  const [[x, y]] = points;
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    x,
    y,
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
    points: points.map(([px, py]) => pointFrom<LocalPoint>(px - x, py - y)),
  };
};

const getCenter = ({ x, y, width, height }: ExcalidrawElement) =>
  [x + width / 2, y + height / 2] as [number, number];

const getAbsolutePoints = ({ x, y, points }: ExcalidrawArrowElement) =>
  points.map(([dx, dy]) => [x + dx, y + dy] as [number, number]);

/** Where an arrow with only right angles leaves `from` on its way to `to`. */
const getFacingSide = (
  from: ExcalidrawElement,
  [toX, toY]: [number, number],
): [number, number] => {
  const [x, y] = getCenter(from);
  const dx = toX - x;
  const dy = toY - y;
  return Math.abs(dx) - from.width / 2 >= Math.abs(dy) - from.height / 2
    ? [x + (Math.sign(dx) * from.width) / 2, y]
    : [x, y + (Math.sign(dy) * from.height) / 2];
};

/** Initial ends for an arrow, which attaching it then moves to the outlines. */
const getEnds = (
  from: ExcalidrawElement,
  to: ExcalidrawElement,
  isElbowed: boolean,
): [number, number][] =>
  isElbowed
    ? [getFacingSide(from, getCenter(to)), getFacingSide(to, getCenter(from))]
    : [getCenter(from), getCenter(to)];

export const getElement = (app: AppClassProperties, id: string) => {
  const element = app.scene.getNonDeletedElement(id);
  if (!element) {
    throw new Error(`There is no element with the id ${id}`);
  }
  return element;
};

/** Makes `change` one step in the undo history, or no change if it fails. */
const asOneStep = <T>(app: AppClassProperties, change: () => T): T => {
  if (app.state.viewModeEnabled) {
    throw new Error(
      "The drawing is in view mode. Turn that off with run_command first.",
    );
  }
  const before = app.scene
    .getElementsIncludingDeleted()
    .map((element) => deepCopyElement(element));
  try {
    const result = change();
    app.syncActionResult({
      elements: [...app.scene.getElementsIncludingDeleted()],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    return result;
  } catch (error) {
    app.scene.replaceAllElements(before);
    throw error;
  }
};

const attach = (
  app: AppClassProperties,
  arrow: NonDeleted<ExcalidrawArrowElement>,
  ends: { start?: string | null; end?: string | null },
) => {
  for (const side of ["start", "end"] as const) {
    const id = ends[side];
    if (id === null) {
      unbindBindingElement(arrow, side, app.scene);
    } else if (id !== undefined) {
      const target = getElement(app, id);
      if (!isBindableElement(target)) {
        throw new Error(`Arrows can't be attached to ${id}`);
      }
      bindBindingElement(
        arrow,
        target,
        "orbit",
        side,
        app.scene,
        app.state.zoom,
      );
    }
  }
  for (const binding of [arrow.startBinding, arrow.endBinding]) {
    if (binding) {
      updateBoundElements(getElement(app, binding.elementId), app.scene, {
        renderEnvironment: app.renderEnvironment,
      });
    }
  }
  const label = getBoundTextElement(
    arrow,
    app.scene.getNonDeletedElementsMap(),
  );
  if (label) {
    redrawTextBoundingBox(label, arrow, app.scene, app.renderEnvironment);
  }
};

const getStart = (
  app: AppClassProperties,
  ids: Map<string, string>,
  { points, start, end, elbowed }: NewElement,
): [number, number][] => {
  if (points) {
    return points;
  }
  const from = start && app.scene.getNonDeletedElement(ids.get(start) ?? start);
  const to = end && app.scene.getNonDeletedElement(ids.get(end) ?? end);
  if (!from || !to) {
    throw new Error(
      "An arrow needs points, or the ids of existing elements as start and end",
    );
  }
  return getEnds(from, to, !!elbowed);
};

const toSkeleton = (
  app: AppClassProperties,
  id: string,
  element: NewElement,
  points: [number, number][] | null,
): ExcalidrawElementSkeleton => {
  const { state } = app;
  const { type, text, x = 0, y = 0, width, height, angle } = element;
  const font = {
    fontSize: element.fontSize ?? state.currentItemFontSize,
    fontFamily: element.fontFamily
      ? FONT_FAMILY[element.fontFamily]
      : state.currentItemFontFamily,
    ...without({ textAlign: element.textAlign }),
  };
  const label = text ? { label: { text, ...font } } : {};
  const isElbowed = type === "arrow" && !!element.elbowed;
  const base = {
    id,
    x,
    y,
    roughness: state.currentItemRoughness,
    fillStyle: state.currentItemFillStyle,
    ...pick(element, STYLE_FIELDS),
    ...(angle ? { angle: toRadians(angle) } : {}),
    roundness: isElbowed
      ? null
      : toRoundness(
          type,
          element.roundness ??
            (type === "line" ? "sharp" : state.currentItemRoundness),
        ),
  };

  switch (type) {
    case "text":
      return { ...base, type, text: text ?? "", ...font };
    case "line":
      return { ...base, type, ...toPath(points!) };
    case "arrow":
      return {
        ...base,
        type,
        ...toPath(points!),
        ...label,
        ...without({
          startArrowhead: toArrowhead(element.startArrowhead),
          endArrowhead: toArrowhead(element.endArrowhead),
        }),
        ...(isElbowed ? { elbowed: true } : {}),
      } as ExcalidrawElementSkeleton;
    case "freedraw":
      return {
        ...base,
        type,
        ...toPath(points!),
        simulatePressure: true,
      } as unknown as ExcalidrawElementSkeleton;
    case "stickynote":
      return {
        ...base,
        type,
        ...without({ width, height }),
        ...label,
      } as ExcalidrawElementSkeleton;
    default:
      return {
        ...base,
        type,
        width: width ?? 200,
        height: height ?? 80,
        ...label,
      } as ExcalidrawElementSkeleton;
  }
};

const addFrame = (
  app: AppClassProperties,
  id: string,
  { text, x, y, width, height }: NewElement,
  children: NonDeletedExcalidrawElement[],
) => {
  const [minX, minY, maxX, maxY] = children.length
    ? getCommonBounds(children)
    : [0, 0, 400, 300];
  const left = x ?? minX - FRAME_PADDING;
  const top = y ?? minY - FRAME_PADDING;
  const frame = {
    ...newFrameElement({
      x: left,
      y: top,
      width: width ?? maxX + FRAME_PADDING - left,
      height: height ?? maxY + FRAME_PADDING - top,
      name: text,
    }),
    id,
  };
  app.scene.insertElement(frame);
  children.forEach((child) => putInFrame(app, child, id));
};

const putInFrame = (
  app: AppClassProperties,
  element: NonDeletedExcalidrawElement,
  frameId: string | null,
) => {
  if (frameId && !isFrameLikeElement(getElement(app, frameId))) {
    throw new Error(`${frameId} isn't a frame`);
  }
  app.scene.mutateElement(element, { frameId });
  const label = getBoundTextElement(
    element,
    app.scene.getNonDeletedElementsMap(),
  );
  if (label) {
    app.scene.mutateElement(label, { frameId });
  }
};

/** @returns the ids the elements got, in the order given */
export const addElements = (
  app: AppClassProperties,
  elements: readonly NewElement[],
) =>
  asOneStep(app, () => {
    const newIds = elements.map(() => randomId());
    const ids = new Map<string, string>();
    elements.forEach(({ id }, index) => id && ids.set(id, newIds[index]));
    const resolve = (id: string) => ids.get(id) ?? id;

    const insert = (
      index: number,
      points: [number, number][] | null = null,
    ) => {
      const created = convertToExcalidrawElements(
        [toSkeleton(app, newIds[index], elements[index], points)],
        { regenerateIds: false, renderEnvironment: app.renderEnvironment },
      );
      app.scene.insertElementsAtIndex([...created], null);
    };

    const isConnecting = ({ type }: NewElement) => type === "arrow";
    elements.forEach((element, index) => {
      if (element.type === "frame" || isConnecting(element)) {
        return;
      }
      insert(
        index,
        element.type === "line" || element.type === "freedraw"
          ? element.points ?? []
          : null,
      );
    });
    elements.forEach((element, index) => {
      if (!isConnecting(element)) {
        return;
      }
      insert(index, getStart(app, ids, element));
      const { start, end } = element;
      if (start || end) {
        attach(
          app,
          getElement(app, newIds[index]) as NonDeleted<ExcalidrawArrowElement>,
          {
            start: start ? resolve(start) : undefined,
            end: end ? resolve(end) : undefined,
          },
        );
      }
    });
    elements.forEach((element, index) => {
      if (element.type === "frame") {
        addFrame(
          app,
          newIds[index],
          element,
          (element.children ?? []).map((id) => getElement(app, resolve(id))),
        );
      }
    });
    elements.forEach(({ frame }, index) => {
      if (frame) {
        putInFrame(app, getElement(app, newIds[index]), resolve(frame));
      }
    });
    app.fonts.onElementsInserted(newIds.map((id) => getElement(app, id)));
    return newIds;
  });

const setText = (
  app: AppClassProperties,
  element: NonDeletedExcalidrawElement,
  text: string,
) => {
  const { scene, renderEnvironment } = app;
  if (isFrameLikeElement(element)) {
    scene.mutateElement(element, { name: text || null });
    return;
  }
  const label = isTextElement(element)
    ? element
    : getBoundTextElement(element, scene.getNonDeletedElementsMap());
  if (label) {
    if (text) {
      scene.mutateElement(label, { text, originalText: text });
    } else {
      scene.mutateElement(label as ExcalidrawElement, { isDeleted: true });
      scene.mutateElement(element, {
        boundElements: element.boundElements?.filter(
          ({ id }) => id !== label.id,
        ),
      });
    }
    return;
  }
  if (!text) {
    return;
  }
  if (!isArrowElement(element) && !isBindableElement(element)) {
    throw new Error(`${element.id} can't have text`);
  }
  const created = newTextElement({
    x: element.x,
    y: element.y,
    text,
    fontSize: app.state.currentItemFontSize,
    fontFamily: app.state.currentItemFontFamily,
    textAlign: "center",
    verticalAlign: "middle",
    containerId: element.id,
    strokeColor: element.strokeColor,
    frameId: element.frameId,
    groupIds: element.groupIds,
    renderEnvironment,
  });
  scene.insertElementsAtIndex([created], scene.getElementIndex(element.id) + 1);
  scene.mutateElement(element, {
    boundElements: [
      ...(element.boundElements ?? []),
      { type: "text", id: created.id },
    ],
  });
};

const changeElement = (app: AppClassProperties, change: ElementChange) => {
  const { scene, state, renderEnvironment } = app;
  const element = getElement(app, change.id);
  const getLabel = () =>
    getBoundTextElement(element, scene.getNonDeletedElementsMap());
  const { x, y, width, height, angle, points, start, end } = change;

  scene.mutateElement(element, {
    ...pick(change, STYLE_FIELDS),
    ...(angle === undefined ? {} : { angle: toRadians(angle) }),
    ...(change.roundness
      ? { roundness: toRoundness(element.type, change.roundness) }
      : {}),
    ...(isArrowElement(element)
      ? without({
          startArrowhead: toArrowhead(change.startArrowhead),
          endArrowhead: toArrowhead(change.endArrowhead),
        })
      : {}),
  });

  if (change.text !== undefined) {
    setText(app, element, change.text);
  }

  const textElement = isTextElement(element) ? element : getLabel();
  if (textElement) {
    if (textElement !== element) {
      scene.mutateElement(
        textElement,
        pick(change, ["strokeColor", "opacity"]),
      );
    }
    scene.mutateElement(
      textElement,
      without({
        fontSize: change.fontSize,
        fontFamily: change.fontFamily && FONT_FAMILY[change.fontFamily],
        textAlign: change.textAlign,
      }),
    );
    redrawTextBoundingBox(
      textElement,
      textElement === element ? null : element,
      scene,
      renderEnvironment,
    );
  }

  if (points && isLinearElement(element)) {
    if (isArrowElement(element)) {
      unbindBindingElement(element, "start", scene);
      unbindBindingElement(element, "end", scene);
    }
    scene.mutateElement(element, toPath(points));
    const label = getLabel();
    if (label) {
      redrawTextBoundingBox(label, element, scene, renderEnvironment);
    }
  }

  const copyScene = () =>
    arrayToMap(
      scene.getNonDeletedElements().map((element) => deepCopyElement(element)),
    );

  if (width !== undefined || height !== undefined) {
    const originals = copyScene();
    resizeSingleElement(
      width ?? element.width,
      height ?? element.height,
      element,
      originals.get(element.id) as NonDeletedExcalidrawElement,
      originals,
      scene,
      "se",
      { renderEnvironment },
    );
  }
  if (x !== undefined || y !== undefined) {
    const originals = copyScene();
    moveElement(
      x ?? element.x,
      y ?? element.y,
      originals.get(element.id) as NonDeletedExcalidrawElement,
      scene,
      state,
      originals,
      true,
      renderEnvironment,
    );
  }
  updateBoundElements(element, scene, { renderEnvironment });

  if (start !== undefined || end !== undefined) {
    if (!isArrowElement(element)) {
      throw new Error("Only arrows have a start and an end");
    }
    const from =
      start ?? (start === null ? null : element.startBinding?.elementId);
    const to = end ?? (end === null ? null : element.endBinding?.elementId);
    if (from && to) {
      scene.mutateElement(
        element,
        toPath(
          getEnds(
            getElement(app, from),
            getElement(app, to),
            isElbowArrow(element),
          ),
        ),
      );
    } else if (from || to) {
      const points = getAbsolutePoints(element);
      const first = points[0];
      const last = points[points.length - 1];
      scene.mutateElement(
        element,
        toPath([
          start ? getCenter(getElement(app, start)) : first,
          end ? getCenter(getElement(app, end)) : last,
        ]),
      );
    }
    attach(app, element, { start: start ?? from, end: end ?? to });
  }
  if (change.frame !== undefined) {
    putInFrame(app, element, change.frame);
  }

  ShapeCache.delete(element);
  if (textElement) {
    ShapeCache.delete(textElement);
  }
};

export const changeElements = (
  app: AppClassProperties,
  changes: readonly ElementChange[],
) =>
  asOneStep(app, () => changes.forEach((change) => changeElement(app, change)));
