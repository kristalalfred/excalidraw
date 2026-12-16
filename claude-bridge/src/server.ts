import { randomBytes } from "crypto";
import { createServer } from "http";

import { WebSocketServer } from "ws";

import { MCP_SERVER_NAME } from "./claude";
import { Session } from "./session";

import type { IncomingMessage, ServerResponse } from "http";
import type { AddressInfo } from "net";
import type { WebSocket } from "ws";
import type { ClaudeConfig } from "./claude";
import type { PageMessage } from "./protocol";

const HOST = "127.0.0.1";
const MCP_PATH = "/mcp/";
const MAX_MESSAGE_BYTES = 32 * 1024 * 1024;

const readBody = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
};

const answerMcp = async (
  session: Session,
  method: string,
  params: any,
): Promise<unknown> => {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: MCP_SERVER_NAME, version: "1.0.0" },
      };
    case "ping":
      return {};
    case "tools/list":
      return {
        tools: session.tools.map(({ name, description, inputSchema }) => ({
          name,
          description,
          inputSchema,
        })),
      };
    case "tools/call":
      return session.call(params.name, params.arguments ?? {});
    default:
      return undefined;
  }
};

export const startBridge = async ({
  port,
  allowedOrigins,
  claude,
}: {
  port: number;
  allowedOrigins: readonly string[];
  claude: ClaudeConfig;
}) => {
  const sessions = new Map<string, Session>();
  const sessionsByToken = new Map<string, Session>();
  let baseUrl = "";

  const openSession = (id: string) => {
    const existing = sessions.get(id);
    if (existing) {
      return existing;
    }
    const token = randomBytes(24).toString("hex");
    const session = new Session(claude, `${baseUrl}${MCP_PATH}${token}`, () => {
      sessions.delete(id);
      sessionsByToken.delete(token);
    });
    sessions.set(id, session);
    sessionsByToken.set(token, session);
    return session;
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const session = request.url?.startsWith(MCP_PATH)
      ? sessionsByToken.get(request.url.slice(MCP_PATH.length))
      : undefined;
    if (!session || request.headers.origin) {
      response.writeHead(404).end();
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    const { id, method, params } = JSON.parse(await readBody(request));
    if (id === undefined) {
      response.writeHead(202).end();
      return;
    }
    const result = await answerMcp(session, method, params);
    response.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        ...(result === undefined
          ? { error: { code: -32601, message: `Unknown method: ${method}` } }
          : { result }),
      }),
    );
  };

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      console.error(error);
      response.writeHead(400).end();
    });
  });

  const sockets = new WebSocketServer({
    server,
    maxPayload: MAX_MESSAGE_BYTES,
    verifyClient: ({ origin }: { origin: string }) =>
      allowedOrigins.includes(origin),
  });

  sockets.on("connection", (page: WebSocket) => {
    let session: Session | null = null;
    page.on("error", console.error);
    page.on("message", (data) => {
      const message: PageMessage = JSON.parse(String(data));
      if (message.type === "hello") {
        session = openSession(message.sessionId);
        session.attach(page, message);
      } else {
        session?.receive(message);
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, resolve);
  });
  baseUrl = `http://${HOST}:${(server.address() as AddressInfo).port}`;

  return {
    url: baseUrl.replace("http", "ws"),
    close: () => {
      [...sessions.values()].forEach((session) => session.end());
      sockets.close();
      server.close();
    },
  };
};
