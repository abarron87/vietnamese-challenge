# Roadmap & feature ideas

The challenge runs ~6 weeks (17 Dec 2026 → 1–7 Feb 2027). The daily task is always the same: **speak my script**.

## Done

- **v1.4**: Script tab. The latest version of the script as one text (Alex edits, the previous version is kept in the database as a safety net). Select words → comment; comments are highlights that open a panel beside the text (wide screens) or a sheet from the bottom (phone). Replies, resolve/reopen, delete. Comments re-find their words after edits; if the words are gone they're listed as "text changed". Refreshes every 30 s while open, so comments made during a lesson show up. (`js/script.js`, migration `0004_script.sql`)
- **v1.3**: teacher account. Her own email + password (set from a one-time link Alex sends; `node scripts/teacher.mjs`). She sees Alex's days, calendar and recordings and writes the corrections box; everything else is read-only for her. Corrections now show whenever they have text, lesson or not.
- **v1**: countdown, streak, focus note from last time, note for tomorrow, lesson toggle + corrections, journey calendar, export/import, installable to home screen.
- **v1.2**: recording. Record button on Today (records AAC so it plays on iPhone and desktop), uploads to a private Supabase Storage bucket (`recordings/<user id>/<date>/…`), counts as "I spoke my script". Several per day, playback, delete, and a "Then and now" player (first vs latest recording). Stops automatically after 10 minutes. Passwordless sign-in by 6-digit code via Resend.
- **v1.1**: one "I spoke my script" box + "What I did" note (replaced the three category ticks); Supabase sync with email/password sign-in, so phone and computer share data.

## Next (agreed with Alex)

1. **Phrase bank / script** (partly done: the Script tab holds the text + teacher comments): your script as editable lines, Vietnamese + English, grouped by theme (me & my family, them & their family, questions & helping). Teacher corrections get applied here so it becomes the polished version. Shown on the Today screen as the thing to read/speak.
2. **Kinship cheat sheet**: the actual people you'll meet, what to call each one (bác, chú, cô, dì, anh, chị, em…) and how they refer to you (cháu, anh…).

## Parked (Alex to think about)

- **Dinner-table drill**: questions the family might ask, played as audio (teacher's recordings or ElevenLabs-generated), answered out loud.

## Maybe later

- Offline support (service worker) so the app opens with no signal.
- Daily reminder (a phone alarm is simpler than web push on iPhone).

## Not planned

- Accounts beyond Alex's and his teacher's, analytics, gamification beyond the streak.
