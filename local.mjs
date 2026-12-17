import { createServer } from "node:http";
import { readFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, extname } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { testing, transaction, load } from "./lib/db.mjs";
import handler from "./netlify/functions/club.mjs";
const dir = join(homedir(), "WLC-Local-Preview");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const pg = new PGlite(dir);
testing((fn) =>
  pg.transaction((tx) =>
    fn(async (q, ...args) => (await tx.query(q, args)).rows),
  ),
);
for (const k of [
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "RESEND_API_KEY",
  "MAIL_ENABLED",
  "CONTEXT",
  "WLC_ORIGIN",
])
  delete process.env[k];
const origin = "http://localhost:8787";
delete process.env.OWNER_EMAIL;
delete process.env.OWNER_PASSWORD;
await transaction((q) => load(q));
console.log(
  "Local preview only. No external mail or payments. Administrator username: admin",
);
createServer(async (req, res) => {
  try {
    if (req.headers.host !== "localhost:8787") return res.writeHead(403).end();
    const path = new URL(req.url, origin).pathname;
    if (/^\/static\/[a-zA-Z0-9_.-]+$/.test(path)) {
      const buf = readFileSync(join("public", path));
      return res
        .writeHead(200, {
          "Content-Type":
            {
              ".css": "text/css",
              ".js": "text/javascript",
              ".png": "image/png",
              ".svg": "image/svg+xml",
              ".webp": "image/webp",
              ".mp4": "video/mp4",
              ".woff2": "font/woff2",
              ".webmanifest": "application/manifest+json",
            }[extname(path)] || "text/plain",
        })
        .end(buf);
    }
    const chunks = [];
    let n = 0;
    for await (const b of req) {
      n += b.length;
      if (n > 4000000) return res.writeHead(413).end();
      chunks.push(b);
    }
    const r = await handler(
      new Request(origin + req.url, {
        headers: req.headers,
        method: req.method,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
      { ip: "loopback" },
    );
    const headers = Object.fromEntries(r.headers);
    if (headers["set-cookie"])
      headers["set-cookie"] = r.headers
        .getSetCookie()
        .map((s) => s.replace("; Secure", ""));
    res.writeHead(r.status, headers);
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch {
    res.writeHead(404).end();
  }
}).listen(8787, "127.0.0.1", () =>
  console.log("Open " + origin + "/admin/login"),
);
