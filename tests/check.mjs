import { PGlite } from "@electric-sql/pglite";
import {
  testing,
  transaction,
  load,
  save,
  password,
  today,
  day,
} from "../lib/db.mjs";
import handler from "../netlify/functions/club.mjs";
import { TOTP } from "otpauth";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { settle, processEvent } from "../lib/money.mjs";
import { audiences } from "../lib/lists.mjs";
import { readFileSync } from "node:fs";
delete process.env.DATABASE_URL;
delete process.env.NETLIFY_DB_URL;
delete process.env.CONTEXT;
delete process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_WEBHOOK_SECRET;
delete process.env.OWNER_EMAIL;
delete process.env.RESEND_API_KEY;
const origin = "https://wlc.test";
const db = new PGlite();
let cookie = "";
async function call(path, form, status = 200) {
  const data = new FormData();
  for (const [k, v] of Object.entries(form || {})) data.set(k, v);
  const r = await handler(
    new Request(origin + path, {
      method: form ? "POST" : "GET",
      headers: { origin, cookie },
      body: form ? data : null,
    }),
  );
  if (r.headers.get("set-cookie")?.startsWith("wlc="))
    cookie = r.headers.get("set-cookie").split(";")[0];
  let text = await r.text();
  if (r.status !== status)
    console.log(
      path,
      r.status,
      text.match(/<main.*?<\/main>/s)?.[0]?.slice(0, 500),
    );
  assert.equal(r.status, status, path);
  return text;
}
const post = (p, f = {}, s = 303) => call(p, f, s);
assert.match(await call("/"), /crest.png/);
const email = "owner@example.org",
  pw = randomBytes(20).toString("hex");
