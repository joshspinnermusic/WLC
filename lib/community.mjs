import { mail, id, today, hash } from "./db.mjs";
import {
  go,
  field,
  form,
  select,
  card,
  grid,
  h,
  p,
  link,
  fail,
  table,
  usd,
  print,
  btn,
  esc,
  allowed,
} from "./ui.mjs";
const valid = (s) => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(s);
const contacts = (d) =>
  d.contacts ?? [
    ["President", "Jennifer Parkinson", "presidentwlcnorthshore@gmail.com"],
    ["Membership chair", "Candice Kuhnen", "membership@wlcnorthshore.org"],
    ["Secretary", "", "secretary@wlcnorthshore.org"],
  ];
const topics = [
  "General inquiry",
  "Membership",
  "ClubExpress account help",
  "Events and tickets",
  "Philanthropy",
  "Volunteering",
  "WLC Shop",
  "Other",
];
const directory = (d) =>
  h("Board contacts") +
  grid(
    contacts(d)
      .map(([role, name, email]) =>
        card(h(role) + (name ? p(name) : "") + link("mailto:" + email, email)),
      )
      .join(""),
  );
export const boardEmails = (d) => [
  ...new Set(
    [
      ...d.users
        .filter(
          (m) =>
            ["owner", "administrator"].includes(m.role) &&
            !m.disabled &&
            m.password,
        )
        .map((m) => m.email),
      ...(d.alerts || []),
    ]
      .filter(Boolean)
      .map((e) => e.toLowerCase()),
  ),
];
export async function notify(c, o) {
  const events = [...new Set(o.tickets.map((t) => t.item))];
  const sum = o.lines.reduce((s, l) => s + l.price * l.qty, 0);
  const body = [
    o.lines.map((l) => l.title + " × " + l.qty).join("\n"),
    sum ? "Payment received · " + usd(sum) : "Free registration",
    "Reference " + o.id,
    ...events.map((k) => c.origin + "/admin/guests/" + k),
    c.origin + "/admin/orders",
  ].join("\n");
  for (const email of new Set(
    [...boardEmails(c.d), c.d.accounting?.toLowerCase()].filter(Boolean),
  ))
    await mail(
      c.q,
      "alert-" + o.id + "-" + hash(email),
      email,
      events.length ? "WLC · New event registration" : "WLC · Payment received",
      email === c.d.accounting?.toLowerCase() &&
        !boardEmails(c.d).includes(email)
        ? body
            .split("\n")
            .filter((x) => !x.startsWith(c.origin + "/admin/"))
            .concat(c.origin + "/admin/banking")
            .join("\n")
        : body,
    );
}
export function roster(d, key) {
  return d.orders.filter(
    (o) =>
      o.status === "paid" &&
      (!o.refund ||
        o.refund < o.lines.reduce((s, l) => s + l.qty * l.price, 0)) &&
      o.tickets.some((t) => t.item === key),
  );
}
export async function community(c) {
  const { path, d, u, permission, post, f, x, view, requireUser, q, audit } = c;
  if (path === "/admin/board") {
    permission("studio");
    if (post) {
      const rows = [];
      for (let j = 0; j < 30; j++) {
        const r = ["role", "person", "address"].map((k) => f(k + j));
        if (!r.some(Boolean)) continue;
        fail(r[0] && valid(r[2]), "Each contact needs a role and an email.");
        rows.push(r);
      }
      d.contacts = rows;
      audit("Updated public board contacts");
      return go("/board");
    }
    return view(
      "Board contacts",
      p(
        "Only publish approved email addresses. Clear a row to remove it. New rows appear after saving.",
      ) +
        form(
          [...contacts(d), [], [], []]
            .slice(0, 30)
            .map(([r, n, e], j) =>
              grid(
                field("role" + j, "Role", r) +
                  field("person" + j, "Name", n) +
                  field("address" + j, "Public email", e, "email"),
              ),
            )
            .join(""),
          "Publish contacts",
        ),
    );
  }
  if (path === "/admin/connections") {
    permission("owner");
    if (post) {
      const a = f("alerts")
        .split(/[\s,;]+/)
        .filter(Boolean);
      fail(
        a.length <= 40 &&
          a.every(valid) &&
          (!f("accounting") || valid(f("accounting"))),
        "Check recipient addresses.",
      );
      d.alerts = a;
      d.accounting = f("accounting");
      audit("Updated alert recipients");
      return go(path + "?saved=1");
    }
    const env = process.env;
    const n = (await q("select count(*) as n from wlc.mail where not sent"))[0]
      .n;
    return view(
      "Club setup",
      grid(
        [
          [
            "Membership records",
            d.loaded ? "Directory ready" : "Loading records",
            "people",
          ],
          [
            "Stripe",
            env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET
              ? env.STRIPE_SECRET_KEY.includes("_live_")
                ? d.merchant
                  ? "Live checkout approved"
                  : "Confirm payout settings"
                : "Test mode"
              : "Keys required",
            "banking",
          ],
          [
            "Email",
            env.RESEND_API_KEY && env.MAIL_FROM
              ? env.MAIL_ENABLED === "yes"
                ? "Delivery enabled"
                : "Scheduled delivery paused"
              : "Sender setup required",
            "email",
          ],
          [
            "Printful",
            d.pfConnected ? "Connected" : "Connect your store",
            "printful",
          ],
          ["Board contacts", contacts(d).length + " published", "board"],
          ["Email lists", "Newsletters and member announcements", "email"],
        ]
          .map(([k, v, t]) => card(h(k) + p(v) + link("/admin/" + t, "Manage")))
          .join(""),
      ) +
        h("Board and accounting alerts") +
        p(
          "Administrators and additional board recipients get website, registration and payment updates. Accounting receives only registration and payment alerts. " +
            n +
            " messages queued.",
        ) +
        (x.has("saved") ? p("Recipients saved.") : "") +
        form(
          field("accounting", "Accounting email", d.accounting, "email") +
            field(
              "alerts",
              "Additional board emails, one per line",
              (d.alerts || []).join("\n"),
              "area",
            ),
          "Save recipients",
        ),
    );
  }
  if (path === "/board") return view("Our board", directory(d));
  if (path === "/contact") {
    if (post) {
      fail(
        f("name") &&
          valid(f("email")) &&
          topics.includes(f("topic")) &&
          f("text"),
        "Enter your name, email, topic and message.",
      );
      const m = {
        id: id(),
        name: f("name"),
        email: f("email"),
        text: f("topic") + " · " + f("text"),
        day: today(),
      };
      d.mailbox.unshift(m);
      const role = ["Membership", "ClubExpress account help"].includes(
        f("topic"),
      )
        ? "membership"
        : "secretary";
      const to = contacts(d).find((r) =>
        r[0].toLowerCase().includes(role),
      )?.[2];
      await mail(
        q,
        "contact" + m.id,
        to,
        "WLC · " + f("topic"),
        "A message is waiting in the WLC inbox.\n" + c.origin + "/admin/inbox",
      );
      return go("/contact?sent=1");
    }
    return view(
      "Contact WLC",
      (x.has("sent")
        ? p("Thank you. Your message is in the club inbox.")
        : form(
            grid(
              field("name", "Name", u?.name) +
                field("email", "Email", u?.email, "email"),
            ) +
              select("topic", "How can we help?", topics) +
              field("text", "Message", "", "area"),
            "Send message",
          )) + directory(d),
    );
  }
  if (path.startsWith("/going/")) {
    requireUser();
    const key = path.split("/")[2],
      rows = roster(d, key);
    fail(
      allowed(u, "events") || rows.some((o) => o.uid === u.id),
      "Only confirmed registrants and board administrators may see this list.",
      403,
    );
    const names = rows
      .flatMap((o) =>
        o.tickets.filter((t) => t.item === key).map((t) => t.name),
      )
      .sort((a, b) => a.localeCompare(b));
    return view(
      d.items.find((i) => i.id === key)?.title || "Event",
      h("Who’s going · " + names.length) +
        print +
        table(
          ["Attendee"],
          names.map((n) => [n]),
        ),
    );
  }
}
