import { homedir } from "os";
import path from "path";

import { BRIDGE_PORT } from "./protocol";
import { startBridge } from "./server";

const {
  ALLOWED_ORIGINS = "http://localhost:3033",
  CLAUDE_COMMAND = path.join(homedir(), ".local/bin/claude"),
  CLAUDE_MODEL = "opus",
  CLAUDE_EFFORT = "low",
} = process.env;

const bridge = await startBridge({
  port: Number(process.env.PORT ?? BRIDGE_PORT),
  allowedOrigins: ALLOWED_ORIGINS.split(","),
  claude: {
    command: CLAUDE_COMMAND,
    model: CLAUDE_MODEL,
    effort: CLAUDE_EFFORT,
    cwd: path.join(homedir(), ".cache/excalidraw-claude-bridge"),
  },
});

console.info(`${bridge.url} for ${ALLOWED_ORIGINS}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    bridge.close();
    process.exit();
  });
}
