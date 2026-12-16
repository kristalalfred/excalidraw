import { Excalidraw } from "@excalidraw/excalidraw";
import { Keyboard } from "@excalidraw/excalidraw/tests/helpers/ui";
import {
  act,
  render,
  unmountComponent,
} from "@excalidraw/excalidraw/tests/test-utils";

import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
} from "@excalidraw/element/types";

import { getEditorTools } from "../do/editorTools";

import type { ToolHandlers } from "../do/types";

const { h } = window;

let tools: ToolHandlers;

const run = async (name: string, input: object) => {
  let output: any;
  await act(async () => {
    output = await tools[name](input);
  });
  return output;
};

const draw = async (...elements: object[]) => {
  const output: string = await run("draw", { elements });
  return output.split("\n").map((line) => JSON.parse(line));
};

const drawn = () => h.elements.filter(({ isDeleted }) => !isDeleted);

const get = <T extends ExcalidrawElement>(id: string) =>
  h.elements.find((element) => element.id === id) as T;

const undo = () => Keyboard.undo();

const getEnd = ({ x, y, points }: ExcalidrawArrowElement) => {
  const [dx, dy] = points[points.length - 1];
  return [x + dx, y + dy];
};

const FLOW = [
  { type: "rectangle", id: "a", x: 0, y: 0, text: "Play" },
  { type: "ellipse", id: "b", x: 400, y: 0, text: "Load" },
  { type: "arrow", start: "a", end: "b", text: "then" },
];

describe("tools for the open drawing", () => {
  beforeEach(async () => {
    await render(<Excalidraw handleKeyboardGlobally />);
    tools = getEditorTools({
      app: h.app,
      actionManager: h.app.actionManager,
      getCommands: () => [],
    });
  });

  afterEach(() => unmountComponent());

  it.each([false, true])(
    "attaches arrows, which then follow (elbowed: %s)",
    async (elbowed) => {
      const [a, b, arrow] = await draw(...FLOW.slice(0, 2), {
        ...FLOW[2],
        elbowed,
      });
      expect(arrow).toMatchObject({ start: a.id, end: b.id, text: "then" });
      const [x] = getEnd(get(arrow.id));
      expect(x).toBeGreaterThan(350);
      expect(x).toBeLessThanOrEqual(400);

      await run("change_elements", { changes: [{ id: b.id, x: 600, y: 50 }] });
      expect(get(b.id)).toMatchObject({ x: 600, y: 50 });
      const [movedX] = getEnd(get(arrow.id));
      expect(movedX).toBeGreaterThan(550);
      expect(movedX).toBeLessThanOrEqual(600);
      expect(get<ExcalidrawArrowElement>(arrow.id).endBinding?.elementId).toBe(
        b.id,
      );
    },
  );

  it("attaches arrows to what was drawn before, and detaches them", async () => {
    const [a, b] = await draw(...FLOW.slice(0, 2));
    const [arrow] = await draw({ type: "arrow", start: a.id, end: b.id });
    expect(arrow).toMatchObject({ start: a.id, end: b.id });

    await run("change_elements", { changes: [{ id: arrow.id, end: null }] });
    const { startBinding, endBinding } = get<ExcalidrawArrowElement>(arrow.id);
    expect(startBinding?.elementId).toBe(a.id);
    expect(endBinding).toBeNull();
  });

  it("makes each call one step to undo", async () => {
    const [a] = await draw(...FLOW);
    await run("change_elements", {
      changes: [
        { id: a.id, strokeColor: "#e03131", text: "Start", width: 300 },
      ],
    });
    expect(get(a.id)).toMatchObject({ strokeColor: "#e03131", width: 300 });

    undo();
    expect(get(a.id)).toMatchObject({ strokeColor: "#1e1e1e", width: 200 });
    expect(await run("read_elements", { ids: [a.id] })).toContain("Play");

    undo();
    expect(drawn()).toEqual([]);

    Keyboard.redo();
    expect(drawn().length).toBe(6);
  });

  it("changes nothing when a part of a call fails", async () => {
    const [a] = await draw(FLOW[0]);
    await expect(
      draw(FLOW[1], { type: "arrow", start: "b", end: "nowhere" }),
    ).rejects.toThrow();
    await expect(
      run("change_elements", {
        changes: [
          { id: a.id, x: 900 },
          { id: "nowhere", x: 0 },
        ],
      }),
    ).rejects.toThrow("no element");
    expect(drawn().length).toBe(2);
    expect(get(a.id).x).toBe(0);
  });

  it("adds, changes and removes labels", async () => {
    const [box] = await draw({ type: "diamond", x: 0, y: 0 });
    const setText = async (text: string) =>
      JSON.parse(
        await run("change_elements", { changes: [{ id: box.id, text }] }),
      ).text;

    expect(await setText("Ready?")).toBe("Ready?");
    expect(await setText("Done?")).toBe("Done?");
    expect(await setText("")).toBeUndefined();
    expect(drawn().length).toBe(1);
  });

  it("sizes frames around what they're given, old or new", async () => {
    const [a] = await draw(FLOW[0]);
    const [, frame] = await draw(
      { type: "rectangle", id: "new", x: 300, y: 200, width: 100, height: 50 },
      { type: "frame", text: "Group", children: [a.id, "new"] },
    );
    expect(frame).toMatchObject({ text: "Group", x: -40, y: -40, width: 480 });
    expect(get(a.id).frameId).toBe(frame.id);
  });

  it("draws lines, strokes, notes and text", async () => {
    const points = [
      [10, 20],
      [60, 20],
      [60, 90],
    ];
    const [line, stroke, note, text] = await draw(
      { type: "line", points },
      { type: "freedraw", points },
      { type: "stickynote", x: 200, y: 0, text: "Remember" },
      { type: "text", x: 0, y: 200, text: "Title", fontSize: 36 },
    );
    expect(line.points).toEqual(points);
    expect(stroke).toMatchObject({ x: 10, y: 20, width: 50, height: 70 });
    expect(note.text).toBe("Remember");
    expect(text).toMatchObject({ text: "Title", fontSize: 36 });
  });

  it("deletes elements with their labels", async () => {
    const [a, b] = await draw(...FLOW);
    await run("delete_elements", { ids: [a.id] });
    expect(get(a.id).isDeleted).toBe(true);
    expect(get(b.id).isDeleted).toBe(false);
    expect(await run("read_elements", {})).not.toContain("Play");
  });

  it("doesn't draw in view mode", async () => {
    act(() => h.setState({ viewModeEnabled: true }));
    await expect(draw(FLOW[0])).rejects.toThrow("view mode");
    expect(drawn()).toEqual([]);
  });

  it("switches tools and sets the style for what's drawn next", async () => {
    await run("choose_tool", { tool: "ellipse", keep: true });
    await run("set_style", {
      strokeColor: "#2f9e44",
      strokeWidth: 4,
      endArrowhead: "none",
      canvasColor: "#fffce8",
    });
    expect(h.state.activeTool).toMatchObject({ type: "ellipse", locked: true });
    expect(h.state).toMatchObject({
      currentItemStrokeColor: "#2f9e44",
      currentItemStrokeWidthKey: "bold",
      currentItemEndArrowhead: null,
      viewBackgroundColor: "#fffce8",
    });
  });
});
