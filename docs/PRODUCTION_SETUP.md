# Celestials Healing — Production Setup & Launch Checklist

## 1. Environment Variables
Use `.env.example` as the authoritative list of variables in your hosting environment.

- **`NEXT_PUBLIC_SITE_URL` / `APP_URL`**: Must use `https://` in production (for example, `https://celestials.in`) or email verification and password-reset URL builders will reject insecure links.
- **`TRUST_PROXY`**: Set according to your host so rate limiting and CSRF origin checks read the real client IP/host safely:
  - `vercel` on Vercel
  - `cloudflare` behind Cloudflare
  - `true` behind a single trusted Nginx/ALB reverse proxy
  - `none` when exposed directly without a proxy
- **Secrets hygiene**: Never keep plaintext test passwords or live keys in committed files or copy local dev `.env.local` values directly to production. Generate unique `JWT_SECRET`, `CRON_SECRET` (>= 32 characters), `RAZORPAY_WEBHOOK_SECRET`, and use live `RAZORPAY_KEY_*` / `SMTP_*` / `CLOUDINARY_*` values.

---

## 2. Database Provisioning & Service Catalogue Setup

> Why `seed-services.mjs` and `replace-services.mjs` reject protected names by default:
> Both scripts block databases named `celestials` or remote hosts unless explicitly intended, preventing accidental overwrites against shared development or production databases.

On a **fresh production database**:
1. **Create required User unique email index**:
   Ensure `users.email` has a unique index before serving traffic:
   ```js
   db.users.createIndex({ email: 1 }, { unique: true, name: "email_1" })
   ```
   (Plus `sessions`, `payments`, `paymentorders`, `webhookevents`, `ratelimitbuckets`, and `services` indexes from their Mongoose models.)
2. **Create the Admin user account**:
   Add the admin email(s) to `ADMIN_EMAIL`, sign up using that email via `/Register`, verify the email via the verification link, and confirm admin access under `/admin`.
3. **Provision Services indexes & 114-service catalogue**:
   Review `lib/service-seed-catalog.ts` (`CENTRALIZED_SERVICES_CATALOG`, 114 entries across Reiki, Astrology, and Yoga) and seed Services on an isolated staging DB first using `scripts/seed-services.mjs --dry-run` before running approved provisioning against production (never run `--drop`, `syncIndexes()`, or wipe collections against live data).
4. **Automated MongoDB backups**:
   Enable daily automated snapshots/PITR on your managed MongoDB cluster (e.g., MongoDB Atlas Continuous Backup or scheduled `mongodump` to encrypted off-host storage) before launch.

---

## 3. Razorpay Webhooks, Scheduled Reconciliation & End-to-End Check

1. **Webhook URL**: In the Razorpay Dashboard, register `https://<your-domain>/api/razorpay/webhook` for `payment.captured` / `order.paid` with `RAZORPAY_WEBHOOK_SECRET`.
2. **Scheduled Reconciliation**:
   - `vercel.json` schedules `GET /api/cron/reconcile-payments` every 15 minutes (`*/15 * * * *`).
   - On Vercel, configure `CRON_SECRET` in Project Environment Variables (Vercel automatically sends `Authorization: Bearer $CRON_SECRET`).
   - On non-Vercel hosts, call `POST https://<your-domain>/api/cron/reconcile-payments` every 15 minutes with header `Authorization: Bearer <CRON_SECRET>`.
3. **Manual Verification**: Complete one small test-mode checkout end-to-end (including email confirmation), then switch to live Razorpay keys and complete one low-value live checkout & verify order settlement in `/admin/Payment`.

---

## 4. Health Check & Monitoring

- **Health endpoint**: Point uptime monitors (BetterStack, UptimeRobot, Cloudflare Health Checks, or host liveness probes) to `GET /api/health`.
  - Returns `200 {"ok":true,"status":"healthy"}` when MongoDB responds (`5s` connection timeout).
  - Returns `503 {"ok":false,"status":"unhealthy"}` without exposing secrets if the database is unreachable.
