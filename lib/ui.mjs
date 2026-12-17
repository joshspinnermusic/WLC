import pages from "./pages.json" with { type: "json" };
export const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export const json = (v) => JSON.stringify(v).replaceAll("<", "\\u003c");
export const usd = (n) =>
  Number.isFinite(n)
    ? (n / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })
    : "Unverified";
export const tag = (k, t = "", at = "") => `<${k} ${at}>${t}</${k}>`;
export const link = (path, label, btn = false) =>
  `<a ${btn ? "class=go" : ""} href="${esc(path)}">${esc(label)}</a>`;
export const btn = (name, value, label) =>
  `<button name="${esc(name)}" value="${esc(value)}">${esc(label)}</button>`;
export const form = (html, label, path = "", method = "post") =>
  `<form class=card enctype="multipart/form-data" action="${esc(path)}" method="${method}">${html}${label ? tag("button", esc(label)) : ""}</form>`;
export const field = (k, label, v = "", type = "text", attr = "") =>
  `<label>${esc(label)}${type === "area" ? `<textarea name="${k}" ${attr}>${esc(v)}</textarea>` : `<input name="${k}" type="${type}" value="${esc(v)}" ${attr}>`}</label>`;
export const check = (k, label, on = false) =>
  `<label><input type=checkbox name="${k}" ${on ? "checked" : ""}> ${esc(label)}</label>`;
