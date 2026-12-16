import { Claude } from "./claude";
import { REPLACED_CODE } from "./protocol";

import type { WebSocket } from "ws";
import type { ClaudeConfig } from "./claude";
import type {
  BridgeMessage,
  Exchange,
  PageMessage,
  ToolContent,
  ToolInfo,
} from "./protocol";

type ToolResult = {
  content: ToolContent[];
  isError: boolean;
  isLeaving?: boolean;
};

type Hello = Extract<PageMessage, { type: "hello" }>;

/** how long the page may take to come back, e.g. while it opens a drawing */
const RETURN_TIMEOUT = 30_000;
const IDLE_TIMEOUT = 30 * 60_000;
const CLOSED_TIMEOUT = 2 * 60_000;
const EXCHANGES_LIMIT = 20;

const failure = (text: string): ToolResult => ({
  content: [{ type: "text", text }],
  isError: true,
});

const inTag = (tag: string, text: string) => `<${tag}>\n${text}\n</${tag}>`;

const describe = (exchanges: Exchange[]) =>
  exchanges
    .map(({ request, status, answer }) => `- ${request}\n  ${answer ?? status}`)
    .join("\n");

/** One tab's conversation, which outlives the pages the tab goes through. */
export class Session {
  tools: ToolInfo[] = [];
  private instructions = "";
  private page: WebSocket | null = null;
  private claude: Claude | null = null;
  /** whether it knows what was asked before */
  private isClaudeInformed = false;
  private exchanges: Exchange[] = [];
  private calls = new Map<number, (result: ToolResult) => void>();
  private nextId = 1;
  private onPage: (() => void)[] = [];
  private lastCall: Promise<unknown> = Promise.resolve();
  /** where the person is, if Claude wasn't told yet */
  private newContext: string | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private config: ClaudeConfig,
    private mcpUrl: string,
    private onEnd: () => void,
  ) {}

  attach(page: WebSocket, { tools, instructions, context }: Hello) {
    const previous = this.page;
    this.page = page;
    previous?.close(REPLACED_CODE);
    this.tools = tools;
    this.instructions = instructions;
    this.newContext = context;
    this.failCalls();
    page.on("close", () => {
      if (this.page === page) {
        this.page = null;
        this.failCalls();
        this.stayAlive();
      }
    });
    this.onPage.splice(0).forEach((resolve) => resolve());
    this.publish();
    this.stayAlive();
  }

  receive(message: PageMessage) {
    this.stayAlive();
    if (message.type === "prepare") {
      this.claude ??= this.start();
    } else if (message.type === "ask") {
      this.ask(message.text, message.context);
    } else if (message.type === "stop") {
      this.stop();
    } else if (message.type === "result") {
      this.calls.get(message.callId)?.(message);
      this.calls.delete(message.callId);
    }
  }

  /** One at a time, as a call can change what the next ones apply to. */
  call(name: string, input: Record<string, unknown>): Promise<ToolResult> {
    const { claude } = this;
    const result = this.lastCall.then(() =>
      claude && claude === this.claude
        ? this.callPage(name, input)
        : failure("The person stopped this"),
    );
    this.lastCall = result;
    return result;
  }

  private async callPage(
    name: string,
    input: Record<string, unknown>,
  ): Promise<ToolResult> {
    this.stayAlive();
    if (!this.page && !(await this.waitForPage())) {
      return failure("The person closed the tab");
    }
    if (!this.tools.some((tool) => tool.name === name)) {
      return failure(
        `${name} isn't available where the person is now. Available: ${this.tools
          .map((tool) => tool.name)
          .join(", ")}`,
      );
    }
    const callId = this.nextId++;
    const { content, isError, isLeaving } = await new Promise<ToolResult>(
      (resolve) => {
        this.calls.set(callId, resolve);
        this.send({ type: "call", callId, name, input });
      },
    );
    if (isLeaving) {
      await this.waitForPage();
    }
    const context = this.newContext;
    this.newContext = null;
    return {
      content: context
        ? [...content, { type: "text", text: inTag("context", context) }]
        : content,
      isError,
    };
  }

  end() {
    const { page } = this;
    this.page = null;
    clearTimeout(this.idleTimer);
    this.claude?.close();
    this.claude = null;
    this.failCalls();
    page?.close();
    this.onEnd();
  }

  private ask(text: string, context: string) {
    this.stop();
    this.newContext = null;
    const earlier = this.isClaudeInformed ? [] : this.exchanges;
    this.exchanges = [
      ...this.exchanges,
      {
        id: Math.max(Date.now(), (this.exchanges.at(-1)?.id ?? 0) + 1),
        request: text,
        status: "running" as const,
        activity: null,
        answer: null,
      },
    ].slice(-EXCHANGES_LIMIT);
    this.claude ??= this.start();
    this.isClaudeInformed = true;
    this.claude.ask(
      [
        earlier.length && inTag("earlier_requests", describe(earlier)),
        inTag("context", context),
        text,
      ]
        .filter(Boolean)
        .join("\n\n"),
    );
    this.publish();
  }

  private start() {
    this.isClaudeInformed = false;
    return new Claude(this.config, this.mcpUrl, this.instructions, {
      onToolUse: (name) =>
        this.change({
          activity:
            this.tools.find((tool) => tool.name === name)?.activity ?? null,
        }),
      onAnswer: ({ text, isError }) =>
        this.finish(isError ? "failed" : "done", text),
      onExit: (error) => {
        this.claude = null;
        this.isClaudeInformed = false;
        this.finish("failed", error);
      },
    });
  }

  private stop() {
    if (this.running) {
      this.claude?.close();
      this.claude = null;
      this.isClaudeInformed = false;
      this.finish("stopped", null);
    }
  }

  private get running() {
    const last = this.exchanges.at(-1);
    return last?.status === "running" ? last : null;
  }

  private change(changes: Partial<Exchange>) {
    const { running } = this;
    if (running) {
      this.exchanges = [
        ...this.exchanges.slice(0, -1),
        { ...running, ...changes },
      ];
      this.publish();
    }
  }

  private finish(status: Exchange["status"], answer: string | null) {
    this.change({ status, answer, activity: null });
  }

  private publish() {
    this.send({ type: "exchanges", exchanges: this.exchanges });
  }

  private send(message: BridgeMessage) {
    this.page?.send(JSON.stringify(message));
  }

  private failCalls() {
    for (const resolve of this.calls.values()) {
      resolve(failure("The page went away before it answered"));
    }
    this.calls.clear();
  }

  private async waitForPage() {
    await new Promise<void>((resolve) => {
      this.onPage.push(resolve);
      setTimeout(resolve, RETURN_TIMEOUT);
    });
    return !!this.page;
  }

  private stayAlive() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(
      () => this.end(),
      this.page ? IDLE_TIMEOUT : CLOSED_TIMEOUT,
    );
  }
}
