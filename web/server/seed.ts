import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { connect } from "./db.ts";
import { provision } from "./provision.ts";
const dir = resolve(process.env.PORTAL_DATA || "data");
await mkdir(dir, { recursive: true });
const db = await connect(join(dir, "postgres"), process.env.DATABASE_URL);
try {
  const c = await provision(db, "Musterbetrieb · Administratorzugänge", {
    customerKey: process.env.PREPROD_CUSTOMER_KEY,
    assessorKey: process.env.PREPROD_ASSESSOR_KEY,
  });
  const path = join(dir, "zugang-" + c.id + ".json");
  await writeFile(path, JSON.stringify(c, null, 2), {
    flag: "wx",
    mode: 0o600,
  });
  console.log("Synthetischer Fall angelegt. Lokale Testzugänge: " + path);
} finally {
  await db.close();
}
