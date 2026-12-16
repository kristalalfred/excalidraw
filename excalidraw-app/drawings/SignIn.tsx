import { THEME } from "@excalidraw/common";
import clsx from "clsx";
import { useEffect, useState } from "react";

import { useHandleAppTheme } from "../useHandleAppTheme";

import { createAccount, getInvitedName, resetPassword, signIn } from "./api";
import { HOME_URL } from "./location";

import "./Home.scss";

const MIN_PASSWORD_LENGTH = 10;

export const getInvite = () =>
  window.location.hash.match(/^#invite=([\w-]+)$/)?.[1] ?? null;

/** Continues to where the person was going, without the used invite */
const reload = () => {
  if (getInvite()) {
    window.history.replaceState({}, "", HOME_URL);
  }
  window.location.reload();
};

type Purpose = "sign-in" | "join" | "reset";

const LABELS: Record<Purpose, { title: string; submit: string }> = {
  "sign-in": { title: "Excalidraw", submit: "Sign in" },
  join: { title: "Create your account", submit: "Create account" },
  reset: { title: "Choose a new password", submit: "Save password" },
};

const useInvitedName = (invite: string | null) => {
  const [invited, setInvited] = useState<{ name: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (invite) {
      getInvitedName(invite).then(
        (name) => setInvited({ name }),
        (error) => setError(error.message),
      );
    }
  }, [invite]);

  return { invited, error };
};

export const SignIn = ({
  invite,
  isOpenForSetup,
}: {
  invite: string | null;
  isOpenForSetup: boolean;
}) => {
  const { editorTheme } = useHandleAppTheme();
  const { invited, error: inviteError } = useInvitedName(invite);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const purpose: Purpose = invite
    ? invited?.name
      ? "reset"
      : "join"
    : isOpenForSetup
    ? "join"
    : "sign-in";
  const { title, submit } = LABELS[purpose];

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name"));
    const password = String(data.get("password"));
    setIsBusy(true);
    setError(null);
    try {
      if (purpose === "sign-in") {
        await signIn(name, password);
      } else if (purpose === "reset") {
        await resetPassword(password, invite!);
      } else {
        await createAccount(name, password, invite);
      }
      reload();
    } catch (error: any) {
      setError(error.message);
      setIsBusy(false);
    }
  };

  if (invite && !invited && !inviteError) {
    return null;
  }

  return (
    <div
      className={clsx("home sign-in", {
        "home--dark": editorTheme === THEME.DARK,
      })}
    >
      {inviteError ? (
        <form>
          <p className="sign-in__error" role="alert">
            {inviteError}
          </p>
          <button
            type="button"
            className="home-button home-button--primary"
            onClick={reload}
          >
            Sign in
          </button>
        </form>
      ) : (
        <form onSubmit={onSubmit}>
          <h1>{title}</h1>
          <label>
            Name
            <input
              name="name"
              autoComplete="username"
              maxLength={200}
              defaultValue={invited?.name ?? undefined}
              readOnly={purpose === "reset"}
              autoFocus={purpose !== "reset"}
              required
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={
                purpose === "sign-in" ? "current-password" : "new-password"
              }
              minLength={
                purpose === "sign-in" ? undefined : MIN_PASSWORD_LENGTH
              }
              placeholder={
                purpose === "sign-in"
                  ? undefined
                  : `At least ${MIN_PASSWORD_LENGTH} characters`
              }
              autoFocus={purpose === "reset"}
              required
            />
          </label>
          {error && (
            <p className="sign-in__error" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="home-button home-button--primary"
            disabled={isBusy}
          >
            {submit}
          </button>
        </form>
      )}
    </div>
  );
};
