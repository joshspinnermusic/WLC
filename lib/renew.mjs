import { today, active, id, mail } from "./db.mjs";
import { go, fail, form, h, p, link, check } from "./ui.mjs";
export async function renewal(c, provider) {
  const { d, u, post, view, requireUser, f, origin } = c;
  requireUser();
  if (u.subscription) {
    if (post) {
      const s = await provider().billingPortal.sessions.create({
        customer: u.stripeCustomer,
        return_url: origin + "/renew",
      });
      return go(s.url);
    }
    return view(
      "Annual renewal",
      p("Stripe status · " + u.billingStatus) +
        p(
          "Use the Stripe portal to change your bank account or card, check invoices or cancel renewal.",
        ) +
        form("", "Manage billing in Stripe"),
    );
  }
  const prepaid = active(u) && u.expires !== "9999-12-31";
  const when = prepaid
    ? Math.floor(Date.parse(u.expires + "T18:00:00Z") / 1000)
    : 0;
  const wait = when && when <= Date.now() / 1000 + 49 * 3600;
  if (
    u.status === "Pending" ||
    u.expires === "9999-12-31" ||
    wait ||
    when > Date.now() / 1000 + 729 * 86400
  )
    return view(
      "Annual renewal",
      p(
        wait
          ? "Your term is ending soon. Set up automatic renewal after it ends to avoid an early charge."
          : "Please check your membership term with the club before starting recurring payments.",
      ) + link("/contact", "Contact membership"),
    );
  if (u.checkoutUntil > Date.now() && u.checkoutLink)
    return view(
      "Renewal in progress",
      p(
        "If you finished checkout, allow time for confirmation before trying again.",
      ) + link(u.checkoutLink, "Resume Stripe checkout", true),
    );
  if (post) {
    fail(f("agree") && u.email, "Confirm the yearly amount and billing terms.");
    fail(
      !d.orders.some(
        (o) =>
          o.uid === u.id &&
          o.status === "pending" &&
          o.lines.some((l) => l.kind === "member"),
      ),
      "A dues payment is already pending.",
    );
    const ref = id(),
      meta = { wlc_user: u.id, wlc_plan: ref };
    const cs = await provider().checkout.sessions.create(
      {
        mode: "subscription",
        client_reference_id: u.id,
        customer_email: u.email,
        metadata: meta,
        subscription_data: {
          metadata: meta,
          ...(when ? { trial_end: when } : {}),
        },
        payment_method_collection: "always",
        payment_method_types: ["card", "us_bank_account"],
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: 7500,
              recurring: { interval: "year" },
              product_data: { name: "WLC annual membership" },
            },
          },
        ],
        success_url: origin + "/lounge",
        cancel_url: origin + "/renew",
        expires_at: Math.floor(Date.now() / 1000) + 2100,
      },
      { idempotencyKey: ref },
    );
    Object.assign(u, {
      plan: ref,
      checkoutUntil: cs.expires_at * 1000,
      checkoutLink: cs.url,
    });
    return go(cs.url);
  }
  return view(
    "Automatic renewal",
    h("$75 per year") +
      p(
        prepaid
          ? "Your current membership is paid through " +
              u.expires +
              ". Your first payment is scheduled for that date."
          : "Your first payment is due at checkout.",
      ) +
      p(
        "Choose a US bank account or card on Stripe. Cancel through Manage billing before the next renewal. If ClubExpress still bills you, stop that renewal first.",
      ) +
      form(
        check("agree", "I authorize $75 each year until I cancel."),
        "Continue to Stripe",
      ) +
      link("/join", "Pay once instead"),
  );
}
export async function syncRenewal(c, event, settle) {
  const a = event.data.object,
    t = event.type,
    invoice = t.startsWith("invoice.");
  const meta = invoice
    ? (a.parent?.subscription_details || a.subscription_details)?.metadata
    : a.metadata;
  if (!meta?.wlc_plan) return;
  const m = c.d.users.find(
    (u) => u.id === meta.wlc_user && u.plan === meta.wlc_plan,
  );
  if (!m) return;
  const sid = invoice
    ? a.parent?.subscription_details?.subscription || a.subscription
    : t.startsWith("checkout.")
      ? a.subscription
      : a.id;
  if (t === "checkout.session.expired") {
    delete m.checkoutLink;
    return;
  }
  if (!sid || !a.customer || m.cancelledPlan === m.plan) return;
  if (t === "customer.subscription.deleted") {
    m.cancelledPlan = m.plan;
    delete m.subscription;
    delete m.checkoutLink;
    m.billingStatus = "Canceled";
    return;
  }
  Object.assign(m, { subscription: sid, stripeCustomer: a.customer });
  delete m.checkoutLink;
  if (t.startsWith("customer.subscription."))
    m.billingStatus = a.cancel_at_period_end ? "Ends at term" : a.status;
  else if (!m.billingStatus) m.billingStatus = "Processing";
  if (t === "invoice.payment_failed") {
    m.billingStatus = "Payment failed";
    await mail(
      c.q,
      "retry" + a.id,
      m.email,
      "WLC renewal needs attention",
      c.origin + "/renew",
    );
  }
  if (
    t !== "invoice.paid" ||
    !a.amount_paid ||
    c.d.orders.some((o) => o.invoice === a.id)
  )
    return;
  fail(
    a.currency === "usd" && a.amount_paid === 7500 && a.status === "paid",
    "Unexpected recurring invoice.",
  );
  const line = a.lines.data.find((l) => l.amount === 7500);
  fail(line?.period?.end, "Invoice term missing.");
  const until = new Date(line.period.end * 1000).toLocaleDateString("sv-SE", {
    timeZone: "America/Chicago",
  });
  const o = {
    id: id(),
    invoice: a.id,
    uid: m.id,
    email: m.email,
    day: today(),
    status: "pending",
    tickets: [],
    intent: a.payment_intent || a.payments?.data?.[0]?.payment?.payment_intent,
    lines: [
      { kind: "member", qty: 1, price: 7500, title: "Annual renewal", until },
    ],
  };
  await settle(c, o);
  c.d.orders.push(o);
  m.billingStatus = "Paid";
}
