import { randomBytes } from "crypto";

import type { Db, Row } from "./db";
import type {
  Drawing,
  DrawingChanges,
  DrawingInfo,
  DrawingList,
  DrawingText,
  NewDrawing,
  Project,
  ProjectChanges,
  SceneUpdate,
  StoredScene,
} from "./types";

const CAN_OPEN_PROJECT = "(projects.owner_id = $1 or projects.is_shared)";

const CAN_OPEN = `(drawings.owner_id = $1 or drawings.is_shared or exists (
  select 1 from projects
  where projects.id = drawings.project_id and ${CAN_OPEN_PROJECT}
))`;

const CAN_MANAGE = `(drawings.owner_id = $1 or exists (
  select 1 from projects
  where projects.id = drawings.project_id and projects.owner_id = $1
))`;

const IS_PROJECT_SHARED = `exists (
  select 1 from projects
  where projects.id = drawings.project_id and projects.is_shared
)`;

const OPENABLE_PROJECT_ID = `(
  select projects.id from projects
  where projects.id = drawings.project_id and ${CAN_OPEN_PROJECT}
)`;

const INFO_COLUMNS = `id, name, version, updated_at, trashed_at,
  thumbnail_version, is_shared, ${OPENABLE_PROJECT_ID} as project_id,
  ${IS_PROJECT_SHARED} as is_project_shared, ${CAN_MANAGE} as can_manage`;

const PROJECT_COLUMNS = "id, name, is_shared, owner_id = $1 as is_mine";

const newId = () => randomBytes(9).toString("base64url");

const toInfo = (row: Row): DrawingInfo => ({
  id: row.id,
  name: row.name,
  projectId: row.project_id,
  version: row.version,
  updatedAt: new Date(row.updated_at).toISOString(),
  trashedAt: row.trashed_at && new Date(row.trashed_at).toISOString(),
  thumbnailVersion: row.thumbnail_version,
  isShared: row.is_shared,
  isProjectShared: row.is_project_shared,
  canManage: row.can_manage,
});

const toProject = (row: Row): Project => ({
  id: row.id,
  name: row.name,
  isShared: row.is_shared,
  isMine: row.is_mine,
});

const getText = (scene: StoredScene) =>
  (scene.elements as Record<string, unknown>[])
    .filter(({ isDeleted }) => !isDeleted)
    .map(({ originalText, text, name }) => originalText || text || name)
    .filter((text) => typeof text === "string")
    .join("\n");

/** The drawings and projects one user can open. In every query, $1 is the
 * user. */
export class DrawingStore {
  constructor(private db: Db, private userId: string) {}

  async list(): Promise<DrawingList> {
    const [projects, drawings] = await Promise.all([
      this.query(
        `select ${PROJECT_COLUMNS} from projects where ${CAN_OPEN_PROJECT}
         order by lower(name)`,
      ),
      this.query(
        `select ${INFO_COLUMNS} from drawings where ${CAN_OPEN}
         order by updated_at desc`,
      ),
    ]);
    return {
      projects: projects.map(toProject),
      drawings: drawings.map(toInfo),
    };
  }

  async listTexts(): Promise<DrawingText[]> {
    const rows = await this.query(
      `select id, scene from drawings where ${CAN_OPEN}`,
    );
    return rows.map(({ id, scene }) => ({
      id,
      text: getText(JSON.parse(scene)),
    }));
  }

  /** @returns null if the project can't be opened */
  async create(drawing: NewDrawing): Promise<DrawingInfo | null> {
    const projectId = drawing.projectId ?? null;
    if (!(await this.canUseProject(projectId))) {
      return null;
    }
    const [row] = await this.query(
      `insert into drawings (id, name, project_id, scene, file_ids, owner_id)
       values ($2, $3, $4, $5, $6, $1) returning ${INFO_COLUMNS}`,
      [
        newId(),
        drawing.name,
        projectId,
        JSON.stringify(drawing.scene ?? { elements: [], appState: {} }),
        drawing.fileIds ?? [],
      ],
    );
    return toInfo(row);
  }

  async get(id: string): Promise<Drawing | null> {
    const [row] = await this.query(
      `select ${INFO_COLUMNS}, scene from drawings
       where id = $2 and ${CAN_OPEN}`,
      [id],
    );
    return row ? { ...toInfo(row), scene: JSON.parse(row.scene) } : null;
  }

  async getVersion(id: string): Promise<number | null> {
    const [row] = await this.query(
      `select version from drawings where id = $2 and ${CAN_OPEN}`,
      [id],
    );
    return row?.version ?? null;
  }

  /** @returns the new version, or null if `baseVersion` isn't the latest */
  async saveScene(id: string, update: SceneUpdate): Promise<number | null> {
    const [row] = await this.query(
      `update drawings
       set scene = $3, file_ids = $4, version = version + 1, updated_at = now()
       where id = $2 and version = $5 and ${CAN_OPEN} returning version`,
      [id, JSON.stringify(update.scene), update.fileIds, update.baseVersion],
    );
    return row?.version ?? null;
  }

