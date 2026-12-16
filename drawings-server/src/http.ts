import type { IncomingMessage } from "http";

const MAX_BODY_BYTES = 64 * 1024 * 1024;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type Reply = { status?: number; cookie?: string } & (
  | { json: unknown }
  | { type: string; body: string | Buffer; cache?: string }
);

export const DONE: Reply = { json: { ok: true } };

export const found = <T>(value: T | null): T => {
  if (value === null) {
    throw new HttpError(404, "Not found");
  }
  return value;
};

export const readText = async (req: IncomingMessage) => {
  if (!req.headers["content-type"]?.startsWith("application/json")) {
    throw new HttpError(415, "Expected application/json");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new HttpError(413, "Too large");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
};

export const parseJson = (text: string) => {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
  if (typeof value !== "object" || value === null) {
    throw new HttpError(400, "Expected a JSON object");
  }
  return value;
};

export const requireName = (value: unknown) => {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) {
    throw new HttpError(400, "A name is required");
  }
  return name.slice(0, 200);
};
