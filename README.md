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
