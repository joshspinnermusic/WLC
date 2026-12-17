import { renewal, syncRenewal } from "./renew.mjs";
import { roster, notify } from "./community.mjs";
import { picture, hasMerch } from "./printful.mjs";
import Stripe from "stripe";
import QR from "qrcode";
import { id, today, day, active, mail } from "./db.mjs";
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
  allowed,
  usd,
  table,
  csv,
} from "./ui.mjs";
export const cents = (s) => {
  fail(/^\d{1,5}(\.\d{1,2})?$/.test(s || "0"), "Enter a valid amount.");
  return Math.round(Number(s || 0) * 100);
};
const sum = (a) => a.reduce((s, l) => s + l.amount, 0);
const total = (o) => o.lines.reduce((s, l) => s + l.price * l.qty, 0);
const key = () => process.env.STRIPE_SECRET_KEY;
const live = () => !!key()?.includes("_live_");
const stripe = () => new Stripe(key(), { timeout: 6000, maxNetworkRetries: 0 });
const configured = () => key() && process.env.STRIPE_WEBHOOK_SECRET;
const status = (d) =>
  !configured()
    ? "Not connected"
    : !live()
      ? "Test mode"
      : d.merchant
        ? "Officer confirmed · live mode"
        : "Live checkout paused";
async function verify(provider, expected, d) {
  const a = await provider.accounts.retrieve();
  fail(
    a.id === expected && a.charges_enabled && a.payouts_enabled,
    "Check the WLC Stripe account ID and payout settings.",
    403,
  );
  const bank = a.external_accounts?.data?.find(
    (b) => b.currency === "usd" && b.default_for_currency,
  );
  if (bank && d.bank)
    fail(
      bank.last4 === d.bank.ending && bank.object === "bank_account",
      "The default payout account differs from the club reference.",
      403,
    );
}
export function seats(d, i) {
  return i.capacity
    ? Math.max(
        0,
        i.capacity -
          d.orders
            .filter((o) => ["paid", "pending"].includes(o.status))
            .flatMap((o) => o.lines)
            .filter((l) => l.item === i.id)
            .reduce((s, l) => s + l.qty, 0),
      )
    : Infinity;
}
export function book(i, u) {
  return (
    i.booking &&
    i.published &&
    i.date >= today() &&
    (!i.opens || i.opens <= today()) &&
    (!i.closes || i.closes >= today()) &&
    (!i.membersOnly || active(u) || allowed(u, "events"))
  );
}
export async function settle(c, o) {
  if (o.status !== "pending") return;
  const m = c.d.users.find((a) => a.id === o.uid);
  o.status = "paid";
  o.paid = today();
  for (const line of o.lines) {
    if (line.kind === "member") {
      const from =
        m.expires > today() && m.status !== "Pending" ? m.expires : today();
      const next = Number(from.slice(0, 4)) + 1;
      m.expires = String(next) + from.slice(4);
      if (from.endsWith("02-29") && next % 4)
        m.expires = String(next) + "-02-28";
      if (line.until) m.expires = [from, line.until].sort().pop();
      if (m.status !== "Pending") m.status = "Active";
      m.kind = m.kind || "Member";
      m.legacy =
        m.legacy ||
        String(
          1 + Math.max(999, ...c.d.users.map((u) => Number(u.legacy) || 0)),
        );
      o.tote = o.lines.some((l) => l.kind === "gift" && l.price >= 2500);
      await mail(
        c.q,
        "chair" + o.id,
        process.env.CHAIR_EMAIL,
        "Membership payment",
        "Review member " + m.legacy + " in People.",
      );
    }
    if (line.kind === "event")
      for (const name of line.names)
        o.tickets.push({
          id: id(),
          name,
          item: line.item,
          title: line.title,
          table: line.table,
        });
  }
  await notify(c, o);
  await mail(
    c.q,
    "order" + o.id,
    o.email,
    "WLC payment and registration record",
    o.lines
      .map((l) => l.title + " × " + l.qty + " · " + usd(l.price * l.qty))
      .join("\n") +
      "\nTotal " +
      usd(total(o)) +
      "\nReference " +
      o.id +
      "\n" +
      c.origin +
      "/lounge",
  );
}
export async function webhook(req) {
  fail(configured(), "Payments inactive.", 400);
  try {
    return await stripe().webhooks.constructEventAsync(
      await req.text(),
      req.headers.get("stripe-signature"),
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    fail(false, "Invalid signature.");
  }
}
export async function processEvent(c, event) {
  const obj = event.data.object,
    d = c.d;
  fail(!!event.livemode === live() && !event.account, "Invalid event context.");
  if (
    [
      "payout.created",
      "payout.paid",
      "payout.failed",
      "payout.updated",
      "payout.canceled",
    ].includes(event.type)
  ) {
    const po = await stripe().payouts.retrieve(obj.id);
    const row = d.payouts.find((p) => p.id === po.id) || { id: po.id };
    if (!row.status) d.payouts.push(row);
    Object.assign(row, {
      amount: po.amount,
      status: po.status,
      currency: po.currency,
      day: new Date(po.arrival_date * 1000).toISOString().slice(0, 10),
    });
    if (po.status === "failed") delete d.merchant;
  }
  await syncRenewal(c, event, settle);
  if (event.type.startsWith("checkout.session.")) {
    const o = d.orders.find(
      (o) => o.id === obj.client_reference_id && o.checkout === obj.id,
    );
    if (o) {
      fail(obj.amount_total === total(o) && obj.currency === "usd");
      if (event.type === "checkout.session.expired" && o.status === "pending")
        o.status = "expired";
      if (
        [
          "checkout.session.completed",
          "checkout.session.async_payment_succeeded",
        ].includes(event.type) &&
        obj.payment_status === "paid"
      ) {
        o.intent = obj.payment_intent;
        if (hasMerch(o)) {
          o.ship =
            obj.collected_information?.shipping_details || obj.shipping_details;
          o.production = !!event.livemode;
          if (d.pfAuto && o.production) o.autoQueued = true;
        }
        o.email = o.email || obj.customer_details?.email;
        await settle(c, o);
      }
    }
  }
  if (
    ["charge.succeeded", "charge.refunded", "charge.updated"].includes(
      event.type,
    )
  ) {
    const o = d.orders.find((o) => o.intent && o.intent === obj.payment_intent);
    if (o) o.refund = obj.amount_refunded;
  }
  return new Response("ok");
}
export async function money(c) {
  const { path, x, f, u, post, d, view, requireUser, permission, audit, cart } =
    c;
  if (path === "/renew") {
    if (post) {
      fail(configured(), "Stripe needs to be connected first.");
      if (live()) {
        fail(d.merchant, "Live checkout is paused.");
        await verify(stripe(), d.merchant, d);
      }
    }
    return renewal(c, stripe);
  }
  if (path === "/donate" || path === "/join") {
    const join = path === "/join";
    if (join) {
      if (!u)
        return view(
          "Join WLC",
          grid(
            card(
              h("Returning from ClubExpress?") +
                p("Keep your existing membership and expiration date.") +
                link("/claim", "Claim my account", true),
            ) +
              card(h("New to WLC?") + link("/signup", "Create account", true)),
          ) +
            link("/login", "Sign in") +
            " · " +
            link("/newsletter", "Join the email list"),
        );
      requireUser();
      if (u.subscription || (u.checkoutUntil > Date.now() && u.checkoutLink))
        return go("/renew");
      if (u.expires === "9999-12-31")
        return view(
          "Membership",
          p("You have a membership without an expiration date."),
        );
    }
    if (post) {
      const amount = cents(f("amount"));
      fail(join || amount >= 100, "Select at least one dollar.");
      if (join)
        c.cart = cart
          .filter((l) => l.kind !== "member")
          .concat({
            kind: "member",
            price: 7500,
            title: "Annual membership",
            qty: 1,
          });
      if (amount)
        c.cart.push({
          kind: "gift",
          price: amount,
          title: "Philanthropy Fund",
          qty: 1,
          tribute: [f("occasion"), f("honoree"), f("note")]
            .filter(Boolean)
            .join(" · "),
        });
      return go("/cart");
    }
    return view(
      join ? "Annual Membership" : "Give to WLC",
      (join
        ? card(
            h("Renew automatically") +
              p("Pay by US bank account or card through Stripe.") +
              link("/renew", "Set up annual renewal", true),
          ) + h("One-time payment")
        : "") +
        form(
          (join
            ? h("$75 annual dues") +
              p("Add a gift of $25 or more to receive a WLC canvas tote.")
            : h("Philanthropy Fund")) +
            field(
              "amount",
              join ? "Optional gift in USD" : "Gift in USD",
              x.get("amount") || "",
              "number",
              "min=0 step=.01",
            ) +
            (join
              ? ""
              : select("occasion", "Dedication", [
                  "General gift",
                  "In honor of",
                  "In memory of",
                  "Birthday",
                  "Celebration",
                ]) +
                field("honoree", "Honoree") +
                field("note", "Message", "", "area")),
          "Review cart",
        ),
    );
  }
  if (path.startsWith("/item/")) {
    const i = d.items.find((a) => a.id === path.split("/")[2] && a.published);
    fail(
      i && ["product", "event"].includes(i.kind),
      "Listing unavailable.",
      404,
    );
    const event = i.kind === "event",
      left = seats(d, i),
      open = !event || book(i, u);
    if (post) {
      requireUser();
      fail(open);
      if (f("wait") && left === 0) {
        i.wait = [...new Set([...(i.wait || []), u.id])];
        return go("/lounge");
      }
      const qty = Number(f("qty"));
      fail(
        Number.isInteger(qty) && qty > 0 && qty <= Math.min(left, 20),
        "Check quantity.",
      );
      const names = [u.name, ...f("guests").split("\n").filter(Boolean)];
      while (names.length < qty) names.push("Guest");
      const comp =
        f("comp") &&
        ["owner", "administrator"].includes(u.role) &&
        f("comp") === process.env.COMP_CODE;
      fail(!f("comp") || comp, "Invalid complimentary code.");
      c.cart = cart.filter((a) => a.item !== i.id);
      if (event && active(u) && i.rate != null && !comp) {
        c.cart.push({
          item: i.id,
          title: i.title,
          price: i.rate,
          kind: i.kind,
          qty: 1,
          names: [u.name],
          table: f("table"),
          member: true,
        });
        if (qty > 1)
          c.cart.push({
            item: i.id,
            title: i.title,
            price: i.price,
            kind: i.kind,
            qty: qty - 1,
            names: names.slice(1, qty),
            table: f("table"),
          });
      } else
        c.cart.push({
          item: i.id,
          title: i.title,
          price: comp ? 0 : i.price,
          kind: i.kind,
          qty,
          names: names.slice(0, qty),
          table: f("table"),
          variant: i.variant,
          comp: !!comp,
        });
      return go("/cart");
    }
    return view(
      i.title,
      (event &&
      (allowed(u, "events") ||
        (u && roster(d, i.id).some((o) => o.uid === u.id)))
        ? link("/going/" + i.id, "See who’s going", true)
        : "") +
        (event
          ? p(
              "Confirmed attendees and the board can view and print the names on this registration.",
            )
          : "") +
        picture(i) +
        (i.image ? `<img alt="" width=550 src="/file/${i.image}">` : "") +
        p([i.date, i.start, i.location].filter(Boolean).join(" · ")) +
        p(i.desc) +
        p(
          usd(i.price) +
            (i.rate != null ? " · Members " + usd(i.rate) : "") +
            (left !== Infinity ? " · " + left + " available" : ""),
        ) +
        (!open
          ? p("Registration closed or restricted to members.")
          : !u
            ? link("/login", "Sign in to continue", true)
            : left === 0
              ? event
                ? form(btn("wait", "1", "Join waiting list"))
                : p("Sold out")
              : form(
                  field(
                    "qty",
                    event ? "Seats including you" : "Quantity",
                    1,
                    "number",
                    "min=1 max=20 required",
                  ) +
                    (event
                      ? field(
                          "guests",
                          "Guest names, one per line",
                          "",
                          "area",
                        ) +
                        field("table", "Table name") +
                        (["owner", "administrator"].includes(u.role)
                          ? field(
                              "comp",
                              "Complimentary admission code",
                              "",
                              "password",
                            )
                          : "")
                      : ""),
                  "Add to cart",
                )),
    );
  }
  if (path === "/cart") {
    if (post) {
      if (f("remove") !== "") {
        cart.splice(Number(f("remove")), 1);
        return go(path);
      }
      fail(cart.length && cart.length <= 60, "Review your cart.");
      if (cart.some((l) => !["gift", "card"].includes(l.kind))) requireUser();
      for (const l of cart.filter((l) => l.item)) {
        const i = d.items.find((i) => i.id === l.item);
        fail(
          i &&
            i.published &&
            i.variant === l.variant &&
            (!i.variant || d.pfConnected) &&
            (i.kind !== "event" || book(i, u)) &&
            seats(d, i) >=
              cart
                .filter((a) => a.item === l.item)
                .reduce((s, l) => s + l.qty, 0) &&
            (!l.member || active(u)) &&
            (l.comp
              ? ["owner", "administrator"].includes(u.role)
              : l.price === (l.member ? i.rate : i.price)),
          "Availability or price changed. Remove the item and start again.",
        );
      }
      fail(
        !cart.some((l) => l.kind === "card"),
        "Remove the discontinued card from your cart.",
      );
      if (cart.some((l) => l.kind === "member"))
        fail(
          !u.subscription && !(u.checkoutLink && u.checkoutUntil > Date.now()),
          "Check automatic renewal first.",
        );
      if (u && cart.some((l) => l.kind === "member"))
        fail(
          !d.orders.some(
            (o) =>
              o.uid === u.id &&
              (o.status === "pending" || o.paid === today()) &&
              o.lines.some((l) => l.kind === "member"),
          ),
          "Dues already paid today or in progress.",
        );
      const o = {
        id: id(),
        uid: u?.id,
        email: u?.email,
        day: today(),
        lines: cart,
        status: "pending",
        tickets: [],
      };
      const due = total(o);
      let redirect = "/order/" + o.id;
      if (due) {
        fail(configured(), "Online payments are not connected yet.");
        const provider = stripe();
        if (live()) {
          fail(d.merchant, "Live checkout has not been approved.");
          await verify(provider, d.merchant, d);
        }
        const cs = await provider.checkout.sessions.create(
          {
            mode: "payment",
            ...(hasMerch(o)
              ? { shipping_address_collection: { allowed_countries: ["US"] } }
              : {}),
            payment_method_types: ["card"],
            customer_email: u?.email,
            client_reference_id: o.id,
            metadata: { wlc_order: o.id },
            success_url: c.origin + redirect,
            cancel_url: c.origin + redirect,
            expires_at: Math.floor(Date.now() / 1000) + 2100,
            line_items: cart
              .filter((l) => l.price)
              .map((l) => ({
                quantity: l.qty,
                price_data: {
                  currency: "usd",
                  unit_amount: l.price,
                  product_data: { name: l.title },
                },
              })),
          },
          { idempotencyKey: o.id },
        );
        o.checkout = cs.id;
        o.url = cs.url;
        redirect = cs.url;
      } else await settle(c, o);
      d.orders.push(o);
      c.cart = [];
      return go(redirect);
    }
    return view(
      "Your cart",
      cart.length
        ? cart
            .map((l, n) =>
              form(
                p(l.title + " × " + l.qty + " · " + usd(l.price * l.qty)) +
                  btn("remove", n, "Remove"),
              ),
            )
            .join("") +
            h("Total " + usd(total({ lines: cart }))) +
            (total({ lines: cart }) &&
            (!configured() || (live() && !d.merchant))
              ? p("Online payments are not connected yet.")
              : form(
                  "",
                  total({ lines: cart })
                    ? "Continue to Stripe"
                    : "Confirm registration",
                ))
        : p("Your cart is empty.") + link("/shop", "Explore the shop"),
    );
  }
  if (path.startsWith("/order/")) {
    const o = d.orders.find((o) => o.id === path.split("/")[2]);
    fail(
      o && (!o.uid || o.uid === u?.id || allowed(u, "orders")),
      "Order unavailable.",
      403,
    );
    return view(
      "Order details",
      p(o.status + " · " + usd(total(o))) +
        o.lines.map((l) => p(l.title + " × " + l.qty)).join("") +
        p("Reference " + o.id) +
        [...new Set(o.tickets.map((t) => t.item))]
          .map((key) =>
            link(
              "/going/" + key,
              "Who’s going · " +
                (d.items.find((i) => i.id === key)?.title || "Event"),
              true,
            ),
          )
          .join(" ") +
        (o.status === "pending"
          ? p("Refresh after payment for confirmation.") +
            link(o.url, "Resume checkout", true)
          : o.tickets
              .map((t) => link("/ticket/" + t.id, t.name, true))
              .join(" ")) +
        print,
    );
  }
  if (/^\/(check|ticket)\//.test(path)) {
    const tid = path.split("/")[2],
      o = d.orders.find(
        (o) => o.status === "paid" && o.tickets.some((t) => t.id === tid),
      );
    requireUser();
    fail(o, "Invalid ticket.");
    const t = o.tickets.find((t) => t.id === tid),
      scan = path.startsWith("/check");
    if (scan) permission("events");
    else fail(o.uid === u.id || allowed(u, "events"), "Access denied.", 403);
    if (post && scan && !t.used) {
      t.used = today();
      audit("Check-in " + o.id);
      return go(path);
    }
    return view(
      t.title,
      h(t.name) +
        p(t.table) +
        (t.used
          ? p("Checked in")
          : scan
            ? form("", "Check in")
            : `<img alt="Ticket" src="${await QR.toDataURL(c.origin + "/check/" + t.id)}">` +
              print),
    );
  }
  if (path.startsWith("/admin/guests/")) {
    permission("events");
    const i = d.items.find((i) => i.id === path.split("/")[3]);
    fail(i);
    const paid = roster(d, i.id);
    const tickets = paid.flatMap((o) =>
      o.tickets.filter((t) => t.item === i.id),
    );
    if (x.has("csv"))
      return csv("attendees", [
        ["Name", "Table", "Checked in"],
        ...tickets.map((t) => [t.name, t.table, t.used]),
      ]);
    return view(
      i.title,
      h(tickets.length + " registrations") +
        print +
        " " +
        link("?csv=1", "Download CSV") +
        " " +
        link("/going/" + i.id, "Names only") +
        table(
          [
            "Date",
            "Purchaser",
            "Seats",
            "Event subtotal",
            "Order refund",
            "Order reference",
          ],
          paid.map((o) => [
            o.paid,
            o.email,
            o.tickets.filter((t) => t.item === i.id).length,
            usd(total({ lines: o.lines.filter((l) => l.item === i.id) })),
            usd(o.refund || 0),
            o.id,
          ]),
        ) +
        tickets
          .map((t) =>
            card(
              link(
                "/check/" + t.id,
                t.name + " · " + (t.used ? "Checked in" : "Expected"),
              ) + p(t.table),
            ),
          )
          .join("") +
        h("Waiting list") +
        (i.wait || [])
          .map((uid) => p(d.users.find((m) => m.id === uid)?.email))
          .join(""),
    );
  }
  if (path === "/admin/orders") {
    permission("orders");
    const list = d.orders;
    if (post) {
      const o = list.find((o) => o.id === f("oid"));
      fail(o && o.status === "paid");
      const k = "fulfilled";
      o[k] = !o[k];
      audit(k + " " + o.id);
      return go(path);
    }
    return view(
      "Orders",
      print +
        table(
          ["Date", "Payer", "Status", "Gross", "Refund", "Reference"],
          list.map((o) => [
            o.paid || o.day,
            o.email,
            o.status,
            usd(total(o)),
            usd(o.refund || 0),
            o.id,
          ]),
        ) +
        list
          .slice()
          .reverse()
          .map((o) =>
            card(
              p(o.day + " · " + o.email + " · " + o.status) +
                o.lines

                  .map((l) =>
                    p(
                      l.title +
                        " × " +
                        l.qty +
                        " " +
                        (l.tribute || l.address || ""),
                    ),
                  )
                  .join("") +
                (o.tote ? p("Tote eligible") : "") +
                link("/order/" + o.id, usd(total(o))) +
                (o.status === "paid"
                  ? form(
                      btn(
                        "oid",
                        o.id,
                        o.fulfilled ? "Reopen" : "Mark fulfilled",
                      ),
                    )
                  : ""),
            ),
          )
          .join("") || p("No orders yet."),
    );
  }
  if (path === "/admin/banking" || path === "/admin/books") return banking(c);
}

async function banking(c) {
  const { u, d, path, post, view, x, f, audit, permission } = c;
  permission("banking");
  const write = u.role !== "accountant",
    owner = u.role === "owner",
    period = x.get("period") || today().slice(0, 7);
  fail(/^\d{4}-\d{2}$/.test(period));
  const ref = d.bank
    ? d.bank.name +
      " · " +
      d.bank.label +
      " · " +
      d.bank.kind +
      " •••• " +
      d.bank.ending
    : "No account reference imported";
  const closed = d.closed[period];
  const filter = (o) => (o.paid || o.day || "").startsWith(period);
  const paid = d.orders.filter((o) => o.status === "paid" && filter(o)),
    manual = d.manual.filter(filter),
    deposits = d.deposits.filter(filter);
  if (post) {
    fail(write, "Accountant access is read only.", 403);
    const a = f("action");
    if (a === "approve" || a === "pause") {
      permission("owner");
      if (a === "pause") delete d.merchant;
      else {
        fail(
          d.bank &&
            configured() &&
            live() &&
            f("confirmed") &&
            /^acct_[a-zA-Z0-9]+$/.test(f("merchant")),
          "Verify Stripe and the default payout bank first.",
        );
        await verify(stripe(), f("merchant"), d);
        d.merchant = f("merchant");
      }
    } else if (a === "sync") {
      fail(configured(), "Connect Stripe first.");
      const provider = stripe();
      if (live()) {
        fail(d.merchant, "Confirm the merchant first.");
        await verify(provider, d.merchant, d);
      }
      for (const o of paid
        .filter(
          (o) =>
            (o.intent || o.invoice) &&
            (!o.synced || Date.now() - o.synced > 86400000),
        )
        .sort((a, b) => (a.synced || 0) - (b.synced || 0))
        .slice(0, 8)) {
        if (!o.intent && o.invoice) {
          const inv = await provider.invoices.retrieve(o.invoice, {
            expand: ["payments"],
          });
          o.intent =
            inv.payment_intent ||
            inv.payments?.data?.find((v) => v.status === "paid")?.payment
              ?.payment_intent;
          if (!o.intent) {
            o.synced = Date.now();
            continue;
          }
        }
        const pi = await provider.paymentIntents.retrieve(o.intent, {
          expand: ["latest_charge.balance_transaction"],
        });
        o.fee = pi.latest_charge?.balance_transaction?.fee;
        o.refund = pi.latest_charge?.amount_refunded;
        o.synced = Date.now();
      }
    } else if (a === "reopen") {
      permission("owner");
      delete d.closed[period];
    } else {
      fail(!closed, "Period is closed.");
      if (a === "entry") {
        const amount = cents(f("amount")),
          day = f("day");
        fail(
          day.startsWith(period) &&
            day <= today() &&
            amount &&
            f("ref") &&
            !d.manual.some((l) => l.ref === f("ref")),
          "Check month, unique reference and amount.",
        );
        d.manual.push({
          day,
          amount: f("expense") ? -amount : amount,
          category: f("category"),
          ref: f("ref"),
          memo: f("memo"),
        });
      } else if (a === "reverse") {
        const l = manual.find((m) => m.ref === f("ref"));
        fail(l && !l.reversed && !l.reversal);
        l.reversed = true;
        d.manual.push({
          ...l,
          ref: "REV-" + id(),
          amount: -l.amount,
          reversal: true,
        });
      } else if (a === "close") {
        fail(period < today().slice(0, 7), "Only past periods may be closed.");
        d.closed[period] = today();
      } else if (a === "budget") d.budget[period] = cents(f("budget"));
      else if (a === "import") {
        const text = await c.files.get("file").text();
        const [header, ...lines] = text.trim().replaceAll("\r", "").split("\n");
        fail(
          header === "day,ref,amount" && lines.length <= 500,
          "Use day,ref,amount with up to 500 deposits.",
        );
        for (const l of lines) {
          const [day, ref, v, ...extra] = l.split(","),
            amount = cents(v);
          fail(
            day.startsWith(period) &&
              /^[\w.-]{1,48}$/.test(ref) &&
              !/\d{8}/.test(ref) &&
              !extra.length &&
              amount,
            "Check deposit data. Omit account numbers.",
          );
          const prior = d.deposits.find((x) => x.ref === ref);
          if (prior)
            fail(
              prior.day === day && prior.amount === amount,
              "Reference conflict.",
            );
          else d.deposits.push({ day, ref, amount });
        }
      } else if (a === "match") {
        const row = deposits.find((l) => l.ref === f("ref")),
          po = d.payouts.find((p) => p.id === f("payout"));
        fail(
          row &&
            po &&
            po.status === "paid" &&
            po.currency === "usd" &&
            po.amount === row.amount &&
            !row.payout &&
            !d.deposits.some((l) => l.payout === po.id),
        );
        row.payout = po.id;
      } else fail(false);
    }
    audit("Banking · " + a + " · " + period);
    return go(path + "?period=" + period);
  }
  const rows = [
    [
      "Date",
      "Reference",
      "Category",
      "Payer",
      "Gross USD",
      "Fee USD",
      "Refund USD",
      "Net USD",
    ],
    ...paid.map((o) => [
      o.paid,
      o.invoice ? o.id + " · " + o.invoice : o.id,
      o.lines.map((l) => l.kind).join(", "),
      o.email,
      total(o) / 100,
      o.fee == null ? "Unverified" : o.fee / 100,
      o.refund == null ? "Unverified" : o.refund / 100,
      o.fee == null || o.refund == null
        ? "Unverified"
        : (total(o) - o.fee - o.refund) / 100,
    ]),
    ...manual.map((l) => [
      l.day,
      l.ref,
      l.category,
      l.memo,
      l.amount / 100,
      "",
      "",
      l.amount / 100,
    ]),
  ];
  const payouts = [
    ["Arrival", "Payout", "Status", "Currency", "Amount", "Statement"],
    ...d.payouts
      .filter(filter)
      .map((po) => [
        po.day,
        po.id,
        po.status,
        po.currency,
        po.amount / 100,
        d.deposits.find((l) => l.payout === po.id)?.ref || "Unmatched",
      ]),
  ];
  const details = [
    ["Order", "Item", "Category", "Quantity", "USD"],
    ...paid.flatMap((o) =>
      o.lines.map((l) => [
        o.id,
        l.title,
        l.kind,
        l.qty,
        (l.price * l.qty) / 100,
      ]),
    ),
  ];
  if (x.has("csv")) return csv("ledger", rows);
  if (x.has("xlsx")) {
    const Excel = (await import("exceljs")).default;
    const b = new Excel.Workbook();
    for (const [name, lines] of Object.entries({
      Ledger: rows,
      Allocations: details,
      Payouts: payouts,
      Reference: [
        ["Reporting reference", ref],
        ["Period", period],
      ],
    })) {
      const s = b.addWorksheet(name);
      s.addRows(lines);
      s.columns.forEach((z) => (z.width = 28));
      s.getRow(1).font = { bold: true };
    }
    return new Response(await b.xlsx.writeBuffer(), {
      headers: {
        "Content-Disposition": "attachment; filename=WLC-" + period + ".xlsx",
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    });
  }
  const gross = paid.reduce((s, o) => s + total(o), 0);
  const metric = (t, n) => card(h(usd(n)) + p(t));
  const action = (t, fields, label) => form(fields + btn("action", t, label));
  const route = card(
    h("Bank account on file") +
      p(ref) +
      p("Stripe · " + status(d)) +
      p(
        "Dues, tickets, donations and store orders use one WLC merchant account. The bank shown is a reporting reference. Stripe manages deposits, fees and payout timing.",
      ) +
      (owner
        ? `<details><summary>Manage checkout</summary>${link("https://dashboard.stripe.com/settings/money-management", "Review bank in Stripe")}${d.merchant ? action("pause", "", "Pause new live checkouts") : action("approve", field("merchant", "WLC Stripe account ID (acct_…)") + check("confirmed", "I verified the default USD payout bank and automatic payout schedule in Stripe."), "Confirm live checkout")}</details>`
        : ""),
  );
  return view(
    "Banking",
    route +
      (owner
        ? card(
            h("Accountant access") +
              p(
                "Assign Accountant to a verified account in the member directory. Accountants can review and export reports. Only the owner can approve live checkout.",
              ) +
              link("/admin/people", "Manage accounts", true) +
              " " +
              link("/admin/connections", "Set accounting email"),
          )
        : !write
          ? p(
              "Read-only accounting access · Select a month to print or export the ledger.",
            )
          : "") +
      form(
        field("period", "Period", period, "month"),
        "Show month",
        path,
        "get",
      ) +
      grid(
        metric("Gross website receipts", gross) +
          metric("Offline net activity", sum(manual)) +
          metric("Gross receipts target", d.budget[period]),
      ) +
      p(
        "USD · Processor deposits are excluded from revenue. Refresh up to eight older charges at a time for verified fees and refunds.",
      ) +
      link("?period=" + period + "&csv=1", "CSV") +
      " · " +
      link("?period=" + period + "&xlsx=1", "Excel workbook") +
      " " +
      print +
      (write && configured()
        ? action("sync", "", "Refresh fees and refunds")
        : "") +
      h("Transactions") +
      table(rows[0], rows.slice(1)) +
      h("Revenue by purpose") +
      table(details[0], details.slice(1)) +
      h("Processor payouts") +
      table(payouts[0], payouts.slice(1)) +
      h("Deposit matches") +
      deposits
        .map((r) =>
          card(
            p(
              r.day +
                " · " +
                r.ref +
                " · " +
                usd(r.amount) +
                " · " +
                (r.payout || "Unmatched"),
            ) +
              (write && !r.payout && !closed
                ? action(
                    "match",
                    field("ref", "Reference", r.ref, "text", "readonly") +
                      select(
                        "payout",
                        "Matching USD payouts",
                        d.payouts
                          .filter(
                            (po) =>
                              po.status === "paid" &&
                              po.amount === r.amount &&
                              po.currency === "usd",
                          )
                          .map((po) => po.id),
                      ),
                    "Match",
                  )
                : ""),
          ),
        )
        .join("") +
      (closed
        ? p("Local cashbook closed " + closed) +
          (owner ? action("reopen", "", "Reopen") : "")
        : write
          ? `<details><summary>Record an offline payment or expense</summary>${action("entry", field("day", "Date", today(), "date") + field("ref", "Reference") + select("category", "Fund", ["Dues", "Philanthropy", "General", "Grants", "Events", "Shop", "Sponsorships", "Restricted", "Administration"]) + field("amount", "Amount") + field("memo", "Note") + check("expense", "Expense"), "Record")}${manual
              .filter((l) => !l.reversed)
              .map((l) =>
                action(
                  "reverse",
                  field("ref", "Reference", l.ref, "text", "readonly"),
                  "Reverse entry",
                ),
              )
              .join(
                "",
              )}</details>${action("import", field("file", "Sanitized deposits CSV · day,ref,amount", "", "file", "required"), "Import statement")}${action("budget", field("budget", "Monthly gross target"), "Save budget")}${action("close", "", "Close cashbook month")}`
          : ""),
  );
}
