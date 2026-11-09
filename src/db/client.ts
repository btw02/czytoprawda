import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
/** A transaction handle; every business function accepts either a Db or a Tx. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

type Holder = { pool?: pg.Pool; db?: Db };
const holder: Holder = ((globalThis as { __czytoprawdaDb?: Holder }).__czytoprawdaDb ??= {});

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and start with docker compose.");
  return url;
}

/** Lazily created so that importing modules (for example during `next build`) never opens connections. */
export function getPool(): pg.Pool {
  if (!holder.pool) {
    holder.pool = new pg.Pool({ connectionString: databaseUrl(), max: Number(process.env.DB_POOL_MAX ?? 10) });
    holder.pool.on("error", (err) => console.error("[db] idle client error:", err.message));
  }
  return holder.pool;
}

export function getDb(): Db {
  holder.db ??= drizzle(getPool(), { schema });
  return holder.db;
}

export async function closeDb(): Promise<void> {
  const pool = holder.pool;
  holder.pool = undefined;
  holder.db = undefined;
  await pool?.end();
}
