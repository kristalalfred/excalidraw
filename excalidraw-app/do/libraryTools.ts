import type { Theme } from "@excalidraw/element/types";

import {
  changeDrawing,
  changeProject,
  createDrawing,
  createInviteLink,
  createProject,
  deleteDrawing,
  deleteProject,
  duplicateDrawing,
  getDrawing,
  listDrawings,
  listDrawingTexts,
  listPeople,
  setPersonRemoved,
  signOut,
} from "../drawings/api";
import { clearBrowserState } from "../drawings/browserState";
import {
  getDrawingUrl,
  getProjectUrl,
  HOME_URL,
  TRASH_URL,
} from "../drawings/location";

import type { ToolHandlers, ToolOutput } from "./types";

const EXCERPT_LENGTH = 300;
const LONG_EXCERPT_LENGTH = 2000;

const getWords = (text: string) =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const shorten = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length)}…` : text;

const confirm = (question: string) => {
  if (!window.confirm(question)) {
    throw new Error("The person said no when asked to confirm");
  }
};

export const getLibraryTools = ({
  go,
  onChange,
  setTheme,
}: {
  /** takes the tab to a drawing or a list of them */
  go: (url: string) => ToolOutput;
  onChange: () => Promise<unknown>;
  setTheme: (theme: Theme | "system") => void;
}): ToolHandlers => {
  const findProject = async (id: string) => {
    const project = (await listDrawings()).projects.find(
      (project) => project.id === id,
    );
    if (!project) {
      throw new Error("There is no such folder");
    }
    return project;
  };

  const findPerson = async (id: string) => {
    const person = (await listPeople()).find((person) => person.id === id);
    if (!person) {
      throw new Error("There is no such person");
    }
    return person;
  };

  return {
    list_drawings: async ({ containing }) => {
      const [{ projects, drawings }, texts] = await Promise.all([
        listDrawings(),
        listDrawingTexts(),
      ]);
      const textById = new Map(texts.map(({ id, text }) => [id, text]));
      const words = getWords(containing ?? "");
      const shown = drawings.filter(({ id, name }) => {
        const content = `${name} ${textById.get(id) ?? ""}`.toLowerCase();
        return !words.length || words.some((word) => content.includes(word));
      });
      return JSON.stringify({
        projects: projects.map(({ id, name, isShared, isMine }) => ({
          id,
          name,
          shared: isShared,
          mine: isMine,
        })),
        drawings: shown.map(
          ({
            id,
            name,
            projectId,
            isShared,
            isProjectShared,
            updatedAt,
            trashedAt,
          }) => ({
            id,
            name,
            project_id: projectId ?? undefined,
            shared: isShared || isProjectShared,
            edited: updatedAt.slice(0, 16),
            trashed: trashedAt ? true : undefined,
            text: shorten(
              (textById.get(id) ?? "").replace(/\s+/g, " "),
              words.length ? LONG_EXCERPT_LENGTH : EXCERPT_LENGTH,
            ),
          }),
        ),
      });
    },

    read_drawing: async ({ id }) => {
      const [{ name, scene }, { describeElements }, { restoreScene }] =
        await Promise.all([
          getDrawing(id),
          import("./describe"),
          import("../drawings/scene"),
        ]);
      return `${name}\n${describeElements(restoreScene(scene).elements)}`;
    },

    open_drawing: async ({ id, element_id: elementId }) => {
      const { name, trashedAt } = await getDrawing(id);
      return {
        text: `Opened ${name}${trashedAt ? ", which is in the trash" : ""}`,
        ...go(getDrawingUrl(id, elementId)),
      };
    },

    go_to: async ({ place, project_id: projectId }) => {
      if (place === "trash") {
        return go(TRASH_URL);
      }
      if (place === "project") {
        const { id, name } = await findProject(projectId);
        return { text: `Showing ${name}`, ...go(getProjectUrl(id)) };
      }
      return go(HOME_URL);
    },

    create_drawing: async ({ name, project_id: projectId }) => {
      const { id } = await createDrawing({ name, projectId });
      return { text: `Created ${name}`, ...go(getDrawingUrl(id)) };
    },

    change_drawing: async ({
      id,
      name,
      project_id: projectId,
      shared,
      trashed,
    }) => {
      if (shared) {
        const { name } = await getDrawing(id);
        confirm(`Share "${name}" with everyone who has an account?`);
      }
      const { isProjectShared } = await changeDrawing(id, {
        name,
        projectId,
        isShared: shared,
        trashed,
      });
      await onChange();
      return shared === false && isProjectShared
        ? "Changed, but its folder is still shared, and so it is too"
        : "Changed";
    },

    duplicate_drawing: async ({ id, name }) => {
      const copyName = name ?? `${(await getDrawing(id)).name} copy`;
      const copy = await duplicateDrawing(id, copyName);
      await onChange();
      return `Created ${copyName} with id ${copy.id}`;
    },

    delete_drawing_forever: async ({ id }) => {
      const { name, trashedAt } = await getDrawing(id);
      if (!trashedAt) {
        throw new Error("Only drawings in the trash can be deleted");
      }
      confirm(`Delete "${name}" forever?`);
      await deleteDrawing(id);
      clearBrowserState(id);
      await onChange();
      return "Deleted";
    },

    create_project: async ({ name }) => {
      const { id } = await createProject(name);
      await onChange();
      return `Created ${name} with id ${id}`;
    },

    change_project: async ({ id, name, shared }) => {
      if (shared) {
        const { name } = await findProject(id);
        confirm(`Share "${name}" with everyone who has an account?`);
      }
      await changeProject(id, { name, isShared: shared });
      await onChange();
      return "Changed";
    },

    delete_project: async ({ id }) => {
      const { name } = await findProject(id);
      confirm(`Delete the folder "${name}"? Its drawings are kept.`);
      await deleteProject(id);
      await onChange();
      return "Deleted";
    },

    list_people: async () => JSON.stringify(await listPeople()),

    create_invite_link: async ({ person_id: personId }) => {
      confirm(
        personId
          ? `Create a link that gives "${
              (await findPerson(personId)).name
            }" a new password?`
          : "Create an invite for a new person?",
      );
      return createInviteLink(personId);
    },

    change_access: async ({ person_id: personId, removed }) => {
      const { name } = await findPerson(personId);
      confirm(removed ? `Remove "${name}"?` : `Let "${name}" back in?`);
      await setPersonRemoved(personId, removed);
      return "Changed";
    },

    sign_out: async () => {
      confirm("Sign out?");
      return {
        leave: async () => {
          await signOut();
          window.location.assign(HOME_URL);
        },
      };
    },

    set_theme: async ({ theme }) => {
      setTheme(theme);
      return "Changed";
    },
  };
};
