import { openDb } from "./db";
import { DrawingStore } from "./store";

export const openStore = async (defaultDataDir: string) => {
  const databaseUrl = process.env.DATABASE_URL;
  return new DrawingStore(
    await openDb(
      databaseUrl
        ? { databaseUrl }
        : { dataDir: process.env.DRAWINGS_DIR || defaultDataDir },
    ),
  );
};
