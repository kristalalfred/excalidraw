import fs from "fs";

export type Row = Record<string, any>;

export type Db = {
  query: (sql: string, params?: unknown[]) => Promise<Row[]>;
  close: () => Promise<void>;
};

const SCHEMA = [
  `create table if not exists projects (
    id text primary key,
    name text not null,
    created_at timestamptz not null default now()
  )`,
  `create table if not exists drawings (
    id text primary key,
    name text not null,
    project_id text references projects (id) on delete set null,
    scene text not null,
    file_ids text[] not null default '{}',
    version integer not null default 1,
    thumbnail text,
    thumbnail_version integer,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    trashed_at timestamptz
  )`,
  `create table if not exists files (
    id text primary key,
    data text not null,
    stored_at timestamptz not null default now()
  )`,
];

const connect = async (databaseUrl: string): Promise<Db> => {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (error: Error) => console.error(error));
  return {
    query: async (sql, params) => (await pool.query(sql, params)).rows,
    close: () => pool.end(),
  };
};

const openEmbedded = async (dataDir: string | undefined): Promise<Db> => {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const pglite = await PGlite.create(dataDir);
  return {
    query: async (sql, params) =>
      (await pglite.query<Row>(sql, params as any[])).rows,
    close: () => pglite.close(),
  };
};

export const openDb = async (
  location: { databaseUrl: string } | { dataDir?: string },
): Promise<Db> => {
  const db =
    "databaseUrl" in location
      ? await connect(location.databaseUrl)
      : await openEmbedded(location.dataDir);
  for (const statement of SCHEMA) {
    await db.query(statement);
  }
  return db;
};