  async change(
    id: string,
    changes: DrawingChanges,
  ): Promise<DrawingInfo | null> {
    if (!(await this.canUseProject(changes.projectId ?? null))) {
      return null;
    }
    const params: unknown[] = [id];
    const set: string[] = ["id = id"];
    if (changes.name !== undefined) {
      set.push(`name = $${params.push(changes.name) + 1}`);
    }
    if (changes.projectId !== undefined) {
      set.push(`project_id = $${params.push(changes.projectId) + 1}`);
    }
    if (changes.isShared !== undefined) {
      set.push(`is_shared = $${params.push(changes.isShared) + 1}`);
    } else if (changes.projectId === null) {
      set.push(
        `is_shared = is_shared or (owner_id <> $1 and ${IS_PROJECT_SHARED})`,
      );
    }
    if (changes.trashed !== undefined) {
      set.push(`trashed_at = ${changes.trashed ? "now()" : "null"}`);
    }
    const isManaging =
      changes.projectId !== undefined || changes.isShared !== undefined;
    const [row] = await this.query(
      `update drawings set ${set.join(", ")}
       where id = $2 and ${isManaging ? CAN_MANAGE : CAN_OPEN}
       returning ${INFO_COLUMNS}`,
      params,
    );
    return row ? toInfo(row) : null;
  }

  async duplicate(id: string, name: string): Promise<DrawingInfo | null> {
    const [row] = await this.query(
      `insert into drawings
         (id, name, project_id, scene, file_ids, owner_id, thumbnail,
          thumbnail_version)
       select $3, $4, ${OPENABLE_PROJECT_ID}, scene, file_ids, $1, thumbnail,
         case when thumbnail is null then null else 1 end
       from drawings where id = $2 and ${CAN_OPEN} returning ${INFO_COLUMNS}`,
      [id, newId(), name],
    );
    return row ? toInfo(row) : null;
  }

  async deleteTrashed(id: string): Promise<boolean> {
    const rows = await this.query(
      `delete from drawings
       where id = $2 and trashed_at is not null and ${CAN_MANAGE}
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
    const [row] = await this.query(
      `select thumbnail from drawings where id = $2 and ${CAN_OPEN}`,
      [id],
    );
    return row?.thumbnail ?? null;
  }

  async saveThumbnail(
    id: string,
    thumbnail: string | null,
    version: number,
  ): Promise<void> {
    await this.query(
      `update drawings set thumbnail = $3, thumbnail_version = $4
       where id = $2 and coalesce(thumbnail_version, 0) <= $4 and ${CAN_OPEN}`,
      [id, thumbnail, version],
    );
  }

  async createProject(name: string): Promise<Project> {
    const [row] = await this.query(
      `insert into projects (id, name, owner_id) values ($2, $3, $1)
       returning ${PROJECT_COLUMNS}`,
      [newId(), name],
    );
    return toProject(row);
  }

  async changeProject(
    id: string,
    { name, isShared }: ProjectChanges,
  ): Promise<Project | null> {
    const [row] = await this.query(
      `update projects
       set name = coalesce($3, name), is_shared = coalesce($4, is_shared)
       where id = $2 and owner_id = $1 returning ${PROJECT_COLUMNS}`,
      [id, name ?? null, isShared ?? null],
    );
    return row ? toProject(row) : null;
  }

  /** Keeps its drawings, shared if the project was, so nobody loses one */
  async deleteProject(id: string): Promise<boolean> {
    const rows = await this.query(
      `with kept as (
         update drawings set is_shared = true
         where project_id = $2 and exists (
           select 1 from projects
           where id = $2 and owner_id = $1 and is_shared
         )
       )
       delete from projects where id = $2 and owner_id = $1 returning id`,
      [id],
    );
    return rows.length > 0;
  }

  async getFile(id: string): Promise<string | null> {
    const [row] = await this.query(
      `select data from files where id = $2 and exists (
         select 1 from drawings
         where files.id = any (drawings.file_ids) and ${CAN_OPEN}
       )`,
      [id],
    );
    return row?.data ?? null;
  }

  /** Keeps the stored image if someone else's drawing uses it too */
  async saveFile(id: string, data: string): Promise<void> {
    await this.query(
      `insert into files (id, data) values ($2, $3)
       on conflict (id) do update set data = excluded.data, stored_at = now()
       where not exists (
         select 1 from drawings
         where files.id = any (drawings.file_ids) and not ${CAN_OPEN}
       )`,
      [id, data],
    );
  }

  private query(sql: string, params: unknown[] = []) {
    return this.db.query(sql, [this.userId, ...params]);
  }

  private async canUseProject(id: string | null) {
    return (
      id === null ||
      (
        await this.query(
          `select 1 from projects where id = $2 and ${CAN_OPEN_PROJECT}`,
          [id],
        )
      ).length > 0
    );
  }
}
