import { DARK_THEME_FILTER } from "@excalidraw/common";
import { DotsHorizontalIcon } from "@excalidraw/excalidraw/components/icons";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import { getThumbnailUrl } from "./api";
import { getDrawingUrl } from "./location";
import { NameInput } from "./NameInput";

import type { DrawingInfo, Project } from "../../drawings-server/src/types";

export const DRAWING_DRAG_TYPE = "application/x-excalidraw-drawing";

const UNITS: [unit: Intl.RelativeTimeFormatUnit, seconds: number][] = [
  ["year", 31536000],
  ["month", 2592000],
  ["week", 604800],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

const formatAge = (date: string) => {
  const seconds = (new Date(date).getTime() - Date.now()) / 1000;
  const [unit, size] =
    UNITS.find(([, size]) => Math.abs(seconds) >= size) ?? [];
  return unit && size
    ? relativeTime.format(Math.round(seconds / size), unit)
    : "just now";
};

export type DrawingCardActions = {
  rename: (drawing: DrawingInfo, name: string) => void;
  duplicate: (drawing: DrawingInfo) => void;
  move: (drawing: DrawingInfo, projectId: string | null) => void;
  share: (drawing: DrawingInfo, isShared: boolean) => void;
  trash: (drawing: DrawingInfo) => void;
  restore: (drawing: DrawingInfo) => void;
  deleteForever: (drawing: DrawingInfo) => void;
};

const CardMenu = ({
  drawing,
  projects,
  actions,
  onRename,
}: {
  drawing: DrawingInfo;
  projects: Project[];
  actions: DrawingCardActions;
  onRename: () => void;
}) => (
  <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger
      className="drawing-card__menu-button"
      aria-label={`Options for ${drawing.name}`}
    >
      {DotsHorizontalIcon}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content
      className="home-menu"
      align="end"
      sideOffset={4}
      onCloseAutoFocus={(event) => event.preventDefault()}
    >
      {drawing.trashedAt ? (
        <>
          <DropdownMenu.Item onSelect={() => actions.restore(drawing)}>
            Restore
          </DropdownMenu.Item>
          {drawing.canManage && (
            <DropdownMenu.Item
              className="home-menu__danger"
              onSelect={() => actions.deleteForever(drawing)}
            >
              Delete forever
            </DropdownMenu.Item>
          )}
        </>
      ) : (
        <>
          <DropdownMenu.Item onSelect={onRename}>Rename</DropdownMenu.Item>
          <DropdownMenu.Item onSelect={() => actions.duplicate(drawing)}>
            Duplicate
          </DropdownMenu.Item>
          {drawing.canManage && !drawing.isProjectShared && (
            <DropdownMenu.Item
              onSelect={() => actions.share(drawing, !drawing.isShared)}
            >
              {drawing.isShared ? "Stop sharing" : "Share with everyone"}
            </DropdownMenu.Item>
          )}
          {drawing.canManage && projects.length > 0 && (
            <DropdownMenu.Sub>
              <DropdownMenu.SubTrigger>Move to</DropdownMenu.SubTrigger>
              <DropdownMenu.SubContent className="home-menu" sideOffset={4}>
                <DropdownMenu.RadioGroup
                  value={drawing.projectId ?? ""}
                  onValueChange={(id) => actions.move(drawing, id || null)}
                >
                  {projects.map(({ id, name }) => (
                    <DropdownMenu.RadioItem key={id} value={id}>
                      {name}
                      <DropdownMenu.ItemIndicator>✓</DropdownMenu.ItemIndicator>
                    </DropdownMenu.RadioItem>
                  ))}
                  <DropdownMenu.RadioItem value="">
                    No folder
                    <DropdownMenu.ItemIndicator>✓</DropdownMenu.ItemIndicator>
                  </DropdownMenu.RadioItem>
                </DropdownMenu.RadioGroup>
              </DropdownMenu.SubContent>
            </DropdownMenu.Sub>
          )}
          <DropdownMenu.Separator />
          <DropdownMenu.Item
            className="home-menu__danger"
            onSelect={() => actions.trash(drawing)}
          >
            Move to trash
          </DropdownMenu.Item>
        </>
      )}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
);

export const DrawingCard = ({
  drawing,
  projects,
  projectName,
  isDark,
  actions,
}: {
  drawing: DrawingInfo;
  projects: Project[];
  projectName: string | null;
  isDark: boolean;
  actions: DrawingCardActions;
}) => {
  const [isRenaming, setIsRenaming] = useState(false);
  const preview = drawing.thumbnailVersion !== null && (
    <img
      src={getThumbnailUrl(drawing)}
      alt=""
      draggable={false}
      style={isDark ? { filter: DARK_THEME_FILTER } : undefined}
      onError={(event) => (event.currentTarget.hidden = true)}
    />
  );

  return (
    <li
      className="drawing-card"
      draggable={!isRenaming && !drawing.trashedAt && drawing.canManage}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAWING_DRAG_TYPE, drawing.id);
        event.dataTransfer.effectAllowed = "move";
      }}
    >
      {drawing.trashedAt ? (
        <div className="drawing-card__preview">{preview}</div>
      ) : (
        <a
          className="drawing-card__preview"
          href={getDrawingUrl(drawing.id)}
          aria-label={`Open ${drawing.name}`}
          draggable={false}
        >
          {preview}
        </a>
      )}
      <div className="drawing-card__footer">
        <div className="drawing-card__text">
          {isRenaming ? (
            <NameInput
              className="home-input"
              label="Drawing name"
              name={drawing.name}
              onDone={(name) => {
                setIsRenaming(false);
                if (name) {
                  actions.rename(drawing, name);
                }
              }}
            />
          ) : (
            <span className="drawing-card__name" title={drawing.name}>
              {drawing.name}
            </span>
          )}
          <span className="drawing-card__meta">
            {projectName && <span>{projectName}</span>}
            {(drawing.isShared || drawing.isProjectShared) && (
              <span>Shared</span>
            )}
            <time dateTime={drawing.updatedAt}>
              {formatAge(drawing.updatedAt)}
            </time>
          </span>
        </div>
        <CardMenu
          drawing={drawing}
          projects={projects}
          actions={actions}
          onRename={() => setTimeout(() => setIsRenaming(true))}
        />
      </div>
    </li>
  );
};
