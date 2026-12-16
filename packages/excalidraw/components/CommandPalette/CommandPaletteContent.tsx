import clsx from "clsx";
import fuzzy from "fuzzy";
import { useEffect, useRef, useMemo, useState } from "react";

import { EVENT, KEYS, isWritableElement } from "@excalidraw/common";

import type { MarkRequired } from "@excalidraw/common/utility-types";

import { deburr } from "../../deburr";
import { useStableCallback } from "../../hooks/useStableCallback";
import { t } from "../../i18n";
import { getShortcutKey } from "../../shortcut";
import { Ellipsify } from "../Ellipsify";
import { InlineIcon } from "../InlineIcon";
import { TextField } from "../TextField";
import { boltIcon, historyCommandIcon, searchIcon } from "../icons";

import { DEFAULT_CATEGORIES } from "./categories";

import "./CommandPalette.scss";

import type { CommandData, CommandPaletteItem } from "./types";
import type { UIAppState } from "../../types";

/** how many recently used commands are offered at most */
const RECENT_COMMANDS_SHOWN = 3;

export const getCommandId = (command: CommandPaletteItem) =>
  command.id ?? command.label;

const isSameCommand = (
  a: CommandPaletteItem | null,
  b: CommandPaletteItem | null,
) => !!a && !!b && getCommandId(a) === getCommandId(b);

const isNamed = (command: CommandPaletteItem, name: string) =>
  deburr(command.label.toLocaleLowerCase()) ===
  deburr(name.trim().toLocaleLowerCase());

const getCategoryOrder = (category: string) => {
  switch (category) {
    case DEFAULT_CATEGORIES.app:
      return 1;
    case DEFAULT_CATEGORIES.export:
      return 2;
    case DEFAULT_CATEGORIES.editor:
      return 3;
    case DEFAULT_CATEGORIES.tools:
      return 4;
    case DEFAULT_CATEGORIES.elements:
      return 5;
    case DEFAULT_CATEGORIES.links:
      return 6;
    default:
      return 10;
  }
};

const CommandShortcutHint = ({
  shortcut,
  className,
  children,
}: {
  shortcut: string;
  className?: string;
  children?: React.ReactNode;
}) => {
  const shortcuts = shortcut.replace("++", "+$").split("+");

  return (
    <div className={clsx("shortcut", className)}>
      {shortcuts.map((item, idx) => {
        return (
          <div className="shortcut-wrapper" key={item}>
            <div className="shortcut-key">{item === "$" ? "+" : item}</div>
          </div>
        );
      })}
      <div className="shortcut-desc">{children}</div>
    </div>
  );
};

export const isCommandPaletteToggleShortcut = (event: KeyboardEvent) => {
  return (
    !event.altKey &&
    event[KEYS.CTRL_OR_CMD] &&
    ((event.shiftKey && event.key.toLowerCase() === KEYS.P) ||
      (!event.shiftKey && event.key.toLowerCase() === KEYS.K) ||
      event.key === KEYS.SLASH)
  );
};

type PromptCommand = MarkRequired<CommandPaletteItem, "prompt">;

const hasPrompt = (command: CommandPaletteItem): command is PromptCommand =>
  !!command.prompt;

export type CommandPaletteContentProps = {
  commands: readonly CommandPaletteItem[];
  /** ids of recently used commands, the most recent first */
  recentIds: readonly string[];
  /** stable */
  isCommandAvailable: (command: CommandPaletteItem) => boolean;
  /**
   * What the commands' availability depends on. The lists are recomputed when
   * it changes so that they don't go stale while the palette is open (e.g. a
   * collaborator deletes the selected element).
   */
  availabilityKey?: string;
  onExecute: (
    command: CommandPaletteItem,
    event: CommandData["event"],
    text?: string,
  ) => void;
  showShortcuts: boolean;
  /** for icons that depend on it */
  appState?: UIAppState;
};

