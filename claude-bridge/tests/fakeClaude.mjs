#!/usr/bin/env node
import { createInterface } from "readline";

const option = (name) =>
  process.argv
    .find((argument) => argument.startsWith(`--${name}=`))
    ?.slice(name.length + 3);

const { url } = JSON.parse(option("mcp-config")).mcpServers.excalidraw;

const callMcp = async (method, params) =>
  (
    await (
      await fetch(url, {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      })
    ).json()
  ).result;

const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);

createInterface({ input: process.stdin }).on("line", async (line) => {
  const prompt = JSON.parse(line).message.content;
  const request = prompt.split("\n").at(-1);
  if (request === "crash") {
    process.stderr.write("Not logged in");
    process.exit(1);
  }
  if (request === "hang") {
    return;
  }
  if (request === "repeat the prompt") {
    emit({ type: "result", is_error: false, result: prompt });
    return;
  }
  const results = [];
  for (const name of request.split(" then ")) {
    emit({
      type: "stream_event",
      event: {
        type: "content_block_start",
        content_block: { type: "tool_use", name: `mcp__excalidraw__${name}` },
      },
    });
    const { content } = await callMcp("tools/call", {
      name,
      arguments: { from: request },
    });
    results.push(content.map(({ text }) => text).join(" "));
  }
  emit({ type: "result", is_error: false, result: results.join(", ") });
});
