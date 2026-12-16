import { Accounts } from "./accounts";
import { createApi } from "./api";
import { openDb } from "./db";

export const openApi = async (
  defaultDataDir: string,
  { isPublic }: { isPublic: boolean },
) => {
  const { DATABASE_URL, DRAWINGS_DIR, SETUP_CODE, APP_URL } = process.env;
  const db = await openDb(
    DATABASE_URL
      ? { databaseUrl: DATABASE_URL }
      : { dataDir: DRAWINGS_DIR || defaultDataDir },
  );
  const accounts = new Accounts(db, SETUP_CODE);
  if (isPublic && (await accounts.isOpenForSetup())) {
    throw new Error("Set SETUP_CODE: anyone could create the owner's account");
  }
  return createApi(db, accounts, {
    isSecure: !!APP_URL?.startsWith("https:"),
  });
};
