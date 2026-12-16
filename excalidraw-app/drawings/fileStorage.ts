import type { FileId } from "@excalidraw/element/types";
import type { BinaryFileData } from "@excalidraw/excalidraw/types";

import { FileManager } from "../data/FileManager";
import { FileStatusStore } from "../data/fileStatusStore";

import { getFile, saveFile } from "./api";

export const fileStorage = new FileManager({
  onFileStatusChange: FileStatusStore.updateStatuses.bind(FileStatusStore),
  async getFiles(ids) {
    const loadedFiles: BinaryFileData[] = [];
    const erroredFiles = new Map<FileId, true>();
    await Promise.all(
      ids.map(async (id) => {
        try {
          loadedFiles.push(await getFile<BinaryFileData>(id));
        } catch (error) {
          console.error(error);
          erroredFiles.set(id, true);
        }
      }),
    );
    return { loadedFiles, erroredFiles };
  },
  async saveFiles({ addedFiles }) {
    const savedFiles = new Map<FileId, BinaryFileData>();
    const erroredFiles = new Map<FileId, BinaryFileData>();
    await Promise.all(
      [...addedFiles].map(async ([id, file]) => {
        try {
          await saveFile(id, file);
          savedFiles.set(id, file);
        } catch (error) {
          console.error(error);
          erroredFiles.set(id, file);
        }
      }),
    );
    return { savedFiles, erroredFiles };
  },
});
