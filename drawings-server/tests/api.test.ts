import http from "http";

import { Accounts } from "../src/accounts";
import { createApi } from "../src/api";
import { openDb } from "../src/db";

import type { AddressInfo } from "net";
import type { Db } from "../src/db";
import type {
  Drawing,
  DrawingInfo,
  DrawingList,
  Person,
  Project,
  Session,
} from "../src/types";

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const scene = (...ids: string[]) => ({
  elements: ids.map((id) => ({ id, text: "å \u0000 ✓" })),
  appState: { viewBackgroundColor: "#fff" },
});

let db: Db;
let handle: ReturnType<typeof createApi>;
let server: http.Server;
let base: string;

const PASSWORD = "correct horse";
const SETUP_CODE = "setup-code";

/** A browser, with the session cookie it was given */
class Client {
  cookie = "";

  call = async <T = any>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        Cookie: this.cookie,
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const cookie = response.headers.get("set-cookie");
    if (cookie) {
      this.cookie = cookie.split(";")[0];
    }
    const type = response.headers.get("content-type");
    return {
      status: response.status,
      type,
      body: (type === "application/json" ? await response.json() : null) as T,
    };
  };

  join = (name: string, invite?: string, password = PASSWORD) =>
    this.call("POST", "/api/accounts", { name, password, invite });

  signIn = (name: string, password = PASSWORD) =>
    this.call("POST", "/api/session", { name, password });

  invite = async (userId?: string) =>
    (await this.call("POST", "/api/invites", { userId })).body.invite;

  user = async () =>
    (await this.call<Session>("GET", "/api/session")).body.user;
}

let owner: Client;

const call: Client["call"] = (...args) => owner.call(...args);

const addMember = async (name: string) => {
  const client = new Client();
  expect((await client.join(name, await owner.invite())).status).toBe(201);
  return client;
};

const create = async (name: string, extra = {}) =>
  (await call<DrawingInfo>("POST", "/api/drawings", { name, ...extra })).body;

const list = async () => (await call<DrawingList>("GET", "/api/drawings")).body;

