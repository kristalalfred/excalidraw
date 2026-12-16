import { FONT_FAMILY } from "@excalidraw/common";
import { isArrowElement } from "@excalidraw/element";

import type { ExcalidrawElement } from "@excalidraw/element/types";

const DEFAULTS: Record<string, unknown> = {
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  strokeStyle: "solid",
  opacity: 100,
  locked: false,
};

const round = Math.round;

const toDegrees = (radians: number) => round((radians * 180) / Math.PI);

const getFontName = (fontFamily: unknown) =>
  Object.entries(FONT_FAMILY).find(([, id]) => id === fontFamily)?.[0] ??
  fontFamily;

const describeElement = (
  element: ExcalidrawElement,
  labels: Map<string, string>,
) => {
  const described: Record<string, unknown> = {
    id: element.id,
    type: element.type,
    x: round(element.x),
    y: round(element.y),
    width: round(element.width),
    height: round(element.height),
  };
  const text =
    element.type === "text"
      ? element.originalText
      : element.type === "frame"
      ? element.name
      : labels.get(element.id);
  if (text) {
    described.text = text;
  }
  if (element.type === "text") {
    described.fontSize = round(element.fontSize);
    described.fontFamily = getFontName(element.fontFamily);
  }
  if (element.type === "arrow" || element.type === "line") {
    described.points = element.points.map(([x, y]) => [
      round(element.x + x),
      round(element.y + y),
    ]);
  }
  if (isArrowElement(element)) {
    described.start = element.startBinding?.elementId;
    described.end = element.endBinding?.elementId;
    described.elbowed = element.elbowed || undefined;
  }
  for (const [key, initial] of Object.entries(DEFAULTS)) {
    const value = element[key as keyof ExcalidrawElement];
    if (value !== initial) {
      described[key] = value;
    }
  }
  if (element.angle) {
    described.angle = toDegrees(element.angle);
  }
  if (element.groupIds.length) {
    described.groups = element.groupIds;
  }
  if (element.frameId) {
    described.frame = element.frameId;
  }
  if (element.link) {
    described.link = element.link;
  }
  return described;
};

/** One line per element, with labels as a part of what they're in. */
export const describeElements = (
  elements: readonly ExcalidrawElement[],
  shown: readonly ExcalidrawElement[] = elements,
) => {
  const labels = new Map<string, string>();
  for (const element of elements) {
    if (element.type === "text" && element.containerId && !element.isDeleted) {
      labels.set(element.containerId, element.originalText);
    }
  }
  return shown
    .filter(
      (element) =>
        !element.isDeleted &&
        !(element.type === "text" && labels.has(element.containerId ?? "")),
    )
    .map((element) => JSON.stringify(describeElement(element, labels)))
    .join("\n");
};
