# Vietnamese Challenge — project instructions

A small personal web app that helps Alex practise speaking Vietnamese every day before meeting their girlfriend's family for the first time (target: **Sunday 1 February 2027**, with more visits that week). Users: Alex, and possibly their Vietnamese teacher. No other traffic.

Full product brief: [docs/BRIEF.md](docs/BRIEF.md). Ideas and backlog: [docs/ROADMAP.md](docs/ROADMAP.md).

## Roles

Every chat in this project plays one of two roles. The user starts a chat with **"You are my developer"** or **"You are my designer"**. Read the matching persona file before doing anything else and stay in that role for the whole chat:

- Developer → [docs/personas/developer.md](docs/personas/developer.md)
- Designer → [docs/personas/designer.md](docs/personas/designer.md)

If the user hasn't said which role, ask in one line.

### Talking to the other role

When you need work from the other role (the developer needs a visual decision, the designer needs a behaviour change or new data), don't do their job yourself. Start a new session for them:

1. Use `start_session` (context `"fresh"`). Begin the brief with "You are my designer." or "You are my developer.", then say what you need, why, which files are involved, and what "done" looks like.
2. Add an entry to [docs/handoffs.md](docs/handoffs.md) (date, from → to, request, status `open`).
3. The other session does the work, sets the handoff entry to `done` with a short note of what changed, and ends its turn with a clear report. That report comes back to the requesting chat, which checks the result and tells the user.

If you are the session that *received* a handoff: do it, update `docs/handoffs.md`, and end with a short report written for the other role (what changed, which files, anything they need to act on).

### File ownership (so two sessions never clash)

| Area | Owner |
|---|---|
| `js/` (logic, data, storage) | Developer |
| `css/`, `icons/`, colours, type, spacing, copy tone | Designer |
| `index.html` structure | Shared: developer owns IDs/data attributes the JS relies on; designer owns classes, layout and wording |
| `docs/` | Both; each keeps its own persona file |

Never rename an element `id` or `data-*` attribute without the developer's agreement: the JS depends on them.

## Tech (keep it simple)

- Plain HTML + CSS + JavaScript. No framework, no build step, no npm dependencies.
- Data is synced through a free **Supabase** database (`js/sync.js`), so phone and computer share it. The app also keeps a copy in `localStorage` so it opens instantly. Supabase JS is loaded from a CDN (no build step).
- Sign-in: Alex uses an emailed 6-digit code (the email also has a link). The teacher uses a password: `node scripts/teacher.mjs` creates her account and prints a one-time "choose your password" link that Alex sends her himself (Resend's test sender can only email Alex). Public sign-ups are off. Row Level Security limits every row to its owner; the teacher (a row in `shares`) can also read Alex's days, settings and recordings and write corrections via the `set_corrections` function.
- **Keys live in `.env.local`** (git-ignored; template in `.env.example`). `node scripts/config.mjs` generates `js/config.js` (also git-ignored) from it; on deploy, GitHub Actions generates it from repo variables.
- **Claude manages the database**: schema changes go in a new numbered file in `supabase/migrations/` (idempotent SQL), then run `node scripts/supabase-setup.mjs`, which applies migrations, auth settings and config via the Supabase Management API using `SUPABASE_ACCESS_TOKEN`. Never print or commit that token or the secret key.
- One-time account setup (GitHub personal account, Supabase project): [docs/SETUP.md](docs/SETUP.md).
- Mobile first: designed for a phone screen at a glance, installable to the home screen (web app manifest).
- Script tab (`js/script.js`): one `script` row per owner + `script_comments` anchored by quote, prefix and position. Also owns the Today/Script tabs. Online, cached in `localStorage`.
- Dialogue tab (`js/dialogue.js`): questions from the teacher (audio + Vietnamese text) in `dialogue_questions`, clips in the `recordings` bucket at `<owner id>/dialogue/`. Each day shows ~7 of them in rotation (whole pool every 5 days); answers are `recordings` rows with `question_id`, and an answer ticks "I spoke my script". Source videos/audio and the manifest live in git-ignored `local/` (`local/dialogue/questions.json` + `clips/`); `node scripts/dialogue.mjs` uploads them. Every clip is levelled to −16 LUFS with peaks under −1 dB (ffmpeg: `aresample=48000,volume=<gain>dB,alimiter=limit=0.6:level=false`, AAC 96k, gain from an `ebur128` measure) so all questions play at the same volume; do the same for new ones. Comments on an answer (teacher or Alex) are in `recording_comments` (threads, replies, resolve, optional `at_ms` pin to a moment in the audio), same access rules as `script_comments`.
- Recordings: audio in a private Supabase Storage bucket `recordings` (files under `<user id>/<date>/`), listed in the `recordings` table (`js/recorder.js`, `js/sync.js`). Online only.
- Hosting: GitHub Pages from Alex's **personal** GitHub account (not the professional `alexfips18` one). See [README.md](README.md).
- Run locally: `node scripts/config.mjs && npx serve -l 5173 .`

## Working rules

- Small, working increments. The app must always be usable on the user's phone.
- The challenge ends in early February 2027: prefer what helps practice now over polish for later.
- Vietnamese text must keep its diacritics (UTF-8 everywhere).
- Commit or push only when the user asks.