const CommandPromptForm = ({
  command,
  showShortcuts,
  onSubmit,
  onLeave,
}: {
  command: PromptCommand;
  showShortcuts: boolean;
  onSubmit: (text: string, event: React.KeyboardEvent) => void;
  onLeave: () => void;
}) => {
  const { placeholder, className, Content } = command.prompt;
  const [text, setText] = useState("");

  return (
    <div className={clsx("command-prompt", className)}>
      <div className="command-prompt__field">
        <span className="command-prompt__name">{command.label}</span>
        <TextField
          value={text}
          placeholder={placeholder}
          onChange={setText}
          selectOnRender
          fullWidth
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) {
              return;
            }
            if (event.key === KEYS.ENTER && text.trim()) {
              onSubmit(text.trim(), event);
            } else if (event.key === KEYS.BACKSPACE && !text && !event.repeat) {
              event.preventDefault();
              onLeave();
            }
          }}
        />
      </div>
      {showShortcuts && (
        <div className="shortcuts-wrapper">
          <CommandShortcutHint shortcut="↵">
            {t("commandPalette.shortcuts.confirm")}
          </CommandShortcutHint>
          <CommandShortcutHint shortcut="⌫">
            {t("commandPalette.shortcuts.back")}
          </CommandShortcutHint>
          <CommandShortcutHint shortcut={getShortcutKey("Esc")}>
            {t("commandPalette.shortcuts.close")}
          </CommandShortcutHint>
        </div>
      )}
      {Content && <Content />}
    </div>
  );
};

export const CommandPaletteContent = ({
  onExecute,
  ...props
}: CommandPaletteContentProps) => {
  const [promptCommand, setPromptCommand] = useState<PromptCommand | null>(
    null,
  );

  if (promptCommand) {
    return (
      <CommandPromptForm
        command={promptCommand}
        showShortcuts={props.showShortcuts}
        onSubmit={(text, event) => onExecute(promptCommand, event, text)}
        onLeave={() => setPromptCommand(null)}
      />
    );
  }

  return (
    <CommandList
      {...props}
      onExecute={(command, event) => {
        if (hasPrompt(command)) {
          setPromptCommand(command);
        } else {
          onExecute(command, event);
        }
      }}
    />
  );
};

