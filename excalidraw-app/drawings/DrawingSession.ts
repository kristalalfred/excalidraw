import { CaptureUpdateAction, reconcileElements } from "@excalidraw/excalidraw";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";

import type { RemoteExcalidrawElement } from "@excalidraw/excalidraw/data/reconcile";
import type { OrderedExcalidrawElement } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

import { appJotaiStore, atom } from "../app-jotai";

import { ApiError, getDrawing, getDrawingVersion, saveScene } from "./api";
import {
  clearDraft,
  loadDraft,
  loadView,
  saveDraft,
  saveView,
} from "./browserState";
import { fileStorage } from "./fileStorage";
import {
  getFileIds,
  getSceneKey,
  restoreScene,
  toScene,
  toStoredScene,
} from "./scene";
import { updateThumbnail } from "./thumbnail";

import type { Drawing, DrawingInfo } from "../../drawings-server/src/types";
import type { Scene } from "./scene";

const RETRY_DELAY = 3000;
const THUMBNAIL_DELAY = 4000;

type Change = {
  key: string;
  scene: Scene;
  files: BinaryFiles;
  onFilesSaved: () => void;
};

export const saveStatusAtom = atom<
  "saved" | "saving" | "failed" | "signed-out"
>("saved");

const merge = (
  local: readonly OrderedExcalidrawElement[],
  remote: Scene,
  appState: AppState,
) =>
  reconcileElements(
    local,
    remote.elements as readonly RemoteExcalidrawElement[],
    appState,
  );

export class DrawingSession {
  readonly info: DrawingInfo;
  /** called with scenes that come from elsewhere, e.g. to load their images */
  onRemoteScene: ((scene: Scene) => void) | null = null;

  private editor: ExcalidrawImperativeAPI | null = null;
  private version: number;
  private savedKey: string | null;
  private latest: Scene;
  private change: Change | null = null;
  private upload: Promise<void> | null = null;
  private isDraftStored = true;
  private retryTimer = 0;
  private thumbnailTimer = 0;
  private makeThumbnail: (() => Promise<void>) | null = null;
  private isThumbnailOutdated: boolean;

  constructor({ scene: stored, ...info }: Drawing) {
    this.info = info;
    this.version = info.version;
    this.isThumbnailOutdated = info.thumbnailVersion !== info.version;

    const scene = restoreScene(stored);
    const draft = loadDraft(info.id);
    if (!draft) {
      this.latest = scene;
      this.savedKey = getSceneKey(scene);
      return;
    }
    const unsaved = restoreScene(draft);
    this.latest =
      draft.version === info.version
        ? unsaved
        : toScene(
            merge(unsaved.elements, scene, {
              ...getDefaultAppState(),
              offsetLeft: 0,
              offsetTop: 0,
              width: 0,
              height: 0,
            }),
            unsaved.appState,
          );
    this.savedKey = null;
  }

  static open = async (id: string) => new DrawingSession(await getDrawing(id));

  attach(editor: ExcalidrawImperativeAPI) {
    this.editor = editor;
  }

  get scene() {
    return this.latest;
  }

  get view() {
    return loadView(this.info.id);
  }

  get hasUnprotectedChanges() {
    return !!this.change && !this.isDraftStored;
  }

  save(
    elements: readonly OrderedExcalidrawElement[],
    appState: AppState,
    files: BinaryFiles,
    onFilesSaved: () => void,
  ) {
    saveView(this.info.id, appState);

    const scene = toScene(elements, appState);
    const key = getSceneKey(scene);
    const hasNewImages = getFileIds(scene.elements).some(
      (id) => files[id] && !fileStorage.isFileSavedOrBeingSaved(files[id]),
    );
    if (key === (this.change?.key ?? this.savedKey) && !hasNewImages) {
      if (this.isThumbnailOutdated && !this.change && scene.elements.length) {
        this.scheduleThumbnail(scene, files);
      }
      return;
    }
    this.latest = scene;
    this.change = { key, scene, files, onFilesSaved };
    this.storeDraft();
    this.startUpload();
  }

