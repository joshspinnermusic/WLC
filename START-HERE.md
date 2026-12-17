# Deploy this update • WLC-NETLIFY-2.3

**Private archive.** The server seed contains personal data in compressed, unencrypted form. Keep the ZIP, source repository, local preview and deployment access private. Only dist is public. Never upload the source to a static hosting folder.

1. Unzip the project. Use the same Netlify site and database to preserve existing accounts. Back up your database before updating. Keep this source folder private.
2. Replace the old project files in the production branch of your connected private repository. Overwrite the old netlify.toml, netlify-build.mjs, build.mjs and package files. Keep netlify.toml and package.json directly in the build root. Include the private, netlify, public and lib directories. Do not nest this folder under the old project or upload it as a static site.
3. Deploy the new commit. The included netlify.toml selects npm run build, dist and netlify/functions. Remove old overrides pointing to public or a different base folder. If using a Netlify source ZIP build instead of Git, submit this new archive as the build source.
4. Look for WLC-NETLIFY-2.3 in the build log. When the deploy succeeds, open /wlc-version.txt on the site and confirm the same marker. Verify the homepage and /admin/login. If the old missing backend variable error returns, inspect the selected branch, commit and base directory. Retrying an old deploy uses its old source.
5. For an existing installation, keep your production secrets and existing login. Existing imported records are preserved. For a new installation, follow the setup instructions below.

# WLC Northshore • Start here

One Netlify project runs the website, server functions, scheduled mail and Netlify Database. Stripe hosts checkout. Resend delivers account links. Keep this package private. 

## Administrator sign-in

If you saw “An officer must finish site setup first,” open /admin/login on the production site after updating. No OWNER_EMAIL variable is needed. Do not delete your database.

1. If you see Set up administrator, leave the username as admin. Enter a dedicated administrator email you control, the temporary password you requested and the private administrator setup code from the earlier message. These credentials are not printed in the ZIP.
2. If you see Administrator sign in, an account already exists. Use your current login. For an unfinished first login, enter admin and the temporary password, then follow the setup prompts.
3. At first enrollment, scan the QR code with an authenticator app, choose a permanent password of at least 16 characters and enter the six-digit code. Finish within five minutes or start sign-in again. Save the password and authenticator recovery details securely.
4. If the page asks for Netlify Database, check the project's Data & storage settings and redeploy. If the build shows an older version, verify the project source and production branch.

An existing owner can sign in as admin with their current password and authenticator. Updates preserve existing credentials. Use the registered email address for password recovery. Local and hosted setup are independent. Never publish the source archive or share the setup chat.

## See the site on your Mac

Open previews/Home.png or previews/Mobile.png for a quick look. For a working local preview, install Node.js 22.14+ or 24, open Terminal in the extracted project folder and run these commands one at a time.

    npm ci
    npm start

Open http://localhost:8787/admin/login and follow the administrator instructions above. Use a trusted computer. Control+C stops the preview. Local data stays under WLC-Local-Preview in your home folder. Owner login loads private records locally. Local payment and email delivery are disabled.

## Put the project on Netlify

1. Use a private Git repository. Add the extracted project contents with netlify.toml at the repository root. Include every file in private/ and the netlify folder. Keep service secrets out of Git.
2. In Netlify, import the repository as a project on a plan with Netlify Database. Use the included netlify.toml settings. Build with npm run build and publish dist. Remove old custom overrides, especially a publish path of public. A static drag-and-drop upload skips the server build. This project has no separate backend URL.
3. Check Data & storage → Database. Confirm a Netlify Database is provisioned for this project. Create it there if needed. The included migration sets up the wlc schema. Never put a database URL in browser code.
4. In the project's environment variables, use the production Functions scope. For a fresh installation, leave OWNER_EMAIL and OWNER_PASSWORD unset and set up your email in the browser. Set WLC_ORIGIN to the exact primary HTTPS address without a trailing slash. Update it if you change domains. Redeploy.
5. Visit /admin/login on the primary site. Follow the first-login steps above. Verify a second sign-in with a fresh authenticator code. The old Python login and local preview records do not carry over.
6. Sign in as owner to load the directory and masked banking reference automatically. No roster key is needed. Review Import history before inviting members. The 109 active, 11 pending and 88 expired source entries yield 194 profiles and 14 held rows on a new installation. Check missing contacts, duplicates and tests. Lisa #71 is active. Directory fields start private. Loading records does not send invitations.
7. Set RESEND_API_KEY and MAIL_FROM with a verified Resend sender and redeploy. Test /signup and /reset with a club-controlled address. Members should use their roster email to claim a profile. Check queued messages and recipient addresses before setting MAIL_ENABLED=yes to enable scheduled delivery including renewal reminders. Optionally set CHAIR_EMAIL for an additional membership payment notice.

## Two sign-ins

- Member • /login or /signup. Each person gets their own credentials. Their lounge includes profile and directory settings. Name visibility limits all other fields. Active membership unlocks member-only features.
- Administrator • /admin/login. The founding administrator can promote a verified account under Member directory → account type. Every administrator has broad access to personal and financial records. Give access only to trusted officers. The founding administrator retains exclusive setup, access management and payment destination controls. Never share a single password among board members.
- Owner • The main admin login has all website permissions. Under Member directory, open a verified user and choose Accountant as their account type for read-only Banking and report exports. Set the accounting notification address separately under Club setup & alerts.

## Connect payments

Use a separate staging project with sample records to test Stripe first. Avoid mixing simulated orders and real club books. Set STRIPE_SECRET_KEY in Netlify Functions and configure a Stripe webhook for the primary site at /stripe/webhook. Set STRIPE_WEBHOOK_SECRET to that endpoint's signing secret. Redeploy after changing environment variables.

