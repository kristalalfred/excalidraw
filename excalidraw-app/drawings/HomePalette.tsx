import {
  CommandPaletteContent,
  getCommandId,
} from "@excalidraw/excalidraw/components/CommandPalette/CommandPaletteContent";
import clsx from "clsx";
import { Dialog } from "radix-ui";
import { useState } from "react";

import type { CommandPaletteItem } from "@excalidraw/excalidraw/components/CommandPalette/types";

import "../../packages/excalidraw/css/styles.scss";
import "../../packages/excalidraw/components/Modal.scss";

import "./HomePalette.scss";

const RECENT_LIMIT = 5;

let recentIds: string[] = [];

const isAvailable = ({ predicate }: CommandPaletteItem) => predicate !== false;

const HomePalette = ({
  commands,
  isDark,
  onClose,
}: {
  commands: readonly CommandPaletteItem[];
  isDark: boolean;
  onClose: () => void;
}) => {
  const [initialRecentIds] = useState(recentIds);

  return (
    <Dialog.Root open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Overlay className="home-dialog__overlay" />
      <Dialog.Content
        className={clsx("excalidraw home-palette", { "theme--dark": isDark })}
        aria-label="Commands"
        aria-describedby={undefined}
      >
        <Dialog.Title className="visually-hidden">Commands</Dialog.Title>
        <div className="command-palette-dialog">
          <div className="Modal__content">
            <div className="Island">
              <div className="Dialog__content">
                <CommandPaletteContent
                  commands={commands}
                  recentIds={initialRecentIds}
                  isCommandAvailable={isAvailable}
                  showShortcuts={window.innerWidth > 600}
                  onExecute={(command, event, text) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const id = getCommandId(command);
                    recentIds = [
                      id,
                      ...recentIds.filter((recentId) => recentId !== id),
                    ].slice(0, RECENT_LIMIT);
                    onClose();
                    command.perform({ event, text });
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
};

export default HomePalette;