if (process.env.TEST_NO_OWNER) delete process.env.OWNER_EMAIL;
else process.env.OWNER_EMAIL = email;
if (process.env.TEST_FIRST_PASSWORD) delete process.env.OWNER_PASSWORD;
else process.env.OWNER_PASSWORD = pw;
testing((fn) =>
  db.transaction((tx) =>
    fn(async (q, ...args) => (await tx.query(q, args)).rows),
  ),
);
let json = () => transaction((q) => load(q));
async function edit(fn) {
  await transaction(async (q) => {
    let d = await load(q, true);
    await fn(d, q);
    await save(q, d);
  });
}
await call("/admin", null, 303);
if (process.env.TEST_FIRST_PASSWORD) {
  const creds = { email: "admin", password: process.env.TEST_FIRST_PASSWORD };
  if (process.env.TEST_NO_OWNER) {
    creds.recovery = email;
    assert.match(await call("/admin/login"), /Set up administrator/);
    assert.match(
      await post("/admin/login", { ...creds, activation: "invalid" }, 200),
      /Check your temporary/,
    );
    assert.equal((await json()).users.length, 0);
  } else {
    assert.match(await call("/admin/login"), /Username or email/);
    await post("/admin/login", { ...creds, activation: "invalid" }, 403);
    assert.match(await post("/admin/login", creds, 200), /Private setup code/);
  }
  const form = await post(
    "/admin/login",
    { ...creds, activation: process.env.TEST_ACTIVATION },
    200,
  );
  assert.match(form, /New permanent password/);
  const token = new TOTP({ secret: (await json()).users[0].pendingFactor });
  await post("/admin/login", {
    email: "admin",
    proof: form.match(/name="proof" value="([a-f0-9]+)"/)[1],
    code: token.generate(),
    replacement: pw,
  });
  await call("/admin");
  const saved = cookie;
  cookie = "";
  await post("/admin/login", creds, 403);
  await post("/admin/login", { email: "admin", password: pw }, 200);
  cookie = saved;
  console.log("Initial administrator setup and password rotation passed");
} else {
  await post("/admin/login", { email, password: pw }, 200);
  const otp = new TOTP({ secret: (await json()).users[0].pendingFactor });
  await post("/admin/login", {
    email: "admin",
    password: pw,
    code: otp.generate(),
  });
}
const admin = cookie;
for (const section of [
  "",
  "/people",
  "/setup",
  "/history",
  "/events",
  "/products",
  "/banking",
  "/orders",
  "/connections",
  "/printful",
  "/studio",
  "/news",
  "/board",
  "/inbox",
  "/email",
  "/documents",
  "/gallery",
  "/polls",
  "/grants",
  "/shifts",
  "/insights",
])
  await call("/admin" + section);
{
  assert.doesNotMatch(await call("/admin/setup"), /unlock key/i);
  assert.match(await call("/directory"), /Club directory/);
  const d = await json();
  assert.equal(d.history.length, 208);
  assert.equal(d.users.length, 195);
  assert.equal(d.users.find((u) => u.legacy === "71").status, "Active");
  assert.equal(d.history.filter((r) => r.reason).length, 14);
  assert.equal(d.users.filter((u) => u.privacy.name).length, 0);
  assert.equal(d.users.filter((u) => u.password).length, 1);
  assert.ok((await call("/admin/banking")).includes(d.bank.label));
  await call("/admin/setup");
  assert.equal((await json()).users.length, 195);
  console.log(
    "Automatic import, masked banking, privacy defaults and duplicate prevention passed",
  );
}
const future = day(today(), 30);
await post("/admin/events", {
  title: "Rehearsal",
  art: "book",
  date: future,
  price: 0,
  capacity: 1,
  published: "on",
  booking: "on",
});
const i = (await json()).items.at(-1).id;
await post("/admin/studio", {
  timeline: "1874 | Start | Welcome",
  action: "publish",
  alert: "<b>Example</b>",
});
assert.ok((await call("/")).includes("&lt;b&gt;Example"));
await post("/admin/polls", { title: "Pick", date: future, details: "A\nB" });
await post("/admin/shifts", {
  title: "Help",
  date: future,
  places: "1",
  details: "Morning",
});
await post("/admin/grants", {
  cycle: "Test",
  start: today(),
  end: future,
  question: "Project",
});
await post("/admin/documents", {
  title: "Private",
  file: new File(["%PDF-test"], "a.pdf"),
});
const file = (await json()).assets[0].id;
await call("/file/" + file);
await post("/admin/banking", {
  action: "entry",
  day: today(),
  amount: "45",
  ref: "example",
  category: "Dues",
});
await post(
  "/admin/banking",
  { action: "entry", day: today(), amount: "45", ref: "example" },
  400,
);
await call("/admin/banking?xlsx=1");
const member = "member@example.org";
await edit((d) =>
  d.users.push({
    name: "Example",
    role: "member",
    id: "member",
    status: "Active",
    expires: future,
    email: member,
    password: password(pw),
    privacy: {},
  }),
);
cookie = "";
await post("/admin/login", { email: member, password: pw }, 403);
await post("/login", { email: member, password: pw });
await call("/admin/people", null, 403);
await call("/admin/banking", null, 403);
await call("/file/" + file, null, 404);
await post("/profile", {
  name: "Example Person",
  show_name: "Public",
  city: "HiddenTown",
  show_city: "Private",
  show_email: "Members",
});
await call("/going/" + i, null, 403);
await post("/item/" + i, { qty: 1 });
await post("/cart");
const o = (await json()).orders[0];
assert.equal(o.status, "paid");
const attending = await call("/going/" + i);
assert.match(attending, /Example Person/);
assert.doesNotMatch(attending, /member@example.org|Event subtotal/);
await call("/admin/guests/" + i, null, 403);
await call("/admin/printful", null, 403);
await call("/gathering/1871");
await call("/ticket/" + o.tickets[0].id);
await post("/item/" + i, { qty: 1 }, 400);
await post("/polls", { item: (await json()).polls[0].id, choice: "A" });
await post("/shifts", { item: (await json()).shifts[0].id });
await post("/apply", {
  action: "Submitted",
  org: "Test",
  text: "Proposal",
  amount: "10",
});
await post("/join", { amount: "25" });
assert.match(await call("/cart"), /100\.00/);
await post("/cart", {}, 400);
await edit(async (d, q) => {
  const ord = {
    id: "example",
    uid: "member",
    email: member,
    status: "pending",
    checkout: "mock",
    tickets: [],
    lines: [{ kind: "member", qty: 1, price: 7500 }],
  };
  d.orders.push(ord);
  const ev = {
    type: "checkout.session.completed",
    data: {
      object: {
        id: "mock",
        client_reference_id: "example",
        payment_status: "paid",
        currency: "usd",
        amount_total: 7500,
      },
    },
  };
  await processEvent({ d, q, origin }, ev);
  const expiry = d.users.at(-1).expires;
  await processEvent({ d, q, origin }, ev);
  assert.equal(expiry, d.users.at(-1).expires);
  assert.ok(expiry > future);
});
for (const path of [
  "/directory",
  "/card",
  "/lounge",
  "/gallery",
  "/profile",
  "/account",
  "/polls",
  "/shifts",
  "/comments",
  "/documents",
  "/events",
  "/shop",
  "/donate",
  "/about",
  "/philanthropy",
  "/news",
  "/board",
  "/contact",
  "/membership",
])
  await call(path);
