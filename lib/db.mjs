import firstLogin from "../private/first-login.json" with { type: "json" };
function initialCredentials() {
  return process.env.OWNER_PASSWORD?.length >= 16
    ? { password: password(process.env.OWNER_PASSWORD) }
    : { password: firstLogin.verifier, firstLogin: true };
}

import { getDatabase, getConnectionString } from "@netlify/database";
import {
  randomBytes,
  createHash,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import events from "./events.json" with { type: "json" };
import timeline from "./timeline.json" with { type: "json" };
import schema from "./schema.json" with { type: "json" };
export const id = () => randomBytes(20).toString("hex");
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "America/Chicago" });
export const day = (s, n) =>
  new Date(Date.parse(s + "T12:00:00Z") + n * 86400000)
    .toISOString()
    .slice(0, 10);
export const active = (u) =>
  !!(u && !u.disabled && u.status === "Active" && u.expires >= today());
export const level = (u) =>
  u?.disabled
    ? "Suspended"
    : u?.status === "Active" && !active(u)
      ? "Expired"
      : u?.status || "Visitor";
export function password(s, salt = id()) {
  return (
    salt +
    "." +
    scryptSync(s, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 }).toString(
      "hex",
    )
  );
}
export function match(s, saved) {
  let v = password(s, saved?.split(".")[0]);
  return (
    !!saved &&
    v.length === saved.length &&
    timingSafeEqual(Buffer.from(v), Buffer.from(saved))
  );
}
let client, initial, custom;
export function testing(adapter) {
  custom = adapter;
  initial = null;
}
export function configured() {
  if (custom) return true;
  try {
    return !!getConnectionString();
  } catch {
    return false;
  }
}
function start() {
  if (custom) return custom;
  {
    const db = getDatabase();
    return async (fn) => {
      const c = await db.pool.connect();
      try {
        await c.query("BEGIN");
        const result = await fn(
          async (q, ...args) => (await c.query(q, args)).rows,
        );
        await c.query("COMMIT");
        return result;
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
    };
  }
}
export function seed() {
  return {
    users: [],
    history: [],
    items: events.map(
      ([date, title, start, end, _, art, desc, location], i) => ({
        id: String(i + 1),
        kind: "event",
        date,
        title,
        start,
        end,
        art,
        desc,
        location: location || "",
        published: true,
        price: 0,
      }),
    ),
    orders: [],
    mailbox: [],
    audit: [],
    content: { timeline },
    assets: [],
    polls: [],
    comments: [],
    shifts: [],
    grants: [],
    manual: [],
    deposits: [],
    payouts: [],
    visits: {},
    budget: {},
    closed: {},
  };
}
export async function transaction(fn) {
  if (!initial) {
    client = start();
    initial = client(async (q) => {
      await q("select pg_advisory_xact_lock(861874)");
      for (const s of schema.split(";").filter((s) => s.trim())) await q(s);
      const data = seed();
      if (
        process.env.OWNER_EMAIL &&
        !(await q("select id from wlc.club")).length
      ) {
        data.users.push({
          id: id(),
          email: process.env.OWNER_EMAIL.trim().toLowerCase(),
          name: "WLC Administrator",
          ...initialCredentials(),
          role: "owner",
          privacy: {},
        });
      }
      await q(
        "insert into wlc.club values(1,$1::jsonb) on conflict do nothing",
        JSON.stringify(data),
      );
    }).catch((e) => {
      initial = null;
      throw e;
    });
  }
  await initial;
  return client(fn);
}
export async function load(q, lock = false) {
  const d = (
    await q(
      "select data from wlc.club where id=1" + (lock ? " for update" : ""),
    )
  )[0].data;
  if (
    lock &&
    !d.users.some((u) => u.role === "owner") &&
    process.env.OWNER_EMAIL
  ) {
    const email = process.env.OWNER_EMAIL.trim().toLowerCase();
    if (!d.users.some((u) => u.email === email)) {
      d.users.push({
        email,
        id: id(),
        name: "WLC Administrator",
        ...initialCredentials(),
        role: "owner",
        privacy: {},
      });
      await save(q, d);
    }
  }
  return d;
}
export async function save(q, d) {
  return q("update wlc.club set data=$1::jsonb where id=1", JSON.stringify(d));
}
export function mail(q, key, email, subject, body) {
  if (email)
    return q(
      "insert into wlc.mail(id,recipient,subject,body) values($1,$2,$3,$4) on conflict do nothing",
      key,
      email,
      subject,
      body,
    );
}
export async function send(m) {
  if (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM) return false;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": hash(m.id),
    },
    body: JSON.stringify({
      from: process.env.MAIL_FROM,
      to: [m.recipient],
      subject: m.subject,
      text: m.body,
    }),
    signal: AbortSignal.timeout(5000),
  });
  return r.ok;
}
