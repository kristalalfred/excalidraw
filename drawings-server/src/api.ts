import type { IncomingMessage, ServerResponse } from "http";

import type { DrawingStore } from "./store";

const MAX_BODY_BYTES = 64 * 1024 * 1024;

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Reply =
  | { status?: number; json: unknown }
  | { status?: number; type: string; body: string | Buffer; cache?: string };

type Request = {
  params: string[];
  text: () => Promise<string>;
  json: () => Promise<any>;
};

type Route = [
  method: string,
  path: RegExp,
  handle: (request: Request, store: DrawingStore) => Promise<Reply>,
];

const DONE: Reply = { json: { ok: true } };

const found = <T>(value: T | null): T => {
  if (value === null) {
    throw new HttpError(404, "Not found");
  }
  return value;
};

const readText = async (req: IncomingMessage) => {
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

const parseJson = (text: string) => {
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
};

const requireName = (value: unknown) => {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) {
    throw new HttpError(400, "A name is required");
  }
  return name.slice(0, 200);
};

const requireScene = (scene: any) => {
  if (!Array.isArray(scene?.elements) || typeof scene.appState !== "object") {
    throw new HttpError(400, "A scene is required");
  }
  return scene;
};

const decodeImage = (dataURL: string) => {
  const match = dataURL.match(/^data:(image\/(?:png|webp));base64,(.+)$/);
  if (!match) {
    throw new HttpError(400, "Expected a PNG or WebP data URL");
  }
  return { type: match[1], body: Buffer.from(match[2], "base64") };
};

const ROUTES: Route[] = [
  [
    "GET",
    /^\/api\/drawings$/,
    async (_, store) => ({ json: await store.list() }),
  ],
  [
    "POST",
    /^\/api\/drawings$/,
    async ({ json }, store) => {
      const body = await json();
      return {
        status: 201,
        json: await store.create({
          name: requireName(body.name),
          projectId: body.projectId,
          scene: body.scene && requireScene(body.scene),
          fileIds: body.fileIds,
        }),
      };
    },
  ],
  [
    "GET",
    /^\/api\/drawings\/([\w-]+)$/,
    async ({ params: [id] }, store) => ({ json: found(await store.get(id)) }),
  ],
  [
    "GET",
    /^\/api\/drawings\/([\w-]+)\/version$/,
    async ({ params: [id] }, store) => ({
      json: { version: found(await store.getVersion(id)) },
    }),
  ],
  [
    "PATCH",
    /^\/api\/drawings\/([\w-]+)$/,
    async ({ params: [id], json }, store) => {
      const { name, projectId, trashed } = await json();
      return {
        json: found(
          await store.change(id, {
            name: name === undefined ? undefined : requireName(name),
            projectId,
            trashed,
          }),
        ),
      };
    },
  ],
  [
    "DELETE",
    /^\/api\/drawings\/([\w-]+)$/,
    async ({ params: [id] }, store) => {
      found((await store.deleteTrashed(id)) || null);
      return DONE;
    },
  ],
  [
    "PUT",
    /^\/api\/drawings\/([\w-]+)\/scene$/,
    async ({ params: [id], json }, store) => {
      const body = await json();
      const version = await store.saveScene(id, {
        baseVersion: body.baseVersion,
        scene: requireScene(body.scene),
        fileIds: body.fileIds ?? [],
      });
      if (version === null) {
        found(await store.getVersion(id));
        throw new HttpError(409, "A newer version exists");
      }
      return { json: { version } };
    },
  ],
  [
    "POST",
    /^\/api\/drawings\/([\w-]+)\/duplicate$/,
    async ({ params: [id], json }, store) => ({
      status: 201,
      json: found(await store.duplicate(id, requireName((await json()).name))),
    }),
  ],
  [
    "GET",
    /^\/api\/drawings\/([\w-]+)\/thumbnail$/,
    async ({ params: [id] }, store) => ({
      ...decodeImage(found(await store.getThumbnail(id))),
      cache: "private, max-age=31536000, immutable",
    }),
  ],
  [
    "PUT",
    /^\/api\/drawings\/([\w-]+)\/thumbnail$/,
    async ({ params: [id], json }, store) => {
      const { image, version } = await json();
      if (image !== null) {
        decodeImage(image);
      }
      await store.saveThumbnail(id, image, version);
      return DONE;
    },
  ],
  [
    "POST",
    /^\/api\/projects$/,
    async ({ json }, store) => ({
      status: 201,
      json: await store.createProject(requireName((await json()).name)),
    }),
  ],
  [
    "PATCH",
    /^\/api\/projects\/([\w-]+)$/,
    async ({ params: [id], json }, store) => ({
      json: found(
        await store.renameProject(id, requireName((await json()).name)),
      ),
    }),
  ],
  [
    "DELETE",
    /^\/api\/projects\/([\w-]+)$/,
    async ({ params: [id] }, store) => {
      await store.deleteProject(id);
      return DONE;
    },
  ],
  [
    "GET",
    /^\/api\/files\/([\w-]+)$/,
    async ({ params: [id] }, store) => ({
      type: "application/json",
      body: found(await store.getFile(id)),
    }),
  ],
  [
    "PUT",
    /^\/api\/files\/([\w-]+)$/,
    async ({ params: [id], text }, store) => {
      const body = await text();
      parseJson(body);
      await store.saveFile(id, body);
      return DONE;
    },
  ],
];

const dispatch = async (
  req: IncomingMessage,
  url: URL,
  store: DrawingStore,
): Promise<Reply> => {
  for (const [method, path, handle] of ROUTES) {
    const match = req.method === method && url.pathname.match(path);
    if (match) {
      const text = () => readText(req);
      return handle(
        {
          params: match.slice(1),
          text,
          json: async () => parseJson(await text()),
        },
        store,
      );
    }
  }
  throw new HttpError(404, "Not found");
};

/** @returns whether the request was for the API, and so has been answered */
export const handleApiRequest = async (
  req: IncomingMessage,
  res: ServerResponse,
  store: DrawingStore,
): Promise<boolean> => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (!url.pathname.startsWith("/api/")) {
    return false;
  }
  let reply: Reply;
  try {
    reply = await dispatch(req, url, store);
  } catch (error) {
    if (!(error instanceof HttpError)) {
      console.error(error);
    }
    reply = {
      status: error instanceof HttpError ? error.status : 500,
      json: {
        error: error instanceof HttpError ? error.message : "Server error",
      },
    };
  }
  res.statusCode = reply.status ?? 200;
  if ("json" in reply) {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(reply.json));
  } else {
    res.setHeader("Content-Type", reply.type);
    res.setHeader("Cache-Control", reply.cache ?? "no-store");
    res.end(reply.body);
  }
  return true;
};
