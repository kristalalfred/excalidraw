import { KEYS } from "@excalidraw/common";

export const isCommandPaletteToggleShortcut = (event: KeyboardEvent) =>
  !event.altKey &&
  event[KEYS.CTRL_OR_CMD] &&
  ((event.shiftKey && event.key.toLowerCase() === KEYS.P) ||
    (!event.shiftKey && event.key.toLowerCase() === KEYS.K) ||
    event.key === KEYS.SLASH);