const CommandList = ({
  commands,
  recentIds,
  isCommandAvailable,
  availabilityKey,
  onExecute: executeCommand,
  showShortcuts,
  appState,
}: CommandPaletteContentProps) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [commandSearch, setCommandSearch] = useState("");
  const lastCommandSearchRef = useRef(commandSearch);
  const [currentCommand, setCurrentCommand] =
    useState<CommandPaletteItem | null>(null);
  const [commandsByCategory, setCommandsByCategory] = useState<
    Record<string, CommandPaletteItem[]>
  >({});

  const allCommands = useMemo<
    MarkRequired<CommandPaletteItem, "haystack" | "order">[]
  >(
    () =>
      commands.map((command) => ({
        ...command,
        icon: command.icon || boltIcon,
        order: command.order ?? getCategoryOrder(command.category),
        haystack:
          command.haystack ??
          `${deburr(command.label.toLocaleLowerCase())} ${
            command.keywords?.join(" ") || ""
          }`,
      })),
    [commands],
  );

  // The commands offered as "recently used", the most recent first: those
  // that apply right now (e.g. to the current selection). If none does, the
  // most recent one alone, which then renders as disabled.
  //
  // Looked up by id so that commands whose label flips with state
  // (e.g. "Dark mode" ↔ "Light mode") are still found.
  const recentCommands = useMemo(() => {
    const remembered = recentIds
      .map((id) => allCommands.find((command) => getCommandId(command) === id))
      .filter((command): command is NonNullable<typeof command> => !!command);
    const available = remembered
      .filter((command) => isCommandAvailable(command))
      .slice(0, RECENT_COMMANDS_SHOWN);

    return available.length ? available : remembered.slice(0, 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see availabilityKey
  }, [recentIds, allCommands, isCommandAvailable, availabilityKey]);

  const handleKeyDown = useStableCallback((event: KeyboardEvent) => {
    const ignoreAlphanumerics =
      isWritableElement(event.target) ||
      isCommandPaletteToggleShortcut(event) ||
      event.key === KEYS.ESCAPE;

    if (
      ignoreAlphanumerics &&
      event.key !== KEYS.ARROW_UP &&
      event.key !== KEYS.ARROW_DOWN &&
      event.key !== KEYS.ENTER
    ) {
      return;
    }

    if (event.key === KEYS.ARROW_UP || event.key === KEYS.ARROW_DOWN) {
      event.preventDefault();
      // in the order they're rendered (the recently used ones aren't
      // repeated in the categories)
      const selectableCommands = [
        ...(commandSearch
          ? []
          : recentCommands.filter((command) => isCommandAvailable(command))),
        ...Object.values(commandsByCategory).flat(),
      ];
      const index = selectableCommands.findIndex((item) =>
        isSameCommand(item, currentCommand),
      );
      const nextIndex =
        event.key === KEYS.ARROW_DOWN
          ? (index + 1) % selectableCommands.length
          : index <= 0
          ? selectableCommands.length - 1
          : index - 1;
      const nextItem = selectableCommands[nextIndex];
      if (nextItem) {
        setCurrentCommand(nextItem);
      }

      return;
    }

    if (event.key === KEYS.ENTER) {
      if (currentCommand) {
        setTimeout(() => {
          executeCommand(currentCommand, event);
        });
      }
    }

    if (ignoreAlphanumerics) {
      return;
    }

    // prevent regular editor shortcuts
    event.stopPropagation();

    // if alphanumeric keypress and we're not inside the input, focus it
    if (/^[a-zA-Z0-9]$/.test(event.key)) {
      inputRef?.current?.focus();
      return;
    }

    event.preventDefault();
  });

  useEffect(() => {
    window.addEventListener(EVENT.KEYDOWN, handleKeyDown, {
      capture: true,
    });
    return () =>
      window.removeEventListener(EVENT.KEYDOWN, handleKeyDown, {
        capture: true,
      });
  }, [handleKeyDown]);

  useEffect(() => {
    const getNextCommandsByCategory = (commands: CommandPaletteItem[]) => {
      const nextCommandsByCategory: Record<string, CommandPaletteItem[]> = {};
      for (const command of commands) {
        if (nextCommandsByCategory[command.category]) {
          nextCommandsByCategory[command.category].push(command);
        } else {
          nextCommandsByCategory[command.category] = [command];
        }
      }

      return nextCommandsByCategory;
    };

    // Unless the search changed, stay on the selected command if it's still
    // there (the lists are also recomputed when the commands' availability
    // changes).
    const searchChanged = lastCommandSearchRef.current !== commandSearch;
    lastCommandSearchRef.current = commandSearch;
    const selectCommand = (
      selectableCommands: CommandPaletteItem[],
      defaultCommand: CommandPaletteItem | null,
    ) => {
      setCurrentCommand(
        (current) =>
          (!searchChanged &&
            selectableCommands.find((command) =>
              isSameCommand(command, current),
            )) ||
          defaultCommand,
      );
    };

    let matchingCommands = allCommands
      .filter(
        (command) =>
          (!command.searchOnly || commandSearch.length > 1) &&
          isCommandAvailable(command),
      )
      .sort((a, b) => a.order - b.order);

    if (!commandSearch) {
      const availableRecentCommands = recentCommands.filter((command) =>
        isCommandAvailable(command),
      );
      setCommandsByCategory(
        getNextCommandsByCategory(
          matchingCommands.filter(
            (command) => !availableRecentCommands.includes(command),
          ),
        ),
      );
      selectCommand(
        // the recently used ones can also be library items, which are
        // otherwise listed only when searching
        [...availableRecentCommands, ...matchingCommands],
        availableRecentCommands[0] ?? matchingCommands[0] ?? null,
      );
      return;
    }

    const _query = deburr(
      commandSearch.toLocaleLowerCase().replace(/[<>_| -]/g, ""),
    );
    matchingCommands = fuzzy
      .filter(_query, matchingCommands, {
        extract: (command) => command.haystack ?? "",
      })
      .sort(
        (a, b) =>
          Number(isNamed(b.original, commandSearch)) -
            Number(isNamed(a.original, commandSearch)) || b.score - a.score,
      )
      .map((item) => item.original);

    setCommandsByCategory(getNextCommandsByCategory(matchingCommands));
    selectCommand(matchingCommands, matchingCommands[0] ?? null);
  }, [
    commandSearch,
    allCommands,
    isCommandAvailable,
    recentCommands,
    availabilityKey,
  ]);

  return (
    <>
      <TextField
        value={commandSearch}
        placeholder={t("commandPalette.search.placeholder")}
        onChange={(value) => {
          setCommandSearch(value);
        }}
        selectOnRender
        ref={inputRef}
      />

      {showShortcuts && (
        <div className="shortcuts-wrapper">
          <CommandShortcutHint shortcut="↑↓">
            {t("commandPalette.shortcuts.select")}
          </CommandShortcutHint>
          <CommandShortcutHint shortcut="↵">
            {t("commandPalette.shortcuts.confirm")}
          </CommandShortcutHint>
          <CommandShortcutHint shortcut={getShortcutKey("Esc")}>
            {t("commandPalette.shortcuts.close")}
          </CommandShortcutHint>
        </div>
      )}

      <div className="commands">
        {recentCommands.length > 0 && !commandSearch && (
          <div className="command-category">
            <div className="command-category-title">
              {t("commandPalette.recents")}
              <div
                className="icon"
                style={{
                  marginLeft: "6px",
                }}
              >
                {historyCommandIcon}
              </div>
            </div>
            {recentCommands.map((command) => (
              <CommandItem
                key={getCommandId(command)}
                command={command}
                isSelected={isSameCommand(command, currentCommand)}
                onClick={(event) => executeCommand(command, event)}
                disabled={!isCommandAvailable(command)}
                onMouseMove={() => setCurrentCommand(command)}
                showShortcut={showShortcuts}
                appState={appState}
              />
            ))}
          </div>
        )}

        {Object.keys(commandsByCategory).length > 0 ? (
          Object.keys(commandsByCategory).map((category, idx) => {
            return (
              <div className="command-category" key={category}>
                <div className="command-category-title">{category}</div>
                {commandsByCategory[category].map((command) => (
                  <CommandItem
                    key={getCommandId(command)}
                    command={command}
                    isSelected={isSameCommand(command, currentCommand)}
                    onClick={(event) => executeCommand(command, event)}
                    onMouseMove={() => setCurrentCommand(command)}
                    showShortcut={showShortcuts}
                    appState={appState}
                    size={category === "Library" ? "large" : "small"}
                  />
                ))}
              </div>
            );
          })
        ) : (
          <div className="no-match">
            <div className="icon">{searchIcon}</div>{" "}
            {t("commandPalette.search.noMatch")}
          </div>
        )}
      </div>
    </>
  );
};

