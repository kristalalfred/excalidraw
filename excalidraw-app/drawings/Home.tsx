import { THEME } from "@excalidraw/common";
import {
  LoadIcon,
  PlusIcon,
  searchIcon,
} from "@excalidraw/excalidraw/components/icons";
import clsx from "clsx";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { EVENT } from "@excalidraw/common";
import { isCommandPaletteToggleShortcut } from "@excalidraw/excalidraw/components/CommandPalette/shortcut";

import { DoStatus } from "../do/Do";
import { doSession } from "../do/DoSession";
import { getLibraryTools } from "../do/libraryTools";

import { useHandleAppTheme } from "../useHandleAppTheme";

import { adoptBrowserDrawing } from "./adoptBrowserDrawing";
import {
  ApiError,
  changeDrawing,
  changeProject,
  createDrawing,
  createProject,
  deleteDrawing,
  deleteProject,
  duplicateDrawing,
  listDrawings,
} from "./api";
import { AccountMenu } from "./AccountMenu";
import { clearBrowserState } from "./browserState";
import { DrawingCard } from "./DrawingCard";
import { importFiles, pickFiles } from "./importFiles";
import { getDrawingUrl, getProjectUrl, HOME_URL, TRASH_URL } from "./location";
import { getHomeCommands } from "./homeCommands";
import { PeopleDialog } from "./PeopleDialog";
import { isInPlace, ProjectNav } from "./ProjectNav";

import "./Home.scss";

import type { DrawingList, User } from "../../drawings-server/src/types";
import type { DrawingCardActions } from "./DrawingCard";
import type { Place } from "./ProjectNav";

type Notice = {
  text: string;
  action?: { label: string; perform: () => void };
};

const HomePalette = lazy(() => import("./HomePalette"));

const NOTICE_DURATION = 7000;

const getPlace = (search = window.location.search): Place => {
  const params = new URLSearchParams(search);
  const projectId = params.get("project");
  return projectId
    ? { type: "project", id: projectId }
    : { type: params.has("trash") ? "trash" : "all" };
};

const getPlaceUrl = (place: Place) =>
  place.type === "trash"
    ? TRASH_URL
    : getProjectUrl(place.type === "project" ? place.id : null);

const hasFiles = (event: React.DragEvent) =>
  event.dataTransfer.types.includes("Files");

