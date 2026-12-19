# One-time setup

## 1. GitHub ✓

Done: personal account `abarron87` is logged in, and this folder is set to commit and push as it (`git config --local`). Your professional account `alexfips18` is still logged in; `gh auth switch` flips which one is active for other projects.

## 2. Supabase ✓

Done on 17 Dec 2026: tables with per-user security, public sign-ups off, your account created, keys in `.env.local`, repo variables set for deploy.

### Signing in

Enter your email, get a **6-digit code** by email, type it in. Once per device; you stay signed in.

Emails go through **Resend** (free, 100/day), connected as Supabase's custom SMTP using `RESEND_API_KEY` in `.env.local`. It uses Resend's test sender (`onboarding@resend.dev`), which can only send to the Resend account's own email, which is the app email. The first one may land in spam.

Codes, not links: on iPhone, long-pressing a link loads a preview, which uses up a one-time link.

**Teacher access:** she has her own account with a password. No email is involved:

1. Run `node scripts/teacher.mjs her@email.com` (her email is then remembered in `.env.local`).
2. It prints a link. Send it to her yourself (WhatsApp, text). It works once, within 1 hour.
3. She opens it, chooses a password, and is in. Next time: her email + password ("Use a password instead" on the sign-in screen; the app remembers that choice).

She sees your days, calendar, notes and recordings, and can write in the corrections box. She can't change or delete anything else. Forgot her password? Run `node scripts/teacher.mjs` again and send the new link.

### Notes
- Free projects sleep after 7 days with no use. Daily practice keeps it awake; if it sleeps, click **Restore** in the dashboard. Data is kept.
- The access token in `.env.local` is scoped to this project. Revoke it at supabase.com/dashboard/account/tokens when the challenge is over, and the Resend key in Resend.
