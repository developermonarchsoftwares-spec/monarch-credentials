import type { Client, InArgs, InStatement, ResultSet } from "@libsql/client";

/**
 * D1-compatible database on top of libSQL. Works with a Turso database (remote, HTTP) in production
 * and with a local SQLite file in development, so all route code keeps the same `prepare().bind()`
 * and `batch()` API (batches are atomic transactions).
 */

type Param = string | number | bigint | null | Uint8Array | ArrayBuffer;

const normalise = (v: unknown): Param => {
  if (v === undefined || v === null) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  return v as Param;
};

const toRows = (rs: ResultSet): Record<string, unknown>[] =>
  rs.rows.map((row) => {
    const out: Record<string, unknown> = {};
    rs.columns.forEach((col, i) => {
      out[col] = row[i];
    });
    return out;
  });

const toResult = <T>(rs: ResultSet): D1Result<T> => ({
  success: true,
  results: toRows(rs) as T[],
  meta: {
    changes: rs.rowsAffected,
    last_row_id: rs.lastInsertRowid === undefined ? 0 : Number(rs.lastInsertRowid),
    duration: 0,
    rows_read: rs.rows.length,
    rows_written: rs.rowsAffected,
  },
});

class Statement implements D1PreparedStatement {
  constructor(
    private readonly client: Client,
    readonly sql: string,
    readonly params: Param[] = [],
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new Statement(this.client, this.sql, values.map(normalise));
  }

  toInStatement(): InStatement {
    return { sql: this.sql, args: this.params as InArgs };
  }

  get isRead(): boolean {
    return /^\s*(select|with|pragma)\b/i.test(this.sql);
  }

  async first<T = unknown>(): Promise<T | null> {
    const rs = await this.client.execute(this.toInStatement());
    return (toRows(rs)[0] as T | undefined) ?? null;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return toResult<T>(await this.client.execute(this.toInStatement()));
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return toResult<T>(await this.client.execute(this.toInStatement()));
  }
}

export const wrapClient = (client: Client): D1Database => ({
  prepare: (sql: string) => new Statement(client, sql),
  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const list = statements as Statement[];
    if (!list.length) return [];
    const mode = list.every((s) => s.isRead) ? "read" : "write";
    const results = await client.batch(list.map((s) => s.toInStatement()), mode);
    return results.map((rs) => toResult<T>(rs));
  },
});

let cached: Promise<D1Database> | undefined;

/**
 * Opens the database named by TURSO_DATABASE_URL (libsql://, https:// or file:).
 * Remote URLs use the pure-JS HTTP client (works on Vercel, no native binaries);
 * file: URLs use the native client and are for local development and tests only.
 */
export const openDatabase = (url: string, authToken?: string): Promise<D1Database> => {
  cached ??= (async () => {
    if (url.startsWith("file:") || url === ":memory:") {
      const { createClient } = await import("@libsql/client/node");
      const client = createClient({ url });
      await client.execute("PRAGMA foreign_keys = ON");
      return wrapClient(client);
    }
    const { createClient } = await import("@libsql/client/web");
    return wrapClient(createClient({ url: url.replace(/^libsql:/, "https:"), authToken }));
  })();
  return cached;
};
