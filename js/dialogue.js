/* Dialogue tab: questions from the teacher (or generated), each answered out loud.
 *  - The pool of questions comes from Supabase (`dialogue_questions`, uploaded by
 *    scripts/dialogue.mjs). Each day shows up to PER_DAY of them in rotation (see
 *    questionsFor), so the set changes every day but a past day always shows the same ones.
 *  - Each block has two rows: the question's audio (text hidden until "Show text"), then
 *    a Record button and the answers recorded for it that day.
 *  - Recording an answer ticks "I spoke my script" for that day (window.App.markSpoken).
 *  - ‹ › go back to earlier days, like the Today tab. You record on today only.
 * Online; the question list is cached in localStorage so it shows at once. */
window.DialogueView = (function () {
  'use strict';

  const Sync = window.Sync;
  const Recorder = window.Recorder;
  const CACHE_KEY = 'vn-challenge-dialogue';
  const PER_DAY = 8;
  const MAX_MS = 3 * 60 * 1000; // an answer stops itself after 3 minutes

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const pad = (n) => String(n).padStart(2, '0');
  const mmss = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
  const clock = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const App = () => window.App;

  let questions = [];   // the whole pool, in order
  let answers = [];     // recordings with a question_id, oldest first
  let selected = null;  // the day shown
  let started = false, visible = false;
  let pending = null;   // an answer that failed to upload: { date, qid, result }
  let timer = null;
  let listKey = '';
  const urlCache = {};

  try { questions = JSON.parse(localStorage.getItem(CACHE_KEY)) || []; } catch { questions = []; }

  // ---------- which questions on which day ----------
  // Rotation: the pool is shuffled once per "round" (a few days), and each day of the
  // round takes the next slice. So every question comes up once a round, in a new mix
  // each round, and a given day always gets the same questions.
  const EPOCH = '2026-12-01';

  // A small seeded random number generator (mulberry32): same seed, same sequence.
  function rng(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffled(list, seed) {
    const out = [...list], rand = rng(seed);
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  }

  // The day's questions (those added by then), plus any answered that day in case the
  // pool changed since, kept in the pool's order so they run like a conversation.
  function questionsFor(day) {
    const pool = questions.filter((q) => q.added_on <= day);
    const daysPerRound = Math.max(1, Math.ceil(pool.length / PER_DAY));
    const perDay = Math.ceil(pool.length / daysPerRound); // spread evenly: 35 → 7 a day for 5 days
    const n = Math.max(0, App().diffDays(EPOCH, day));
    const round = Math.floor(n / daysPerRound), slot = n % daysPerRound;
    const todays = shuffled(pool, round + 1).slice(slot * perDay, (slot + 1) * perDay);
    const picked = new Set(todays.map((q) => q.id));
    for (const a of answers) if (a.date === day) picked.add(a.question_id);
    return questions.filter((q) => picked.has(q.id));
  }

  // ---------- data ----------
  async function urlsFor(paths) {
    const now = Date.now();
    const missing = paths.filter((p) => !(urlCache[p] && urlCache[p].until > now));
    if (missing.length) {
      const fresh = await Sync.playUrls(missing);
      for (const [p, url] of Object.entries(fresh)) urlCache[p] = { url, until: now + 50 * 60 * 1000 };
    }
    return Object.fromEntries(paths.filter((p) => urlCache[p]).map((p) => [p, urlCache[p].url]));
  }

  async function refresh() {
    if (!Sync.enabled || Recorder.recording) return;
    try {
      const [qs, recs] = await Promise.all([Sync.listQuestions(), Sync.listRecordings()]);
      questions = qs;
      answers = recs.filter((r) => r.question_id);
      localStorage.setItem(CACHE_KEY, JSON.stringify(questions));
      listKey = '';
      if (!pending) setStatus('');
    } catch (err) {
      setStatus(`Couldn't reach the server (${err.message}).`);
    }
    render();
  }

  function setStatus(text) { $('dlg-status').textContent = text; }

  // ---------- rendering ----------
  function render() {
    if (!started) return;
    if (!selected) selected = App().todayKey();
    const t = App().todayKey();
    const rel = App().diffDays(t, selected);
    $('dlg-day-title').textContent = rel === 0 ? 'Today' : rel === -1 ? 'Yesterday' : App().fmt(selected, { weekday: 'short', day: 'numeric', month: 'short' });
    $('dlg-next-day').disabled = selected >= t;

    const list = questionsFor(selected);
    $('dlg-empty').hidden = list.length > 0;
    $('dlg-intro').hidden = !list.length;

    const dayAnswers = answers.filter((a) => a.date === selected);
    const key = [selected, list.map((q) => q.id).join(','), dayAnswers.map((a) => a.id).join(','), Sync.isViewer].join('|');
    if (key !== listKey) { listKey = key; build(list, dayAnswers); }
    renderButtons();
  }

  // Rebuilds the blocks (only when the day, questions or answers change, so playback isn't cut off).
  function build(list, dayAnswers) {
    const ol = $('dlg-list');
    ol.textContent = '';
    const paths = [];
    list.forEach((q) => {
      const li = el('li', 'dlg');
      li.dataset.qid = q.id;

      // Row 1: the question
      const qRow = el('div', 'dlg__row dlg__q');
      qRow.appendChild(el('span', 'dlg__label', 'Question')); // the number comes from a CSS counter
      const qAudio = el('audio');
      qAudio.controls = true; qAudio.preload = 'metadata'; qAudio.dataset.path = q.path;
      paths.push(q.path);
      qRow.appendChild(qAudio);
      const det = el('details', 'dlg__text');
      det.appendChild(el('summary', null, 'Show text'));
      const p = el('p', null, q.text); p.lang = 'vi';
      det.appendChild(p);
      qRow.appendChild(det);
      li.appendChild(qRow);

      // Row 2: my answer
      const aRow = el('div', 'dlg__row dlg__a');
      aRow.appendChild(el('span', 'dlg__label', 'My answer'));
      const controls = el('div', 'rec__row dlg__controls');
      const btn = el('button', 'rec__btn dlg__rec');
      btn.type = 'button'; btn.dataset.qid = q.id; btn.setAttribute('aria-pressed', 'false');
      const icon = el('span', 'rec__icon'); icon.setAttribute('aria-hidden', 'true');
      btn.append(icon, el('span', 'dlg__rec-label', 'Record'));
      controls.append(btn, el('span', 'rec__time dlg__time', ''));
      aRow.appendChild(controls);
      const ul = el('ul', 'rec__list dlg__answers');
      for (const a of dayAnswers.filter((x) => x.question_id === q.id)) {
        const item = el('li', 'rec__item');
        item.appendChild(el('span', 'rec__meta', `${clock(a.created_at)} · ${mmss(a.duration_ms)}`));
        if (!Sync.isViewer) { const del = el('button', 'rec__del', 'Delete'); del.type = 'button'; del.dataset.id = a.id; item.appendChild(del); }
        const au = el('audio'); au.controls = true; au.preload = 'metadata'; au.dataset.path = a.path;
        paths.push(a.path);
        item.appendChild(au);
        ul.appendChild(item);
      }
      aRow.appendChild(ul);
      li.appendChild(aRow);
      ol.appendChild(li);
    });
    if (paths.length) {
      urlsFor(paths).then((urls) => {
        ol.querySelectorAll('audio').forEach((a) => { if (urls[a.dataset.path]) a.src = urls[a.dataset.path]; });
      }).catch((err) => setStatus(`Couldn't load the audio (${err.message}).`));
    }
  }

  // Record buttons: only today, only for Alex, one at a time.
  function renderButtons() {
    const isToday = selected === App().todayKey();
    for (const li of $('dlg-list').querySelectorAll('.dlg')) {
      const qid = li.dataset.qid;
      const mine = Recorder.by === qid;
      const retry = pending && pending.qid === qid;
      li.querySelector('.dlg__controls').hidden = Sync.isViewer || !Recorder.supported || (!isToday && !mine && !retry);
      li.classList.toggle('is-recording', mine);
      const btn = li.querySelector('.dlg__rec');
      btn.setAttribute('aria-pressed', String(mine));
      btn.disabled = (Recorder.recording && !mine) || (!!pending && !retry);
      btn.querySelector('.dlg__rec-label').textContent = mine ? 'Stop' : retry ? 'Retry upload' : 'Record';
      if (!mine && !retry) li.querySelector('.dlg__time').textContent = '';
      li.classList.toggle('is-answered', !!li.querySelector('.dlg__answers li'));
    }
  }

  // ---------- recording ----------
  async function upload(date, qid, result) {
    setStatus('Saving…');
    try {
      const saved = await Sync.uploadRecording(date, result, qid);
      pending = null;
      answers.push(saved);
      App().markSpoken(date);
      setStatus('Saved.');
      setTimeout(() => { if ($('dlg-status').textContent === 'Saved.') setStatus(''); }, 2000);
    } catch (err) {
      pending = { date, qid, result };
      setStatus(`Couldn't upload (${err.message}). Your answer is kept until you retry; don't close the app.`);
    }
    render();
  }

  async function stop(qid) {
    clearInterval(timer);
    const result = await Recorder.stop();
    if (result.durationMs < 1000 || !result.blob.size) { setStatus('That was too short to keep.'); render(); return; }
    await upload(App().todayKey(), qid, result);
  }

  $('dlg-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('.dlg__rec');
    if (btn) {
      const qid = btn.dataset.qid;
      btn.disabled = true;
      try {
        if (pending && pending.qid === qid) { await upload(pending.date, pending.qid, pending.result); return; }
        if (Recorder.by === qid) { await stop(qid); return; }
        if (Recorder.recording) return;
        // Stop any question or answer that's playing: the mic would hear it.
        for (const a of document.querySelectorAll('audio')) a.pause();
        setStatus('');
        await Recorder.start(qid);
        const time = btn.closest('.dlg').querySelector('.dlg__time');
        time.textContent = '0:00';
        timer = setInterval(() => {
          time.textContent = mmss(Recorder.elapsed());
          if (Recorder.elapsed() >= MAX_MS) stop(qid);
        }, 250);
        if (navigator.vibrate) navigator.vibrate(15);
      } catch (err) {
        Recorder.cancel();
        setStatus(err && err.name === 'NotAllowedError'
          ? 'Microphone access is blocked. Allow it for this site (or app) in your settings, then try again.'
          : `Couldn't start recording (${err.message}).`);
      } finally {
        renderButtons();
      }
      return;
    }
    const del = e.target.closest('.rec__del');
    if (del) {
      const a = answers.find((x) => x.id === del.dataset.id);
      if (!a || !confirm('Delete this answer? This can’t be undone.')) return;
      try {
        await Sync.deleteRecording(a);
        answers = answers.filter((x) => x.id !== a.id);
        render();
      } catch (err) { setStatus(`Couldn't delete (${err.message}).`); }
    }
  });

  // Only one thing plays at a time, so a question doesn't talk over an answer.
  $('dlg-list').addEventListener('play', (e) => {
    for (const a of $('dlg-list').querySelectorAll('audio')) if (a !== e.target) a.pause();
  }, true);

  // ---------- days ----------
  function go(day) {
    if (Recorder.by && Recorder.by !== 'today') return; // finish the answer first
    selected = day;
    render();
  }
  $('dlg-prev-day').addEventListener('click', () => go(App().addDays(selected, -1)));
  $('dlg-next-day').addEventListener('click', () => { if (selected < App().todayKey()) go(App().addDays(selected, 1)); });

  let lastToday = null;
  document.addEventListener('visibilitychange', () => {
    if (!started || document.visibilityState !== 'visible') return;
    const t = App().todayKey();
    if (lastToday && t !== lastToday && selected === lastToday) selected = t; // past midnight: move to the new day
    lastToday = t;
    if (visible) refresh();
  });

  return {
    // Called by app.js once signed in.
    start() {
      started = true;
      selected = App().todayKey();
      lastToday = selected;
      render();
      if (Sync.enabled) refresh();
    },
    // Called by the tabs (js/script.js) when this view is shown or hidden.
    shown(on) {
      visible = on;
      if (on && started) { render(); refresh(); }
    },
    // Called by app.js on sign-out.
    reset() {
      started = false;
      if (Recorder.by && Recorder.by !== 'today') Recorder.cancel();
      clearInterval(timer);
      questions = []; answers = []; pending = null; listKey = '';
      localStorage.removeItem(CACHE_KEY);
      $('dlg-list').textContent = '';
    },
  };
})();