export const Home = ({ user }: { user: User }) => {
  const { editorTheme, setAppTheme } = useHandleAppTheme();
  const isDark = editorTheme === THEME.DARK;
  const [list, setList] = useState<DrawingList | null>(null);
  const [requestedPlace, setPlace] = useState(() => getPlace());
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isDropTarget, setIsDropTarget] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isShowingPeople, setIsShowingPeople] = useState(false);
  const dragDepthRef = useRef(0);

  const project =
    requestedPlace.type === "project"
      ? list?.projects.find(({ id }) => id === requestedPlace.id)
      : undefined;
  const isProjectGone = !!list && requestedPlace.type === "project" && !project;
  const place: Place = isProjectGone ? { type: "all" } : requestedPlace;
  const projectId = project?.id ?? null;
  const title =
    place.type === "trash" ? "Trash" : project?.name ?? "All drawings";

  const go = useCallback((place: Place) => {
    window.history.pushState({}, "", getPlaceUrl(place));
    setPlace(place);
    setSearch("");
  }, []);

  const attempt = useCallback(async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error: any) {
      if (error instanceof ApiError && error.status === 401) {
        window.location.reload();
        return;
      }
      console.error(error);
      setNotice({ text: error.message });
    }
  }, []);

  const refresh = useCallback(
    () => attempt(async () => setList(await listDrawings())),
    [attempt],
  );

  const run = useCallback(
    (action: () => Promise<unknown>) =>
      attempt(async () => {
        await action();
        setList(await listDrawings());
      }),
    [attempt],
  );

  const open = useCallback(
    (url: string) => {
      const { pathname, search } = new URL(url, window.location.href);
      if (pathname === HOME_URL) {
        go(getPlace(search));
        return {};
      }
      return { leave: () => window.location.assign(url) };
    },
    [go],
  );

  const importInto = useCallback(
    async (files: readonly File[]) => {
      if (!files.length) {
        return;
      }
      setIsBusy(true);
      await run(async () => {
        const { imported, failed } = await importFiles(files, projectId);
        setNotice({
          text: failed.length
            ? `Not an Excalidraw drawing: ${failed.join(", ")}`
            : `Imported ${
                imported.length === 1
                  ? imported[0].name
                  : `${imported.length} drawings`
              }`,
        });
      });
      setIsBusy(false);
    },
    [run, projectId],
  );

  const createNew = () =>
    attempt(async () => {
      const { id } = await createDrawing({ name: "Untitled", projectId });
      window.location.assign(getDrawingUrl(id));
    });

  useEffect(() => {
    attempt(adoptBrowserDrawing).then(refresh);

    const onPopState = () => setPlace(getPlace());
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        refresh();
      }
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", refresh);
    };
  }, [attempt, refresh]);

  useEffect(() => {
    const launchQueue = (window as any).launchQueue;
    launchQueue?.setConsumer(
      async ({ files }: { files: FileSystemFileHandle[] }) => {
        importInto(await Promise.all(files.map((file) => file.getFile())));
      },
    );
  }, [importInto]);

  useEffect(() => {
    document.title = title;
  }, [title]);

  const titleRef = useRef(title);
  titleRef.current = title;

  useEffect(
    () =>
      doSession.enter({
        handlers: getLibraryTools({
          go: open,
          onChange: refresh,
          setTheme: setAppTheme,
        }),
        getContext: () =>
          `The person is at the list of drawings, looking at "${titleRef.current}". No drawing is open.`,
      }),
    [open, refresh, setAppTheme],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isCommandPaletteToggleShortcut(event)) {
        event.preventDefault();
        event.stopPropagation();
        setIsPaletteOpen((isOpen) => !isOpen);
      }
    };
    window.addEventListener(EVENT.KEYDOWN, onKeyDown, true);
    return () => window.removeEventListener(EVENT.KEYDOWN, onKeyDown, true);
  }, []);

  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(null), NOTICE_DURATION);
      return () => clearTimeout(timer);
    }
  }, [notice]);

  const actions: DrawingCardActions = useMemo(() => {
    const restore: DrawingCardActions["restore"] = ({ id }) =>
      run(() => changeDrawing(id, { trashed: false }));
    return {
      restore,
      rename: ({ id }, name) => run(() => changeDrawing(id, { name })),
      duplicate: ({ id, name }) =>
        run(() => duplicateDrawing(id, `${name} copy`)),
      move: ({ id }, projectId) => run(() => changeDrawing(id, { projectId })),
      share: ({ id, name }, isShared) =>
        run(async () => {
          await changeDrawing(id, { isShared });
          setNotice(
            isShared
              ? {
                  text: `Shared ${name} with everyone`,
                  action: {
                    label: "Copy link",
                    perform: () =>
                      attempt(() =>
                        navigator.clipboard.writeText(
                          `${window.location.origin}${getDrawingUrl(id)}`,
                        ),
                      ),
                  },
                }
              : { text: `Stopped sharing ${name}` },
          );
        }),
      trash: (drawing) =>
        run(async () => {
          await changeDrawing(drawing.id, { trashed: true });
          setNotice({
            text: `Moved ${drawing.name} to trash`,
            action: { label: "Undo", perform: () => restore(drawing) },
          });
        }),
      deleteForever: ({ id, name }) => {
        if (window.confirm(`Delete "${name}" forever?`)) {
          run(async () => {
            await deleteDrawing(id);
            clearBrowserState(id);
          });
        }
      },
    };
  }, [run, attempt]);

  const createProjectNamed = (name: string) =>
    run(async () => {
      const { id } = await createProject(name);
      go({ type: "project", id });
    });

  const commands = getHomeCommands({
    user,
    list,
    isDark,
    open: (url) => open(url).leave?.(),
    createDrawing: createNew,
    createProject: createProjectNamed,
    importDrawings: () => attempt(async () => importInto(await pickFiles())),
    showPeople: () => setIsShowingPeople(true),
    setTheme: setAppTheme,
  });

  const query = search.trim().toLowerCase();
  const shown = list?.drawings.filter(
    (drawing) =>
      isInPlace(drawing, place) && drawing.name.toLowerCase().includes(query),
  );

  return (
    <div
      className={clsx("home", { "home--dark": isDark })}
      onDragEnter={(event) => {
        if (hasFiles(event)) {
          dragDepthRef.current++;
          setIsDropTarget(true);
        }
      }}
      onDragLeave={(event) => {
        if (hasFiles(event) && --dragDepthRef.current === 0) {
          setIsDropTarget(false);
        }
      }}
      onDragOver={(event) => {
        if (hasFiles(event)) {
          event.preventDefault();
        }
      }}
      onDrop={(event) => {
        if (hasFiles(event)) {
          event.preventDefault();
          dragDepthRef.current = 0;
          setIsDropTarget(false);
          importInto([...event.dataTransfer.files]);
        }
      }}
    >
      <ProjectNav
        place={place}
        projects={list?.projects ?? []}
        drawings={list?.drawings ?? []}
        onGo={go}
        onCreate={createProjectNamed}
        onRename={({ id }, name) => run(() => changeProject(id, { name }))}
        onShare={({ id }, isShared) =>
          run(() => changeProject(id, { isShared }))
        }
        onDelete={({ id, name }) =>
          run(async () => {
            await deleteProject(id);
            if (id === projectId) {
              go({ type: "all" });
            }
            setNotice({ text: `Deleted ${name}, kept its drawings` });
          })
        }
        onMove={(id, projectId) => run(() => changeDrawing(id, { projectId }))}
        onTrash={(id) => {
          const drawing = list?.drawings.find((drawing) => drawing.id === id);
          if (drawing) {
            actions.trash(drawing);
          }
        }}
      >
        <AccountMenu
          user={user}
          onShowPeople={() => setIsShowingPeople(true)}
          attempt={attempt}
        />
      </ProjectNav>
      <main className="home__main">
        <header className="home__header">
          <h1>{title}</h1>
          <label className="home__search">
            {searchIcon}
            <input
              type="search"
              placeholder="Search"
              aria-label="Search drawings"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {place.type !== "trash" && (
            <>
              <button
                type="button"
                className="home-button"
                disabled={isBusy}
                onClick={() =>
                  attempt(async () => importInto(await pickFiles()))
                }
              >
                {LoadIcon}
                {isBusy ? "Importing" : "Import"}
              </button>
              <button
                type="button"
                className="home-button home-button--primary"
                onClick={createNew}
              >
                {PlusIcon}
                New drawing
              </button>
            </>
          )}
        </header>
        {shown &&
          (shown.length ? (
            <ul className="home__grid">
              {shown.map((drawing) => (
                <DrawingCard
                  key={drawing.id}
                  drawing={drawing}
                  projects={list!.projects}
                  projectName={
                    place.type === "project"
                      ? null
                      : list!.projects.find(
                          ({ id }) => id === drawing.projectId,
                        )?.name ?? null
                  }
                  isDark={isDark}
                  actions={actions}
                />
              ))}
            </ul>
          ) : place.type === "trash" || query ? (
            <p className="home__nothing">{query ? "No matches" : "Empty"}</p>
          ) : (
            <button type="button" className="home__first" onClick={createNew}>
              {PlusIcon}
              New drawing
            </button>
          ))}
      </main>
      {isShowingPeople && (
        <PeopleDialog
          user={user}
          isDark={isDark}
          attempt={attempt}
          onClose={() => setIsShowingPeople(false)}
        />
      )}
      {isPaletteOpen && (
        <Suspense>
          <HomePalette
            commands={commands}
            isDark={isDark}
            onClose={() => setIsPaletteOpen(false)}
          />
        </Suspense>
      )}
      <DoStatus />
      {isDropTarget && (
        <div className="home__drop">
          <span>{project ? `Import to ${project.name}` : "Import"}</span>
        </div>
      )}
      {notice && (
        <div className="home__notice" role="status">
          {notice.text}
          {notice.action && (
            <button
              type="button"
              onClick={() => {
                notice.action!.perform();
                setNotice(null);
              }}
            >
              {notice.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default Home;
