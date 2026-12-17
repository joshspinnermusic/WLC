import { fulfill } from "../../lib/printful.mjs";
import { save } from "../../lib/db.mjs";
import {
  transaction,
  configured,
  load,
  today,
  day,
  mail,
  send,
} from "../../lib/db.mjs";
export const config = { schedule: "* * * * *" };
export default async function () {
  if (
    !configured() ||
    ["deploy-preview", "branch-deploy"].includes(process.env.CONTEXT)
  )
    return;
  const pending = await transaction(async (q) => {
    await q("delete from wlc.sessions where deadline<$1", Date.now());
    await q("delete from wlc.limits where deadline<$1", Date.now());
    const club = await load(q, true);
    if (club.pfConnected && club.pfAuto) {
      const o = club.orders.find((a) => a.autoQueued && !a.pf && !a.refund);
      if (o) {
        try {
          await fulfill(club, o, true);
        } catch {
          o.stage = o.pf ? "draft" : "Check Printful before retrying";
        }
        delete o.autoQueued;
        await save(q, club);
      }
    }
    if (process.env.MAIL_ENABLED !== "yes") return [];
    const d = club;
    for (const u of d.users)
      if (
        !u.disabled &&
        u.password &&
        !u.subscription &&
        u.status === "Active" &&
        u.expires !== "9999-12-31"
      )
        for (const n of [60, 30, 14, 7, 0, -7, -30])
          if (day(today(), n) === u.expires)
            await mail(
              q,
              "renew" + u.id + u.expires + n,
              u.email,
              "WLC renewal",
              "Your term ends on " +
                u.expires +
                ". Visit " +
                (process.env.WLC_ORIGIN || process.env.URL) +
                "/join to renew.",
            );
    return q(
      "select * from wlc.mail where not sent order by random() limit 12",
    );
  });
  for (let n = 0; n < pending.length; n += 2) {
    await Promise.allSettled(
      pending.slice(n, n + 2).map(async (m) => {
        if (await send(m))
          await transaction((q) =>
            q("update wlc.mail set sent=true where id=$1", m.id),
          );
      }),
    );
    if (n + 2 < pending.length)
      await new Promise((resolve) => setTimeout(resolve, 1100));
  }
}
