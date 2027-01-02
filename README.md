# Therustiva

## Resend contact form (Cloudflare Pages)

This project includes a Cloudflare Pages Function at `functions/api/send-email.js`.
It receives the contact form submission and sends it through Resend.

Before deploying:
1. In Cloudflare Pages, add the secret `RESEND_API_KEY` to the production environment.
2. Confirm `hello@therustiva.com` is an allowed sender on the verified Resend domain.
3. Keep Cloudflare Email Routing's MX records unchanged. The function sends to
   `team@therustiva.com`, which should remain configured as an active forwarding address.
4. Deploy the project on Cloudflare Pages and test the contact form.

The API key is read only from the Cloudflare environment and is never included
in browser JavaScript or committed to this repository.

## Authentication, SSO & Sync (`therustiva`)

Therustiva uses Firebase Authentication (Email/Password + Custom Tokens) and
Cloud Firestore (`(default)` in `asia-south1`) with offline persistence and
cross-subdomain Single Sign-On across `*.therustiva.com`—with no extra frameworks,
Google Cloud Run services, or billing upgrades required.

Users enter only a username and password. Usernames are normalized to lowercase
and mapped internally to synthetic emails (`<username>@therustiva.local`).
Profiles, preferences, notes (`#nav-note-btn`), and per-app states live in
Firestore under `/users/{uid}/...` with strict owner-only security rules.

### Setup checklist

1. Web App credentials for `therustiva` are already configured in [auth/firebase-config.js](auth/firebase-config.js).
2. Confirm **Authentication → Sign-in method → Email/Password** is enabled in Firebase Console.
3. Under **Authentication → Settings → Authorized domains**, list `therustiva.com`, all active subdomains (`play.therustiva.com`, `blog.therustiva.com`, `notes.therustiva.com`, plus any future subdomains), and `*.pages.dev` if using preview URLs.
4. Deploy Firestore Security Rules to `(default)` in `asia-south1`:
   ```sh
   npx -y firebase-tools deploy --only firestore:rules
   ```
5. Review and verify `firestore.rules` before broad public launch.

### Cross-subdomain SSO (Cloudflare Pages secrets)

To enable silent one-login authentication across `*.therustiva.com` via
[functions/api/sso/session.js](functions/api/sso/session.js) and
[functions/api/sso/token.js](functions/api/sso/token.js), add these environment
variables/secrets in Cloudflare Pages (**Settings → Environment variables**):

- `SSO_COOKIE_SECRET`: random secret (>= 32 chars) used to HMAC-sign `therustiva_sso`.
- `SSO_COOKIE_SECRET_PREVIOUS` *(optional)*: previous secret accepted during key rotation.
- `FIREBASE_CLIENT_EMAIL`: Service Account `client_email` from Firebase Console → Project settings → Service accounts.
- `FIREBASE_PRIVATE_KEY`: matching Service Account `private_key` (PEM).
- `SSO_ALLOWED_ORIGINS` *(optional)*: comma-separated list of additional exact `https://<subdomain>.therustiva.com` origins beyond the base list in [shared/sso-origins.js](shared/sso-origins.js).

Notes on logout behavior:
- Signing out on one subdomain clears only that subdomain's local Firebase Auth session and records a per-origin opt-out marker in `localStorage`; the shared `therustiva_sso` cookie and active sessions on other subdomains remain intact.

## SEO & Cloudflare Pages routing

- Root [sitemap.xml](sitemap.xml), [robots.txt](robots.txt), [404.html](404.html), and [_headers](_headers) configure search indexing and genuine HTTP `404` responses on Cloudflare Pages without interfering with `functions/api/*`.
- Presence of root [404.html](404.html) disables Cloudflare Pages' default SPA fallback so unknown URLs return HTTP `404` while valid routes (`/`, `/pages/infinte-board`), static assets, and API Functions remain intact.
- [shared/seo.js](shared/seo.js) provides reusable per-page SEO, Open Graph, Twitter/X, favicon, canonical URL, and JSON-LD Schema.org builders (including the shared assets in `assets/`) for future subdomains (`play.therustiva.com`, `games.therustiva.com`, `notes.therustiva.com`, `blog.therustiva.com`). Each app should supply its own `title`, `description`, `canonicalUrl`, and structured data rather than duplicating homepage metadata.
- Both `https://therustiva.com` and `https://www.therustiva.com` remain accessible without a forced redirect, while canonical tags, `sitemap.xml`, JSON-LD, and Open Graph/Twitter metadata designate `https://therustiva.com` as the preferred canonical domain.
