# One-time setup

## 1. GitHub ✓

Done: personal account `abarron87` is logged in, and this folder is set to commit and push as it (`git config --local`). Your professional account `alexfips18` is still logged in; `gh auth switch` flips which one is active for other projects.

## 2. Supabase ✓

Done on 17 Dec 2026: tables with per-user security, public sign-ups off, your account created, keys in `.env.local`, repo variables set for deploy.

### Signing in

The free plan's built-in email can't be customised, so the sign-in email has a **link**, not a code.
- Computer, or Safari on the phone: tap the link, and you're signed in.
- iPhone home-screen app: tapping the link opens Safari instead, so long-press the link, **Copy Link**, and paste it in the app's box.

You stay signed in on each device, so this is a once-per-device thing.

Optional upgrade to get a 6-digit code instead: connect a free email sender (e.g. Resend) as custom SMTP in Supabase, then re-run `node scripts/supabase-setup.mjs`.

### Notes
- Supabase's built-in sender allows only a few emails per hour. Plenty for this.
- Free projects sleep after 7 days with no use. Daily practice keeps it awake; if it sleeps, click **Restore** in the dashboard. Data is kept.
- The access token in `.env.local` is scoped to this project. Revoke it at supabase.com/dashboard/account/tokens when the challenge is over.
