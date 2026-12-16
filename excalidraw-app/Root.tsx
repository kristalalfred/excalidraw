import { lazy, Suspense, useEffect, useState } from "react";

import { APP_ROUTES } from "./app_routes";
import { getOpenDrawingId, HOME_URL } from "./drawings/location";
import { isLink, openLink } from "./drawings/openLink";

import type { DrawingSession } from "./drawings/DrawingSession";

const ExcalidrawApp = lazy(() => import("./App"));
const Home = lazy(() => import("./drawings/Home"));
const PlusExport = lazy(() =>
  import("./ExcalidrawPlusIframeExport").then((module) => ({
    default: module.ExcalidrawPlusIframeExport,
  })),
);

const LoadError = ({ message }: { message: string }) => (
  <div
    role="alert"
    style={{
      display: "grid",
      placeContent: "center",
      justifyItems: "center",
      gap: "0.75rem",
      height: "100%",
      fontFamily: "Assistant, system-ui, sans-serif",
    }}
  >
    <strong>{message}</strong>
    <button type="button" onClick={() => window.location.reload()}>
      Try again
    </button>
    <a href={HOME_URL}>All drawings</a>
  </div>
);

const useLoaded = <T,>(load: () => Promise<T>) => {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [initialLoad] = useState(() => load);

  useEffect(() => {
    let isCurrent = true;
    initialLoad().then(
      (value) => isCurrent && setValue(() => value),
      (error) => {
        console.error(error);
        if (isCurrent) {
          setError(error.message);
        }
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [initialLoad]);

  return { value, error };
};

const loadSession = async (id: string): Promise<DrawingSession> => {
  const { DrawingSession } = await import("./drawings/DrawingSession");
  return DrawingSession.open(id);
};

const OpenDrawing = ({ id }: { id: string }) => {
  const { value: drawing, error } = useLoaded(() => loadSession(id));
  if (error) {
    return <LoadError message={error} />;
  }
  return drawing && <ExcalidrawApp drawing={drawing} />;
};

const OpenLink = ({ hash }: { hash: string }) => {
  const { error } = useLoaded(() => openLink(hash));
  return error ? <LoadError message={error} /> : null;
};

const Page = () => {
  const { pathname, hash } = window.location;
  const drawingId = getOpenDrawingId();

  if (pathname === APP_ROUTES.excalidrawPlusExport) {
    return <PlusExport />;
  }
  if (drawingId) {
    return <OpenDrawing id={drawingId} />;
  }
  if (isLink(hash)) {
    return <OpenLink hash={hash} />;
  }
  return <Home />;
};

export const Root = () => (
  <Suspense>
    <Page />
  </Suspense>
);
