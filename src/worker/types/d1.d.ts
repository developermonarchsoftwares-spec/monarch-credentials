// Minimal Cloudflare-D1-shaped database interface. The app was written against this API;
// src/worker/lib/libsql-d1.ts implements it on top of libSQL (Turso or a local SQLite file).
interface D1Meta {
  changes: number;
  last_row_id: number;
  duration: number;
  rows_read: number;
  rows_written: number;
}

interface D1Result<T = unknown> {
  success: boolean;
  results: T[];
  meta: D1Meta;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  /** Runs all statements in one transaction: either every statement applies or none do. */
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}
