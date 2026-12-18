# ADR-0009: Email sender adapter — honest console transport locally, SMTP via configuration

- Status: Accepted
- Date: 2026-12-18
- Phase: 2

## Context

Registration verification and password reset need email. No email provider, API key or
sender domain is available yet, and the project must not spend money or claim an email was
delivered when nothing was sent. Development and tests still need the verification and reset
links to be reachable. A production deployment must not silently run with a transport that
only logs messages.

## Decision

- **One adapter interface** in `apps/api/src/services/email.ts`: `send({ to, subject, text })
→ { transport, delivered, messageId? }` and `getDevInbox()`.
- **`EMAIL_TRANSPORT=console` (default):** logs the full message at info level (the logger
  redacts secrets, not the message text — the text is the dev link), keeps the last 50
  messages in an in-memory dev inbox, and returns `{ transport: 'console', delivered: false
}`. It never reports delivery.
- **`devLink` only in dev:** when `NODE_ENV !== 'production'` and the console transport is
  active, register / resend-verification / forgot-password responses include the real link
  as `devLink`. The web UI labels it "Local development mode: no email was sent." and links
  to it. `GET /api/v1/dev/inbox` exposes the captured messages only under the same
  conditions and returns 404 everywhere else.
- **`EMAIL_TRANSPORT=smtp`:** sends through nodemailer using `EMAIL_SMTP_URL` and `EMAIL_FROM`.
  A send failure is logged and returns `{ delivered: false }`; the API never claims delivery.
- **Production guard:** `serverConfigSchema` refuses `NODE_ENV=production` with a transport
  other than `smtp`, and requires `EMAIL_SMTP_URL` when `smtp` is selected. A misconfigured
  deployment fails fast at startup instead of quietly dropping verification mail.

## Alternatives considered

- **Fake "sent" responses with no transport:** rejected — it would claim delivery that did not
  happen and block real users.
- **Third-party SDK (SES, Postmark, Resend) hard-wired now:** adds a vendor and secrets before
  a provider is chosen. SMTP covers most providers and can be wrapped later behind the same
  interface.
- **Storing dev emails in PostgreSQL:** unnecessary; the in-memory inbox plus the log and the
  `devLink` field are enough for local work.

## Consequences

- Teck must provide an SMTP provider/credentials and a verified sender domain before real
  users can register in production (`EMAIL_SMTP_URL`, `EMAIL_FROM`, `EMAIL_TRANSPORT=smtp`).
- The SMTP path is implemented but was not exercised against a real SMTP server in this
  environment; tests cover the console path and the production config guard.
- Swapping to a provider HTTP API later only changes `createEmailSender` in one file.
