import {
  DotsHorizontalIcon,
  gridIcon,
  PlusIcon,
  TrashIcon,
  usersIcon,
} from "@excalidraw/excalidraw/components/icons";
import clsx from "clsx";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import { DRAWING_DRAG_TYPE } from "./DrawingCard";
import { NameInput } from "./NameInput";

import type { DrawingInfo, Project } from "../../drawings-server/src/types";
import type { JSX } from "react";

export type Place =
  | { type: "all" }
  | { type: "trash" }
  | { type: "project"; id: string };

export const isInPlace = (drawing: DrawingInfo, place: Place) =>
  place.type === "trash"
    ? !!drawing.trashedAt
    : !drawing.trashedAt &&
      (place.type === "all" || drawing.projectId === place.id);

const NavItem = ({
  label,
  icon,
  count,
  isActive,
  onSelect,
  onDropDrawing,
  children,
}: {
  label: string;
  icon?: JSX.Element;
  count: number;
  isActive: boolean;
  onSelect: () => void;
  onDropDrawing?: (id: string) => void;
  children?: React.ReactNode;
}) => {
  const [isTarget, setIsTarget] = useState(false);
  const canDrop = (event: React.DragEvent) =>
    !!onDropDrawing && event.dataTransfer.types.includes(DRAWING_DRAG_TYPE);

  return (
    <li
      className={clsx("project-nav__item", {
        "project-nav__item--active": isActive,
        "project-nav__item--target": isTarget,
      })}
      onDragOver={(event) => {
        if (canDrop(event)) {
          event.preventDefault();
          setIsTarget(true);
        }
      }}
      onDragLeave={() => setIsTarget(false)}
      onDrop={(event) => {
        if (canDrop(event)) {
          event.preventDefault();
          setIsTarget(false);
          onDropDrawing!(event.dataTransfer.getData(DRAWING_DRAG_TYPE));
        }
      }}
    >
      <button
        type="button"
        aria-current={isActive ? "page" : undefined}
        onClick={onSelect}
      >
        {icon ?? <span className="project-nav__dot" />}
        <span className="project-nav__label">{label}</span>
        <span className="project-nav__count">{count || ""}</span>
      </button>
      {children}
    </li>
  );
};

export const ProjectNav = ({
  place,
  projects,
  drawings,
  onGo,
  onCreate,
  onRename,
  onShare,
  onDelete,
  onMove,
  onTrash,
  children,
}: {
  place: Place;
  projects: Project[];
  drawings: DrawingInfo[];
  onGo: (place: Place) => void;
  onCreate: (name: string) => void;
  onRename: (project: Project, name: string) => void;
  onShare: (project: Project, isShared: boolean) => void;
  onDelete: (project: Project) => void;
  onMove: (drawingId: string, projectId: string) => void;
  onTrash: (drawingId: string) => void;
  children?: React.ReactNode;
}) => {
  const [editing, setEditing] = useState<string | null>(null);
  const count = (place: Place) =>
    drawings.filter((drawing) => isInPlace(drawing, place)).length;

  return (
    <nav className="project-nav" aria-label="Projects">
      <ul>
        <NavItem
          label="All drawings"
          icon={gridIcon}
          count={count({ type: "all" })}
          isActive={place.type === "all"}
          onSelect={() => onGo({ type: "all" })}
        />
      </ul>
      <div className="project-nav__heading">
        <h2>Projects</h2>
        <button
          type="button"
          title="New project"
          aria-label="New project"
          onClick={() => setEditing("new")}
        >
          {PlusIcon}
        </button>
      </div>
      <ul className="project-nav__projects">
        {projects.map((project) =>
          editing === project.id ? (
            <li key={project.id}>
              <NameInput
                className="home-input"
                label="Project name"
                name={project.name}
                onDone={(name) => {
                  setEditing(null);
                  if (name) {
                    onRename(project, name);
                  }
                }}
              />
            </li>
          ) : (
            <NavItem
              key={project.id}
              label={project.name}
              icon={project.isShared ? usersIcon : undefined}
              count={count({ type: "project", id: project.id })}
              isActive={place.type === "project" && place.id === project.id}
              onSelect={() => onGo({ type: "project", id: project.id })}
              onDropDrawing={(id) => onMove(id, project.id)}
            >
              {project.isMine && (
                <DropdownMenu.Root modal={false}>
                  <DropdownMenu.Trigger
                    className="project-nav__menu-button"
                    aria-label={`Options for ${project.name}`}
                  >
                    {DotsHorizontalIcon}
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Content
                    className="home-menu"
                    align="start"
                    sideOffset={4}
                    onCloseAutoFocus={(event) => event.preventDefault()}
                  >
                    <DropdownMenu.Item
                      onSelect={() => setTimeout(() => setEditing(project.id))}
                    >
                      Rename
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => onShare(project, !project.isShared)}
                    >
                      {project.isShared
                        ? "Stop sharing"
                        : "Share with everyone"}
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      className="home-menu__danger"
                      onSelect={() => onDelete(project)}
                    >
                      Delete project, keep drawings
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Root>
              )}
            </NavItem>
          ),
        )}
        {editing === "new" && (
          <li>
            <NameInput
              className="home-input"
              label="Project name"
              name=""
              onDone={(name) => {
                setEditing(null);
                if (name) {
                  onCreate(name);
                }
              }}
            />
          </li>
        )}
      </ul>
      <ul className="project-nav__trash">
        <NavItem
          label="Trash"
          icon={TrashIcon}
          count={count({ type: "trash" })}
          isActive={place.type === "trash"}
          onSelect={() => onGo({ type: "trash" })}
          onDropDrawing={onTrash}
        />
      </ul>
      {children}
    </nav>
  );
};
