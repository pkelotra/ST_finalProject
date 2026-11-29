import { Pool } from "pg";

/**
 * Direct read-only access to Langflow's PostgreSQL database, used to assert
 * that UI actions really persisted (or did not persist) records.
 */
export class Db {
  private pool: Pool;

  constructor(connectionString = process.env.DATABASE_URL) {
    this.pool = new Pool({ connectionString, max: 3 });
  }

  async query<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.pool.query(sql, params);
    return res.rows as T[];
  }

  async one<T = any>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    return (await this.query<T>(sql, params))[0];
  }

  userByName(username: string) {
    return this.one<{
      id: string;
      username: string;
      password: string;
      is_active: boolean;
      is_superuser: boolean;
      last_login_at: Date | null;
    }>(`SELECT * FROM "user" WHERE username = $1`, [username]);
  }

  flowById(id: string) {
    return this.one<{ id: string; name: string; description: string | null; user_id: string; data: any; folder_id: string }>(
      `SELECT * FROM flow WHERE id = $1`,
      [id],
    );
  }

  flowsByUser(userId: string) {
    return this.query<{ id: string; name: string }>(
      `SELECT id, name FROM flow WHERE user_id = $1 ORDER BY name`,
      [userId],
    );
  }

  foldersByUser(userId: string) {
    return this.query<{ id: string; name: string; description: string | null }>(
      `SELECT id, name, description FROM folder WHERE user_id = $1 ORDER BY name`,
      [userId],
    );
  }

  variable(userId: string, name: string) {
    return this.one<{ id: string; name: string; value: string; type: string }>(
      `SELECT * FROM variable WHERE user_id = $1 AND name = $2`,
      [userId, name],
    );
  }

  apiKeys(userId: string) {
    return this.query<{ id: string; name: string; api_key: string; is_active: boolean }>(
      `SELECT * FROM apikey WHERE user_id = $1`,
      [userId],
    );
  }

  messagesForFlow(flowId: string) {
    return this.query<{ sender: string; sender_name: string; text: string; session_id: string }>(
      `SELECT sender, sender_name, text, session_id FROM message WHERE flow_id = $1 ORDER BY timestamp`,
      [flowId],
    );
  }

  async close() {
    await this.pool.end();
  }
}
