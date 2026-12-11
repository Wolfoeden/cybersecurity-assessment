import type { FastifyInstance, FastifyRequest } from "fastify"
import { Readable } from "node:stream"

type Auth = (req: FastifyRequest) => Promise<readonly (readonly [string,string])[] | null>

// Project navigation from an assessment must retain the selected tab, even
// when another account has signed into the same browser in the meantime.
// Only these same-origin paths are proxied. The credentials stay server-side.
export function projectRoutes(app: FastifyInstance, authorize: Auth, origin: URL) {
  const routes = ["/projekte", "/api/projekte", "/api/projekte/datei"]
  for (const path of routes) {
    app.route({
      url: path,
      method: path === "/api/projekte" ? ["GET","POST"] : "GET",
      bodyLimit: 4 * 1024 * 1024,
      async handler(req, reply) {
        reply.header("Cache-Control", "private, no-store")
        const {tab} = req.query as {tab?:string}
        if (typeof tab !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(tab)
          || req.headers["x-portal-tab"] && req.headers["x-portal-tab"] !== tab) {
          return reply.code(400).send({error:"invalid"})
        }
        if (req.method === "POST" && req.headers.origin !== origin.origin)
          return reply.code(403).send({error:"origin"})
        const cookies = await authorize(req)
        if (!cookies) {
          if (path === "/projekte") {
            const params = new URL(req.url, origin).searchParams
            const area = params.get("bereich") || ""
            const company = ["unternehmen", "firma", "bewerbungen"].includes(area)
              || (area === "einstellungen" && params.get("rolle") === "c")
            return reply.redirect("/?wechsel=1&projekte=" + (company ? "c" : "p"))
          }
          return reply.code(401).send({error:"session"})
        }
        const target = new URL(path, "http://127.0.0.1:3012")
        target.search = new URL(req.url, origin).search
        const headers = new Headers({
          cookie: cookies.map(pair=>pair.join("=")).join("; "),
          "x-forwarded-host":origin.host, "x-forwarded-proto": origin.protocol.slice(0,-1),
          origin: origin.origin,
        })
        for(const h of ["rsc","next-router-state-tree","next-router-prefetch","next-url","content-type","accept"]) {
          const value=req.headers[h]
          if(typeof value==="string")headers.set(h,value)
        }
        const res = await fetch(target, {
          method:req.method, headers, redirect:"error", signal:AbortSignal.timeout(30000),
          body:req.method==="POST" ? Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : JSON.stringify(req.body) : undefined
        })
        // In particular, never reflect a provider's Set-Cookie on the shared origin.
        for (const name of ["content-type","content-disposition","vary","x-robots-tag"]) {
          const v=res.headers.get(name)
          if (v) reply.header(name,v)
        }
        reply.code(res.status)
        if(!res.body)return reply.send()
        return reply.send(Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]))
      }
    })
  }
}