beforeAll(async () => {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  db = await openDb(databaseUrl ? { databaseUrl } : {});
  server = http.createServer((req, res) => handle(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(async () => {
  await db.query(
    "truncate drawings, projects, files, invites, sessions, users",
  );
  handle = createApi(db, new Accounts(db, SETUP_CODE));
  owner = new Client();
  await owner.join("Owner", SETUP_CODE);
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await db.close();
});

describe("drawings API", () => {
  it("stores drawings and lists the latest edited first", async () => {
    const first = await create("First", { scene: scene("a") });
    await create("Second");
    await call("PUT", `/api/drawings/${first.id}/scene`, {
      baseVersion: 1,
      scene: scene("a", "b"),
      fileIds: [],
    });

    expect((await list()).drawings.map(({ name }) => name)).toEqual([
      "First",
      "Second",
    ]);
    const { body } = await call<Drawing>("GET", `/api/drawings/${first.id}`);
    expect(body.version).toBe(2);
    expect(body.scene).toEqual(scene("a", "b"));
  });

  it("lists what is written in the drawings one can open", async () => {
    const { id } = await create("Flow", {
      scene: {
        elements: [
          { text: "Player\nstarts", originalText: "Player starts" },
          { text: "Gone", isDeleted: true },
          { type: "rectangle" },
          { type: "frame", name: "Start-up \u0000" },
        ],
        appState: {},
      },
    });
    const texts = await call("GET", "/api/drawings/text");
    expect(texts.body).toEqual([
      { id, text: "Player starts\nStart-up \u0000" },
    ]);

    const member = await addMember("Member");
    expect((await member.call("GET", "/api/drawings/text")).body).toEqual([]);
  });

  it("refuses a save based on an outdated version", async () => {
    const { id } = await create("Shared", { scene: scene("a") });
    const save = (...ids: string[]) =>
      call("PUT", `/api/drawings/${id}/scene`, {
        baseVersion: 1,
        scene: scene(...ids),
        fileIds: [],
      });

    expect((await save("a", "b")).status).toBe(200);
    expect((await save("c")).status).toBe(409);
    const { body } = await call<Drawing>("GET", `/api/drawings/${id}`);
    expect(body.scene).toEqual(scene("a", "b"));
  });

  it("only deletes drawings that are in the trash", async () => {
    const { id } = await create("Old");

    expect((await call("DELETE", `/api/drawings/${id}`)).status).toBe(404);
    await call("PATCH", `/api/drawings/${id}`, { trashed: true });
    expect((await list()).drawings[0].trashedAt).not.toBeNull();
    expect((await call("DELETE", `/api/drawings/${id}`)).status).toBe(200);
    expect((await list()).drawings).toEqual([]);
  });

  it("keeps the drawings of a deleted project", async () => {
    const project = (await call("POST", "/api/projects", { name: "Work" }))
      .body;
    const { id } = await create("Plan", { projectId: project.id });

    await call("DELETE", `/api/projects/${project.id}`);

    const { projects, drawings } = await list();
    expect(projects).toEqual([]);
    expect(drawings).toEqual([
      expect.objectContaining({ id, projectId: null }),
    ]);
  });

  it("drops an image once no drawing uses it", async () => {
    const image = { id: "img", dataURL: PIXEL };
    await call("PUT", "/api/files/img", image);
    const original = await create("With image", { fileIds: ["img"] });
    const copy = (
      await call<DrawingInfo>(
        "POST",
        `/api/drawings/${original.id}/duplicate`,
        {
          name: "Copy",
        },
      )
    ).body;
    await db.query("update files set stored_at = now() - interval '2 days'");

    const remove = async (id: string) => {
      await call("PATCH", `/api/drawings/${id}`, { trashed: true });
      await call("DELETE", `/api/drawings/${id}`);
    };
    await remove(original.id);
    expect((await call("GET", "/api/files/img")).body).toEqual(image);
    await remove(copy.id);
    expect((await call("GET", "/api/files/img")).status).toBe(404);
  });

  it("doesn't let an older thumbnail replace a newer one", async () => {
    const { id } = await create("Pic");
    const put = (version: number, image: string | null) =>
      call("PUT", `/api/drawings/${id}/thumbnail`, { version, image });

    await put(3, PIXEL);
    await put(2, null);

    expect((await call("GET", `/api/drawings/${id}/thumbnail`)).type).toBe(
      "image/png",
    );
    expect((await list()).drawings[0].thumbnailVersion).toBe(3);
  });

  it("rejects bodies a cross-site form could send", async () => {
    const send = (headers: Record<string, string>) =>
      call("POST", "/api/drawings", { name: "Sneaky" }, headers);

    expect((await send({ "Content-Type": "text/plain" })).status).toBe(415);
    expect((await send({ "Sec-Fetch-Site": "same-site" })).status).toBe(403);
    expect((await list()).drawings).toEqual([]);
  });

  it("rejects nameless drawings and broken scenes", async () => {
    expect((await call("POST", "/api/drawings", { name: " " })).status).toBe(
      400,
    );
    expect(
      (await call("POST", "/api/drawings", { name: "x", scene: {} })).status,
    ).toBe(400);
  });
});

describe("accounts", () => {
  it("need an invite, which works once", async () => {
    expect((await new Client().join("Stranger")).status).toBe(403);
    expect((await new Client().join("Stranger", SETUP_CODE)).status).toBe(403);
    expect((await new Client().join("Stranger", "guess")).status).toBe(403);

    const invite = await owner.invite();
    const member = new Client();
    expect((await member.join("Ada", invite)).status).toBe(201);
    expect(await member.user()).toMatchObject({ name: "Ada", isOwner: false });
    expect((await new Client().join("Eve", invite)).status).toBe(403);
  });

  it("keep an invite usable when the name is taken or the password short", async () => {
    const invite = await owner.invite();
    const client = new Client();

    expect((await client.join("owner", invite)).status).toBe(409);
    expect((await client.join("Ada", invite, "short")).status).toBe(400);
    expect((await client.join("Ada", invite)).status).toBe(201);
  });

  it("let nobody in without signing in", async () => {
    const { id } = await create("Secret", { scene: scene("a") });
    const stranger = new Client();
    for (const [method, path] of [
      ["GET", "/api/drawings"],
      ["GET", `/api/drawings/${id}`],
      ["GET", `/api/drawings/${id}/thumbnail`],
      ["GET", "/api/files/img"],
      ["GET", "/api/people"],
      ["DELETE", `/api/drawings/${id}`],
    ]) {
      expect((await stranger.call(method, path)).status).toBe(401);
    }
    expect((await stranger.call("POST", "/api/invites", {})).status).toBe(401);
  });

  it("sign in with the right password only, and out", async () => {
    const client = new Client();
    expect((await client.signIn("Owner", "wrong password")).status).toBe(401);
    expect((await client.signIn("Nobody")).status).toBe(401);
    expect((await client.signIn("OWNER")).status).toBe(200);
    expect(await client.user()).toMatchObject({ name: "Owner", isOwner: true });

    const { cookie } = client;
    await client.call("DELETE", "/api/session");
    client.cookie = cookie;
    expect(await client.user()).toBeNull();
  });

  it("stop guessing after ten attempts", async () => {
    const client = new Client();
    for (let i = 0; i < 10; i++) {
      expect((await client.signIn("Owner", `guess number ${i}`)).status).toBe(
        401,
      );
    }
    expect((await client.signIn("Owner")).status).toBe(429);
  });

  it("are managed by the owner", async () => {
    const ada = await addMember("Ada");
    const id = (await ada.user())!.id;
    const ownerId = (await owner.user())!.id;

    expect((await ada.call("POST", "/api/invites", {})).status).toBe(403);
    expect(
      (await ada.call("POST", "/api/invites", { userId: ownerId })).status,
    ).toBe(403);
    expect((await ada.call("GET", "/api/people")).status).toBe(403);
    expect(
      (await ada.call("PATCH", `/api/people/${ownerId}`, { removed: true }))
        .status,
    ).toBe(403);

    const setRemoved = (removed: boolean) =>
      call("PATCH", `/api/people/${id}`, { removed });
    await setRemoved(true);
    expect(await ada.user()).toBeNull();
    expect((await ada.signIn("Ada")).status).toBe(401);
    expect((await call<Person[]>("GET", "/api/people")).body).toEqual([
      expect.objectContaining({ name: "Owner", removed: false }),
      expect.objectContaining({ name: "Ada", removed: true }),
    ]);
    await setRemoved(false);
    expect((await ada.signIn("Ada")).status).toBe(200);
  });

  it("get a new password through a link, which ends other sessions", async () => {
    const ada = await addMember("Ada");
    const invite = await owner.invite((await ada.user())!.id);
    const elsewhere = new Client();

    expect(
      (await elsewhere.call("POST", "/api/invites/lookup", { invite })).body,
    ).toEqual({ name: "Ada" });
    expect((await elsewhere.join("Eve", invite)).status).toBe(403);
    const reset = { invite, password: "another password" };
    expect((await elsewhere.call("PUT", "/api/password", reset)).status).toBe(
      200,
    );
    expect(await elsewhere.user()).toMatchObject({ name: "Ada" });
    expect(await ada.user()).toBeNull();
    expect((await ada.call("PUT", "/api/password", reset)).status).toBe(403);
    expect((await ada.signIn("Ada")).status).toBe(401);
  });

  it("give the first account the drawings from before", async () => {
    const { id } = await create("Old");
    await db.query("update drawings set owner_id = null");
    await db.query("delete from users");
    const first = new Client();
    await first.join("First", SETUP_CODE);

    expect((await first.call("GET", `/api/drawings/${id}`)).status).toBe(200);
  });
});

describe("sharing", () => {
  const createProject = async (client: Client, name: string) =>
    (await client.call<Project>("POST", "/api/projects", { name })).body;

  const listOf = async (client: Client) =>
    (await client.call<DrawingList>("GET", "/api/drawings")).body;

  it("keeps everything outside shared projects private", async () => {
    const ada = await addMember("Ada");
    const project = await createProject(owner, "Plans");
    const { id } = await create("Secret", {
      projectId: project.id,
      scene: scene("a"),
      fileIds: ["img"],
    });
    await call("PUT", "/api/files/img", { dataURL: PIXEL });
    await call("PUT", `/api/drawings/${id}/thumbnail`, {
      version: 1,
      image: PIXEL,
    });

    expect(await listOf(ada)).toEqual({ projects: [], drawings: [] });
    const attempts: [string, string, unknown?][] = [
      ["GET", `/api/drawings/${id}`],
      ["GET", `/api/drawings/${id}/version`],
      ["GET", `/api/drawings/${id}/thumbnail`],
      ["GET", "/api/files/img"],
      ["PATCH", `/api/drawings/${id}`, { name: "Mine" }],
      [
        "PUT",
        `/api/drawings/${id}/scene`,
        { baseVersion: 1, scene: scene(), fileIds: [] },
      ],
      ["POST", `/api/drawings/${id}/duplicate`, { name: "Copy" }],
      ["PATCH", `/api/projects/${project.id}`, { isShared: true }],
      ["DELETE", `/api/projects/${project.id}`],
      ["POST", "/api/drawings", { name: "In", projectId: project.id }],
    ];
    for (const [method, path, body] of attempts) {
      expect((await ada.call(method, path, body)).status).toBe(404);
    }
    await ada.call("PUT", `/api/drawings/${id}/thumbnail`, {
      version: 9,
      image: null,
    });
    await ada.call("PUT", "/api/files/img", { dataURL: "changed" });

    expect((await list()).drawings).toEqual([
      expect.objectContaining({ name: "Secret", thumbnailVersion: 1 }),
    ]);
    expect((await call("GET", "/api/files/img")).body).toEqual({
      dataURL: PIXEL,
    });
  });

  it("opens a shared project to everyone", async () => {
    const ada = await addMember("Ada");
    const project = await createProject(owner, "Team");
    await call("PATCH", `/api/projects/${project.id}`, { isShared: true });
    const { id } = await create("Plan", {
      projectId: project.id,
      fileIds: ["img"],
    });
    await call("PUT", "/api/files/img", { dataURL: PIXEL });

    expect((await listOf(ada)).projects).toEqual([
      { id: project.id, name: "Team", isShared: true, isMine: false },
    ]);
    expect((await ada.call("GET", "/api/files/img")).status).toBe(200);
    expect(
      (
        await ada.call("PUT", `/api/drawings/${id}/scene`, {
          baseVersion: 1,
          scene: scene("ada"),
          fileIds: [],
        })
      ).status,
    ).toBe(200);
    await ada.call("PATCH", `/api/drawings/${id}`, { trashed: true });
    expect((await listOf(ada)).drawings[0].canManage).toBe(false);
    expect((await ada.call("DELETE", `/api/drawings/${id}`)).status).toBe(404);
    expect(
      (await ada.call("DELETE", `/api/projects/${project.id}`)).status,
    ).toBe(404);
  });

  it("leaves people their own drawings when a project stops being shared", async () => {
    const ada = await addMember("Ada");
    const project = await createProject(owner, "Team");
    const share = (isShared: boolean) =>
      call("PATCH", `/api/projects/${project.id}`, { isShared });
    await share(true);
    const { id } = (
      await ada.call<DrawingInfo>("POST", "/api/drawings", {
        name: "Ada's",
        projectId: project.id,
      })
    ).body;
    await share(false);

    expect((await ada.call("GET", `/api/drawings/${id}`)).status).toBe(200);
    expect((await call("GET", `/api/drawings/${id}`)).status).toBe(200);
    expect((await listOf(ada)).projects).toEqual([]);
    const copy = await ada.call("POST", `/api/drawings/${id}/duplicate`, {
      name: "Copy",
    });
    expect(copy.body.projectId).toBeNull();
  });

  it("opens one drawing to everyone without opening its project", async () => {
    const ada = await addMember("Ada");
    const project = await createProject(owner, "Plans");
    const { id } = await create("Plan", { projectId: project.id });
    await create("Secret", { projectId: project.id });
    const change = (client: Client, changes: object) =>
      client.call("PATCH", `/api/drawings/${id}`, changes);

    expect((await change(ada, { isShared: true })).status).toBe(404);
    expect((await change(owner, { isShared: true })).body).toMatchObject({
      isShared: true,
      projectId: project.id,
    });
    expect(await listOf(ada)).toEqual({
      projects: [],
      drawings: [
        expect.objectContaining({
          name: "Plan",
          projectId: null,
          canManage: false,
        }),
      ],
    });

    const theirs = await createProject(ada, "Ada's");
    expect((await change(ada, { isShared: false })).status).toBe(404);
    expect((await change(ada, { projectId: theirs.id })).status).toBe(404);

    await change(owner, { isShared: false });
    expect((await ada.call("GET", `/api/drawings/${id}`)).status).toBe(404);
  });

  it("keeps every drawing with everyone when a shared project is deleted", async () => {
    const ada = await addMember("Ada");
    const project = await createProject(owner, "Team");
    await call("PATCH", `/api/projects/${project.id}`, { isShared: true });
    await create("Owner's", { projectId: project.id });
    await ada.call("POST", "/api/drawings", {
      name: "Ada's",
      projectId: project.id,
    });
    await call("DELETE", `/api/projects/${project.id}`);

    for (const client of [owner, ada]) {
      const { projects, drawings } = await listOf(client);
      expect(projects).toEqual([]);
      expect(drawings.map(({ name }) => name).sort()).toEqual([
        "Ada's",
        "Owner's",
      ]);
      expect(drawings.map(({ projectId }) => projectId)).toEqual([null, null]);
    }
  });

  it("keeps drawings private when a private project is deleted", async () => {
    const ada = await addMember("Ada");
    const project = await createProject(owner, "Plans");
    await create("Plan", { projectId: project.id });
    await call("DELETE", `/api/projects/${project.id}`);

    expect((await list()).drawings).toHaveLength(1);
    expect((await listOf(ada)).drawings).toEqual([]);
  });

  it("keeps someone else's drawing when taking it out of a shared project", async () => {
    const ada = await addMember("Ada");
    const project = await createProject(owner, "Team");
    await call("PATCH", `/api/projects/${project.id}`, { isShared: true });
    const { id } = (
      await ada.call<DrawingInfo>("POST", "/api/drawings", {
        name: "Ada's",
        projectId: project.id,
      })
    ).body;
    await call("PATCH", `/api/drawings/${id}`, { projectId: null });

    expect((await call("GET", `/api/drawings/${id}`)).status).toBe(200);
  });
});
