import { lazy, Suspense, useEffect, useState } from "react";

import { getSession } from "./drawings/api";
import { getOpenDrawingId, HOME_URL } from "./drawings/location";
import { isLink, openLink } from "./drawings/openLink";
import { getInvite, SignIn } from "./drawings/SignIn";

import type { User } from "../drawings-server/src/types";
import type { DrawingSession } from "./drawings/DrawingSession";

const ExcalidrawApp = lazy(() => import("./App"));
const Home = lazy(() => import("./drawings/Home"));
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

const Page = ({ user }: { user: User }) => {
  const { hash } = window.location;
  const drawingId = getOpenDrawingId();

  if (drawingId) {
    return <OpenDrawing id={drawingId} />;
  }
  if (isLink(hash)) {
    return <OpenLink hash={hash} />;
  }
  return <Home user={user} />;
};

const Gate = () => {
  const { value: session, error } = useLoaded(getSession);
  if (error) {
    return <LoadError message={error} />;
  }
  if (!session) {
    return null;
  }
  const invite = getInvite();
  if (invite || !session.user) {
    return <SignIn invite={invite} isOpenForSetup={session.isOpenForSetup} />;
  }
  return <Page user={session.user} />;
};

export const Root = () => (
  <Suspense>
    <Gate />
  </Suspense>
);
