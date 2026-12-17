/* Supabase sync. The app works from localStorage; this file mirrors it to Supabase
 * so phone and computer share the same data.
 *  - On start (signed in): push any changes made offline, then pull everything.
 *  - On each change: upsert that day (debounced while typing).
 * If js/config.js is empty, Sync.enabled is false and the app stays local-only. */
window.Sync = (function () {
  'use strict';

  const cfg = window.APP_CONFIG || {};
  const enabled = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
  const client = enabled ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  const DIRTY_KEY = 'vn-challenge-dirty';
  const DELAY = 800;

  let onStatus = () => {};
  const timers = {};
  const dirty = new Set(JSON.parse(localStorage.getItem(DIRTY_KEY) || '[]'));
  const saveDirty = () => localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty]));

  async function userId() {
    const { data } = await client.auth.getSession();
    return data.session ? data.session.user.id : null;
  }

  const toRow = (uid, date, d) => ({
    user_id: uid, date, done: !!d.done, did: d.did || '', note: d.note || '',
    lesson: !!d.lesson, corrections: d.corrections || '', updated_at: new Date().toISOString(),
  });

  async function pushDate(date, getDay) {
    const uid = await userId();
    if (!uid) return;
    const day = getDay(date);
    const res = day
      ? await client.from('days').upsert(toRow(uid, date, day))
      : await client.from('days').delete().eq('user_id', uid).eq('date', date);
    if (res.error) { onStatus('error', res.error.message); return; }
    dirty.delete(date); saveDirty();
    if (!dirty.size) onStatus('synced');
  }

  return {
    enabled,

    setStatusListener(fn) { onStatus = fn; },

    async isSignedIn() { return enabled && !!(await userId()); },

    // Passwordless: email a one-time code (the email also has a link, handy on a computer).
    // shouldCreateUser:false means only the account created during setup can sign in.
    async sendCode(email) {
      const { error } = await client.auth.signInWithOtp({
        email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname },
      });
      if (error) throw error;
    },

    // Accepts the 6-digit code, or the sign-in link from the email pasted in
    // (needed in the iPhone home-screen app, where tapping the link opens Safari instead).
    async verifyCode(email, input) {
      let res;
      const m = input.match(/[?&]token=([^&\s]+)/);
      if (m) {
        const type = (input.match(/[?&]type=([a-z_]+)/) || [])[1] || 'magiclink';
        res = await client.auth.verifyOtp({ token_hash: decodeURIComponent(m[1]), type });
      } else {
        res = await client.auth.verifyOtp({ email, token: input.replace(/\s/g, ''), type: 'email' });
      }
      if (res.error) throw res.error;
    },

    // Fires when a magic link lands on this page and signs you in.
    onSignedIn(fn) {
      if (enabled) client.auth.onAuthStateChange((event) => { if (event === 'SIGNED_IN') fn(); });
    },

    // Drops anything not yet uploaded, so it can't be replayed against another account.
    async signOut() {
      Object.values(timers).forEach(clearTimeout);
      dirty.clear(); saveDirty();
      await client.auth.signOut();
    },

    // Queue a day for upload. getDay(date) returns the day object, or null if it was cleared.
    queueDay(date, getDay) {
      dirty.add(date); saveDirty();
      onStatus('pending');
      clearTimeout(timers[date]);
      timers[date] = setTimeout(() => pushDate(date, getDay).catch((e) => onStatus('error', e.message)), DELAY);
    },

    async pushSettings(settings) {
      const uid = await userId();
      if (!uid) return;
      const { error } = await client.from('settings').upsert({
        user_id: uid, start_date: settings.startDate, target_date: settings.targetDate,
      });
      onStatus(error ? 'error' : 'synced', error && error.message);
    },

    // Upload offline changes, then return the server's copy: { settings|null, days }.
    async pull(getDay) {
      for (const date of [...dirty]) await pushDate(date, getDay);
      const uid = await userId();
      const [days, settings] = await Promise.all([
        client.from('days').select('*').eq('user_id', uid),
        client.from('settings').select('*').eq('user_id', uid).maybeSingle(),
      ]);
      if (days.error) throw days.error;
      if (settings.error) throw settings.error;
      const out = { settings: null, days: {} };
      if (settings.data) out.settings = { startDate: settings.data.start_date, targetDate: settings.data.target_date };
      for (const r of days.data) {
        out.days[r.date] = { done: r.done, did: r.did, note: r.note, lesson: r.lesson, corrections: r.corrections };
      }
      onStatus('synced');
      return out;
    },

    // ---------- recordings (online only) ----------
    async listRecordings() {
      const { data, error } = await client.from('recordings').select('id,date,path,duration_ms,mime,created_at').order('created_at');
      if (error) throw error;
      return data;
    },

    async uploadRecording(date, { blob, mime, durationMs }) {
      const uid = await userId();
      if (!uid) throw new Error('Not signed in');
      const ext = mime.includes('webm') ? 'webm' : mime.includes('ogg') ? 'ogg' : 'm4a';
      const path = `${uid}/${date}/${Date.now()}.${ext}`;
      const up = await client.storage.from('recordings').upload(path, blob, { contentType: mime, upsert: false });
      if (up.error) throw up.error;
      const { data, error } = await client.from('recordings')
        .insert({ date, path, duration_ms: Math.round(durationMs), mime })
        .select('id,date,path,duration_ms,mime,created_at').single();
      if (error) { await client.storage.from('recordings').remove([path]); throw error; }
      return data;
    },

    async deleteRecording(rec) {
      const st = await client.storage.from('recordings').remove([rec.path]);
      if (st.error) throw st.error;
      const { error } = await client.from('recordings').delete().eq('id', rec.id);
      if (error) throw error;
    },

    // Private files need short-lived signed links to play. Returns { path: url }.
    async playUrls(paths) {
      if (!paths.length) return {};
      const { data, error } = await client.storage.from('recordings').createSignedUrls(paths, 3600);
      if (error) throw error;
      return Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
    },

    // Upload everything (used after importing a backup).
    async pushAll(state) {
      const uid = await userId();
      if (!uid) return;
      const rows = Object.entries(state.days).map(([date, d]) => toRow(uid, date, d));
      await client.from('days').delete().eq('user_id', uid);
      if (rows.length) { const { error } = await client.from('days').upsert(rows); if (error) throw error; }
      await this.pushSettings(state.settings);
    },
  };
})();
