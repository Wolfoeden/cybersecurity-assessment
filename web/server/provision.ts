import {
  randomBytes,
  randomUUID,
  scrypt as derive,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { profile } from "../shared/model.ts";
import type { DB } from "./db.ts";
const scrypt = promisify(derive);
export async function passwordHash(
  secret: string,
  salt = randomBytes(16).toString("hex"),
) {
  const result = (await scrypt(secret, salt, 64)) as Buffer;
  return salt + "." + result.toString("hex");
}
export async function matches(password: string, encoded: string) {
  return timingSafeEqual(
    Buffer.from(await passwordHash(password, encoded.split(".")[0])),
    Buffer.from(encoded),
  );
}
export async function provision(
  db: DB,
  name: string,
  keys: { assessorKey?: string; customerKey?: string } = {},
) {
  const tenant = randomUUID(),
    id = randomUUID();
  const credentials = {} as Record<
    "customer" | "senior",
    { id: string; email: string; password: string }
  >;
  for (const role of ["customer", "senior"] as const) {
    const user = {
      id: randomUUID(),
      email: role + "-" + tenant.slice(0, 8) + "@assessment.test",
      password: randomBytes(18).toString("base64url"),
    };
    await db.rows(
      "INSERT INTO portal_users(id,tenant,email,name,role,secret) VALUES ($1,$2,$3,$4,$5,$6)",
      [
        user.id,
        tenant,
        user.email,
        role === "customer" ? "Kundenkontakt" : "Senior Assessor",
        role,
        await passwordHash(user.password),
      ],
    );
    credentials[role] = user;
  }
  const reference = randomBytes(32).toString("hex");
  await db.rows(
    "INSERT INTO portal_cases(id,tenant,customer,senior,name,profile,reference,chain) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [
      id,
      tenant,
      credentials.customer.id,
      credentials.senior.id,
      name,
      JSON.stringify(profile),
      reference,
      JSON.stringify(keys),
    ],
  );
  return { id, reference, ...credentials };
}
