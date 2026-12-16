import { spawn } from "child_process";
import { mkdirSync } from "fs";
import { createInterface } from "readline";

import type { ChildProcessWithoutNullStreams } from "child_process";

export const MCP_SERVER_NAME = "excalidraw";

export type ClaudeConfig = {
  command: string;
  model: string;
  effort: string;
  /** where Claude Code runs, without any project's files in it */
  cwd: string;
};

type Handlers = {
  onToolUse: (name: string) => void;
  onAnswer: (answer: { text: string; isError: boolean }) => void;
  onExit: (error: string) => void;
};

const TOOL_PREFIX = `mcp__${MCP_SERVER_NAME}__`;

const getArguments = (
  { model, effort }: ClaudeConfig,
  mcpUrl: string,
  instructions: string,
) => [
  "--print",
  "--verbose",
  "--input-format=stream-json",
  "--output-format=stream-json",
  "--include-partial-messages",
  `--model=${model}`,
  `--effort=${effort}`,
  `--system-prompt=${instructions}`,
  "--restricted",
  "--tools=",
  "--strict-mcp-config",
  `--mcp-config=${JSON.stringify({
    mcpServers: { [MCP_SERVER_NAME]: { type: "http", url: mcpUrl } },
  })}`,
  `--allowedTools=mcp__${MCP_SERVER_NAME}`,
  "--permission-mode=dontAsk",
  "--setting-sources=",
  `--settings=${JSON.stringify({ disableAllHooks: true })}`,
  "--disable-slash-commands",
  "--no-session-persistence",
  "--no-chrome",
];

export class Claude {
  private child: ChildProcessWithoutNullStreams;
  private lastError = "";
  private isClosed = false;

  constructor(
    config: ClaudeConfig,
    mcpUrl: string,
    instructions: string,
    private handlers: Handlers,
  ) {
    mkdirSync(config.cwd, { recursive: true });
    this.child = spawn(
      config.command,
      getArguments(config, mcpUrl, instructions),
      { cwd: config.cwd },
    );
    this.child.stdin.on("error", () => {});
    this.child.stderr.on("data", (data) => {
      this.lastError = String(data).trim() || this.lastError;
    });
    createInterface({ input: this.child.stdout }).on("line", this.onLine);
    this.child.on("error", (error) => this.exit(error.message));
    this.child.on("close", () =>
      this.exit(this.lastError || "Claude Code stopped"),
    );
  }

  private exit(error: string) {
    if (!this.isClosed) {
      this.isClosed = true;
      this.handlers.onExit(error);
    }
  }

  private onLine = (line: string) => {
    if (this.isClosed) {
      return;
    }
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      this.lastError = line;
      return;
    }
    if (event.type === "stream_event") {
      const block = event.event.content_block;
      if (block?.type === "tool_use") {
        this.handlers.onToolUse(block.name.replace(TOOL_PREFIX, ""));
      }
    } else if (event.type === "result") {
      this.handlers.onAnswer({
        text: event.result ?? event.errors?.join("\n") ?? "",
        isError: event.is_error,
      });
    }
  };

  ask(text: string) {
    const message = { type: "user", message: { role: "user", content: text } };
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  close() {
    this.isClosed = true;
    this.child.kill();
  }
}
