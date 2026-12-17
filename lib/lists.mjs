import { active, hash, id, mail, today } from "./db.mjs";
import { boardEmails } from "./community.mjs";
import {
  card,
  check,
  csv,
  fail,
  field,
  form,
  go,
  grid,
  h,
  link,
  p,
  select,
  table,
} from "./ui.mjs";

const publicList = "Newsletter subscribers",
  members = "Active members",
  board = "Board updates";
const valid = (s) => s.length <= 254 && /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(s);
export function audiences(d) {
  const subscribed = new Set(
    d.users
      .filter((m) => !m.disabled && m.optin && m.email)
      .map((m) => m.email.toLowerCase()),
  );
  for (const row of d.newsletters || []) {
    if (row.status === "confirmed") subscribed.add(row.email);
    if (row.status === "removed") subscribed.delete(row.email);
  }
  return {
    [members]: [
      ...new Set(
        d.users
          .filter(
            (m) =>
              active(m) &&
              m.email &&
              m.role === "member" &&
              m.memberMail !== false,
          )
          .map((m) => m.email.toLowerCase()),
      ),
    ],
    [board]: boardEmails(d),
    [publicList]: Array.from(subscribed),
  };
}
export function preference(d, email, on) {
  if (!valid(email)) return;
  const list = (d.newsletters ??= []);
  let r = list.find((a) => a.email === email);
  if (!r) {
    r = { email };
    list.push(r);
  }
  Object.assign(r, { status: on ? "confirmed" : "removed", day: today() });
  delete r.proof;
  delete r.until;
  const user = d.users.find((m) => m.email === email);
  if (user) user.optin = on;
}
export async function boardUpdate(c, key, subject, path) {
  for (const e of boardEmails(c.d))
    await mail(
      c.q,
      "board-" + key + hash(e),
      e,
      "WLC · " + subject,
      "Sign in to review this update.\n" + c.origin + path,
    );
}
export async function lists(c) {
  const { path, post, x, f, d, q, origin, permission, view, audit } = c;
  if (path === "/newsletter") {
    if (post) {
      const email = f("email").toLowerCase();
      fail(valid(email), "Enter a valid email address.");
      const list = (d.newsletters ??= []);
      let row = list.find((a) => a.email === email);
      if (!row) {
        row = { email };
        list.push(row);
      }
      if (
        row.status !== "confirmed" &&
        !(row.requested > Date.now() - 600000)
      ) {
        const code = id();
        row.requested = Date.now();
        row.proof = hash(code);
        row.until = Date.now() + 7 * 86400000;
        await q(
          "delete from wlc.mail where not sent and subject=$1 and recipient=$2",
          "Confirm your WLC newsletter signup",
          email,
        );
        await mail(
          q,
          "verify-" + id(),
          email,
          "Confirm your WLC newsletter signup",
          "Please confirm your address to receive WLC event announcements and club news.\n" +
            origin +
            "/newsletter/confirm?token=" +
            code +
            "\n\nThe link expires in seven days. If you did not sign up, you can ignore this message.",
        );
      }
      return go("/newsletter?sent=1");
    }
    return view(
      "WLC newsletter",
      x.has("sent")
        ? p(
            "If your address is new, look for a confirmation email. You’ll be subscribed after you confirm.",
          ) + link("/events", "View events", true)
        : form(
            p(
              "Get event announcements and news from the club. Anyone can subscribe.",
            ) +
              field(
                "email",
                "Email address",
                "",
                "email",
                "required autocomplete=email maxlength=254",
              ),
            "Sign up",
          ),
    );
  }
  if (path === "/newsletter/confirm") {
    const row = d.newsletters?.find(
      (r) => r.proof === hash(x.get("token") || "") && r.until > Date.now(),
    );
    if (!row)
      return view(
        "Newsletter signup",
        p("This link has expired or was already used.") +
          link("/newsletter", "Sign up again"),
      );
    if (post) {
      preference(d, row.email, true);
      return go("/newsletter/thanks");
    }
    return view(
      "Confirm your email",
      form(
        p(
          "Receive public news and events from WLC. You can unsubscribe at any time.",
        ),
        "Confirm subscription",
      ),
    );
  }
  if (path === "/newsletter/thanks")
    return view(
      "You’re subscribed",
      link("/events", "View upcoming events", true),
    );
  if (path === "/unsubscribe") {
    const token = hash(x.get("token") || "");
    const row = d.optouts?.find((r) => r.token === token);
    fail(row, "This link is invalid.");
    if (post) {
      if (row.group === publicList) preference(d, row.email, false);
      else
        for (const m of d.users)
          if (m.email === row.email) m.memberMail = false;
      await q(
        "delete from wlc.mail where not sent and recipient=$1 and id like $2",
        row.email,
        (row.group === publicList ? "publicnews-" : "membernews-") + "%",
      );
      return view(
        "Email preferences saved",
        p("You can still receive receipts and account messages."),
      );
    }
    return view(
      "Email preferences",
      form(
        p(
          row.group === publicList
            ? "Stop receiving the public newsletter?"
            : "Stop receiving member announcements?",
        ),
        "Unsubscribe",
      ),
    );
  }
  if (path !== "/admin/email") return;
  permission("email");
  const groups = audiences(d),
    group = f("group");
  if (x.has("export"))
    return csv("newsletter", [
      ["Email"],
      ...groups[publicList].map((e) => [e]),
    ]);
  if (post) {
    fail(
      Object.hasOwn(groups, group) && f("subject") && f("text") && f("confirm"),
      "Select an audience, add a subject and message, and confirm delivery.",
    );
    fail(groups[group].length, "This list has no recipients yet.");
    fail(
      process.env.MAIL_ENABLED === "yes" &&
        process.env.RESEND_API_KEY &&
        process.env.MAIL_FROM,
      "Connect the email sender and enable delivery in Netlify first.",
    );
    const batch = id();
    for (const email of groups[group]) {
      let body = f("text");
      if (group !== board) {
        const secret = id();
        (d.optouts ??= []).push({ token: hash(secret), group, email });
        body +=
          "\n\nWLC Northshore · 321 Park Ave, Glencoe, IL 60022\nUnsubscribe from this list: " +
          origin +
          "/unsubscribe?token=" +
          secret;
      }
      await mail(
        q,
        (group === publicList
          ? "publicnews-"
          : group === board
            ? "boardnews-"
            : "membernews-") +
          batch +
          hash(email),
        email,
        f("subject"),
        body,
      );
    }
    audit("Email · " + group + " · " + groups[group].length);
    return go("/admin/email?queued=1");
  }
  const pending = (d.newsletters || []).filter(
    (r) => r.proof && r.until > Date.now(),
  ).length;
  return view(
    "Email lists",
    (x.has("queued") ? p("Messages queued for individual delivery.") : "") +
      grid(
        Object.entries(groups)
          .map(([k, emails]) =>
            card(
              h(k) +
                p(emails.length + " recipients") +
                p(
                  k === members
                    ? "Club announcements for current members."
                    : k === board
                      ? "Website alerts and board communications."
                      : pending + " waiting for confirmation.",
                ),
            ),
          )
          .join(""),
      ) +
      form(
        select("group", "Send to", ["", members, board, publicList]) +
          field("subject", "Subject") +
          field("text", "Message", "", "area") +
          check("confirm", "I reviewed the message and audience."),
        "Queue individual emails",
      ) +
      '<div class="quick">' +
      link("/newsletter", "Signup page") +
      link("?export=1", "Export newsletter list") +
      (c.u.role === "owner"
        ? link("/admin/connections", "Board and accounting recipients")
        : "") +
      "</div>" +
      "<details><summary>Newsletter subscribers</summary>" +
      table(
        ["Email"],
        groups[publicList].map((e) => [e]),
      ) +
      "</details>",
  );
}
