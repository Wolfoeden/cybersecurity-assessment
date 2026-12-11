import test from "node:test";
import assert from "node:assert/strict";
import { connect } from "../server/db.ts";
import { appFor } from "../server/app.ts";
import { provision } from "../server/provision.ts";
import { emptyAnswer } from "../shared/model.ts";
test("Kundenfall: Fallrechte, konkurrierende Entwürfe, Übergabe und unveränderliche Freigabe", async () => {
  const db = await connect("memory://", process.env.TEST_DATABASE_URL);
  const app = await appFor(db);
  try {
    const a = await provision(db, "Testbetrieb"),
      b = await provision(db, "Anderer Mandant");
    async function cookieFor(u: { email: string; password: string }) {
      const r = await app.inject({
        method: "POST",
        url: "/api/login",
        payload: { email: u.email, password: u.password },
      });
      assert.equal(r.statusCode, 200);
      return r.cookies[0].value;
    }
    const cust = await cookieFor(a.customer),
      sr = await cookieFor(a.senior),
      other = await cookieFor(b.customer);
    function req(
      session: string,
      method: "GET" | "POST" | "PUT",
      suffix = "",
      payload?: Record<string, unknown>,
    ) {
      return app.inject({
        url: "/api/cases/" + a.id + suffix,
        method,
        cookies: { session },
        payload,
      });
    }
    assert.equal((await req(other, "GET")).statusCode, 404);
    assert.equal((await req(other, "GET", "/report.pdf")).statusCode, 404);
    assert.equal((await req(cust, "POST", "/release", {})).statusCode, 403);
    assert.equal((await req(cust, "GET", "/report.pdf")).statusCode, 409);
    assert.equal(
      (await req(cust, "POST", "/submit", { revision: 0 })).statusCode,
      409,
    );
    const body = {
      revision: 0,
      key: "mfa",
      answer: { ...emptyAnswer(), choice: "Umgesetzt" },
    };
    assert.equal((await req(cust, "PUT", "/answer", body)).statusCode, 409);
    assert.equal(
      (await req(cust, "POST", "/scope", { revision: 0 })).statusCode,
      200,
    );
    body.revision = 1;
    const attempts = await Promise.all([
      req(cust, "PUT", "/answer", body),
      req(cust, "PUT", "/answer", body),
    ]);
    assert.deepEqual(attempts.map((r) => r.statusCode).sort(), [200, 409]);
    assert.equal(
      (
        await req(cust, "PUT", "/answer", {
          ...body,
          key: "review",
          revision: 4,
        })
      ).statusCode,
      409,
    );
    assert.equal(
      (
        await req(cust, "PUT", "/answer", {
          ...body,
          key: "review",
          revision: 2,
        })
      ).statusCode,
      200,
    );
    assert.equal(
      (await req(cust, "POST", "/submit", { revision: 3 })).statusCode,
      200,
    );
    assert.equal(
      (await req(cust, "PUT", "/answer", { ...body, revision: 3 })).statusCode,
      409,
    );
    const rating = {
      rating: "Offen",
      finding: "Kein belastbarer Nachweis.",
      recommendation: "Nachweis einreichen.",
    };
    const release = { revision: 4, reviews: { mfa: rating, review: rating } };
    assert.equal((await req(sr, "POST", "/release", release)).statusCode, 200);
    assert.equal((await req(sr, "POST", "/release", release)).statusCode, 409);
    const first = await req(cust, "GET", "/report.pdf");
    assert.equal(first.headers["content-type"], "application/pdf");
    assert.deepEqual(
      first.rawPayload,
      (await req(cust, "GET", "/report.pdf")).rawPayload,
    );
    assert.equal((await req(other, "GET", "/report.pdf")).statusCode, 404);
  } finally {
    await app.close();
    await db.close();
  }
});
