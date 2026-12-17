import { id } from "./db.mjs";
import {
  fail,
  go,
  form,
  btn,
  field,
  check,
  card,
  h,
  p,
  link,
  grid,
  esc,
  usd,
} from "./ui.mjs";
export const hasMerch = (o) => o.lines.some((l) => l.variant);
export const picture = (i) =>
  i.preview && /^https:\/\/([\w-]+\.)*printful\.com\//.test(i.preview)
    ? '<img loading="lazy" width="340" alt="" src="' + esc(i.preview) + '">'
    : "";
async function api(d, path, body) {
  const token = d.pfToken || process.env.PRINTFUL_TOKEN;
  fail(d.pfConnected && token, "Connect your Printful store first.");
  const r = await fetch("https://api.printful.com/" + path, {
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(d.pfStore ? { "X-PF-Store-Id": d.pfStore } : {}),
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(6500),
  });
  fail(
    r.ok,
    "Printful could not complete this request. Check store access, order status and shipping details before retrying.",
  );
  return (await r.json()).result;
}
export async function fulfill(d, o, confirm = false) {
  fail(
    o &&
      o.status === "paid" &&
      !o.refund &&
      o.ship?.address &&
      hasMerch(o) &&
      o.production,
    "Only live paid orders with shipping can be fulfilled.",
  );
  const a = o.ship.address;
  const items = o.lines
    .filter((l) => l.variant)
    .map((l) => ({ sync_variant_id: l.variant, quantity: l.qty }));
  if (!o.pf) {
    const result = await api(d, "orders", {
      external_id: o.id.slice(0, 30),
      recipient: {
        name: o.ship.name,
        address1: a.line1,
        address2: a.line2 || "",
        city: a.city,
        state_code: a.state,
        country_code: a.country,
        zip: a.postal_code,
        email: o.email,
      },
      items,
    });
    o.pf = String(result.id);
    o.stage = result.status;
    o.cost = result.costs?.total;
  }
  if (confirm && o.stage === "draft") {
    const result = await api(d, "orders/" + o.pf + "/confirm", {});
    o.stage = result.status;
  }
}
export async function printful(c) {
  const { d, path, x, post, f, view, permission, audit } = c;
  if (path !== "/admin/printful") return;
  permission("products");
  if (post) {
    const a = f("action");
    if (a === "connect") {
      permission("owner");
      fail(!d.pfConnected, "Disconnect the previous store first.");
      d.pfToken = f("token");
      d.pfStore = f("store");
      fail(!d.pfStore || /^\d+$/.test(d.pfStore), "Use a numeric store ID.");
      d.pfConnected = true;
      await api(d, "store/products?limit=1");
    } else if (a === "disconnect") {
      permission("owner");
      d.pfConnected = false;
      d.pfAuto = false;
      for (const o of d.orders) delete o.autoQueued;
      delete d.pfToken;
      delete d.pfStore;
      for (const i of d.items) if (i.variant) i.published = false;
    } else if (a === "auto") {
      permission("owner");
      d.pfAuto = !!f("confirmed");
      if (!d.pfAuto) for (const o of d.orders) delete o.autoQueued;
    } else if (f("sync")) {
      const key = f("sync");
      fail(/^\d+$/.test(key));
      const data = await api(d, "store/products/" + key);
      for (const i of d.items) if (i.pfProduct === key) i.published = false;
      let count = 0;
      for (const v of data.sync_variants) {
        const price = Math.round(Number(v.retail_price) * 100);
        if (
          !v.synced ||
          v.is_ignored ||
          v.currency !== "USD" ||
          !(price > 0) ||
          ["discontinued", "out_of_stock"].includes(v.availability_status)
        )
          continue;
        let i = d.items.find((i) => i.variant === v.id);
        if (!i) {
          i = { id: id(), kind: "product" };
          d.items.push(i);
        }
        Object.assign(i, {
          variant: v.id,
          pfProduct: key,
          title: v.name,
          price,
          published: true,
          preview:
            v.files?.find((a) => a.type === "preview")?.preview_url ||
            data.sync_product.thumbnail_url,
        });
        count++;
      }
      fail(count, "No synced, available USD variants were found.");
    } else {
      const o = d.orders.find(
        (o) =>
          o.id === f("draft") || o.id === f("confirm") || o.id === f("refresh"),
      );
      fail(o);
      if (f("refresh")) {
        const r = await api(d, "orders/@" + o.id.slice(0, 30));
        o.pf = String(r.id);
        o.stage = r.status;
        o.cost = r.costs?.total;
      } else await fulfill(d, o, !!f("confirm"));
    }
    audit("Printful · " + (a || f("sync") || "order update"));
    return go(path);
  }
  const owner = c.u.role === "owner";
  if (!d.pfConnected)
    return view(
      "Connect Printful",
      p(
        "Connect the club’s API store. Products and variants come from Printful. Stripe collects payment here. Printful bills the club for production and shipping.",
      ) +
        (owner
          ? form(
              link(
                "https://developers.printful.com/",
                "Get a private token from Printful",
              ) +
                field(
                  "token",
                  "Store token · leave blank if configured in Netlify",
                  "",
                  "password",
                  "autocomplete=off",
                ) +
                field("store", "Store ID if using an account token") +
                btn("action", "connect", "Connect Printful"),
            )
          : p("Ask the founding administrator to connect the store.")),
    );
  const offset = Math.max(0, parseInt(x.get("offset")) || 0);
  const list = x.has("catalog")
    ? await api(d, "store/products?limit=20&offset=" + offset)
    : [];
  return view(
    "Printful",
    p(
      "Connected · US shipping only. Include fulfillment, tax and shipping costs in the merchandise price before publishing.",
    ) +
      link("?catalog=1", "Browse Printful products", true) +
      " " +
      link("/shop", "View store") +
      grid(
        list
          .map((i) =>
            form(h(i.name) + btn("sync", i.id, "Sync and publish variants")),
          )
          .join(""),
      ) +
      (offset ? link("?catalog=1&offset=" + (offset - 20), "Previous") : "") +
      (list.length === 20
        ? link("?catalog=1&offset=" + (offset + 20), "Next")
        : "") +
      h("Fulfillment") +
      (owner
        ? form(
            check(
              "confirmed",
              "Automatically submit new paid live orders to production and charge WLC’s Printful billing method",
              d.pfAuto,
            ) + btn("action", "auto", "Save automation"),
          )
        : "") +
      (d.orders
        .filter((o) => hasMerch(o) && o.status === "paid")
        .reverse()
        .map((o) =>
          form(
            p(o.day + " · " + o.id + " · " + (o.stage || "Awaiting review")) +
              p(
                o.lines
                  .filter((l) => l.variant)
                  .map((l) => l.title + " × " + l.qty)
                  .join(", "),
              ) +
              (o.production && !o.refund
                ? (!o.pf
                    ? btn("draft", o.id, "Create draft")
                    : o.stage === "draft"
                      ? btn(
                          "confirm",
                          o.id,
                          "Submit to production · " +
                            (o.cost ? "$" + o.cost : "charges apply"),
                        )
                      : "") + btn("refresh", o.id, "Refresh status")
                : p("Test or refunded order")),
          ),
        )
        .join("") || p("No paid merchandise orders yet.")) +
      (owner
        ? "<details><summary>Store settings</summary>" +
          form(
            btn("action", "disconnect", "Disconnect and hide synced products"),
          ) +
          "</details>"
        : ""),
  );
}
