# Vietnamese Challenge

A daily speaking tracker for getting ready to meet the family on 1 February 2027. Plain HTML/CSS/JS, no build step, data stored on the device.

## Run it locally

```bash
node scripts/config.mjs
```

```bash
npx serve -l 5173 .
```

Then open http://localhost:5173. The first command writes `js/config.js` from `.env.local`.

## Put it online (GitHub Pages, free)

Claude does this for you. For reference:

1. Repo on the personal account `abarron87`, pushed to `main`.
2. Repo variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` set from `.env.local` (`gh variable set`).
3. Pages set to deploy from GitHub Actions; [.github/workflows/pages.yml](.github/workflows/pages.yml) runs on every push, generates `js/config.js` and publishes.
4. App lives at `https://abarron87.github.io/vietnamese-challenge/`. On your phone, open it in Safari → Share → **Add to Home Screen**.

A free account needs a **public** repo for Pages. Only code is public: no keys beyond the publishable one (public by design), and your practice data stays in Supabase behind your sign-in.

## Your data

- Stored in your free Supabase database, so phone and computer show the same thing. Sign in once on each device. Setup steps: [docs/SETUP.md](docs/SETUP.md).
- Each device also keeps a copy, so the app opens instantly and changes made offline upload next time.
- **Backup & settings → Export backup** gives you a JSON file as an extra safety net.
- If `js/config.js` is left empty, the app runs on one device only, with no sign-in.

## Project roles

See [CLAUDE.md](CLAUDE.md): start a Claude chat with "You are my developer" or "You are my designer".
