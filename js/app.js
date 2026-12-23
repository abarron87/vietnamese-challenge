/* Vietnamese Challenge — daily speaking tracker.
 * Works from localStorage (STORAGE_KEY); js/sync.js mirrors it to Supabase when configured.
 * Data shape (SCHEMA_VERSION 2):
 * {
 *   version: 2,
 *   settings: { startDate: 'YYYY-MM-DD', targetDate: 'YYYY-MM-DD' },
 *   days: { 'YYYY-MM-DD': { done, did, note, lesson, corrections } }
 * }
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'vn-challenge';
  const SCHEMA_VERSION = 2;
  const DEFAULT_TARGET = '2027-02-01';
  const EXTRA_DAYS_AFTER_TARGET = 6; // the whole "family week"
  const Sync = window.Sync;

  // ---------- dates (always local time, keyed as YYYY-MM-DD) ----------
  const pad = (n) => String(n).padStart(2, '0');
  const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return toKey(d); };
  const diffDays = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 86400000);
  const todayKey = () => toKey(new Date());

  // ---------- state ----------
  const emptyDay = () => ({ done: false, did: '', note: '', lesson: false, corrections: '' });

  function freshState() {
    return { version: SCHEMA_VERSION, settings: { startDate: todayKey(), targetDate: DEFAULT_TARGET }, days: {} };
  }

  function migrate(s) {
    if (!s || typeof s !== 'object') return freshState();
    if (!s.version || s.version < 2) {
      // v1 had three category ticks; any tick counts as "done".
      for (const d of Object.values(s.days || {})) {
        if (d.cats) { d.done = Object.values(d.cats).some(Boolean); delete d.cats; }
        d.did = d.did || '';
      }
    }
    s.settings = Object.assign({ startDate: todayKey(), targetDate: DEFAULT_TARGET }, s.settings);
    s.days = s.days || {};
    for (const k of Object.keys(s.days)) s.days[k] = Object.assign(emptyDay(), s.days[k]);
    s.version = SCHEMA_VERSION;
    return s;
  }

  function load() {
    try { return migrate(JSON.parse(localStorage.getItem(STORAGE_KEY))); }
    catch { return freshState(); }
  }

  let state = load();
  let selected = todayKey();

  const saveLocal = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  const getDay = (k) => state.days[k] || emptyDay();
  const storedDay = (k) => state.days[k] || null;

  function setDay(k, day) {
    const empty = !day.done && !day.lesson && !day.did.trim() && !day.corrections.trim() && !day.note.trim();
    if (empty) delete state.days[k]; else state.days[k] = day;
    saveLocal();
    flashSaved();
    if (Sync.enabled) Sync.queueDay(k, storedDay);
  }

  const spoke = (k) => !!(state.days[k] && (state.days[k].done || state.days[k].lesson));

  // ---------- stats ----------
  function streak() {
    let k = todayKey();
    if (!spoke(k)) k = addDays(k, -1); // today not done yet doesn't break the streak
    let n = 0;
    while (spoke(k)) { n++; k = addDays(k, -1); }
    return n;
  }

  // Most recent note (and teacher corrections) written before day k.
  function focusFor(k) {
    const has = (d) => (d.note && d.note.trim()) || (d.corrections && d.corrections.trim());
    const earlier = Object.keys(state.days).filter((d) => d < k && has(state.days[d])).sort();
    if (!earlier.length) return null;
    const from = earlier[earlier.length - 1];
    const d = state.days[from];
    const parts = [];
    if (d.note && d.note.trim()) parts.push(d.note.trim());
    if (d.corrections && d.corrections.trim()) parts.push('Corrections: ' + d.corrections.trim());
    return { from, text: parts.join('\n\n') };
  }

  // ---------- rendering ----------
  const $ = (id) => document.getElementById(id);
  const fmt = (k, opts) => fromKey(k).toLocaleDateString(undefined, opts);

  function renderHero() {
    const left = diffDays(todayKey(), state.settings.targetDate);
    const label = $('days-left-label');
    if (left > 0) { $('days-left').textContent = left; label.textContent = `${left === 1 ? 'day' : 'days'} until ${fmt(state.settings.targetDate, { day: 'numeric', month: 'short' })}`; }
    else if (left === 0) { $('days-left').textContent = 'Today'; label.textContent = 'is the day. Chúc may mắn!'; }
    else { $('days-left').textContent = Math.abs(left); label.textContent = 'days since meeting the family'; }

    $('streak').textContent = streak();
    $('total-days').textContent = Object.keys(state.days).filter(spoke).length;
    $('lesson-count').textContent = Object.values(state.days).filter((d) => d.lesson).length;
  }

  function renderDay() {
    const t = todayKey();
    const day = getDay(selected);
    const rel = diffDays(t, selected);
    $('day-title').textContent = rel === 0 ? 'Today' : rel === -1 ? 'Yesterday' : fmt(selected, { weekday: 'short', day: 'numeric', month: 'short' });
    $('next-day').disabled = selected >= t;

    const focus = focusFor(selected);
    $('focus-card').hidden = !focus;
    if (focus) {
      $('focus-text').textContent = focus.text;
      $('focus-from').textContent = diffDays(focus.from, selected) === 1 ? '(from the day before)' : `(from ${fmt(focus.from, { day: 'numeric', month: 'short' })})`;
    }

    $('done-btn').setAttribute('aria-pressed', String(day.done));
    $('lesson-toggle').checked = day.lesson;
    $('corrections-field').hidden = !Sync.isViewer && !day.lesson && !day.corrections.trim();
    // Don't overwrite a field while it's being typed in.
    for (const f of ['did', 'corrections', 'note']) if (document.activeElement !== $(f)) $(f).value = day[f];
    $('note-label').textContent = rel === 0 ? 'Note for tomorrow' : 'Note for the next day';
  }

  function renderCalendar() {
    const cal = $('calendar');
    cal.innerHTML = '';
    const t = todayKey();
    const end = addDays(state.settings.targetDate, EXTRA_DAYS_AFTER_TARGET);
    let first = [state.settings.startDate, ...Object.keys(state.days)].sort()[0];
    first = addDays(first, -((fromKey(first).getDay() + 6) % 7)); // back to Monday

    for (let k = first; k <= end; k = addDays(k, 1)) {
      const b = document.createElement('button');
      const d = state.days[k];
      b.className = 'cal__day';
      b.dataset.date = k;
      b.textContent = fromKey(k).getDate();
      if (d && d.done) b.classList.add('spoke');
      if (d && d.lesson) b.classList.add('lesson');
      if (k === t) b.classList.add('today');
      if (k === selected) b.classList.add('selected');
      if (k >= state.settings.targetDate) b.classList.add('goal');
      if (k > t) b.disabled = true;
      if (k < state.settings.startDate && !d) b.classList.add('before');
      b.setAttribute('aria-label', `${fmt(k, { weekday: 'long', day: 'numeric', month: 'long' })}${d && d.done ? ', spoke' : ''}${d && d.lesson ? ', lesson' : ''}`);
      cal.appendChild(b);
    }
  }

  function render() { renderHero(); renderDay(); renderCalendar(); renderRecordings(); }

  let savedTimer;
  function flashSaved(text = 'Saved') {
    $('saved').textContent = text;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { $('saved').textContent = ''; }, 1500);
  }

  // ---------- sync status ----------
  Sync.setStatusListener((status, msg) => {
    const el = $('sync-status');
    if (status === 'synced') el.textContent = 'Synced with your other devices.';
    else if (status === 'pending') el.textContent = 'Syncing…';
    else if (status === 'error') { el.textContent = `Not synced yet (${msg || 'offline'}). Your changes are kept on this device and will upload next time.`; flashSaved('Saved on this device'); }
  });

  // ---------- events ----------
  function update(mutator) {
    const day = Object.assign({}, getDay(selected));
    mutator(day);
    setDay(selected, day);
  }

  $('done-btn').addEventListener('click', () => {
    update((d) => { d.done = !d.done; });
    if (navigator.vibrate) navigator.vibrate(15);
    render();
  });

  $('lesson-toggle').addEventListener('change', (e) => { update((d) => { d.lesson = e.target.checked; }); render(); });

  for (const f of ['did', 'corrections', 'note']) {
    $(f).addEventListener('input', (e) => update((d) => { d[f] = e.target.value; }));
    $(f).addEventListener('blur', () => { renderHero(); renderCalendar(); });
  }

  $('prev-day').addEventListener('click', () => { selected = addDays(selected, -1); render(); });
  $('next-day').addEventListener('click', () => { if (selected < todayKey()) { selected = addDays(selected, 1); render(); } });
  $('calendar').addEventListener('click', (e) => {
    const b = e.target.closest('.cal__day');
    if (b && !b.disabled) { selected = b.dataset.date; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  });

  $('target-date').addEventListener('change', (e) => {
    if (!e.target.value) return;
    state.settings.targetDate = e.target.value;
    saveLocal();
    if (Sync.enabled) Sync.pushSettings(state.settings);
    render();
  });

  $('export-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `vietnamese-challenge-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = migrate(JSON.parse(await file.text()));
      if (!confirm(`Replace all your data with this backup (${Object.keys(data.days).length} days)?`)) return;
      state = data;
      saveLocal();
      if (Sync.enabled) await Sync.pushAll(state);
      $('target-date').value = state.settings.targetDate;
      render();
    } catch (err) { alert('Could not import that file: ' + err.message); }
    e.target.value = '';
  });

  // Back to the app after a while (phone unlocked, tab switched): roll over midnight and pull fresh data.
  let lastToday = todayKey();
  function rollOver() {
    if (todayKey() === lastToday) return false;
    if (selected === lastToday) selected = todayKey();
    lastToday = todayKey();
    return true;
  }
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    rollOver();
    checkForUpdate();
    if (Sync.enabled && await Sync.isSignedIn() && !Recorder.recording) { await refreshFromServer(); loadRecordings(); }
    render();
  });
  // Left open on screen past midnight: move to the new day anyway.
  setInterval(() => { if (document.visibilityState === 'visible' && rollOver() && appShown) render(); }, 60 * 1000);

  // ---------- app updates ----------
  // Home-screen apps have no reload button. Each deploy stamps a version (see
  // .github/workflows/pages.yml); if version.json differs from the running one,
  // offer a one-tap update. Locally APP_VERSION is unset, so this does nothing.
  let lastUpdateCheck = 0;
  async function checkForUpdate() {
    if (!window.APP_VERSION || Date.now() - lastUpdateCheck < 60 * 1000) return;
    lastUpdateCheck = Date.now();
    try {
      const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      const { version } = await res.json();
      if (version && version !== window.APP_VERSION) showUpdateBanner(version);
    } catch { /* offline: try next time */ }
  }

  function showUpdateBanner(version) {
    if ($('update-banner')) return;
    const bar = document.createElement('div');
    bar.id = 'update-banner';
    bar.className = 'update-banner';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>New version available</span><button id="update-btn" class="update-banner__btn">Update</button>';
    document.body.appendChild(bar);
    $('update-btn').addEventListener('click', () => {
      if (Recorder.recording && !confirm('A recording is in progress and will be lost. Update anyway?')) return;
      // A new URL skips any cached copy of the page.
      location.replace(location.pathname + '?v=' + encodeURIComponent(version));
    });
  }
  setTimeout(checkForUpdate, 3000);
  setInterval(() => { if (document.visibilityState === 'visible') checkForUpdate(); }, 30 * 60 * 1000);

  // ---------- recordings ----------
  const Recorder = window.Recorder;
  const MAX_MS = 10 * 60 * 1000; // stop automatically after 10 minutes
  let recordings = [];           // [{ id, date, path, duration_ms, mime, created_at }], oldest first (Today only: no dialogue answers)
  let pending = null;            // a recording that failed to upload: { date, result }
  let timer = null;
  let listKey = '';              // avoids rebuilding players (and stopping playback) when nothing changed
  const urlCache = {};           // path -> { url, until }

  const recEnabled = () => Sync.enabled && appShown && (Recorder.supported || Sync.isViewer);
  const mmss = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
  const clock = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

  async function urlsFor(paths) {
    const now = Date.now();
    const missing = paths.filter((p) => !(urlCache[p] && urlCache[p].until > now));
    if (missing.length) {
      const fresh = await Sync.playUrls(missing);
      for (const [p, url] of Object.entries(fresh)) urlCache[p] = { url, until: now + 50 * 60 * 1000 };
    }
    return Object.fromEntries(paths.filter((p) => urlCache[p]).map((p) => [p, urlCache[p].url]));
  }

  async function loadRecordings() {
    if (!recEnabled()) return;
    try { recordings = (await Sync.listRecordings()).filter((r) => !r.question_id); listKey = ''; }
    catch (err) { $('rec-status').textContent = `Couldn't load recordings (${err.message}).`; }
    renderRecordings();
  }

  function setRecStatus(text) { $('rec-status').textContent = text; }

  function renderRecordings() {
    $('rec-card').hidden = !recEnabled() || (Sync.isViewer && !recordings.some((r) => r.date === selected));
    if (!recEnabled()) { $('compare').hidden = true; return; }

    const isToday = selected === todayKey();
    const mine = Recorder.by === 'today';
    $('rec-controls').hidden = Sync.isViewer || (!isToday && !mine && !pending);
    const btn = $('rec-btn');
    btn.setAttribute('aria-pressed', String(mine));
    btn.disabled = Recorder.recording && !mine; // the Dialogue tab is using the mic
    $('rec-label').textContent = mine ? 'Stop' : pending ? 'Retry upload' : 'Record';

    const list = recordings.filter((r) => r.date === selected);
    const key = selected + '|' + list.map((r) => r.id).join(',');
    if (key !== listKey) {
      listKey = key;
      const ul = $('rec-list');
      ul.innerHTML = '';
      for (const r of list) {
        const li = document.createElement('li');
        li.className = 'rec__item';
        li.innerHTML = `<span class="rec__meta">${clock(r.created_at)} · ${mmss(r.duration_ms)}</span>
          ${Sync.isViewer ? '' : `<button class="rec__del" data-id="${r.id}">Delete</button>`}
          <audio controls preload="metadata" data-path="${r.path}"></audio>`;
        ul.appendChild(li);
      }
      if (list.length) {
        urlsFor(list.map((r) => r.path)).then((urls) => {
          ul.querySelectorAll('audio').forEach((a) => { if (urls[a.dataset.path]) a.src = urls[a.dataset.path]; });
        }).catch((err) => setRecStatus(`Couldn't load the audio (${err.message}).`));
      }
    }
    renderCompare();
  }

  let compareKey = '';
  function renderCompare() {
    const show = recordings.length >= 2;
    $('compare').hidden = !show;
    if (!show) return;
    const first = recordings[0], last = recordings[recordings.length - 1];
    const key = first.id + '|' + last.id;
    if (key === compareKey) return;
    compareKey = key;
    $('compare-first-label').textContent = `First · ${fmt(first.date, { day: 'numeric', month: 'short' })} · ${mmss(first.duration_ms)}`;
    $('compare-last-label').textContent = `Latest · ${fmt(last.date, { day: 'numeric', month: 'short' })} · ${mmss(last.duration_ms)}`;
    urlsFor([first.path, last.path]).then((urls) => {
      $('compare-first').src = urls[first.path] || '';
      $('compare-last').src = urls[last.path] || '';
    }).catch(() => {});
  }

  async function upload(date, result) {
    setRecStatus('Saving…');
    try {
      const saved = await Sync.uploadRecording(date, result);
      pending = null;
      recordings.push(saved);
      markSpoken(date);
      setRecStatus('Saved.');
      setTimeout(() => { if ($('rec-status').textContent === 'Saved.') setRecStatus(''); }, 2000);
    } catch (err) {
      pending = { date, result };
      setRecStatus(`Couldn't upload (${err.message}). Your recording is kept until you retry; don't close the app.`);
    }
    render();
  }

  // A recording (here or on the Dialogue tab) ticks "I spoke my script" for its day.
  function markSpoken(date) {
    if (state.days[date] && state.days[date].done) return;
    setDay(date, Object.assign({}, getDay(date), { done: true }));
    render();
  }
  window.App = { markSpoken, todayKey, addDays, diffDays, fmt };

  async function stopRecording() {
    clearInterval(timer);
    const result = await Recorder.stop();
    $('rec-time').textContent = mmss(result.durationMs);
    if (result.durationMs < 1000 || !result.blob.size) { setRecStatus('That was too short to keep.'); render(); return; }
    await upload(todayKey(), result);
  }

  $('rec-btn').addEventListener('click', async () => {
    const btn = $('rec-btn');
    btn.disabled = true;
    try {
      if (pending) { await upload(pending.date, pending.result); return; }
      if (Recorder.by === 'today') { await stopRecording(); return; }
      if (Recorder.recording) return;
      setRecStatus('');
      await Recorder.start('today');
      $('rec-time').textContent = '0:00';
      timer = setInterval(() => {
        $('rec-time').textContent = mmss(Recorder.elapsed());
        if (Recorder.elapsed() >= MAX_MS) stopRecording();
      }, 250);
      if (navigator.vibrate) navigator.vibrate(15);
      render();
    } catch (err) {
      Recorder.cancel();
      setRecStatus(err && err.name === 'NotAllowedError'
        ? 'Microphone access is blocked. Allow it for this site (or app) in your settings, then try again.'
        : `Couldn't start recording (${err.message}).`);
      render();
    } finally {
      btn.disabled = false;
      render();
    }
  });

  $('rec-list').addEventListener('click', async (e) => {
    const b = e.target.closest('.rec__del');
    if (!b) return;
    const r = recordings.find((x) => x.id === b.dataset.id);
    if (!r || !confirm('Delete this recording? This can’t be undone.')) return;
    try {
      await Sync.deleteRecording(r);
      recordings = recordings.filter((x) => x.id !== r.id);
      render();
    } catch (err) { setRecStatus(`Couldn't delete (${err.message}).`); }
  });

  // ---------- sign-in & start ----------
  async function refreshFromServer() {
    try {
      const remote = await Sync.pull(storedDay);
      state.days = remote.days;
      if (remote.settings) state.settings = remote.settings;
      else await Sync.pushSettings(state.settings); // first ever sign-in: store settings
      state = migrate(state);
      saveLocal();
    } catch (err) {
      $('sync-status').textContent = `Couldn't reach the server (${err.message}). Showing data saved on this device.`;
    }
  }

  function showApp() {
    appShown = true;
    $('signin').hidden = true;
    $('app').hidden = false;
    $('signout-btn').hidden = !Sync.enabled;
    if (!Sync.enabled) $('sync-status').textContent = 'Data is stored on this device only.';
    $('target-date').value = state.settings.targetDate;
    applyRole();
    render();
    loadRecordings();
    window.ScriptView.start();
    window.DialogueView.start();
  }

  // The teacher sees everything but only writes the corrections box.
  function applyRole() {
    const v = Sync.isViewer;
    document.body.classList.toggle('is-viewer', v);
    $('viewer-note').hidden = !v;
    for (const id of ['done-btn', 'lesson-toggle', 'did', 'note', 'target-date']) $(id).disabled = v;
    $('import-label').hidden = v;
  }

  const EMAIL_KEY = 'vn-challenge-email';
  const MODE_KEY = 'vn-challenge-signin-mode';
  $('signin-email').value = localStorage.getItem(EMAIL_KEY) || '';

  let passwordMode = localStorage.getItem(MODE_KEY) === 'password';
  function renderSigninMode() {
    $('password-field').hidden = !passwordMode;
    $('signin-password').required = passwordMode;
    $('signin-btn').textContent = passwordMode ? 'Sign in' : 'Email me a code';
    $('mode-toggle').textContent = passwordMode ? 'Email me a code instead' : 'Use a password instead';
  }
  renderSigninMode();
  $('mode-toggle').addEventListener('click', () => {
    passwordMode = !passwordMode;
    localStorage.setItem(MODE_KEY, passwordMode ? 'password' : 'code');
    $('signin-error').textContent = '';
    renderSigninMode();
    (passwordMode && $('signin-email').value ? $('signin-password') : $('signin-email')).focus();
  });

  async function busy(btn, errEl, fn) {
    errEl.textContent = '';
    btn.disabled = true;
    try { await fn(); } catch (err) { errEl.textContent = friendlyAuthError(err); } finally { btn.disabled = false; }
  }

  function friendlyAuthError(err) {
    const m = (err && err.message) || String(err);
    if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
    if (/signups not allowed|not found|Signups/i.test(m)) return "That email isn't set up for this app.";
    if (/password should be|at least/i.test(m)) return 'Use at least 8 characters.';
    if (/different from the old/i.test(m)) return 'Choose a password you haven’t used here before.';
    if (/expired|invalid/i.test(m)) return 'That code is wrong or has expired. Check the latest email, or send a new one.';
    if (/failed to fetch|network|load failed/i.test(m)) return "Couldn't reach the server. Check your connection and try again.";
    if (/rate|seconds/i.test(m)) return 'Too many emails just now. Wait a minute and try again.';
    return m;
  }

  $('signin-form').addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('signin-btn'), $('signin-error'), async () => {
      const email = $('signin-email').value.trim();
      if (passwordMode) {
        await Sync.signInWithPassword(email, $('signin-password').value);
        localStorage.setItem(EMAIL_KEY, email);
        $('signin-password').value = '';
        await onSignedIn();
        return;
      }
      await Sync.sendCode(email);
      localStorage.setItem(EMAIL_KEY, email);
      $('code-sent').textContent = `We emailed a code to ${email}. It can take a minute, and check spam the first time.`;
      $('signin-form').hidden = true;
      $('code-form').hidden = false;
      $('signin-code').value = '';
      $('signin-code').focus();
    });
  });

  $('code-form').addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('code-btn'), $('code-error'), async () => {
      await Sync.verifyCode($('signin-email').value.trim(), $('signin-code').value.trim());
      await onSignedIn();
    });
  });

  $('code-back').addEventListener('click', () => { $('code-form').hidden = true; $('signin-form').hidden = false; });

  let appShown = false;
  let choosingPassword = false;
  let signingIn = null; // the sign-in event and the form can both call this: run it once
  function onSignedIn() {
    if (appShown || choosingPassword) return Promise.resolve();
    signingIn = signingIn || (async () => {
      try { await Sync.loadRole(); await refreshFromServer(); showApp(); }
      finally { signingIn = null; }
    })();
    return signingIn;
  }

  // Link from scripts/teacher.mjs: ?pw=<token>. Signs in, then asks for a new password.
  async function handlePasswordLink() {
    const token = new URLSearchParams(location.search).get('pw');
    if (!token) return false;
    history.replaceState(null, '', location.pathname); // the link works once; don't keep it around
    choosingPassword = true;
    $('signin').hidden = false;
    $('signin-form').hidden = true;
    $('code-form').hidden = true;
    try {
      await Sync.verifyPasswordLink(token);
    } catch (err) {
      choosingPassword = false;
      $('signin-form').hidden = false;
      passwordMode = true; renderSigninMode();
      $('signin-error').textContent = /expired|invalid/i.test(err.message || '')
        ? 'This password link has expired or was already used. Ask for a new one.'
        : friendlyAuthError(err);
      return true;
    }
    const email = await Sync.email();
    $('setpw-email').value = email;
    $('setpw-intro').textContent = `Choose a password for ${email}.`;
    $('setpw-form').hidden = false;
    $('setpw-password').focus();
    return true;
  }

  $('setpw-form').addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('setpw-btn'), $('setpw-error'), async () => {
      await Sync.setPassword($('setpw-password').value);
      localStorage.setItem(EMAIL_KEY, $('setpw-email').value);
      localStorage.setItem(MODE_KEY, 'password');
      passwordMode = true; renderSigninMode();
      $('signin-email').value = $('setpw-email').value;
      $('setpw-password').value = '';
      $('setpw-form').hidden = true;
      choosingPassword = false;
      await onSignedIn();
    });
  });
  Sync.onSignedIn(onSignedIn);

  $('signout-btn').addEventListener('click', async () => {
    if (!confirm('Sign out on this device?')) return;
    await Sync.signOut();
    localStorage.removeItem(STORAGE_KEY);
    state = freshState();
    appShown = false;
    if (Recorder.recording) Recorder.cancel();
    recordings = []; pending = null; listKey = ''; compareKey = '';
    $('rec-list').innerHTML = '';
    applyRole();
    window.ScriptView.reset();
    window.DialogueView.reset();
    $('app').hidden = true;
    $('signin').hidden = false;
    $('code-form').hidden = true;
    $('setpw-form').hidden = true;
    $('signin-form').hidden = false;
  });

  (async function start() {
    if (!Sync.enabled) return showApp();
    if (await handlePasswordLink()) return;
    if (await Sync.isSignedIn()) {
      showApp();                 // show cached data instantly…
      await Sync.loadRole();     // …then check who's signed in (teacher or not)…
      await refreshFromServer(); // …and update from the server
      applyRole();
      render();
      loadRecordings();
    } else {
      $('signin').hidden = false;
    }
  })();
})();
