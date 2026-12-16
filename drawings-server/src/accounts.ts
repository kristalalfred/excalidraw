import { createHash, randomBytes } from "crypto";

import { HttpError } from "./http";
import { hashPassword, isPassword } from "./passwords";

import type { Db, Row } from "./db";
import type { Person, User } from "./types";

const SESSION_DAYS = 90;
const INVITE_DAYS = 7;
const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 200;

const MAX_FAILURES = 10;
const FAILURE_WINDOW = 15 * 60 * 1000;

export const SESSION_SECONDS = SESSION_DAYS * 24 * 60 * 60;

const newToken = () => randomBytes(32).toString("base64url");

const hashToken = (token: unknown) =>
  createHash("sha256").update(String(token)).digest("hex");

const toUser = (row: Row): User => ({
  id: row.id,
  name: row.name,
  isOwner: row.is_owner,
});

const requirePassword = (value: unknown) => {
  if (typeof value !== "string" || value.length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(
      400,
      `Use a password of at least ${MIN_PASSWORD_LENGTH} characters`,
    );
  }
  if (value.length > MAX_PASSWORD_LENGTH) {
    throw new HttpError(400, "That password is too long");
  }
  return value;
};

const isDuplicate = (error: any) => error?.code === "23505";

class SignInLimit {
  private failures = new Map<string, { count: number; until: number }>();

  check(name: string) {
    const failure = this.failures.get(name.toLowerCase());
    if (failure && failure.until < Date.now()) {
      this.failures.delete(name.toLowerCase());
    } else if (failure && failure.count >= MAX_FAILURES) {
      throw new HttpError(429, "Too many attempts. Try again in 15 minutes");
    }
  }

  addFailure(name: string) {
    for (const [key, { until }] of this.failures) {
      if (until < Date.now()) {
        this.failures.delete(key);
      }
    }
    const key = name.toLowerCase();
    const count = (this.failures.get(key)?.count ?? 0) + 1;
    this.failures.set(key, { count, until: Date.now() + FAILURE_WINDOW });
  }

  clear(name: string) {
    this.failures.delete(name.toLowerCase());
  }
}

export class Accounts {
  private limit = new SignInLimit();

  /** @param setupCode the invite for the first account, which becomes the
   * owner's. Without one, anyone who can reach the server can create it. */
  constructor(private db: Db, private setupCode: string | undefined) {}

  async isEmpty() {
    return !(await this.db.query("select 1 from users limit 1")).length;
  }

  async isOpenForSetup() {
    return !this.setupCode && (await this.isEmpty());
  }

  async getUser(sessionToken: string): Promise<User | null> {
    const [row] = await this.db.query(
      `select users.* from sessions join users on users.id = sessions.user_id
       where token_hash = $1 and expires_at > now() and removed_at is null`,
      [hashToken(sessionToken)],
    );
    return row ? toUser(row) : null;
  }

  /** @returns a session token */
  async signIn(name: string, password: unknown): Promise<string> {
    this.limit.check(name);
    this.limit.addFailure(name);
    const [row] = await this.db.query(
      "select id, password from users where lower(name) = lower($1) and removed_at is null",
      [name],
    );
    if (
      !(await isPassword(
        String(password).slice(0, MAX_PASSWORD_LENGTH),
        row?.password,
      ))
    ) {
      throw new HttpError(401, "Wrong name or password");
    }
    this.limit.clear(name);
    return this.startSession(row.id);
  }

  async signOut(sessionToken: string) {
    await this.db.query("delete from sessions where token_hash = $1", [
      hashToken(sessionToken),
    ]);
  }

