import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { readFile } from "node:fs/promises";
export async function connect(directory: string, url?: string) {
  const schema = await readFile(
    new URL("./schema.sql", import.meta.url),
    "utf8",
  );
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    await pool.query(schema);
    return {
      async rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
        return (await pool.query(sql, params)).rows;
      },
      close: () => pool.end(),
    };
  }
  const embedded = new PGlite(directory);
  await embedded.exec(schema);
  return {
    async rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return (await embedded.query<T>(sql, params)).rows;
    },
    close: () => embedded.close(),
  };
}
export type DB = Awaited<ReturnType<typeof connect>>;
