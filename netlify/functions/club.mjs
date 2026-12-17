import { lists } from "../../lib/lists.mjs";
import { editor } from "../../lib/editor.mjs";
import { community } from "../../lib/community.mjs";
import { printful } from "../../lib/printful.mjs";
import {
  transaction,
  configured,
  load,
  save,
  id,
  hash,
  active,
  today,
} from "../../lib/db.mjs";
import { render, go, fail, allowed, fallback, link, p } from "../../lib/ui.mjs";
import { club, canRead } from "../../lib/club.mjs";
import { accounts, visible, prepareRecords } from "../../lib/accounts.mjs";
import { money, webhook, processEvent } from "../../lib/money.mjs";
export const config = { path: "/*", preferStatic: true };
const basePages = [
  "/",
  "/events",
  "/membership",
  "/philanthropy",
  "/about",
  "/terms",
];
function errorView(message, status) {
  const r = render(
    { path: "/problem", d: { content: {} }, cart: [] },
    "WLC Northshore",
    p(message) +
      link("/", "Home", true) +
      " " +
      link("/contact", "Contact WLC"),
  );
  return new Response(r.body, { status, headers: r.headers });
}
function secure(r) {
  r.headers.set("cache-control", "private, no-store");
  r.headers.set("referrer-policy", "same-origin");
  r.headers.set("x-content-type-options", "nosniff");
  r.headers.set(
    "content-security-policy",
    "default-src 'self'; img-src 'self' data: https://*.printful.com; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  );
  return r;
}
export default async function handle(req, context = {}) {
  const url = new URL(req.url),
    x = url.searchParams,
    origin = url.origin;
  let path = url.pathname;
  path = path.replace(/\/+$/, "").replace(/\.html$/, "") || "/";
  if (path === "/home" || path === "/index") path = "/";
  const post = req.method === "POST";
  try {
    fail(
      /^\/[a-zA-Z0-9/-]*$/.test(path) && !path.includes("//"),
      "Page unavailable",
      404,
    );
    fail(
      ["HEAD", "GET", "POST"].includes(req.method),
      "Unsupported request",
      405,
    );
    if (
      (process.env.WLC_ORIGIN && origin !== process.env.WLC_ORIGIN) ||
      !configured() ||
      ["deploy-preview", "branch-deploy"].includes(process.env.CONTEXT)
    ) {
      if (path === "/admin/login" || path === "/admin")
        return secure(
          errorView(
            !configured()
              ? "Connect Netlify Database under Data & storage, then redeploy this project."
              : "Open the primary production site to sign in. Check WLC_ORIGIN if this is already the primary site.",
            503,
          ),
        );
      if (post) return secure(errorView("This deployment is read only.", 503));
      return secure(fallback(path === "/admin/login" ? "/admin" : path));
    }
    const hook = path === "/stripe/webhook";
    if (hook) fail(post, "Webhook requires POST.", 405);
    if (post && !hook) {
      fail(
        req.headers.get("origin") === origin,
        "Reload the form and try again.",
        403,
      );
      const ip = context.ip || "shared";
      const limit = [
        "/login",
        "/admin/login",
        "/signup",
        "/reset",
        "/claim",
        "/newsletter",
        "/newsletter/confirm",
        "/unsubscribe",
        "/contact",
        "/admin/setup",
      ].includes(path)
        ? 15
        : 130;
      const count = await transaction(
        async (q) =>
          (
            await q(
              "insert into wlc.limits values($1,1,$2) on conflict(id) do update set n=wlc.limits.n+1 returning n",
              hash(ip + path + Math.floor(Date.now() / 60000)),
              Date.now() + 120000,
            )
          )[0].n,
      );
      fail(count <= limit, "Too many attempts. Try again in one minute.", 429);
    }
    const event = hook ? await webhook(req) : null;
    const files = post && !hook ? await req.formData() : new FormData();
    const f = (k) =>
      String(files.get(k) || "")
        .replaceAll("\r", "")
        .trim()
        .slice(0, k === "timeline" ? 16000 : k === "password" ? 201 : 4000);
    const cookies = req.headers.get("cookie") || "";
    const sid = cookies.match(/(?:^|; *)wlc=([0-9a-f]{40})(?:;|$)/)?.[1];
    const consent = /(?:^|; *)wlc_counts=1(?:;|$)/.test(cookies);
    const count = !post && consent && basePages.includes(path);
    const result = await transaction(async (q) => {
      const d = await load(q, post || count || Boolean(sid));
      if (
        post &&
        path !== "/admin/login" &&
        !d.users.some((u) => u.role === "owner")
      ) {
        return render(
          { path: "/problem", d, cart: [] },
          "Account setup",
          p(
            "Member services are waiting for the first administrator to sign in.",
          ) +
            link("/admin/login", "Set up administrator", true) +
            " " +
            link("/", "Back to WLC"),
        );
      }
      if (hook) {
        const r = await processEvent({ d, q, origin }, event);
        await save(q, d);
        return r;
      }
      const s = sid
        ? (
            await q(
              "select uid,cart from wlc.sessions where token=$1 and deadline>$2",
              hash(sid),
              Date.now(),
            )
          )[0]
        : null;
      const u = s?.uid
        ? d.users.find((m) => m.id === s.uid && !m.disabled)
        : null;
      if (u?.role === "owner" && prepareRecords(d)) await save(q, d);
      const staff = u && u.role !== "member" && u.role !== "accountant";
      const cart = s && (!s.uid || u) ? s.cart : [];
      let fresh,
        rotate = false,
        newuid = u?.id;
      const c = {
        path,
        x,
        origin,
        d,
        u,
        f,
        post,
        staff,
        files,
        cart,
        consent,
        q,
        view: (title, body) => render(c, title, body),
        requireUser: (members = false) => {
          if (!u)
            throw {
              redirect: path.startsWith("/admin") ? "/admin/login" : "/login",
            };
          if (members && !active(u) && !staff) throw { redirect: "/join" };
        },
        permission: (k) => {
          c.requireUser();
          fail(allowed(u, k), "You do not have access to this area.", 403);
        },
        audit: (action) => {
          d.audit.push([new Date().toISOString(), u?.id || "system", action]);
        },
        login: async (uid) => {
          if (d.users.some((m) => m.id === uid && m.role === "owner"))
            prepareRecords(d);
          newuid = uid;
          rotate = true;
        },
        logout: async () => {
          newuid = null;
          rotate = true;
          c.cart = [];
        },
        upload: async (pdf) => {
          const file = files.get("file");
          if (!file?.size) return;
          fail(file.size < 3000000, "Choose a smaller file.");
          const b = Buffer.from(await file.arrayBuffer());
          const mime =
            pdf && b.subarray(0, 5).toString() === "%PDF-"
              ? "application/pdf"
              : !pdf && b.subarray(0, 3).toString("hex") === "ffd8ff"
                ? "image/jpeg"
                : !pdf &&
                    b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
                  ? "image/png"
                  : null;
          fail(mime, "Upload a valid " + (pdf ? "PDF" : "JPEG or PNG") + ".");
          const key = id();
          await q("insert into wlc.files values($1,$2,$3)", key, mime, b);
          return key;
        },
      };
      if (path.startsWith("/file/") || path.startsWith("/media/")) {
        const key = path.startsWith("/media/")
          ? d.items.find((i) => i.id === path.split("/")[2] && i.published)
              ?.image
          : path.split("/")[2];
        fail(
          key &&
            (Object.values(d.content.sections || {})
              .flat()
              .some((r) => r.image === key) ||
              (allowed(u, "studio") &&
                Object.values(d.draft?.sections || {})
                  .flat()
                  .some((r) => r.image === key)) ||
              d.users.some((m) => m.photo === key && visible(m, u, "photo")) ||
              d.items.some(
                (i) =>
                  i.image === key &&
                  ((i.published && !i.notice) ||
                    (i.notice && (staff || active(u))) ||
                    allowed(u, "studio") ||
                    allowed(u, "events")),
              ) ||
              d.assets.some((a) => a.id === key && canRead(a, c)) ||
              d.grants.some(
                (r) =>
                  r.file === key &&
                  (r.uid === u?.id ||
                    (r.state !== "Draft" && allowed(u, "grants"))),
              )),
          "Unavailable",
          404,
        );
        const file = (await q("select * from wlc.files where id=$1", key))[0];
        fail(file, "Unavailable", 404);
        return new Response(file.body, {
          headers: {
            "Content-Type": file.mime,
            "Content-Disposition":
              file.mime === "application/pdf"
                ? "attachment; filename=club.pdf"
                : "inline",
          },
        });
      }
      if (count) {
        const k = today() + " " + path;
        d.visits[k] = (d.visits[k] || 0) + 1;
      }
      if (!post && x.has("preview") && allowed(u, "studio") && d.draft)
        c.d = { ...d, content: d.draft };
      c.d.today = today();
      const response = basePages.includes(path)
        ? c.view()
        : (await lists(c)) ||
          (await editor(c)) ||
          (await community(c)) ||
          (await printful(c)) ||
          (await accounts(c)) ||
          (await money(c)) ||
          (await club(c));
      fail(response, "Page unavailable.", 404);
      if (post || count) {
        delete d.today;
        await save(q, d);
      }
      const flags = "; HttpOnly; Path=/; SameSite=Lax; Secure; Max-Age=28800";
      if (post && (rotate || c.cart.length || s?.cart?.length)) {
        fail(c.cart.length <= 60, "Your cart is full.");
        if (sid && rotate)
          await q("delete from wlc.sessions where token=$1", hash(sid));
        if (rotate && !newuid)
          response.headers.append(
            "set-cookie",
            "wlc=; HttpOnly; Path=/; SameSite=Lax; Secure; Max-Age=0",
          );
        else if (s && !rotate)
          await q(
            "update wlc.sessions set cart=$1::jsonb where token=$2",
            JSON.stringify(c.cart),
            hash(sid),
          );
        else {
          fresh = id();
          await q(
            "insert into wlc.sessions values($1,$2,$3,$4::jsonb)",
            hash(fresh),
            newuid || null,
            Date.now() + 28800000,
            JSON.stringify(c.cart),
          );
          response.headers.append("set-cookie", "wlc=" + fresh + flags);
        }
      }
      if (c.consent !== consent)
        response.headers.append(
          "set-cookie",
          "wlc_counts=" + (c.consent ? 1 : 0) + flags,
        );
      return response;
    });
    return secure(result);
  } catch (e) {
    if (e.redirect) return secure(go(e.redirect));
    if (e.http) return secure(errorView(e.message, e.http));
    console.error("WLC request failed", e.name, e.code || "unknown");
    if (!post && basePages.includes(path)) return secure(fallback(path));
    return secure(
      errorView(
        "This service is unavailable. Check the site configuration or contact WLC before retrying a payment.",
        503,
      ),
    );
  }
}
