import firstLogin from "../private/first-login.json" with { type: "json" };
import {
  id,
  password,
  match,
  hash,
  active,
  level,
  today,
  send,
} from "./db.mjs";
import {
  link,
  btn,
  form,
  field,
  check,
  select,
  grid,
  card,
  h,
  p,
  print,
  go,
  fail,
  esc,
  fields,
  roles,
  allowed,
  csv,
  table,
} from "./ui.mjs";
import { TOTP, Secret } from "otpauth";
import QR from "qrcode";
import { gunzipSync } from "node:zlib";
import seed from "../private/roster.json" with { type: "json" };
import { boardUpdate, preference } from "./lists.mjs";
export function prepareRecords(d) {
  if (d.loaded && d.bank) return false;
  const pack = JSON.parse(gunzipSync(Buffer.from(seed, "base64")).toString());
  if (!d.loaded) {
    if (!d.history.length) importRows(d, pack.roster);
    d.loaded = today();
    d.audit.push([
      new Date().toISOString(),
      "system",
      "Initialized club records",
    ]);
  }
  d.bank ??= pack.bank;
  return true;
}
export function importRows(d, rows) {
  let added = 0;
  const norm = (v) => (v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const r of rows) {
    const email = (r.email || "").toLowerCase().trim();
    const dup = d.users.some(
      (u) =>
        (email && email === u.email) ||
        (r.legacy && r.legacy === u.legacy) ||
        norm(u.name) === norm(r.name),
    );
    const reason = r.reason || (dup ? "Check overlapping profile" : "");
    const record = { ...r, id: id(), reason };
    d.history.push(record);
    if (reason) continue;
    const u = {
      id: record.id,
      email,
      privacy: {},
      role: "member",
      joined: r.joined,
      kind: r.kind,
      legacy: r.legacy,
      status: r.status,
      expires:
        r.status === "Active" && r.kind.startsWith("Honor")
          ? "9999-12-31"
          : r.expires,
    };
    for (const k of Object.keys(fields))
      if (k !== "photo" && k !== "email") u[k] = r[k] || "";
    d.users.push(u);
    added++;
  }
  return added;
}
export const image = (i) =>
  i ? `<img class="face" alt="" src="/file/${esc(i)}">` : "";