const CommandItem = ({
  command,
  isSelected,
  disabled,
  onMouseMove,
  onClick,
  showShortcut,
  appState,
  size = "small",
}: {
  command: CommandPaletteItem;
  isSelected: boolean;
  disabled?: boolean;
  onMouseMove: () => void;
  onClick: (event: React.MouseEvent) => void;
  showShortcut: boolean;
  appState?: UIAppState;
  size?: "small" | "large";
}) => {
  const noop = () => {};

  return (
    <div
      className={clsx("command-item", {
        "item-selected": isSelected,
        "item-disabled": disabled,
        "command-item-large": size === "large",
      })}
      ref={(ref) => {
        if (isSelected && !disabled) {
          ref?.scrollIntoView?.({
            block: "nearest",
          });
        }
      }}
      onClick={disabled ? noop : onClick}
      onMouseMove={disabled ? noop : onMouseMove}
      title={disabled ? t("commandPalette.itemNotAvailable") : ""}
    >
      <div className="name">
        {command.icon && (
          <InlineIcon
            className="icon"
            size="var(--icon-size, 1rem)"
            icon={
              typeof command.icon === "function"
                ? appState && command.icon(appState, [])
                : command.icon
            }
          />
        )}
        <Ellipsify>{command.label}</Ellipsify>
      </div>
      {showShortcut && command.shortcut && (
        <CommandShortcutHint shortcut={command.shortcut} />
      )}
    </div>
  );
};