export const select = (k, label, opts, v) =>
  `<label>${esc(label)}<select name="${k}">${opts.map((o) => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
export const grid = (s) => tag("div", s, "class=grid");
export const card = (s) => tag("article", s, "class=card");
export const h = (s) => tag("h2", esc(s));
export const p = (s) => tag("p", esc(s));
export const print =
  '<button type=button onclick="window.print()">Print or save PDF</button>';
export const go = (path) =>
  new Response(null, { status: 303, headers: { Location: path } });
export const fail = (ok, message = "Check your entries.", status = 400) => {
  if (!ok) throw Object.assign(new Error(message), { http: status });
};
export function rawPage(path) {
  return pages[path] || pages["/"];
}
export const fallback = (path) =>
  new Response(pages[path] || pages["/lounge"], {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
export function render({ path, u, d, cart, staff }, title, body) {
  let html = rawPage(body === undefined ? path : "/contact");
  const replace = (exp, value) => {
    html = html.replace(exp, () => value);
  };
  const access = [
    "/login",
    "/admin/login",
    "/signup",
    "/activate",
    "/claim",
    "/reset",
  ].includes(path);
  if (access && body !== undefined) {
    const admin = path === "/admin/login";
    const tab = (url, label, chosen) =>
      '<a href="' +
      url +
      '" ' +
      (chosen ? 'aria-current="page"' : "") +
      ">" +
      label +
      "</a>";
    const tabs = ["Member sign in", "Administrator sign in"].includes(title)
      ? '<nav class="access-switch" aria-label="Sign in as">' +
        tab("/login", "Member", !admin) +
        tab("/admin/login", "Administrator", admin) +
        "</nav>"
      : "";
    const back = tabs
      ? ""
      : link(admin ? "/admin/login" : "/login", "Return to sign in");
    html =
      html.slice(0, html.indexOf("<body")) +
      '<body class="access"><main id="main"><div class="identity"><canvas class="drawing" aria-hidden="true"></canvas><a href="/" aria-label="WLC home"><img src="/static/crest.png" alt="WLC Northshore, established 1874"></a></div>' +
      '<div class="signin"><div class="access-body"><a class="home-link" href="/">← WLC home</a>' +
      tabs +
      "<h1>" +
      esc(title) +
      "</h1>" +
      body +
      '<div class="access-bottom">' +
      back +
      link("/contact", "Contact WLC") +
      "</div></div></div></main></body></html>";
    replace(
      /<title>.*?<\/title>/,
      "<title>" + esc(title) + " | WLC Northshore</title>",
    );
  } else if (body !== undefined) {
    replace(/ aria-current="page"/g, "");
    replace(
      'href="' + path + '" >',
      'href="' + path + '" aria-current="page">',
    );
    replace(
      /<title>.*?<\/title>/,
      "<title>" + esc(title) + " | WLC Northshore</title>",
    );
    replace(
      /data-page=".*?"/,
      'data-page="' +
        (path.includes("login")
          ? "auth"
          : path === "/signup"
            ? "auth"
            : path.slice(1).replaceAll("/", "-")) +
        '"',
    );
    const nav = u
      ? `<aside>${link("/lounge", "Members Lounge")}${link("/profile", "Profile")}${link("/directory", "Directory")}${link("/events", "Calendar")}${staff ? link("/admin", "Control Panel") : u.role === "accountant" ? link("/admin/banking", "Banking") : ""}<form method=post action="/logout"><button>Sign out</button></form></aside>`
      : "";
    replace(
      /<main id="main">[\s\S]*?<\/main>/,
      `<main id="main"><section class=desk><div class=wrap>${nav}<h1>${esc(title)}</h1>${body}</div></section></main>`,
    );
  }
  const site = d.content;
  replace(
    'aria-label="View cart, 0 items"',
    'aria-label="View cart, ' + cart.reduce((s, l) => s + l.qty, 0) + ' items"',
  );
  replace('id="count">0', 'id="count">' + cart.reduce((s, l) => s + l.qty, 0));
  if (site.alert && !access)
    replace(
      '<main id="main">',
      '<main id="main"><div class=flash>' + esc(site.alert) + "</div>",
    );
  if (path === "/") {
    if (site.discover) replace("About WLC", esc(site.discover));
    if (site.join) replace("Become a Member", esc(site.join));
    if (site.popup && site.until >= d.today)
      replace(
        "</main>",
        `<dialog id=feature data-revision="${esc(site.version)}"><form method=dialog><button>×</button></form>${h(site.popup)}${p(site.message)}${link(site.url, site.button, true)}</dialog></main>`,
      );
  }
  if (path === "/membership" && site.membership)
    replace("<h1>Membership</h1>", "<h1>" + esc(site.membership) + "</h1>");
  if (path === "/about")
    replace(
      /const raw=.*?;const history=/,
      "const raw=" + json(site.timeline) + ";const history=",
    );
  if (path === "/events")
    replace(
      /const events=.*?;const fmt=/,
      "const events=" +
        json(
          d.items
            .filter((i) => i.kind === "event" && i.published)
            .sort((a, b) => a.date.localeCompare(b.date))
            .map((i) => ({
              id: i.id,
              date: i.date,
              title: i.title,
              start: i.start,
              end: i.end,
              art: i.art,
              desc: i.desc,
              location: i.location,
              price: i.price,
              url: "/item/" + i.id,
              register: !!i.booking,
              photo: !!i.image,
            })),
        ) +
        ";const fmt=",
    );
  for (const network of ["instagram", "facebook"])
    if (site[network])
      replace(
        new RegExp('href="https://www\\.' + network + '\\.com/[^"]*"'),
        'href="' + esc(site[network]) + '"',
      );
  replace(
    /href="\/admin">Board sign in/g,
    'href="/admin/login">Administrator sign in',
  );
  replace("Club news</a>", 'Club news</a><a href="/gallery">Photo albums</a>');
  replace(
    "Terms of Use</a>",
    'Terms of Use</a> · <a href="/preferences">Cookie preferences</a>',
  );
  const blocks = (site.sections?.[path] || [])
    .map(
      (r) =>
        '<section class="story ' +
        (r.layout === "Burgundy"
          ? "wine"
          : r.layout === "Photo right"
            ? "reverse"
            : "") +
        '">' +
        (r.image
          ? '<img loading="lazy" src="/file/' +
            esc(r.image) +
            '" alt="' +
            esc(r.alt) +
            '">'
          : "") +
        "<div>" +
        h(r.heading) +
        p(r.copy) +
        (r.url ? link(r.url, r.label) : "") +
        "</div></section>",
    )
    .join("");
  const isPublic = [
    "/",
    "/about",
    "/membership",
    "/philanthropy",
    "/events",
    "/shop",
    "/contact",
    "/board",
    "/volunteer",
    "/news",
  ].includes(path);
  const photos = {
    "/": [
      "6412",
      "Club members at a rooftop gathering",
      "Member gatherings",
      "Meet other members at Coffee Talks, game nights and club outings.",
      "/events",
      "Browse events",
    ],
    "/about": [
      "1871",
      "WLC members at Writers Theatre",
      "Writers Theatre",
      "Our clubhouse is at 325 Tudor Court in Glencoe.",
      "/contact",
      "Contact WLC",
    ],
    "/events": [
      "5364",
      "Guests seated for a WLC program",
      "Attending a program",
      "Check the event listing for the location, time and registration details.",
      "/lounge",
      "My registrations",
    ],
    "/membership": [
      "6936",
      "Members gathered after a program",
      "Club membership",
      "Annual dues are $75. Returning members can use their ClubExpress email to keep their current membership dates.",
      "/join",
      "Join or renew",
    ],
  };
  const story = photos[path];
  const feature = story
    ? '<section class="club-life"><img loading="lazy" src="/static/club-' +
      story[0] +
      '.webp" alt="' +
      story[1] +
      '"><div>' +
      h(story[2]) +
      p(story[3]) +
      link(story[4], story[5] + " →") +
      "</div></section>"
    : "";
  const signup = isPublic
    ? '<section class="news-strip"><div>' +
      h("WLC newsletter") +
      p("Club news and upcoming events, delivered by email.") +
      '</div><form action="/newsletter" method="post"><label for="list-address">Email address</label><div><input type="email" autocomplete="email" name="email" id="list-address" placeholder="you@example.com" required maxlength="254"><button>Sign up</button></div></form></section>'
    : "";
  replace(
    '<footer class="foot">',
    feature + blocks + signup + '<footer class="foot">',
  );
  replace(
    "Club news</a>",
    'Club news</a><a href="/newsletter">Email signup</a>',
  );
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
export const fields = {
  name: "Full name",
  nickname: "Preferred name",
  pronouns: "Pronouns",
  bio: "About me",
  interests: "Interests",
  company: "Company or profession",
  skills: "Volunteer interests",
  hobbies: "Hobbies",
  website: "Website",
  social: "Social links",
  birthday: "Birthday",
  anniversary: "Anniversary",
  email: "Sign-in email",
  secondary: "Secondary email",
  phone: "Home phone",
  mobile: "Mobile",
  address: "Street address",
  unit: "Unit",
  city: "City",
  state: "State",
  country: "Country",
  postal: "ZIP code",
  photo: "Portrait",
};
export const roles = {
  owner: "*",
  accountant: "banking",
  administrator:
    "people events orders banking studio inbox documents grants shifts polls email products cards",
  member: "",
};
export function allowed(u, k) {
  return (
    !!u &&
    !u.disabled &&
    (u.role === "owner" || (roles[u.role] || "").split(" ").includes(k))
  );
}
export function table(cols, data) {
  return (
    "<div class=scroll><table><tr>" +
    cols.map((k) => tag("th", esc(k))).join("") +
    "</tr>" +
    data
      .map((r) => "<tr>" + r.map((v) => tag("td", esc(v))).join("") + "</tr>")
      .join("") +
    "</table></div>"
  );
}
export function csv(name, data) {
  return new Response(
    data
      .map((row) =>
        row
          .map((v) => {
            let t = String(v ?? "");
            if (/^\s*[=+@-]/.test(t) && !/^-\d+(\.\d+)?$/.test(t)) t = "'" + t;
            return '"' + t.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n"),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=" + name + ".csv",
      },
    },
  );
}