Subscribe to invoice.paid, invoice.payment_failed, customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded, charge.succeeded, charge.updated, charge.refunded, payout.created, payout.updated, payout.paid, payout.failed and payout.canceled.

Test a donation, a $75 membership, a ticket, a shop order, cancellation, repeat webhook delivery, a refund and the Banking export. Confirm wallet availability on a compatible Apple Pay device. The optional COMP_CODE enables administrator comp access. Leave it unset unless needed.

For production, use WLC's verified Stripe account and live endpoint secrets. An authorized officer must check the actual default USD payout bank in Stripe, then confirm the Stripe account ID in Banking. The banking reference contains a label and masked ending only. This code never enters banking credentials or changes bank routing. Stripe controls payouts. If the account API omits bank details, the officer's check is essential. Reconcile gross amounts, fees, refunds, deposits and transfers with Stripe and the actual bank statement. This is a club ledger with exports, without an automatic bank feed. Review membership and ticket access after refunds.

## Before inviting the club

Run npm test for local checks. Review all event dates, fees, links, privacy terms, grant rounds, contact information and directory permissions. Test backups and restoration of the complete wlc schema including files. The transfer snapshot cannot restore later changes. Restrict database, Git and deployment access. Review file uploads and remove sensitive metadata. Obtain a security review before handling live data. Test the hosted site, email, payouts and Stripe webhook delivery separately.

This build targets a small club. It stores core records in one transaction-locked PostgreSQL document with separate sessions, files, mail and rate limits. Monitor database usage and request latency as activity grows. There is no postal-radius map or ongoing ClubExpress sync. The source snapshot is a one-time import. This package has not been deployed or independently audited.

## Day-to-day administration

Open /admin. Existing sites should update the same private repository and Netlify project, with a verified backup first. Existing accounts, enrollment and roster status persist in that database. Never reimport the roster to install an update.

- **Club setup & alerts** shows service status. Add the accounting inbox and any board alert recipients. Each enabled administrator with credentials is already included. Payment and registration emails include a reference and protected links to reports. Each settled checkout produces a single alert per recipient, even for a group booking. Mail delivery requires Resend and MAIL_ENABLED=yes. The job runs every minute and retries unsent messages. Keep the queue under review.
- **Board contacts** controls the names, roles and addresses under Contact. Verify the president, membership chair and secretary addresses before publication. Add other approved addresses here. Public contacts, notification recipients and administrator access are managed separately. Messages appear in Inbox. General questions notify the secretary, and membership questions notify the membership contact.
- **Add event** opens a new event. Set the date, price, calendar visibility, registration switch, capacity and dates. Check both Published and Open registration to sell tickets. Go to Events and guests → Guest list to print seats and payment subtotals. Orders prints transaction history. Registrants can open their order in Members Lounge and choose Who’s going. Only confirmed purchasers and administrators can access the name list. Guests without a login do not have separate access. The board should review refunds, partial cancellations and guest names.
- **Website editor** includes navigation links to the page section builder, promotions, site notices and history. Choose a page, add a heading, copy, photo or link, save a draft and use Preview page. Move, edit or remove sections before publishing. Publish applies all saved site changes. Restore previous version swaps the last published revision. The base layout stays fixed. Uploaded photos in published sections are public. The four club photos appear publicly on Home, About, Events and Membership. Check publication consent before going live.
- **Email** at /admin/email separates public subscribers, active members and board recipients. Visitors sign up at /newsletter or in the footer and confirm by email. Members can manage preferences in Profile. Board alerts run separately. Review delivery settings before enabling the sender.

## Membership migration and billing

Current and former members use /claim with the exact email on their imported record. The private link lets them set a password. If the email changed, have a board member verify identity and update the unclaimed entry in Member directory. Review missing and duplicate records before directing anyone to create a separate account. Claims do not transfer ClubExpress billing credentials, grant admin privileges or collect dues.

Enable cards and US bank accounts for Stripe Checkout and configure Stripe Billing’s customer portal for cancellation and payment-method changes. Enable the webhook events above. Test checkout, failures, cancellation, reimbursement, the portal and at least one renewal in a Stripe sandbox. Active members should cancel any old automatic billing first. Members Lounge → Auto-renewal offers $75 annually with explicit consent. Current paid terms use the expiration date for the first billing date. Terms within 49 hours of expiration, or beyond 729 days, need separate review. Pending and lifetime records are excluded from auto-enrollment. A paid invoice extends the term. ACH settlement can take time. An administrator pausing new checkout does not cancel existing Stripe subscriptions. Review recurring payment fees and refunds against Stripe using invoice IDs when payment details are unavailable.

## Printful

1. Create or select the club’s Printful API store. Configure its billing method, return address, designs, available variants and USD retail prices. Include shipping and applicable costs in the retail price. The site currently collects US shipping addresses and does not quote separate shipping or calculate taxes.
2. As founding administrator, choose Connect Printful. Prefer a scoped PRINTFUL_TOKEN in production Netlify Functions, then redeploy and leave the token field blank. Alternatively paste a store token into the protected form, which saves it in the private database. Restrict access to backups. Allow catalog reads and order creation and confirmation. For an account token supply the numeric store ID. Disconnect and revoke unused tokens at Printful.
3. Browse products and sync the desired variants. Sync publishes them immediately. Repeat after price or availability changes. Store orders go through Stripe. Review the shipping address, margins, tax treatment, inventory and credentials before accepting orders.
4. For a paid live order, create a Printful draft, check its cost in Printful and confirm production only when ready. Refresh status before retrying any interrupted request. Stripe test orders cannot be submitted. Automatic submission is off by default. Enabling it authorizes Printful charges for future live orders. The scheduled job handles one queued order per minute. Review failures in Printful. Refunds and cancellations require separate review in both services.
