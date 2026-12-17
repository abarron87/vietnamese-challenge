# Roadmap & feature ideas

The challenge runs ~6 weeks (17 Dec 2026 → 1–7 Feb 2027). The daily task is always the same: **speak my script**.

## Done

- **v1**: countdown, streak, focus note from last time, note for tomorrow, lesson toggle + corrections, journey calendar, export/import, installable to home screen.
- **v1.1**: one "I spoke my script" box + "What I did" note (replaced the three category ticks); Supabase sync with email/password sign-in, so phone and computer share data.

## Next (agreed with Alex)

1. **Recording**: record yourself speaking the script and keep it, so you can play back day 1 next to today. Plan:
   - Record button on the Today screen; recording also ticks "I spoke my script".
   - Browser `MediaRecorder` API (works in Safari on iPhone, including from the home-screen app).
   - Files uploaded to a private **Supabase Storage** bucket, one folder per user, same Row Level Security as the data. Free tier is 1 GB; a one-minute recording is about 0.5–1 MB, so a recording a day for the whole challenge uses ~50 MB.
   - A table `recordings` (date, length, file path). Play back from the day view; a "first vs latest" compare on the journey screen.
   - Effort: about a day of work. Main risk is iPhone quirks (microphone permission prompts, audio format), so it needs testing on your actual phone.
2. **Phrase bank / script**: your script as editable lines, Vietnamese + English, grouped by theme (me & my family, them & their family, questions & helping). Teacher corrections get applied here so it becomes the polished version. Shown on the Today screen as the thing to read/speak.
3. **Kinship cheat sheet**: the actual people you'll meet, what to call each one (bác, chú, cô, dì, anh, chị, em…) and how they refer to you (cháu, anh…).

## Parked (Alex to think about)

- **Dinner-table drill**: questions the family might ask, played as audio (teacher's recordings or ElevenLabs-generated), answered out loud.

## Maybe later

- Offline support (service worker) so the app opens with no signal.
- Daily reminder (a phone alarm is simpler than web push on iPhone).
- Teacher access to add corrections directly.

## Not planned

- Accounts beyond Alex's own, analytics, gamification beyond the streak.
