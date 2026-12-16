import { randomBytes } from "crypto";

import type { Db, Row } from "./db";
import type {
  Drawing,
  DrawingChanges,
  DrawingInfo,
  DrawingList,
  NewDrawing,
  Project,
  SceneUpdate,
} from "./types";

const INFO_COLUMNS =
  "id, name, project_id, version, updated_at, trashed_at, thumbnail_version";

const newId = () => randomBytes(9).toString("base64url");

const toInfo = (row: Row): DrawingInfo => ({
  id: row.id,
  name: row.name,
  projectId: row.project_id,
  version: row.version,
  updatedAt: new Date(row.updated_at).toISOString(),
  trashedAt: row.trashed_at && new Date(row.trashed_at).toISOString(),
  thumbnailVersion: row.thumbnail_version,
});

export class DrawingStore {
  constructor(private db: Db) {}

  async list(): Promise<DrawingList> {
    const [projects, drawings] = await Promise.all([
      this.db.query("select id, name from projects order by lower(name)"),
      this.db.query(
        `select ${INFO_COLUMNS} from drawings order by updated_at desc`,
      ),
    ]);
    return {
      projects: projects as Project[],
      drawings: drawings.map(toInfo),
    };
  }

  async create(drawing: NewDrawing): Promise<DrawingInfo> {
    const [row] = await this.db.query(
      `insert into drawings (id, name, project_id, scene, file_ids)
       values ($1, $2, $3, $4, $5) returning ${INFO_COLUMNS}`,
      [
        newId(),
        drawing.name,
        drawing.projectId ?? null,
        JSON.stringify(drawing.scene ?? { elements: [], appState: {} }),
        drawing.fileIds ?? [],
      ],
    );
    return toInfo(row);
  }

  async get(id: string): Promise<Drawing | null> {
    const [row] = await this.db.query(
      `select ${INFO_COLUMNS}, scene from drawings where id = $1`,
      [id],
    );
    return row ? { ...toInfo(row), scene: JSON.parse(row.scene) } : null;
  }

  async getVersion(id: string): Promise<number | null> {
    const [row] = await this.db.query(
      "select version from drawings where id = $1",
      [id],
    );
    return row?.version ?? null;
  }

  /** @returns the new version, or null if `baseVersion` isn't the latest */
  async saveScene(id: string, update: SceneUpdate): Promise<number | null> {
    const [row] = await this.db.query(
      `update drawings
       set scene = $2, file_ids = $3, version = version + 1, updated_at = now()
       where id = $1 and version = $4 returning version`,
      [id, JSON.stringify(update.scene), update.fileIds, update.baseVersion],
    );
    return row?.version ?? null;
  }

  async change(
    id: string,
    changes: DrawingChanges,
  ): Promise<DrawingInfo | null> {
    const params: unknown[] = [id];
    const set: string[] = [];
    if (changes.name !== undefined) {
      set.push(`name = $${params.push(changes.name)}`);
    }
    if (changes.projectId !== undefined) {
      set.push(`project_id = $${params.push(changes.projectId)}`);
    }
    if (changes.trashed !== undefined) {
      set.push(`trashed_at = ${changes.trashed ? "now()" : "null"}`);
    }
    const [row] = await this.db.query(
      set.length
        ? `update drawings set ${set.join(", ")}
           where id = $1 returning ${INFO_COLUMNS}`
        : `select ${INFO_COLUMNS} from drawings where id = $1`,
      params,
    );
    return row ? toInfo(row) : null;
  }

  async duplicate(id: string, name: string): Promise<DrawingInfo | null> {
    const [row] = await this.db.query(
      `insert into drawings
         (id, name, project_id, scene, file_ids, thumbnail, thumbnail_version)
       select $2, $3, project_id, scene, file_ids, thumbnail,
         case when thumbnail is null then null else 1 end
       from drawings where id = $1 returning ${INFO_COLUMNS}`,
      [id, newId(), name],
    );
    return row ? toInfo(row) : null;
  }

  async deleteTrashed(id: string): Promise<boolean> {
    const rows = await this.db.query(
      `delete from drawings where id = $1 and trashed_at is not null
       returning id`,
      [id],
    );
    await this.db.query(
      `delete from files where stored_at < now() - interval '1 day'
       and not exists (
         select 1 from drawings where files.id = any (drawings.file_ids)
       )`,
    );
    return rows.length > 0;
  }

  async getThumbnail(id: string): Promise<string | null> {
    const [row] = await this.db.query(
      "select thumbnail from drawings where id = $1",
      [id],
    );
    return row?.thumbnail ?? null;
  }

  async saveThumbnail(
    id: string,
    thumbnail: string | null,
    version: number,
  ): Promise<void> {
    await this.db.query(
      `update drawings set thumbnail = $2, thumbnail_version = $3
       where id = $1 and coalesce(thumbnail_version, 0) <= $3`,
      [id, thumbnail, version],
    );
  }

  async createProject(name: string): Promise<Project> {
    const [row] = await this.db.query(
      "insert into projects (id, name) values ($1, $2) returning id, name",
      [newId(), name],
    );
    return row as Project;
  }

  async renameProject(id: string, name: string): Promise<Project | null> {
    const [row] = await this.db.query(
      "update projects set name = $2 where id = $1 returning id, name",
      [id, name],
    );
    return (row as Project) ?? null;
  }

  async deleteProject(id: string): Promise<void> {
    await this.db.query("delete from projects where id = $1", [id]);
  }

  async getFile(id: string): Promise<string | null> {
    const [row] = await this.db.query("select data from files where id = $1", [
      id,
    ]);
    return row?.data ?? null;
  }

  async saveFile(id: string, data: string): Promise<void> {
    await this.db.query(
      `insert into files (id, data) values ($1, $2)
       on conflict (id) do update set data = excluded.data, stored_at = now()`,
      [id, data],
    );
  }
}
