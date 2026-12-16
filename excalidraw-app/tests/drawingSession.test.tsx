import { Excalidraw } from "@excalidraw/excalidraw";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import {
  act,
  render,
  unmountComponent,
  waitFor,
} from "@excalidraw/excalidraw/tests/test-utils";
import { vi } from "vitest";

import type { OrderedExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore } from "../app-jotai";
import * as api from "../drawings/api";
import { loadDraft } from "../drawings/browserState";
import { DrawingSession, saveStatusAtom } from "../drawings/DrawingSession";
import * as thumbnail from "../drawings/thumbnail";

import { createDrawingData } from "./helpers/drawing";

import type { Drawing, SceneUpdate } from "../../drawings-server/src/types";

const rectangle = (id: string, props = {}) =>
  API.createElement({ type: "rectangle", id, ...props });

const ids = (elements: readonly unknown[]) =>
  (elements as { id: string }[]).map(({ id }) => id).sort();

/** the drawing as the server has it */
let stored: Drawing;
let editor: ExcalidrawImperativeAPI;

const open = async () => {
  const session = await DrawingSession.open("test");
  await render(
    <Excalidraw
      onExcalidrawAPI={(value) => value && (editor = value)}
      initialData={session.scene}
    />,
  );
  session.attach(editor);
  return session;
};

const save = (session: DrawingSession) =>
  session.save(
    editor.getSceneElementsIncludingDeleted() as readonly OrderedExcalidrawElement[],
    editor.getAppState(),
    editor.getFiles(),
    () => {},
  );

const draw = (...elements: ReturnType<typeof rectangle>[]) =>
  act(() =>
    editor.updateScene({
      elements: [...editor.getSceneElementsIncludingDeleted(), ...elements],
    }),
  );

const storeElsewhere = (...elements: unknown[]) => {
  stored = {
    ...stored,
    version: stored.version + 1,
    scene: { ...stored.scene, elements: JSON.parse(JSON.stringify(elements)) },
  };
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(thumbnail, "updateThumbnail").mockResolvedValue();
  stored = createDrawingData({ elements: [rectangle("a")], appState: {} });
  vi.spyOn(api, "getDrawing").mockImplementation(async () =>
    JSON.parse(JSON.stringify(stored)),
  );
  vi.spyOn(api, "getDrawingVersion").mockImplementation(
    async () => stored.version,
  );
  vi.spyOn(api, "saveScene").mockImplementation(
    async (_, { baseVersion, scene }: SceneUpdate) => {
      if (baseVersion !== stored.version) {
        throw new api.ApiError(409, "A newer version exists");
      }
      storeElsewhere(...scene.elements);
      return stored.version;
    },
  );
});

afterEach(() => {
  unmountComponent();
  vi.restoreAllMocks();
});

describe("DrawingSession", () => {
  it("doesn't save a drawing that was only opened", async () => {
    const session = await open();
    save(session);
    act(() => editor.updateScene({ appState: { scrollX: 500 } }));
    save(session);
    await session.settle();

    expect(api.saveScene).not.toHaveBeenCalled();
    expect(session.view?.scrollX).toBe(500);
  });

  it("makes a missing preview when a drawing is opened", async () => {
    const session = await open();
    save(session);
    await session.settle();
    save(session);
    await session.settle();

    expect(thumbnail.updateThumbnail).toHaveBeenCalledTimes(1);
  });

  it("saves changes and clears the draft", async () => {
    const session = await open();
    draw(rectangle("b"));
    save(session);
    expect(ids(loadDraft("test")!.elements)).toEqual(["a", "b"]);
    await session.settle();

    expect(ids(stored.scene.elements)).toEqual(["a", "b"]);
    expect(loadDraft("test")).toBeNull();
    expect(appJotaiStore.get(saveStatusAtom)).toBe("saved");
  });

  it("merges instead of overwriting what was saved elsewhere", async () => {
    const session = await open();
    storeElsewhere(...stored.scene.elements, rectangle("theirs"));
    draw(rectangle("mine"));
    save(session);
    await act(() => session.settle());

    expect(ids(stored.scene.elements)).toEqual(["a", "mine", "theirs"]);
    expect(ids(editor.getSceneElements())).toEqual(["a", "mine", "theirs"]);
  });

  it("takes over a version saved elsewhere, deletions included", async () => {
    const session = await open();
    storeElsewhere(rectangle("b"));
    await act(() => session.refresh());

    expect(ids(editor.getSceneElements())).toEqual(["b"]);
    save(session);
    await session.settle();
    expect(api.saveScene).not.toHaveBeenCalled();
  });

  it("keeps unsaved changes rather than taking over a newer version", async () => {
    const session = await open();
    draw(rectangle("mine"));
    storeElsewhere(rectangle("theirs"));
    await act(() => session.refresh());

    expect(ids(editor.getSceneElements())).toEqual(["a", "mine"]);
  });

  it("retries while the server can't be reached", async () => {
    const session = await open();
    vi.mocked(api.saveScene).mockRejectedValueOnce(new TypeError("offline"));
    draw(rectangle("b"));
    save(session);
    await session.settle();

    expect(appJotaiStore.get(saveStatusAtom)).toBe("failed");
    expect(ids(loadDraft("test")!.elements)).toEqual(["a", "b"]);
    await waitFor(
      () => expect(ids(stored.scene.elements)).toEqual(["a", "b"]),
      { timeout: 5000 },
    );
    await waitFor(() => expect(loadDraft("test")).toBeNull());
  });

  it("recovers a draft that never reached the server", async () => {
    const closed = await open();
    vi.mocked(api.saveScene).mockRejectedValue(new TypeError("offline"));
    draw(rectangle("b"));
    save(closed);
    await closed.settle();
    const draft = localStorage.getItem("excalidraw-draft:test")!;
    unmountComponent();

    storeElsewhere(...stored.scene.elements, rectangle("theirs"));
    localStorage.setItem("excalidraw-draft:test", draft);
    const session = await open();
    expect(ids(editor.getSceneElements())).toEqual(["a", "b", "theirs"]);

    vi.mocked(api.saveScene).mockImplementation(async (_, { scene }) => {
      storeElsewhere(...scene.elements);
      return stored.version;
    });
    save(session);
    await session.settle();
    expect(ids(stored.scene.elements)).toEqual(["a", "b", "theirs"]);
  });
});