const audiences = ["Private", "Members", "Public"];
export function visible(u, viewer, k, preview) {
  if (!preview && (u.id === viewer?.id || allowed(viewer, "people")))
    return true;
  const required =
    preview === "Public" ? 2 : preview === "Members" || active(viewer) ? 1 : 2;
  return (
    active(u) &&
    audiences.indexOf(u.privacy?.name) >= required &&
    audiences.indexOf(u.privacy?.[k]) >= required
  );
}
export async function accounts(c) {
  const {
    path,
    x,
    u,
    d,
    q,
    f,
    post,
    view,
    requireUser,
    permission,
    audit,
    login,
    logout,
    upload,
  } = c;
  const data = path.split("/");
  const email = f("email").toLowerCase();
  const mailfield = field(
    "email",
    "Email address",
    "",
    "email",
    "required autocomplete=username",
  );
  const pw = field(
    "password",
    "Password",
    "",
    "password",
    "required maxlength=200 autocomplete=current-password",
  );
  if (path === "/logout") {
    if (post) await logout();
    return go("/");
  }
  if (["/signup", "/reset", "/claim"].includes(path)) {
    const signup = path === "/signup",
      claim = path === "/claim";
    if (post) {
      fail(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && (!signup || f("name")));
      fail(
        process.env.MAIL_FROM && process.env.RESEND_API_KEY,
        "Account email is not connected. Please contact the club secretary.",
      );
      const exists = d.users.find((m) => m.email === email);
      const code = id();
      if (!exists?.disabled && !exists?.firstLogin && (exists || signup)) {
        const ok = await send({
          id: code,
          recipient: email,
          subject: "Your private WLC link",
          body:
            "Use this link within 30 minutes to set your password. Ignore this message if you did not request access.\n" +
            c.origin +
            "/activate?code=" +
            code,
        });
        fail(ok, "Email could not be sent. Please contact WLC.");
        d.links = (d.links || []).filter(
          (l) => l.email !== email && l.exp > Date.now(),
        );
        d.links.push({
          hash: hash(code),
          exp: Date.now() + 1800000,
          email,
          name: f("name"),
        });
      }
      return view(
        "Check your inbox",
        p("If eligible, you’ll receive a one-time link valid for 30 minutes."),
      );
    }
    return view(
      claim
        ? "Welcome back to WLC"
        : signup
          ? "Create your account"
          : "Reset password",
      (claim
        ? p(
            "Enter your ClubExpress email. We’ll send a private link if your record matches. Your membership dates stay the same, even if your membership has lapsed. No charge to claim an account.",
          ) + link("/contact", "Email changed or no link? Contact membership")
        : signup
          ? link("/claim", "Already in ClubExpress? Claim your account", true)
          : "") +
        form(
          (signup
            ? p(
                "Already a member? Use your existing club email to claim your membership without paying again.",
              ) + field("name", "Full name", "", "text", "required")
            : "") + mailfield,
          "Send private link",
        ) +
        link("/login", "Member sign in") +
        " · " +
        link("/newsletter", "Join the email list"),
    );
  }
  if (path === "/activate") {
    const row = d.links?.find(
      (l) => l.hash === hash(x.get("code") || "") && l.exp > Date.now(),
    );
    fail(row, "This link is invalid or expired.");
    if (post) {
      const pass = f("password");
      fail(
        pass.length >= 12 && pass.length <= 200,
        "Choose 12–200 characters.",
      );
      let m = d.users.find((m) => m.email === row.email);
      if (!m) {
        m = {
          id: id(),
          email: row.email,
          name: row.name,
          role: "member",
          joined: today(),
          privacy: {},
        };
        d.users.push(m);
      }
      fail(!m.disabled && !m.firstLogin);
      if (!m.password)
        await boardUpdate(
          c,
          "account" + m.id,
          m.legacy
            ? "Existing member activated their account"
            : "New account created",
          "/admin/person/" + m.id,
        );
      m.password = password(pass);
      delete m.challenge;
      delete m.firstLogin;
      d.links = d.links.filter((l) => l.email !== row.email);
      await q("delete from wlc.sessions where uid=$1", m.id);
      return go(m.role === "member" ? "/login" : "/admin/login");
    }
    return view(
      "Set your password",
      form(p("At least 12 characters.") + pw, "Save password"),
    );
  }
  if (path === "/login" || path === "/admin/login") {
    const board = path.startsWith("/admin");
    if (u) return go(board ? "/admin" : "/lounge");
    // The club transaction locks this row on POST. Never replace a configured owner.
    if (board && !d.users.some((a) => a.role === "owner")) {
      const start = (message = "") =>
        view(
          "Set up administrator",
          (message ? '<p role="alert">' + esc(message) + "</p>" : "") +
            form(
              p(
                "First time only. Use the private setup code that came with your WLC download.",
              ) +
                field(
                  "email",
                  "Username",
                  "admin",
                  "text",
                  "readonly autocomplete=username",
                ) +
                field(
                  "recovery",
                  "Administrator email",
                  f("recovery"),
                  "email",
                  "required autocomplete=email",
                ) +
                field(
                  "password",
                  "Temporary password",
                  "",
                  "password",
                  "required autocomplete=current-password",
                ) +
                field(
                  "activation",
                  "Private setup code",
                  "",
                  "password",
                  "required autocomplete=off",
                ),
              "Continue",
            ),
        );
      if (!post) return start();
      if (
        email !== "admin" ||
        !match(f("password"), firstLogin.verifier) ||
        hash(f("activation")) !== firstLogin.activation
      )
        return start(
          "Check your temporary password and administrator setup code.",
        );
      const address = f("recovery").toLowerCase();
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ||
        d.users.some((a) => a.email === address)
      )
        return start(
          "Use a valid email that isn’t already linked to another account.",
        );
      d.users.push({
        id: id(),
        email: address,
        name: "WLC Administrator",
        password: firstLogin.verifier,
        role: "owner",
        firstLogin: true,
        privacy: {},
      });
      audit("First administrator setup started");
    }
    if (post) {
      const m =
        board && email === "admin"
          ? d.users.find((a) => a.role === "owner")
          : d.users.find((a) => a.email === email && email);
      const continued = !!(
        m?.challenge &&
        f("proof") &&
        f("code") &&
        m.challenge.expires > Date.now() &&
        m.challenge.digest === hash(f("proof"))
      );
      fail(
        (continued || match(f("password"), m?.password)) &&
          !m.disabled &&
          board === (m.role !== "member"),
        "Check your email, password and access.",
        403,
      );
      if (m.role !== "member") {
        if (m.firstLogin && !f("code")) {
          if (!f("activation"))
            return view(
              "Activate administrator access",
              form(
                p(
                  "Enter the private setup code supplied with your download and repeat your temporary password.",
                ) +
                  field("email", "Username", email, "text", "readonly") +
                  pw +
                  field(
                    "activation",
                    "Private setup code",
                    "",
                    "password",
                    "required autocomplete=off",
                  ),
                "Continue",
              ),
            );
          fail(
            hash(f("activation")) === firstLogin.activation,
            "Check the setup code.",
            403,
          );
          m.pendingFactor ||= new Secret({ size: 20 }).base32;
        }
        if (m.firstLogin)
          fail(m.pendingFactor, "Start administrator setup first.", 403);
        const key =
          m.factor || m.pendingFactor || new Secret({ size: 20 }).base32;
        const otp = new TOTP({
          issuer: "WLC Northshore",
          label: m.email,
          secret: key,
        });
        if (!m.factor && !m.pendingFactor) m.pendingFactor = key;
        if (!f("code")) {
          const proof = id();
          m.challenge = { digest: hash(proof), expires: Date.now() + 300000 };
          return view(
            "Two-step sign in",
            form(
              (m.factor
                ? ""
                : p(
                    "Scan this code in your authenticator app, then enter the six digits it shows.",
                  ) +
                  `<img alt="Authenticator setup" width=220 src="${await QR.toDataURL(otp.toString())}"><details><summary>Manual setup key</summary><code>${key}</code></details>`) +
                '<input type="hidden" name="email" value="' +
                esc(email) +
                '"><input type="hidden" name="proof" value="' +
                proof +
                '">' +
                (m.firstLogin
                  ? field(
                      "replacement",
                      "New permanent password (at least 16 characters)",
                      "",
                      "password",
                      "required minlength=16 maxlength=200 autocomplete=new-password",
                    )
                  : "") +
                field(
                  "code",
                  "Authenticator code",
                  "",
                  "text",
                  "required inputmode=numeric autocomplete=one-time-code maxlength=6 pattern=[0-9]{6}",
                ),
              "Verify and continue",
            ),
          );
        }
        const delta = otp.validate({ token: f("code"), window: 1 }),
          step = Math.floor(Date.now() / 30000) + delta;
        fail(
          delta !== null && step > (m.step || 0),
          "Use a new code from your authenticator.",
          403,
        );
        if (m.firstLogin) {
          const next = f("replacement");
          fail(
            next.length >= 16 && next.length <= 200,
            "Choose a password of 16–200 characters.",
          );
          m.password = password(next);
          delete m.firstLogin;
          await q("delete from wlc.sessions where uid=$1", m.id);
        }
        m.factor = key;
        delete m.pendingFactor;
        delete m.challenge;
        m.step = step;
      }
      await login(m.id);
      return go(
        m.role === "accountant"
          ? "/admin/banking"
          : m.role !== "member"
            ? "/admin"
            : "/lounge",
      );
    }
    return view(
      board ? "Administrator sign in" : "Member sign in",
      form(
        (board
          ? field(
              "email",
              "Username or email",
              "",
              "text",
              "required autocomplete=username",
            )
          : mailfield) + pw,
        "Sign in",
      ) +
        '<div class="access-links">' +
        link("/reset", "Forgot password?") +
        (board ? "" : link("/signup", "Create an account")) +
        "</div>" +
        (board
          ? ""
          : '<div class="returning">Previously with ClubExpress? ' +
            link("/claim", "Claim your membership") +
            "</div>"),
    );
  }
  if (path === "/admin/setup") {
    permission("owner");
    return view(
      "Club records",
      p(d.history.length + " imported records · " + d.loaded) +
        '<div class="quick">' +
        link("/admin/people", "Member directory", true) +
        link("/admin/history", "Review records") +
        link("/admin/banking", "Banking reports") +
        "</div>",
    );
  }
  if (path === "/admin/history") {
    permission("people");
    const pending = d.history.filter((r) => r.reason && !r.resolved);
    if (post) {
      const r = pending.find((r) => r.id === f("resolve"));
      fail(r);
      r.resolved = true;
      audit("Retained overlap as history " + r.id);
      return go(path);
    }
    return view(
      "Import history",
      p(
        d.history.length + " source records · " + pending.length + " to review",
      ) +
        link("/admin/people", "Manage people") +
        pending
          .map((r) =>
            form(
              h(r.name) +
                p([r.email, r.legacy, r.status, r.reason].join(" · ")) +
                btn("resolve", r.id, "Keep as history"),
            ),
          )
          .join("") +
        table(
          ["Name", "Record", "Type", "Status", "Term"],
          d.history.map((r) => [r.name, r.legacy, r.kind, r.status, r.expires]),
        ),
    );
  }
  if (["/admin/people", "/directory", "/community"].includes(path)) {
    const staff =
      path === "/admin/people" ||
      (path === "/directory" && allowed(u, "people"));
    if (staff) permission("people");
    if (path === "/directory") requireUser(true);
    const audience = staff ? "" : path === "/community" ? "Public" : "Members";
    if (post && staff) {
      fail(
        f("name") && (!email || !d.users.some((a) => a.email === email)),
        "Check name or duplicate email.",
      );
      const m = {
        id: id(),
        role: "member",
        status: "Pending",
        privacy: {},
        name: f("name"),
        email,
        joined: today(),
      };
      d.users.push(m);
      audit("Added private record " + m.id);
      return go("/admin/person/" + m.id);
    }
    const term = (x.get("q") || "").toLowerCase();
    let list = d.users
      .filter((m) => staff || visible(m, u, "name", audience))
      .map((m) => {
        if (staff) return m;
        return Object.fromEntries([
          ["id", m.id],
          ...Object.keys(fields)
            .filter((k) => visible(m, u, k, audience))
            .map((k) => [k, m[k]]),
        ]);
      })
      .filter(
        (m) =>
          (!staff || !x.get("status") || level(m) === x.get("status")) &&
          [
            ...Object.keys(fields),
            ...(staff ? ["legacy", "groups", "kind"] : []),
          ].some((k) =>
            String(m[k] || "")
              .toLowerCase()
              .includes(term),
          ),
      )
      .sort((a, b) =>
        a.name.split(" ").at(-1).localeCompare(b.name.split(" ").at(-1)),
      );
    const cols = [
      "legacy",
      "name",
      "email",
      "phone",
      "mobile",
      "kind",
      "joined",
      "expires",
      "status",
      "city",
      "state",
    ];
    if (staff && x.has("csv"))
      return csv("members", [cols, ...list.map((m) => cols.map((k) => m[k]))]);
    const n = Math.max(1, Number(x.get("page")) || 1),
      paging = (i) =>
        path + "?" + new URLSearchParams({ ...Object.fromEntries(x), page: i });
    return view(
      staff ? "Club directory" : "Member directory",
      (staff
        ? link("/admin/history", "Import history") +
          " · " +
          link("?csv=1", "Export people") +
          "<details><summary>Add a person</summary>" +
          form(
            field("name", "Name") + field("email", "Email", "", "email"),
            "Create private profile",
          ) +
          "</details>"
        : "") +
        form(
          field(
            "q",
            "Search names, interests, locations or contact details",
            term,
          ) +
            (staff
              ? select(
                  "status",
                  "Membership",
                  ["", "Active", "Pending", "Expired", "Visitor", "Suspended"],
                  x.get("status"),
                )
              : ""),
          "Search",
          path,
          "get",
        ) +
        link(path, "Reset") +
        " · " +
        link(paging(1) + "&all=1", "Show all for printing") +
        " " +
        print +
        p(list.length + " results") +
        grid(
          (x.has("all") ? list : list.slice((n - 1) * 20, n * 20))
            .map((m) =>
              card(
                image(m.photo) +
                  tagTitle(
                    link(
                      (staff ? "/admin/person/" : "/person/") + m.id,
                      m.name,
                    ),
                  ) +
                  p(
                    [m.city, m.state, m.email, m.phone, m.mobile, m.company]
                      .filter(Boolean)
                      .join(" · "),
                  ) +
                  (staff
                    ? p(
                        [m.legacy, level(m), m.kind, m.expires]
                          .filter(Boolean)
                          .join(" · "),
                      )
                    : ""),
              ),
            )
            .join(""),
        ) +
        (!x.has("all")
          ? (n > 1 ? link(paging(n - 1), "Previous", true) : "") +
            (n * 20 < list.length ? link(paging(n + 1), "Next", true) : "")
          : ""),
    );
  }
  if (path.startsWith("/person/")) {
    const m = d.users.find((a) => a.id === data[2]);
    fail(m && visible(m, u, "name"), "Private profile.", 403);
    return view(
      m.name,
      card(
        Object.keys(fields)
          .filter((k) => visible(m, u, k) && m[k])
          .map((k) =>
            k === "photo" ? image(m.photo) : p(fields[k] + " · " + m[k]),
          )
          .join(""),
      ),
    );
  }
  if (path === "/profile" || path.startsWith("/admin/person/")) {
    requireUser();
    const staff = path.startsWith("/admin");
    if (staff) permission("people");
    const m = staff ? d.users.find((a) => a.id === data[3]) : u;
    fail(m, "No record.", 404);
    if (post) {
      fail(f("name"));
      if (staff) {
        fail(
          m.role === "member" || u.role === "owner",
          "Owner access required.",
          403,
        );
        if (u.role === "owner" && m !== u && m.role !== "owner") {
          const role = f("role");
          fail(
            Object.hasOwn(roles, role) &&
              role !== "owner" &&
              (role === "member" || m.password),
            "Only verified accounts can receive staff or accounting access.",
          );
          if (role !== m.role) {
            m.role = role;
            await q("delete from wlc.sessions where uid=$1", m.id);
          }
        }
        if (m !== u && m.role === "member") {
          m.disabled = !!f("disabled");
          if (m.disabled)
            await q("delete from wlc.sessions where uid=$1", m.id);
          if (!m.password && email !== m.email) {
            fail(
              !email || !d.users.some((a) => a.email === email),
              "Duplicate email.",
            );
            m.email = email;
          }
        }
        m.kind = f("kind");
        m.status = f("status");
        m.expires = ["Lifetime", "Honorary Member"].includes(m.kind)
          ? "9999-12-31"
          : f("expires");
        m.groups = f("groups");
        m.notes = f("notes");
        fail(
          !f("legacy") ||
            !d.users.some((a) => a !== m && a.legacy === f("legacy")),
          "Member number already used.",
        );
        m.legacy = f("legacy");
      }
      for (const k of Object.keys(fields)) {
        if (k === "photo") {
          if (f("remove")) delete m.photo;
          const file = await upload();
          if (file) m.photo = file;
        } else if (k !== "email") m[k] = f(k);
        m.privacy[k] = f("show_" + k);
      }
      if (!staff) {
        if (Boolean(m.optin) !== !!f("optin"))
          preference(d, m.email, !!f("optin"));
        if (f("preferences")) m.memberMail = !!f("announcements");
      }
      audit("Updated profile " + m.id);
      return go(staff ? path : "/lounge");
    }
    const extra = staff
      ? h("Membership") +
        grid(
          field("legacy", "Number", m.legacy) +
            select(
              "kind",
              "Type",
              ["Member", "Honorary Member", "Lifetime", "Complimentary"],
              m.kind,
            ) +
            select(
              "status",
              "Status",
              ["Visitor", "Active", "Pending", "Expired"],
              m.status,
            ) +
            field("expires", "Expiration", m.expires, "date") +
            field("groups", "Committees", m.groups) +
            field("notes", "Officer notes", m.notes, "area") +
            (u.role === "owner" && m !== u && m.role !== "owner"
              ? select(
                  "role",
                  "Account type",
                  Object.keys(roles).filter((k) => k !== "owner"),
                  m.role,
                )
              : "") +
            check("disabled", "Suspend member", m.disabled),
        )
      : "";
    return view(
      staff ? m.name : "My profile",
      p(
        "Name visibility limits your entire profile. Authorized membership officers can review private fields.",
      ) +
        form(
          extra +
            Object.entries(fields)
              .map(
                ([k, t]) =>
                  `<div class=pair>${k === "photo" ? image(m.photo) + field("file", "Profile photo", "", "file", 'accept="image/jpeg,image/png"') + check("remove", "Remove photo") : field(k, t, m[k] || "", k === "bio" ? "area" : k === "email" ? "email" : "text", k === "email" && (!staff || m.password) ? "readonly" : "")}${select("show_" + k, "Visibility", audiences, m.privacy[k])}</div>`,
              )
              .join("") +
            (staff
              ? ""
              : h("Email preferences") +
                "<input type=hidden name=preferences value=1>" +
                check(
                  "announcements",
                  "Member announcements",
                  m.memberMail !== false,
                ) +
                check("optin", "Public newsletter", m.optin)),
          "Save profile",
        ) +
        link("/reset", "Change password"),
    );
  }
}
function tagTitle(s) {
  return "<h3>" + s + "</h3>";
}
