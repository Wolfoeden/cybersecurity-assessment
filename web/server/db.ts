import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { readFile } from "node:fs/promises";
export interface Queries {
  rows<T>(sql:string,params?:unknown[]):Promise<T[]>
}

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
      async transaction<T>(work:(tx:Queries)=>Promise<T>) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await work({
            async rows<R>(sql:string, params:unknown[] = []) {
              return (await client.query(sql,params)).rows as R[];
            },
          });
          await client.query("COMMIT");
          return result;
        } catch(e) {
          await client.query("ROLLBACK");
          throw e;
        } finally { client.release(); }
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
    async transaction<T>(work:(tx:Queries)=>Promise<T>) {
      return embedded.transaction(tx => work({
        async rows<R>(sql:string, params:unknown[] = []) {
          return (await tx.query<R>(sql,params)).rows;
        }
      }));
    },
    close: () => embedded.close(),
  };
}
export type DB = Awaited<ReturnType<typeof connect>>;
