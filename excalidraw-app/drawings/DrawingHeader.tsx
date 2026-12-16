import {
  alertTriangleIcon,
  gridIcon,
} from "@excalidraw/excalidraw/components/icons";
import { useState } from "react";

import { useAtomValue } from "../app-jotai";

import { saveStatusAtom } from "./DrawingSession";
import { NameInput } from "./NameInput";

import "./DrawingHeader.scss";

import type { DrawingActions } from "./useDrawingActions";

export const DrawingHeader = ({ actions }: { actions: DrawingActions }) => {
  const [isRenaming, setIsRenaming] = useState(false);
  const saveStatus = useAtomValue(saveStatusAtom);

  return (
    <div className="drawing-header">
      <button
        type="button"
        className="drawing-header__home"
        title="All drawings"
        aria-label="All drawings"
        onClick={actions.showAll}
      >
        {gridIcon}
      </button>
      {isRenaming ? (
        <NameInput
          className="drawing-header__input"
          label="Drawing name"
          name={actions.name}
          onDone={(name) => {
            setIsRenaming(false);
            if (name) {
              actions.rename(name);
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="drawing-header__name"
          title="Rename"
          onClick={() => setIsRenaming(true)}
        >
          {actions.name}
        </button>
      )}
      {saveStatus === "failed" && (
        <span className="drawing-header__status" role="status">
          {alertTriangleIcon}
          Not saved yet
        </span>
      )}
      {saveStatus === "signed-out" && (
        <button
          type="button"
          className="drawing-header__status"
          onClick={() => window.location.reload()}
        >
          {alertTriangleIcon}
          Sign in to save
        </button>
      )}
    </div>
  );
};
