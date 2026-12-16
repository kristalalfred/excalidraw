import http from "http";

import { handleApiRequest } from "../src/api";
import { openDb } from "../src/db";
import { DrawingStore } from "../src/store";

import type { AddressInfo } from "net";
import type { Db } from "../src/db";
import type { Drawing, DrawingInfo, DrawingList } from "../src/types";

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const scene = (...ids: string[]) => ({
  elements: ids.map((id) => ({ id, text: "å \u0000 ✓" })),
  appState: { viewBackgroundColor: "#fff" },
});

let db: Db;
let server: http.Server;
let base: string;

const call = async <T = any>(method: string, path: string, body?: unknown) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as T };
};

const create = async (name: string, extra = {}) =>
  (await call<DrawingInfo>("POST", "/api/drawings", { name, ...extra })).body;

const list = async () => (await call<DrawingList>("GET", "/api/drawings")).body;

beforeAll(async () => {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  db = await openDb(databaseUrl ? { databaseUrl } : {});
  const store = new DrawingStore(db);
  server = http.createServer((req, res) => handleApiRequest(req, res, store));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(async () => {
  await db.query("truncate drawings, projects, files");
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

    const response = await fetch(`${base}/api/drawings/${id}/thumbnail`);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect((await list()).drawings[0].thumbnailVersion).toBe(3);
  });

  it("rejects bodies a cross-site form could send", async () => {
    const response = await fetch(`${base}/api/drawings`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ name: "Sneaky" }),
    });
    expect(response.status).toBe(415);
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
