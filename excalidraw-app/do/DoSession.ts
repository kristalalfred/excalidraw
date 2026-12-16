import { BRIDGE_PORT, REPLACED_CODE } from "../../claude-bridge/src/protocol";

import { INSTRUCTIONS, TOOLS } from "./definitions";

import type {
  BridgeMessage,
  Exchange,
  PageMessage,
  ToolContent,
} from "../../claude-bridge/src/protocol";
import type { DoPage, ToolOutput } from "./types";

export const BRIDGE_URL = `ws://127.0.0.1:${BRIDGE_PORT}`;

const SESSION_KEY = "excalidraw-do-session";
const DISMISSED_KEY = "excalidraw-do-dismissed";
const RECONNECT_DELAY = 1000;
const RECONNECT_ATTEMPTS = 5;

export type DoState = {
  exchanges: readonly Exchange[];
  /** a request that didn't reach Claude Code yet */
  waiting: string | null;
  isUnreachable: boolean;
  dismissedId: number;
};

const toContent = (output: ToolOutput | string): ToolContent[] => {
  const { text, image } =
    typeof output === "string" ? { text: output } : output;
  return [
    ...(image
      ? [{ type: "image" as const, data: image, mimeType: "image/png" }]
      : []),
    ...(text || !image
      ? [{ type: "text" as const, text: text || "Done" }]
      : []),
  ];
};

/**
 * The tab's conversation with the Claude Code on this computer. It outlives
 * the page, as the bridge keeps it under an id that the tab remembers.
 */
export class DoSession {
  private state: DoState = {
    exchanges: [],
    waiting: null,
    isUnreachable: false,
    dismissedId: Number(sessionStorage.getItem(DISMISSED_KEY) ?? 0),
  };
  private listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private page: DoPage | null = null;
  private attempts = 0;
  private isPreparing = false;
  private reconnectTimer = 0;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = () => this.state;

  /** Carries on with what the tab was doing on the page before. */
  enter(page: DoPage) {
    this.page = page;
    if (sessionStorage.getItem(SESSION_KEY)) {
      this.connect();
    }
    const onHide = () => this.disconnect();
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted && sessionStorage.getItem(SESSION_KEY)) {
        this.connect();
      }
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      this.disconnect();
      this.page = null;
    };
  }

  /** Gets ready before there is a request. */
  prepare = () => {
    this.isPreparing = true;
    this.connect();
    this.send({ type: "prepare" });
  };

  ask = (text: string) => {
    this.set({ waiting: text });
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.sendWaiting();
    } else {
      this.connect();
    }
  };

  stop = () => {
    this.set({ waiting: null });
    this.send({ type: "stop" });
  };

  retry = () => this.connect();

  dismiss = () => {
    const id = this.state.exchanges.at(-1)?.id ?? 0;
    sessionStorage.setItem(DISMISSED_KEY, String(id));
    this.set({ dismissedId: id, waiting: null, isUnreachable: false });
  };

  private set(changes: Partial<DoState>) {
    this.state = { ...this.state, ...changes };
    this.listeners.forEach((listener) => listener());
  }

  private send(message: PageMessage, socket = this.socket) {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }

  private sendWaiting() {
    const { waiting } = this.state;
    if (waiting && this.page) {
      this.send({
        type: "ask",
        text: waiting,
        context: this.page.getContext(),
      });
    }
  }

  private getSessionId() {
    const id = sessionStorage.getItem(SESSION_KEY) ?? crypto.randomUUID();
    sessionStorage.setItem(SESSION_KEY, id);
    return id;
  }

  private connect() {
    if (this.socket || !this.page) {
      return;
    }
    window.clearTimeout(this.reconnectTimer);
    this.set({ isUnreachable: false });

    const socket = new WebSocket(BRIDGE_URL);
    let hasOpened = false;
    this.socket = socket;

    socket.onopen = () => {
      hasOpened = true;
      this.attempts = 0;
      if (this.socket !== socket || !this.page) {
        return;
      }
      this.send({
        type: "hello",
        sessionId: this.getSessionId(),
        instructions: INSTRUCTIONS,
        context: this.page.getContext(),
        tools: TOOLS,
      });
      if (this.isPreparing) {
        this.send({ type: "prepare" });
      }
      this.sendWaiting();
    };
    socket.onmessage = ({ data }) => {
      if (this.socket === socket) {
        this.receive(JSON.parse(data), socket);
      }
    };
    socket.onclose = ({ code }) => {
      if (this.socket !== socket) {
        return;
      }
      this.socket = null;
      if (code === REPLACED_CODE) {
        sessionStorage.removeItem(SESSION_KEY);
        this.set({ exchanges: [] });
      } else {
        this.handleLoss(hasOpened);
      }
    };
  }

  private handleLoss(hasOpened: boolean) {
    const isRunning = this.state.exchanges.at(-1)?.status === "running";
    if (
      (hasOpened || isRunning) &&
      (isRunning || this.state.waiting) &&
      this.attempts++ < RECONNECT_ATTEMPTS
    ) {
      this.reconnectTimer = window.setTimeout(
        () => this.connect(),
        RECONNECT_DELAY,
      );
      return;
    }
    this.attempts = 0;
    this.set({ exchanges: [], isUnreachable: !hasOpened });
  }

  private disconnect() {
    window.clearTimeout(this.reconnectTimer);
    const { socket } = this;
    this.socket = null;
    socket?.close();
  }

  private receive(message: BridgeMessage, socket: WebSocket) {
    if (message.type === "call") {
      this.call(message, socket);
      return;
    }
    const { exchanges } = message;
    const last = exchanges.at(-1);
    const hasArrived =
      last?.status === "running" && last.request === this.state.waiting;
    this.set({
      exchanges,
      ...(hasArrived ? { waiting: null } : {}),
    });
  }

  private async call(
    { callId, name, input }: Extract<BridgeMessage, { type: "call" }>,
    socket: WebSocket,
  ) {
    let output: ToolOutput | string;
    let isError = false;
    try {
      const handler = this.page?.handlers[name];
      if (!handler) {
        throw new Error(
          "This needs an open drawing. Use open_drawing or create_drawing first.",
        );
      }
      output = await handler(input);
    } catch (error: any) {
      console.error(error);
      output = error.message || String(error);
      isError = true;
    }
    const leave = typeof output === "object" ? output.leave : undefined;
    this.send(
      {
        type: "result",
        callId,
        content: toContent(output),
        isError,
        isLeaving: !!leave,
      },
      socket,
    );
    if (leave) {
      while (socket.bufferedAmount) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      try {
        await leave();
      } catch (error) {
        console.error(error);
      }
    }
  }
}

export const doSession = new DoSession();
