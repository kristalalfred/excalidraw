import { CloseIcon, MagicIcon } from "@excalidraw/excalidraw/components/icons";
import clsx from "clsx";
import { useEffect, useRef, useSyncExternalStore } from "react";

import type { CommandPaletteItem } from "@excalidraw/excalidraw/components/CommandPalette/types";

import { doSession } from "./DoSession";

import "./Do.scss";

import type { Exchange } from "../../claude-bridge/src/protocol";
import type { DoState } from "./DoSession";

const UNREACHABLE = "Can't reach Claude Code on this computer";
const SHORTEST_TIME = 6000;
const TIME_PER_CHARACTER = 60;
const TICK = 500;

const useDoState = () =>
  useSyncExternalStore(doSession.subscribe, doSession.getState);

const isRunning = ({ exchanges, waiting }: DoState) =>
  !!waiting || exchanges.at(-1)?.status === "running";

const getOutcome = ({ status, answer, activity }: Exchange) =>
  status === "running"
    ? activity ?? "Thinking"
    : status === "stopped"
    ? "Stopped"
    : answer;

const Conversation = () => {
  const state = useDoState();

  useEffect(() => {
    doSession.prepare();
  }, []);

  if (state.isUnreachable) {
    return (
      <div className="do-conversation">
        <p className="do-conversation__problem" role="alert">
          {UNREACHABLE}
          <button type="button" onClick={doSession.retry}>
            Try again
          </button>
        </p>
      </div>
    );
  }
  return (
    state.exchanges.length > 0 && (
      <ul className="do-conversation">
        {[...state.exchanges].reverse().map((exchange) => (
          <li
            key={exchange.id}
            className={clsx({
              "do-conversation__problem": exchange.status === "failed",
            })}
          >
            <strong>{exchange.request}</strong>
            <span>{getOutcome(exchange)}</span>
          </li>
        ))}
      </ul>
    )
  );
};

/** Dismisses an answer once there was time to read it. */
const useAutoDismiss = (exchange: Exchange | undefined) => {
  const isHoveredRef = useRef(false);
  const id = exchange?.id;
  const length = exchange?.answer?.length ?? 0;
  const isDone = exchange?.status === "done";

  useEffect(() => {
    if (!isDone) {
      return;
    }
    let remaining = SHORTEST_TIME + length * TIME_PER_CHARACTER;
    const timer = setInterval(() => {
      if (document.hidden || isHoveredRef.current) {
        return;
      }
      remaining -= TICK;
      if (remaining <= 0) {
        doSession.dismiss();
      }
    }, TICK);
    return () => clearInterval(timer);
  }, [id, isDone, length]);

  return isHoveredRef;
};

export const DoStatus = () => {
  const state = useDoState();
  const { exchanges, waiting, isUnreachable, dismissedId } = state;
  const last = exchanges.at(-1);
  const shown =
    last && last.id > dismissedId && last.status !== "stopped"
      ? last
      : undefined;
  const isHoveredRef = useAutoDismiss(waiting ? undefined : shown);

  if (!waiting && !shown) {
    return null;
  }
  const isLost = !!waiting && isUnreachable;
  const isBusy = !isLost && isRunning(state);

  return (
    <div
      className={clsx("do-status", {
        "do-status--busy": isBusy,
        "do-status--problem":
          isLost || (!waiting && shown?.status === "failed"),
      })}
      role="status"
      onPointerEnter={() => {
        isHoveredRef.current = true;
      }}
      onPointerLeave={() => {
        isHoveredRef.current = false;
      }}
    >
      <span className="do-status__icon">{MagicIcon}</span>
      <p>{isLost ? UNREACHABLE : waiting ? "Thinking" : getOutcome(shown!)}</p>
      {isLost && (
        <button type="button" onClick={doSession.retry}>
          Try again
        </button>
      )}
      {isBusy ? (
        <button type="button" onClick={doSession.stop}>
          Stop
        </button>
      ) : (
        <button
          type="button"
          className="do-status__close"
          aria-label="Close"
          onClick={doSession.dismiss}
        >
          {CloseIcon}
        </button>
      )}
    </div>
  );
};

export const doCommand: CommandPaletteItem = {
  id: "do",
  label: "Do",
  category: "Claude",
  order: 0,
  icon: MagicIcon,
  keywords: ["claude", "ai", "ask"],
  prompt: {
    placeholder: "Ask Claude to do something",
    className: "do-prompt",
    Content: Conversation,
  },
  perform: ({ text }) => {
    if (text) {
      doSession.ask(text);
    }
  },
};
