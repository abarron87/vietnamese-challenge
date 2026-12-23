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
  const OWNER_KEY = 'vn-challenge-viewing';   // set when signed in as the teacher: whose practice she sees
  const CORR_KEY = 'vn-challenge-server-corr'; // last corrections seen on the server, per date
  const DELAY = 800;

  let onStatus = () => {};
  const timers = {};
  const dirty = new Set(JSON.parse(localStorage.getItem(DIRTY_KEY) || '[]'));
  const saveDirty = () => localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty]));
  let viewing = localStorage.getItem(OWNER_KEY) || null;
  // The teacher can write corrections while Alex's app is open. Alex's app only sends
  // corrections when he changed them himself, so it never wipes hers.
  let serverCorr = JSON.parse(localStorage.getItem(CORR_KEY) || '{}');
  const saveCorr = () => localStorage.setItem(CORR_KEY, JSON.stringify(serverCorr));

  async function userId() {
    const { data } = await client.auth.getSession();
    return data.session ? data.session.user.id : null;
  }

  const toRow = (uid, date, d) => {
    const row = {
      user_id: uid, date, done: !!d.done, did: d.did || '', note: d.note || '',
      lesson: !!d.lesson, updated_at: new Date().toISOString(),
    };
    const corr = d.corrections || '';
    if (corr !== (serverCorr[date] || '')) row.corrections = corr; // only if changed here
    return row;
  };

  async function pushDate(date, getDay) {
    const uid = await userId();
    if (!uid) return;
    const day = getDay(date);
    let res;
    if (viewing) {
      // Teacher: her only write is the corrections box.
      res = await client.rpc('set_corrections', { p_date: date, p_text: day ? day.corrections || '' : '' });
    } else if (day) {
      const row = toRow(uid, date, day);
      res = await client.from('days').upsert(row);
      if (!res.error && 'corrections' in row) { serverCorr[date] = row.corrections; saveCorr(); }
    } else {
      // Day cleared. Keep the row if it has corrections this device never saw (the teacher's).
      let q = client.from('days').delete().eq('user_id', uid).eq('date', date);
      if (!serverCorr[date]) q = q.eq('corrections', '');
      res = await q;
      if (!res.error) { delete serverCorr[date]; saveCorr(); }
    }
    if (res.error) { onStatus('error', res.error.message); return; }
    dirty.delete(date); saveDirty();
    if (!dirty.size) onStatus('synced');
  }

  return {
    enabled,

    setStatusListener(fn) { onStatus = fn; },

    async isSignedIn() { return enabled && !!(await userId()); },

    // True when signed in as the teacher (viewing someone else's practice).
    get isViewer() { return !!viewing; },

    // After sign-in: find out whether this account is the teacher's. Cached for offline starts.
    async loadRole() {
      const uid = await userId();
      if (!uid) return;
      const { data, error } = await client.from('shares').select('owner_id').eq('viewer_id', uid).limit(1);
      if (error) return; // offline: keep the cached role
      viewing = data.length ? data[0].owner_id : null;
      if (viewing) localStorage.setItem(OWNER_KEY, viewing); else localStorage.removeItem(OWNER_KEY);
    },

    async signInWithPassword(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },

    // From the link made by scripts/teacher.mjs (?pw=…): signs in, then setPassword() is called.
    async verifyPasswordLink(tokenHash) {
      const { error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
      if (error) throw error;
    },

    async setPassword(password) {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
    },

    async email() {
      const { data } = await client.auth.getSession();
      return data.session ? data.session.user.email : '';
    },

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
      viewing = null; localStorage.removeItem(OWNER_KEY);
      serverCorr = {}; saveCorr();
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
      if (!uid || viewing) return;
      const { error } = await client.from('settings').upsert({
        user_id: uid, start_date: settings.startDate, target_date: settings.targetDate,
      });
      onStatus(error ? 'error' : 'synced', error && error.message);
    },

    // Upload offline changes, then return the server's copy: { settings|null, days }.
    async pull(getDay) {
      for (const date of [...dirty]) await pushDate(date, getDay);
      const uid = viewing || await userId();
      const [days, settings] = await Promise.all([
        client.from('days').select('*').eq('user_id', uid),
        client.from('settings').select('*').eq('user_id', uid).maybeSingle(),
      ]);
      if (days.error) throw days.error;
      if (settings.error) throw settings.error;
      const out = { settings: null, days: {} };
      if (settings.data) out.settings = { startDate: settings.data.start_date, targetDate: settings.data.target_date };
      serverCorr = {};
      for (const r of days.data) {
        out.days[r.date] = { done: r.done, did: r.did, note: r.note, lesson: r.lesson, corrections: r.corrections };
        if (r.corrections) serverCorr[r.date] = r.corrections;
      }
      saveCorr();
      onStatus('synced');
      return out;
    },

    // ---------- recordings (online only) ----------
    async listRecordings() {
      const uid = viewing || await userId();
      const { data, error } = await client.from('recordings').select('id,date,path,duration_ms,mime,created_at,question_id')
        .eq('user_id', uid).order('created_at');
      if (error) throw error;
      return data;
    },

    // questionId: set when this is an answer on the Dialogue tab.
    async uploadRecording(date, { blob, mime, durationMs }, questionId) {
      const uid = await userId();
      if (!uid) throw new Error('Not signed in');
      const ext = mime.includes('webm') ? 'webm' : mime.includes('ogg') ? 'ogg' : 'm4a';
      const path = `${uid}/${date}/${Date.now()}.${ext}`;
      const up = await client.storage.from('recordings').upload(path, blob, { contentType: mime, upsert: false });
      if (up.error) throw up.error;
      const { data, error } = await client.from('recordings')
        .insert({ date, path, duration_ms: Math.round(durationMs), mime, question_id: questionId || null })
        .select('id,date,path,duration_ms,mime,created_at,question_id').single();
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

    // ---------- dialogue questions (added by scripts/dialogue.mjs) ----------
    async listQuestions() {
      const uid = viewing || await userId();
      const { data, error } = await client.from('dialogue_questions')
        .select('id,key,sort,text,path,duration_ms,added_on').eq('owner_id', uid).order('sort');
      if (error) throw error;
      return data;
    },

    // ---------- comments on recordings (Dialogue answers) ----------
    async listRecordingComments() {
      const uid = await this.ownerId();
      const { data, error } = await client.from('recording_comments')
        .select('id,recording_id,author_id,parent_id,at_ms,body,resolved,created_at')
        .eq('owner_id', uid).order('created_at');
      if (error) throw error;
      return data;
    },

    async addRecordingComment(c) {
      const owner = await this.ownerId();
      const { data, error } = await client.from('recording_comments')
        .insert({ owner_id: owner, recording_id: c.recording_id, parent_id: c.parent_id || null, at_ms: c.at_ms ?? null, body: c.body })
        .select('id,recording_id,author_id,parent_id,at_ms,body,resolved,created_at').single();
      if (error) throw error;
      return data;
    },

    async updateRecordingComment(id, fields) {
      const { error } = await client.from('recording_comments').update(fields).eq('id', id);
      if (error) throw error;
    },

    async deleteRecordingComment(id) {
      const { error } = await client.from('recording_comments').delete().eq('id', id);
      if (error) throw error;
    },

    // ---------- script + comments (online; js/script.js caches them) ----------
    // Whose script is shown: your own, or (teacher) your student's.
    async ownerId() { return viewing || await userId(); },
    async myId() { return userId(); },

    async getScript() {
      const uid = await this.ownerId();
      const { data, error } = await client.from('script').select('body,updated_at').eq('user_id', uid).maybeSingle();
      if (error) throw error;
      return data || { body: '', updated_at: null };
    },

    async saveScript(body, previousBody) {
      const uid = await userId();
      if (!uid || viewing) throw new Error('Only the owner can edit the script');
      const { data, error } = await client.from('script')
        .upsert({ user_id: uid, body, previous_body: previousBody || '', updated_at: new Date().toISOString() })
        .select('body,updated_at').single();
      if (error) throw error;
      return data;
    },

    async listComments() {
      const uid = await this.ownerId();
      const { data, error } = await client.from('script_comments')
        .select('id,author_id,parent_id,quote,prefix,start_at,body,resolved,created_at')
        .eq('owner_id', uid).order('created_at');
      if (error) throw error;
      return data;
    },

    async addComment(c) {
      const owner = await this.ownerId();
      const { data, error } = await client.from('script_comments')
        .insert({ owner_id: owner, parent_id: c.parent_id || null, quote: c.quote || '', prefix: c.prefix || '', start_at: c.start_at || 0, body: c.body })
        .select('id,author_id,parent_id,quote,prefix,start_at,body,resolved,created_at').single();
      if (error) throw error;
      return data;
    },

    async updateComment(id, fields) {
      const { error } = await client.from('script_comments').update(fields).eq('id', id);
      if (error) throw error;
    },

    async deleteComment(id) {
      const { error } = await client.from('script_comments').delete().eq('id', id);
      if (error) throw error;
    },

    // Upload everything (used after importing a backup).
    async pushAll(state) {
      const uid = await userId();
      if (!uid || viewing) return;
      // A backup replaces everything, corrections included.
      const rows = Object.entries(state.days).map(([date, d]) => ({ ...toRow(uid, date, d), corrections: d.corrections || '' }));
      await client.from('days').delete().eq('user_id', uid);
      if (rows.length) { const { error } = await client.from('days').upsert(rows); if (error) throw error; }
      serverCorr = Object.fromEntries(rows.filter((r) => r.corrections).map((r) => [r.date, r.corrections])); saveCorr();
      await this.pushSettings(state.settings);
    },
  };
})();
