import { tmpdir } from "os";
import { fileURLToPath } from "url";

import { WebSocket } from "ws";

import { REPLACED_CODE } from "../src/protocol";
import { startBridge } from "../src/server";

import type { BridgeMessage, Exchange, PageMessage } from "../src/protocol";

const ORIGIN = "https://drawings.test";

let bridge: Awaited<ReturnType<typeof startBridge>>;

beforeEach(async () => {
  bridge = await startBridge({
    port: 0,
    allowedOrigins: [ORIGIN],
    claude: {
      command: fileURLToPath(new URL("fakeClaude.mjs", import.meta.url)),
      model: "test",
      effort: "low",
      cwd: tmpdir(),
    },
  });
});

afterEach(() => bridge.close());

const openPage = async (
  tools: Record<string, () => string>,
  sessionId = "session",
  context = "at home",
) => {
  const socket = new WebSocket(bridge.url, { origin: ORIGIN });
  let exchanges: Exchange[] = [];
  const activities: (string | null)[] = [];
  const send = (message: PageMessage) => socket.send(JSON.stringify(message));

  socket.on("message", (data) => {
    const message: BridgeMessage = JSON.parse(String(data));
    if (message.type === "exchanges") {
      exchanges = message.exchanges;
      activities.push(exchanges.at(-1)?.activity ?? null);
      return;
    }
    const text = tools[message.name]();
    send({
      type: "result",
      callId: message.callId,
      content: [{ type: "text", text }],
      isError: false,
      isLeaving: text === "leaving",
    });
    if (text === "leaving") {
      setTimeout(() => socket.close(), 50);
    }
  });
  await new Promise((resolve) => socket.on("open", resolve));
  send({
    type: "hello",
    sessionId,
    instructions: "",
    context,
    tools: Object.keys(tools).map((name) => ({
      name,
      activity: `Doing ${name}`,
      description: name,
      inputSchema: { type: "object" },
    })),
  });

  return {
    socket,
    activities,
    ask: (text: string) => send({ type: "ask", text, context: "at home" }),
    prepare: () => send({ type: "prepare" }),
    stop: () => send({ type: "stop" }),
    last: () => exchanges.at(-1),
    waitFor: (status: Exchange["status"], request?: string) =>
      vi.waitFor(
        () => {
          const last = exchanges.at(-1);
          expect(last?.status).toBe(status);
          if (request) {
            expect(last?.request).toBe(request);
          }
          return last!;
        },
        { timeout: 5000 },
      ),
  };
};

describe("bridge to Claude Code", () => {
  it("runs the page's tools and passes on the answer", async () => {
    const page = await openPage({ draw: () => "drawn", look: () => "seen" });
    page.ask("draw then look");

    expect((await page.waitFor("done")).answer).toBe("drawn, seen");
    expect(page.activities).toEqual(
      expect.arrayContaining(["Doing draw", "Doing look"]),
    );
  });

  it("carries on in the page the tab goes to", async () => {
    const home = await openPage({
      open: () => "leaving",
      zoom: () => "wrong page",
    });
    home.ask("open then zoom");
    await new Promise((resolve) => home.socket.on("close", resolve));

    const editor = await openPage(
      { zoom: () => "zoomed" },
      "session",
      "in a drawing",
    );
    expect((await editor.waitFor("done")).answer).toBe(
      "leaving <context>\nin a drawing\n</context>, zoomed",
    );
  });

  it("refuses tools the page doesn't have", async () => {
    const page = await openPage({ draw: () => "drawn" });
    page.ask("erase");
    expect((await page.waitFor("done")).answer).toMatch(/isn't available/);
  });

  it("stops, and remembers earlier requests afterwards", async () => {
    const page = await openPage({ draw: () => "drawn" });
    page.ask("draw");
    await page.waitFor("done");
    page.ask("hang");
    await page.waitFor("running", "hang");
    page.stop();
    await page.waitFor("stopped");

    page.prepare();
    page.ask("repeat the prompt");
    const { answer } = await page.waitFor("done", "repeat the prompt");
    expect(answer).toContain("- draw\n  drawn");
    expect(answer).toContain("- hang\n  stopped");
    expect(answer).toContain("at home");
  });

  it("starts over with a new request while one is running", async () => {
    const page = await openPage({ draw: () => "drawn" });
    page.ask("hang");
    await page.waitFor("running", "hang");
    page.ask("draw");
    expect((await page.waitFor("done", "draw")).answer).toBe("drawn");
  });

  it("tells why Claude Code failed", async () => {
    const page = await openPage({});
    page.ask("crash");
    expect((await page.waitFor("failed")).answer).toBe("Not logged in");
  });

  it("keeps sessions apart", async () => {
    const one = await openPage({ draw: () => "one" }, "one");
    const two = await openPage({ draw: () => "two" }, "two");
    one.ask("draw");
    two.ask("draw");
    expect((await one.waitFor("done")).answer).toBe("one");
    expect((await two.waitFor("done")).answer).toBe("two");
  });

  it("gives a duplicated tab's session to the latest one", async () => {
    const first = await openPage({});
    const closed = new Promise((resolve) => first.socket.on("close", resolve));
    await openPage({});
    expect(await closed).toBe(REPLACED_CODE);
  });

  it("refuses other sites", async () => {
    const socket = new WebSocket(bridge.url, { origin: "https://evil.test" });
    const error = await new Promise((resolve) => socket.on("error", resolve));
    expect(String(error)).toContain("401");
  });

  it("refuses tool calls without the session's address", async () => {
    const url = bridge.url.replace("ws", "http");
    const { status } = await fetch(`${url}/mcp/guess`, { method: "POST" });
    expect(status).toBe(404);
  });
});
