export type ToolContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

export type ToolInfo = {
  name: string;
  /** what to tell the person while it runs */
  activity: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type Exchange = {
  id: number;
  request: string;
  status: "running" | "done" | "stopped" | "failed";
  activity: string | null;
  answer: string | null;
};

export type PageMessage =
  | {
      type: "hello";
      sessionId: string;
      instructions: string;
      /** where the person is */
      context: string;
      tools: ToolInfo[];
    }
  /** there will probably be a request soon */
  | { type: "prepare" }
  | { type: "ask"; text: string; context: string }
  | { type: "stop" }
  | {
      type: "result";
      callId: number;
      content: ToolContent[];
      isError: boolean;
      /** whether the page now makes way for another one */
      isLeaving?: boolean;
    };

export type BridgeMessage =
  | { type: "exchanges"; exchanges: Exchange[] }
  | {
      type: "call";
      callId: number;
      name: string;
      input: Record<string, unknown>;
    };

export const BRIDGE_PORT = 3034;

/** closed because another tab took over the session */
export const REPLACED_CODE = 4001;
