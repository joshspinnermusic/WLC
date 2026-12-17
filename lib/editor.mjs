import { id } from "./db.mjs";
import {
  form,
  go,
  link,
  field,
  select,
  btn,
  h,
  p,
  grid,
  card,
  fail,
  esc,
} from "./ui.mjs";
const pages = {
  Home: "/",
  About: "/about",
  Membership: "/membership",
  Events: "/events",
  Philanthropy: "/philanthropy",
  Contact: "/contact",
  Shop: "/shop",
};
export async function editor(c) {
  const { path, d, post, x, f, view, permission, audit } = c;
  if (path !== "/admin/sections") return;
  permission("studio");
  const name = Object.hasOwn(pages, x.get("page")) ? x.get("page") : "Home";
  const route = pages[name],
    here = path + "?page=" + name;
  const draft = structuredClone(d.draft || d.content);
  draft.sections ??= {};
  const rows = (draft.sections[route] ??= []);
  const index = rows.findIndex((r) => r.id === x.get("edit"));
  const item = rows[index] || {};
  if (post) {
    const a = f("action");
    if (a === "publish") {
      d.prior = d.content;
      d.content = draft;
      delete d.draft;
    } else {
      if (a === "save") {
        const url = f("url");
        fail(
          f("heading") &&
            (!url ||
              (/^(https:\/\/[a-z0-9.-]+\/?|\/(?!\/))[^\s\\]*$/i.test(url) &&
                !url.startsWith("//") &&
                f("label"))),
          "Add a heading and use a valid button label and link.",
        );
        const layout = f("layout");
        fail(["Ivory", "Burgundy", "Photo right"].includes(layout));
        const image = (await c.upload()) || (f("clear") ? "" : item.image);
        fail(!image || f("alt"), "Describe your photo.");
        const row = {
          id: item.id || id(),
          heading: f("heading"),
          copy: f("copy"),
          layout,
          url,
          label: f("label"),
          image,
          alt: f("alt"),
        };
        if (index >= 0) rows[index] = row;
        else rows.push(row);
      } else {
        const n = rows.findIndex((r) => r.id === f("target"));
        fail(n >= 0);
        if (a === "delete") rows.splice(n, 1);
        else {
          const other = n + (a === "up" ? -1 : 1);
          fail(rows[other]);
          [rows[n], rows[other]] = [rows[other], rows[n]];
        }
      }
      draft.version = id();
      d.draft = draft;
    }
    audit("Website sections · " + name + " · " + a);
    return go(here);
  }
  return view(
    "Page sections",
    link("/admin/studio", "Site settings and restore") +
      "<div class=quick>" +
      Object.keys(pages)
        .map((k) => link(path + "?page=" + k, k, k === name))
        .join("") +
      "</div>" +
      h(name) +
      p(
        "Sections appear below the main page. Preview the draft before publishing all site changes.",
      ) +
      "<div class=quick>" +
      link(route + "?preview=1", "Preview page", true) +
      (d.draft ? form(btn("action", "publish", "Publish all changes")) : "") +
      "</div>" +
      rows
        .map((r, n) =>
          form(
            '<input type=hidden name=target value="' +
              r.id +
              '">' +
              h(r.heading) +
              p(r.copy) +
              link(here + "&edit=" + r.id + "#section", "Edit") +
              " " +
              (n ? btn("action", "up", "Move up") : "") +
              (n + 1 < rows.length ? btn("action", "down", "Move down") : "") +
              btn("action", "delete", "Remove from draft"),
          ),
        )
        .join("") +
      "<div id=section>" +
      h(item.id ? "Edit section" : "Add section") +
      form(
        field("heading", "Heading", item.heading) +
          field("copy", "Text", item.copy, "area") +
          grid(
            select(
              "layout",
              "Layout",
              ["Ivory", "Burgundy", "Photo right"],
              item.layout,
            ) +
              field(
                "file",
                "Photo · JPEG or PNG",
                "",
                "file",
                'accept="image/jpeg,image/png"',
              ),
          ) +
          field("alt", "Photo description", item.alt) +
          (item.image
            ? "<label><input type=checkbox name=clear> Remove photo</label>"
            : "") +
          grid(
            field("label", "Button label", item.label) +
              field("url", "Link, e.g. /events", item.url),
          ) +
          btn("action", "save", "Save draft"),
      ) +
      "</div>" +
      '<section class="story" id="sample"><div><h2></h2><p></p><strong></strong></div><img alt="" hidden></section>',
  );
}
