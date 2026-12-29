# Formyard — form backend for static websites

Point any HTML form (or a `fetch` call) at `https://YOUR-DEPLOYMENT/f/<form-id>`. Formyard filters spam, saves each submission to an inbox, emails the owner and can forward to a webhook. Priced in rupees: Free, Pro ₹199/month, Business ₹599/month.

## Stack (Cloudflare only)
- **Workers** – submission endpoint `/f/:id` (urlencoded, multipart, JSON; CORS), thank-you page, dashboard API
- **Workers Static Assets** – landing page and dashboard
- **D1** – database `formyard` (schema in `migrations/`)
- **Cron Trigger** – daily cleanup (old spam, sessions, rate-limit rows)
- Spam: `_gotcha` honeypot, per-IP rate limit, link/keyword filter, optional **Turnstile**, optional allowed-domain lock

## Use
```html
<form action="https://YOUR-DEPLOYMENT/f/abc123def456" method="POST">
  <input name="email" type="email" required>
  <textarea name="message"></textarea>
  <input name="_gotcha" style="display:none" tabindex="-1">
  <button>Send</button>
</form>
```
Special fields: `_gotcha` (spam trap), `_next` (thank-you page, Pro). Send `Accept: application/json` or a JSON body to get `{ "ok": true }` back.

## Deploy (Cloudflare Workers Builds)
1. Workers & Pages → Create → Import a repository → this repo, project name `formyard`.
2. Build command `npm install`, deploy command `npx wrangler deploy`.
3. D1 id is in `wrangler.jsonc` and the schema is applied. Fresh database: `npx wrangler d1 migrations apply formyard --remote`.

## Settings (Worker → Settings → Variables and secrets)
| Name | Type | Needed for |
|---|---|---|
| `ADMIN_EMAILS` | text | Emails that see the Admin page |
| `RESEND_API_KEY` | secret | Emails, sent from alerts@c2cv.com (`ALERT_FROM` optional to change the sender) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | secret | Paid plans (`rzp_test_` keys first) |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | text / secret | Bot check |

## Tests
```
npm install && npx wrangler d1 migrations apply formyard --local && npx wrangler dev
node test/smoke.mjs http://localhost:8787
```
42 checks: auth, sessions, access control, cross-site blocking, form CRUD, HTML/JSON/multipart posts, CORS, honeypot, spam folder, CSV export (formula-injection safe), pause, plan limits, billing guards, account deletion.

## Free-tier fit
Each submission is one Worker request and about 3 row writes. D1 Free allows 100,000 row writes a day, so roughly 30,000 submissions a day before Workers Paid ($5/month) is needed.
