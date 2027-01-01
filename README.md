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

## Authentication & Firestore (`therustiva`)

Therustiva uses Firebase Authentication (Email/Password) and Cloud Firestore
(`(default)` in `asia-south1`) directly from static hosting with no extra
frameworks, build steps, Cloud Run services, or billing required.

Users enter only a username and password. Usernames are normalized to lowercase
and mapped internally to synthetic emails (`<username>@therustiva.local`) so
case-insensitive uniqueness and password verification are handled by Firebase
Authentication. User profiles are stored in Firestore at `/users/{uid}` without
passwords or email addresses.

### Setup checklist

1. In Firebase Console for project `therustiva`, open **Project settings → General → Your apps** and copy the Web App config (`apiKey`, `messagingSenderId`, `appId`, etc.) into [auth/firebase-config.js](auth/firebase-config.js).
2. Confirm **Authentication → Sign-in method → Email/Password** is enabled.
3. Under **Authentication → Settings → Authorized domains**, ensure your Cloudflare Pages production domain (`therustiva.com`) and preview domain (`*.pages.dev`) are listed.
4. Deploy the prototype Firestore Security Rules (`firestore.rules`) to `(default)` in `asia-south1`:
   ```sh
   firebase deploy --only firestore:rules
   ```
5. Review and verify `firestore.rules` before broad public launch.