cookie = admin;
await post("/check/" + o.tickets[0].id);
await post("/check/" + o.tickets[0].id, {}, 200);
cookie = "";
let page = await call("/community");
assert.ok(
  page.includes("Example Person") &&
    !page.includes(member) &&
    !page.includes("HiddenTown"),
);
await call("/file/" + file, null, 404);
await call("/admin/setup", null, 303);
console.log("WLC application checks passed");
cookie = admin;
await call("/admin/sections");
await call("/admin/events?new=1");
await post("/admin/sections?page=Home", {
  action: "save",
  heading: "Sample section",
  copy: "This is a draft",
  layout: "Ivory",
});
assert.match(await call("/?preview=1"), /Sample section/);
assert.doesNotMatch(await call("/"), /Sample section/);
await post("/admin/sections?page=Home", { action: "publish" });
assert.match(await call("/"), /Sample section/);
await post("/admin/connections", {
  accounting: "accounts@example.org",
  alerts: "staff@example.org",
});
assert.match(await call("/admin/guests/" + i), /Event subtotal/);
await call("/admin/orders");
const sent = await transaction((q) =>
  q("select * from wlc.mail where id like 'alert-%'"),
);
assert.ok(sent.some((a) => a.recipient === email));
const previousFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (url, opts) => {
  calls.push([url, opts]);
  assert.match(url, /^https:\/\/api.printful.com\//);
  return Response.json({
    result: url.includes("/products/77")
      ? {
          sync_product: {},
          sync_variants: [
            {
              synced: true,
              name: "Test tote",
              currency: "USD",
              retail_price: "30",
              id: 19,
            },
          ],
        }
      : url.endsWith("/confirm")
        ? { status: "pending" }
        : url.endsWith("/orders")
          ? { id: 99, status: "draft" }
          : [],
  });
};
await post("/admin/printful", { action: "connect", token: "dummy" });
await post("/admin/printful", { sync: "77" });
assert.match(await call("/shop"), /Test tote/);
const { fulfill } = await import("../lib/printful.mjs");
const merch = {
  id: "sample",
  status: "paid",
  production: true,
  ship: { name: "Test", address: { country: "US" } },
  lines: [{ variant: 19, qty: 1 }],
};
await fulfill(await json(), merch, false);
assert.equal(merch.stage, "draft");
await fulfill(await json(), merch, true);
assert.equal(merch.stage, "pending");
await post("/admin/printful", { action: "disconnect" });
globalThis.fetch = previousFetch;
const { renewal } = await import("../lib/renew.mjs");
await edit(async (d, q) => {
  const u = d.users.find((m) => m.id === "member");
  u.expires = day(today(), 45);
  let params;
  const mock = () => ({
    checkout: {
      sessions: {
        create: async (opt) => {
          params = opt;
          return {
            url: "https://example.org/pay",
            expires_at: Date.now() / 1000 + 2100,
          };
        },
      },
    },
  });
  await renewal(
    { d, u, requireUser() {}, post: true, origin, f: () => true },
    mock,
  );
  assert.equal(params.mode, "subscription");
  assert.ok(params.subscription_data.trial_end > Date.now() / 1000);
  assert.ok(params.payment_method_types.includes("us_bank_account"));
  const invoice = {
    type: "invoice.paid",
    data: {
      object: {
        id: "inv_1",
        status: "paid",
        amount_paid: 7500,
        currency: "usd",
        customer: "testcustomer",
        parent: {
          subscription_details: {
            subscription: "sub_1",
            metadata: params.metadata,
          },
        },
        lines: {
          data: [
            {
              amount: 7500,
              period: { end: params.subscription_data.trial_end + 365 * 86400 },
            },
          ],
        },
      },
    },
  };
  await processEvent({ d, q, origin }, invoice);
  await processEvent({ d, q, origin }, invoice);
  assert.equal(d.orders.filter((o) => o.invoice === "inv_1").length, 1);
  assert.equal(u.subscription, "sub_1");
  assert.ok(u.expires > day(today(), 365));
});
const alerts = await transaction((q) =>
  q("select * from wlc.mail where id like 'alert-%'"),
);
assert.equal(
  alerts.filter((a) => a.recipient === "accounts@example.org").length,
  1,
);
assert.equal(
  alerts.filter((a) => a.recipient === "staff@example.org").length,
  1,
);
cookie = "";
await call("/going/" + i, null, 303);
await call("/gathering/1871", null, 303);
await call("/claim");
await call("/phone", null, 404);
assert.doesNotMatch(await call("/membership"), /by phone|\/phone/i);
assert.match(await call("/"), /club-6412.webp/);
await post("/newsletter", { email: "reader@example.org" });
await post("/newsletter", { email: "READER@example.org" });
const messages = () =>
  transaction((q) =>
    q("select * from wlc.mail where recipient=$1", "reader@example.org"),
  );
const inbox = await messages();
assert.equal(inbox.length, 1);
assert.equal(audiences(await json())["Newsletter subscribers"].length, 0);
const confirmation = inbox[0].body.split(origin)[1].split("\n")[0];
await call(confirmation);
await post(confirmation);
const lists = audiences(await json());
assert.deepEqual(lists["Newsletter subscribers"], ["reader@example.org"]);
assert.ok(lists["Active members"].includes(member));
assert.ok(!lists["Active members"].includes("reader@example.org"));
assert.ok(
  lists["Board updates"].includes(email) &&
    !lists["Board updates"].includes(member) &&
    !lists["Board updates"].includes("accounts@example.org"),
);
cookie = admin;
process.env.MAIL_ENABLED = "yes";
process.env.RESEND_API_KEY = "test";
process.env.MAIL_FROM = "test@example.org";
await post("/admin/email", {
  subject: "Test",
  text: "Test",
  group: "Newsletter subscribers",
  confirm: "on",
});
delete process.env.MAIL_ENABLED;
delete process.env.RESEND_API_KEY;
delete process.env.MAIL_FROM;
cookie = "";
const unsubscribe = (await messages())
  .find((a) => a.subject === "Test")
  .body.split(origin)[1];
await post(unsubscribe, {}, 200);
assert.equal(audiences(await json())["Newsletter subscribers"].length, 0);
await edit((d) =>
  d.users.push({
    name: "Finance",
    role: "accountant",
    email: "finance@example.org",
    password: password(pw),
    id: "finance",
    privacy: {},
  }),
);
await post("/admin/login", { email: "finance@example.org", password: pw }, 200);
const financeOtp = new TOTP({
  secret: (await json()).users.at(-1).pendingFactor,
});
await post("/admin/login", {
  email: "finance@example.org",
  password: pw,
  code: financeOtp.generate(),
});
await call("/admin/banking?csv=1");
await post("/admin/banking", { action: "pause" }, 403);
await call("/admin/people", null, 403);
await call("/admin/email", null, 403);
cookie = "";
console.log(
  "Audience separation, signup, unsubscribe and read-only accountant checks passed",
);
await post("/contact", {
  name: "Sample",
  email: "sample@example.org",
  topic: "Membership",
  text: "Help",
});
assert.doesNotMatch(await call("/donate"), /Mail a card/);
assert.match(await call("/contact"), /Membership chair/);
console.log(
  "Registration privacy, administrator alerts, editor, Printful and Stripe simulations passed",
);

await db.close();
