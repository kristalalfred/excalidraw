import type { ActionManager } from "../../actions/manager";
import type { Action } from "../../actions/types";

export type CommandData = {
  /** missing when the palette is used without an editor */
  actionManager?: ActionManager;
  event: React.MouseEvent | React.KeyboardEvent | KeyboardEvent;
  /** what was entered, if the command has a `prompt` */
  text?: string;
};

export type CommandPrompt = {
  placeholder: string;
  /** for styling the palette while it asks for the text */
  className?: string;
  /** rendered below the text field */
  Content?: React.ComponentType;
};

export type CommandPaletteItem = {
  /**
   * stable identity of the command (e.g. for "last used"). Set it when the
   * label changes with state (e.g. "Mute" ↔ "Unmute"). Defaults to `label`.
   */
  id?: string;
  label: string;
  /** additional keywords to match against
   * (appended to haystack, not displayed) */
  keywords?: string[];
  /**
   * string we should match against when searching
   * (deburred name + keywords)
   */
  haystack?: string;
  icon?: Action["icon"];
  category: string;
  /** listed only when searching (e.g. items of a long list) */
  searchOnly?: boolean;
  order?: number;
  predicate?: boolean | Action["predicate"];
  shortcut?: string | null;
  /** if false, command will not show while in view mode */
  viewMode?: boolean;
  /** asks for a text in the palette, which `perform` then gets */
  prompt?: CommandPrompt;
  perform: (data: CommandData) => void;
};
