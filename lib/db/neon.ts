import { neon } from "@neondatabase/serverless";
import type { Pool as PgPool } from "pg";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required to initialize Neon.");
}

type SqlTag = <T = any>(
  strings: TemplateStringsArray,
  ...values: any[]
) => Promise<T[]>;

const globalForPg = globalThis as unknown as {
  hummyPgPool?: PgPool;
};

function isLocalPostgres(url: string) {
  try {
    const hostname = new URL(url).hostname;
    return ["localhost", "127.0.0.1", "::1"].includes(hostname);
  } catch {
    return false;
  }
}

function toPgQuery(strings: TemplateStringsArray, values: any[]) {
  let text = "";

  for (let index = 0; index < strings.length; index += 1) {
    text += strings[index];
    if (index < values.length) text += `$${index + 1}`;
  }

  return { text, values };
}

async function getLocalPool() {
  if (globalForPg.hummyPgPool) return globalForPg.hummyPgPool;

  const { Pool } = await import("pg");
  globalForPg.hummyPgPool = new Pool({ connectionString });
  return globalForPg.hummyPgPool;
}

const localSql: SqlTag = async (strings, ...values) => {
  const pool = await getLocalPool();
  const query = toPgQuery(strings, values);
  const result = await pool.query(query.text, query.values);
  return result.rows;
};

export const sql: SqlTag = isLocalPostgres(connectionString)
  ? localSql
  : (neon(connectionString) as SqlTag);
