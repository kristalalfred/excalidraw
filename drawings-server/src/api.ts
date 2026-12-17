import { SESSION_SECONDS } from "./accounts";
import {
  DONE,
  found,
  HttpError,
  parseJson,
  readText,
  requireName,
} from "./http";
import { DrawingStore } from "./store";

import type { IncomingMessage, ServerResponse } from "http";
import type { Accounts } from "./accounts";
import type { Db } from "./db";
import type { Reply } from "./http";
import type { Session, User } from "./types";

type Request = {
  params: string[];
  text: () => Promise<string>;
  json: () => Promise<any>;
};

type Route<Context> = [
  method: string,
  path: RegExp,
  handle: (request: Request, context: Context) => Promise<Reply>,
];

type Visitor = { accounts: Accounts; sessionToken: string; user: User | null };

type Member = { accounts: Accounts; user: User };

const SIGNED_OUT = "";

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

const VISITOR_ROUTES: Route<Visitor>[] = [
  [
    "GET",
    /^\/api\/session$/,
    async (_, { accounts, user }) => {
      const session: Session = {
        user,
        isOpenForSetup: await accounts.isOpenForSetup(),
      };
      return { json: session };
    },
  ],
  [
    "POST",
    /^\/api\/session$/,
    async ({ json }, { accounts }) => {
      const { name, password } = await json();
      return {
        ...DONE,
        cookie: await accounts.signIn(requireName(name), password),
      };
    },
  ],
  [
    "DELETE",
    /^\/api\/session$/,
    async (_, { accounts, sessionToken }) => {
      await accounts.signOut(sessionToken);
      return { ...DONE, cookie: SIGNED_OUT };
    },
  ],
  [
    "POST",
    /^\/api\/accounts$/,
    async ({ json }, { accounts }) => {
      const { name, password, invite } = await json();
      return {
        ...DONE,
        status: 201,
        cookie: await accounts.createAccount(
          requireName(name),
          password,
          invite,
        ),
      };
    },
  ],
  [
    "PUT",
    /^\/api\/password$/,
    async ({ json }, { accounts }) => {
      const { password, invite } = await json();
      return {
        ...DONE,
        cookie: await accounts.resetPassword(invite, password),
      };
    },
  ],
  [
    "POST",
    /^\/api\/invites\/lookup$/,
    async ({ json }, { accounts }) => ({
      json: { name: await accounts.getInvitedName((await json()).invite) },
    }),
  ],
];

const MEMBER_ROUTES: Route<Member>[] = [
  [
    "POST",
    /^\/api\/invites$/,
    async ({ json }, { accounts, user }) => ({
      status: 201,
      json: {
        invite: await accounts.createInvite(
          user,
          (await json()).userId ?? null,
        ),
      },
    }),
  ],
  [
    "GET",
    /^\/api\/people$/,
    async (_, { accounts, user }) => ({
      json: await accounts.listPeople(user),
    }),
  ],
  [
    "PATCH",
    /^\/api\/people\/([\w-]+)$/,
    async ({ params: [id], json }, { accounts, user }) => {
      await accounts.setRemoved(user, id, !!(await json()).removed);
      return DONE;
    },
  ],
];

const DRAWING_ROUTES: Route<DrawingStore>[] = [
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
        json: found(
          await store.create({
            name: requireName(body.name),
            projectId: body.projectId,
            scene: body.scene && requireScene(body.scene),
            fileIds: body.fileIds,
          }),
        ),
      };
    },
  ],
  [
    "GET",
    /^\/api\/drawings\/text$/,
    async (_, store) => ({ json: await store.listTexts() }),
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
      const { name, projectId, isShared, trashed } = await json();
      return {
        json: found(
          await store.change(id, {
            name: name === undefined ? undefined : requireName(name),
            projectId,
            isShared,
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
    async ({ params: [id], json }, store) => {
      const { name, isShared } = await json();
      return {
        json: found(
          await store.changeProject(id, {
            name: name === undefined ? undefined : requireName(name),
            isShared,
          }),
        ),
      };
    },
  ],
  [
    "DELETE",
    /^\/api\/projects\/([\w-]+)$/,
    async ({ params: [id] }, store) => {
      found((await store.deleteProject(id)) || null);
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

/** @returns null if none of the routes match */
const dispatch = <Context>(
  req: IncomingMessage,
  pathname: string,
  routes: Route<Context>[],
  context: Context,
): Promise<Reply> | null => {
  for (const [method, path, handle] of routes) {
    const match = req.method === method && pathname.match(path);
    if (match) {
      const text = () => readText(req);
      return handle(
        {
          params: match.slice(1),
          text,
          json: async () => parseJson(await text()),
        },
        context,
      );
    }
  }
  return null;
};

const requireSameOrigin = (req: IncomingMessage) => {
  const site = req.headers["sec-fetch-site"];
  if (req.method !== "GET" && site && site !== "same-origin") {
    throw new HttpError(403, "Cross-site request");
  }
};

/** @returns a handler that tells whether a request was for the API, and so has
 * been answered */
export const createApi = (
  db: Db,
  accounts: Accounts,
  { isSecure = false } = {},
) => {
  const cookieName = isSecure ? "__Host-session" : "session";

  const readCookie = (req: IncomingMessage) =>
    req.headers.cookie
      ?.split("; ")
      .find((cookie) => cookie.startsWith(`${cookieName}=`))
      ?.slice(cookieName.length + 1) ?? "";

  const toCookie = (token: string) =>
    [
      `${cookieName}=${token}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${token ? SESSION_SECONDS : 0}`,
      ...(isSecure ? ["Secure"] : []),
    ].join("; ");

  const answer = async (req: IncomingMessage, pathname: string) => {
    requireSameOrigin(req);
    const sessionToken = readCookie(req);
    const user = sessionToken ? await accounts.getUser(sessionToken) : null;
    const reply = dispatch(req, pathname, VISITOR_ROUTES, {
      accounts,
      sessionToken,
      user,
    });
    if (reply) {
      return reply;
    }
    if (!user) {
      throw new HttpError(401, "Sign in first");
    }
    return found(
      dispatch(req, pathname, MEMBER_ROUTES, { accounts, user }) ??
        dispatch(req, pathname, DRAWING_ROUTES, new DrawingStore(db, user.id)),
    );
  };

  return async (req: IncomingMessage, res: ServerResponse) => {
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    if (!pathname.startsWith("/api/")) {
      return false;
    }
    let reply: Reply;
    try {
      reply = await answer(req, pathname);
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
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (reply.cookie !== undefined) {
      res.setHeader("Set-Cookie", toCookie(reply.cookie));
    }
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
};