  /** Takes over a newer version saved elsewhere, unless there are changes here
   * (saving those merges the two) */
  async refresh() {
    const { editor } = this;
    const hasChanges = () =>
      !editor ||
      getSceneKey(
        toScene(
          editor.getSceneElementsIncludingDeleted(),
          editor.getAppState(),
        ),
      ) !== this.savedKey;

    if (
      hasChanges() ||
      (await getDrawingVersion(this.info.id)) === this.version
    ) {
      return;
    }
    const { scene: stored, version } = await getDrawing(this.info.id);
    if (hasChanges()) {
      return;
    }
    const scene = restoreScene(stored);
    this.version = version;
    this.latest = scene;
    this.savedKey = getSceneKey(scene);
    editor!.updateScene({
      ...scene,
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    this.onRemoteScene?.(scene);
  }

  /** Resolves once everything that can be saved is */
  async settle() {
    await this.upload;
    await this.makeThumbnail?.();
  }

  private storeDraft() {
    this.isDraftStored = saveDraft(this.info.id, {
      ...toStoredScene(this.latest),
      version: this.version,
    });
  }

  private startUpload = () => {
    window.clearTimeout(this.retryTimer);
    this.upload ??= this.uploadChanges().finally(() => {
      this.upload = null;
    });
  };

  private async uploadChanges() {
    appJotaiStore.set(saveStatusAtom, "saving");
    while (this.change) {
      try {
        await this.uploadChange(this.change);
      } catch (error) {
        console.error(error);
        appJotaiStore.set(
          saveStatusAtom,
          error instanceof ApiError && error.status === 401
            ? "signed-out"
            : "failed",
        );
        this.retryTimer = window.setTimeout(this.startUpload, RETRY_DELAY);
        return;
      }
    }
    appJotaiStore.set(saveStatusAtom, "saved");
  }

  private async uploadChange(change: Change) {
    const { scene, files } = change;
    const { erroredFiles } = await fileStorage.saveFiles({
      elements: scene.elements,
      files,
    });
    if (erroredFiles.size) {
      throw new Error("Some images couldn't be saved");
    }
    change.onFilesSaved();

    try {
      this.version = await saveScene(this.info.id, {
        baseVersion: this.version,
        scene: toStoredScene(scene),
        fileIds: getFileIds(scene.elements),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        return this.mergeRemoteVersion();
      }
      throw error;
    }

    this.savedKey = change.key;
    if (this.change === change) {
      this.change = null;
      clearDraft(this.info.id);
    } else {
      this.storeDraft();
    }
    this.scheduleThumbnail(scene, files);
  }

  private async mergeRemoteVersion() {
    const { scene: stored, version } = await getDrawing(this.info.id);
    const remote = restoreScene(stored);
    const { editor } = this;
    if (!editor || !this.change) {
      throw new Error("The editor isn't ready to merge a newer version");
    }
    const appState = editor.getAppState();
    const elements = merge(
      editor.getSceneElementsIncludingDeleted(),
      remote,
      appState,
    );
    const scene = toScene(elements, appState);

    this.version = version;
    this.latest = scene;
    this.change = { ...this.change, scene, key: getSceneKey(scene) };
    this.storeDraft();

    editor.updateScene({
      elements,
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    this.onRemoteScene?.(scene);
  }

  private scheduleThumbnail(scene: Scene, files: BinaryFiles) {
    const drawing = { id: this.info.id, version: this.version };
    window.clearTimeout(this.thumbnailTimer);
    this.makeThumbnail = async () => {
      window.clearTimeout(this.thumbnailTimer);
      this.makeThumbnail = null;
      this.isThumbnailOutdated = false;
      try {
        await updateThumbnail(drawing, scene, files);
      } catch (error) {
        console.error(error);
      }
    };
    this.thumbnailTimer = window.setTimeout(
      this.makeThumbnail,
      THUMBNAIL_DELAY,
    );
  }
}
