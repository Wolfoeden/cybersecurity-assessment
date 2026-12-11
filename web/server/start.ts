import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { appFor } from "./app.ts";
import { connect } from "./db.ts";
const path = resolve(process.env.PORTAL_DATA || "data");
await mkdir(path, { recursive: true });
if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL)
  throw Error("DATABASE_URL für PostgreSQL angeben.");
const db = await connect(path + "/postgres", process.env.DATABASE_URL);
const app = await appFor(db, process.env.NODE_ENV === "production");
app.addHook("onClose", () => db.close());
console.log(
  await app.listen({
    host: process.env.PORTAL_HOST || "127.0.0.1",
    port: Number(process.env.PORT || 4317),
  }),
);
process.once("SIGTERM", () => void app.close());
