import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "../server/db.ts";
import { appFor } from "../server/app.ts";
import { provision } from "../server/provision.ts";
const dir = await mkdtemp(join(tmpdir(), "xportal-browser-"));
const db = await connect("memory://", process.env.TEST_DATABASE_URL);
const app = await appFor(db);
try {
  const c = await provision(db, "Musterbetrieb · Administratorzugänge");
  const file = join(dir, "account.json");
  await writeFile(file, JSON.stringify(c), { mode: 0o600 });
  process.env.PORTAL_TEST_ORIGIN = await app.listen({
    host: "127.0.0.1",
    port: 0,
  });
  process.env.PORTAL_TEST_ACCOUNT = file;
  process.env.PORTAL_TEST_OUTPUT = dir;
  await import("./browser.ts");
  await import("./customer-browser.ts");
  await import("./third-party-browser.ts");
  await import("./assessor-browser.ts");
  await import("./question-review-browser.ts");
  await import("./serafin-senior-browser.ts");
  await import("./evidence-preview-browser.ts");
  await import("./invoice-browser.ts");
} finally {
  await app.close();
  await db.close();
  await rm(dir, { recursive: true, force: true });
}