  /** @returns a session token */
  async createAccount(
    name: string,
    password: unknown,
    invite: unknown,
  ): Promise<string> {
    const params = [
      randomBytes(9).toString("base64url"),
      name,
      await hashPassword(requirePassword(password)),
    ];
    let user: Row | undefined;
    try {
      [user] = this.isSetupAllowed(invite)
        ? await this.db.query(
            `insert into users (id, name, password, is_owner)
             select $1, $2, $3, true where not exists (select 1 from users)
             returning id`,
            params,
          )
        : [];
      if (user) {
        await this.adoptOwnerless(user.id);
      } else {
        [user] = await this.db.query(
          `with invite as (
             delete from invites where token_hash = $4 and user_id is null
             and expires_at > now() returning token_hash
           )
           insert into users (id, name, password)
           select $1, $2, $3 from invite returning id`,
          [...params, hashToken(invite)],
        );
      }
    } catch (error) {
      throw isDuplicate(error)
        ? new HttpError(409, "That name is taken")
        : error;
    }
    if (!user) {
      throw new HttpError(403, "This link has expired or was already used");
    }
    return this.startSession(user.id);
  }

  /** @returns a session token */
  async resetPassword(invite: unknown, password: unknown): Promise<string> {
    const hash = await hashPassword(requirePassword(password));
    const [user] = await this.db.query(
      `with invite as (
         delete from invites where token_hash = $1 and user_id is not null
         and expires_at > now() returning user_id
       )
       update users set password = $2 from invite
       where users.id = invite.user_id and removed_at is null
       returning users.id, users.name`,
      [hashToken(invite), hash],
    );
    if (!user) {
      throw new HttpError(403, "This link has expired or was already used");
    }
    await this.db.query("delete from sessions where user_id = $1", [user.id]);
    this.limit.clear(user.name);
    return this.startSession(user.id);
  }

  /** @returns whose password the invite resets, or null for a new account */
  async getInvitedName(invite: unknown): Promise<string | null> {
    if (this.isSetupAllowed(invite) && (await this.isEmpty())) {
      return null;
    }
    const [row] = await this.db.query(
      `select users.name from invites left join users on users.id = user_id
       where token_hash = $1 and expires_at > now()`,
      [hashToken(invite)],
    );
    if (!row) {
      throw new HttpError(403, "This link has expired or was already used");
    }
    return row.name;
  }

  /** @param userId whose password to reset, or null for a new account */
  async createInvite(by: User, userId: string | null): Promise<string> {
    if (!by.isOwner && userId !== by.id) {
      throw new HttpError(403, "Only the owner can invite people");
    }
    await this.db.query("delete from invites where expires_at < now()");
    const token = newToken();
    await this.db.query(
      `insert into invites (token_hash, user_id, expires_at)
       select $1, $2, now() + interval '${INVITE_DAYS} days'
       where $2::text is null or exists (
         select 1 from users where id = $2 and removed_at is null
       )`,
      [hashToken(token), userId],
    );
    return token;
  }

  async listPeople(by: User): Promise<Person[]> {
    this.requireOwner(by);
    const rows = await this.db.query(
      "select * from users order by is_owner desc, lower(name)",
    );
    return rows.map((row) => ({ ...toUser(row), removed: !!row.removed_at }));
  }

  async setRemoved(by: User, userId: string, removed: boolean) {
    this.requireOwner(by);
    if (userId === by.id) {
      throw new HttpError(400, "You can't remove yourself");
    }
    await this.db.query(
      `update users set removed_at = ${removed ? "now()" : "null"}
       where id = $1`,
      [userId],
    );
    if (removed) {
      await this.db.query("delete from sessions where user_id = $1", [userId]);
      await this.db.query("delete from invites where user_id = $1", [userId]);
    }
  }

  private requireOwner(user: User) {
    if (!user.isOwner) {
      throw new HttpError(403, "Only the owner can manage people");
    }
  }

  private isSetupAllowed(invite: unknown) {
    return !this.setupCode || hashToken(invite) === hashToken(this.setupCode);
  }

  /** Drawings from before there were accounts */
  private async adoptOwnerless(userId: string) {
    for (const table of ["projects", "drawings"]) {
      await this.db.query(
        `update ${table} set owner_id = $1 where owner_id is null`,
        [userId],
      );
    }
  }

  private async startSession(userId: string) {
    await this.db.query("delete from sessions where expires_at < now()");
    const token = newToken();
    await this.db.query(
      `insert into sessions (token_hash, user_id, expires_at)
       values ($1, $2, now() + interval '${SESSION_DAYS} days')`,
      [hashToken(token), userId],
    );
    return token;
  }
}
