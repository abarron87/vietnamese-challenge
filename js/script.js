/* Script tab: the latest version of the text Alex practises, with comments on parts of it.
 *  - Alex edits the text (Edit → paste → Save). The teacher only reads and comments.
 *  - Select text → "Comment" → the comment is anchored to that quote (plus a few characters
 *    before it and its position), so it finds its place again after the text is edited.
 *    If the quote is gone, the comment is listed at the end as "text changed".
 *  - Comments open in a panel: beside the text on a wide screen, a sheet from the bottom on a phone.
 *  - Also owns the Today / Dialogue / Script tabs (#dialogue or #script in the address remembers the tab).
 * Online, with a cached copy in localStorage so it opens instantly. Uses window.Sync. */
window.ScriptView = (function () {
  'use strict';

  const Sync = window.Sync;
  const CACHE_KEY = 'vn-challenge-script';
  const OWNER_NAME = 'Alex';
  const TEACHER_NAME = 'Cô Hoa';
  const PREFIX_LEN = 32;
  const REFRESH_MS = 30 * 1000;

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  let data = { body: '', updated_at: null, comments: [], me: null, owner: null };
  let started = false;
  let editing = false;
  let draft = null;        // { quote, prefix, start_at } for the comment being written
  let lastSel = null;      // last text selection inside the script
  let activeId = null;     // the thread being looked at
  let listKey = '';
  let refreshTimer = null;

  try { Object.assign(data, JSON.parse(localStorage.getItem(CACHE_KEY)) || {}); } catch { /* no cache */ }
  const saveCache = () => localStorage.setItem(CACHE_KEY, JSON.stringify(data));

  // ---------- tabs ----------
  const VIEWS = ['today', 'dialogue', 'script'];
  const currentView = () => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'today');

  function showView(view, push) {
    if (push) history.replaceState(null, '', view === 'today' ? location.pathname + location.search : '#' + view);
    for (const t of document.querySelectorAll('.tabs__tab')) t.setAttribute('aria-selected', String(t.dataset.view === view));
    for (const v of VIEWS) $('view-' + v).hidden = v !== view;
    window.DialogueView.shown(view === 'dialogue');
    $('app').classList.toggle('app--wide', view === 'script');
    if (view === 'script') { render(); refresh(); } else { hideSelButton(); }
    clearInterval(refreshTimer);
    if (view === 'script') refreshTimer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, REFRESH_MS);
  }

  $('tabs').addEventListener('click', (e) => {
    const t = e.target.closest('.tabs__tab');
    if (t) { showView(t.dataset.view, true); window.scrollTo({ top: 0 }); }
  });
  window.addEventListener('hashchange', () => showView(currentView(), false));

  // ---------- data ----------
  async function refresh() {
    if (!Sync.enabled) return;
    try {
      const [script, comments, me, owner] = await Promise.all([Sync.getScript(), Sync.listComments(), Sync.myId(), Sync.ownerId()]);
      data = { body: script.body, updated_at: script.updated_at, comments, me, owner };
      saveCache();
      $('script-error').textContent = '';
    } catch (err) {
      $('script-error').textContent = `Couldn't reach the server (${err.message}). Showing the copy saved on this device.`;
    }
    render();
  }

  // ---------- anchoring ----------
  // Where a comment's quote is in the text now: the occurrence whose preceding characters
  // match best, then the one closest to where it used to be.
  function locate(c, body) {
    if (!c.quote) return null;
    let best = null;
    for (let i = body.indexOf(c.quote); i !== -1; i = body.indexOf(c.quote, i + 1)) {
      const before = body.slice(Math.max(0, i - c.prefix.length), i);
      let p = 0;
      while (p < before.length && before[before.length - 1 - p] === c.prefix[c.prefix.length - 1 - p]) p++;
      const score = p * 100000 - Math.abs(i - c.start_at);
      if (!best || score > best.score) best = { start: i, end: i + c.quote.length, score };
    }
    return best;
  }

  function threads() {
    const tops = data.comments.filter((c) => !c.parent_id);
    const out = tops.map((c) => ({
      c, pos: locate(c, data.body),
      replies: data.comments.filter((r) => r.parent_id === c.id),
    }));
    // In text order; comments whose text is gone go last.
    out.sort((a, b) => (a.pos ? a.pos.start : Infinity) - (b.pos ? b.pos.start : Infinity) || a.c.created_at.localeCompare(b.c.created_at));
    return out;
  }

  // ---------- rendering ----------
  function render() {
    if (!started) return;
    const all = threads();
    const open = all.filter((t) => !t.c.resolved);
    const owner = !Sync.isViewer;

    $('script-edit-btn').hidden = !owner || editing;
    $('script-meta').textContent = data.body && !editing
      ? `Updated ${new Date(data.updated_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · select words to comment`
      : '';
    $('comments-count').textContent = open.length;
    const badge = $('tab-script-badge');
    badge.hidden = !open.length;
    badge.textContent = open.length;

    $('script-text').hidden = editing || !data.body;
    $('script-editor').hidden = !editing;
    $('script-empty').hidden = editing || !!data.body;
    $('script-empty').textContent = owner ? 'No script yet. Tap Edit and paste the latest version.' : 'No script yet.';
    if (!editing) renderText(open);
    renderList(all);
  }

  function renderText(open) {
    const box = $('script-text');
    const body = data.body;
    const ranges = open.filter((t) => t.pos).map((t) => ({ id: t.c.id, ...t.pos }));
    const cuts = new Set([0, body.length]);
    for (const r of ranges) { cuts.add(r.start); cuts.add(r.end); }
    const points = [...cuts].sort((a, b) => a - b);
    box.textContent = '';
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const text = body.slice(a, b);
      const ids = ranges.filter((r) => r.start <= a && r.end >= b).map((r) => r.id);
      if (!ids.length) { box.appendChild(document.createTextNode(text)); continue; }
      const m = el('mark', 'script__mark' + (ids.length > 1 ? ' script__mark--multi' : '') + (ids.includes(activeId) ? ' is-active' : ''), text);
      m.dataset.ids = ids.join(',');
      box.appendChild(m);
    }
  }

  const authorName = (c) => (c.author_id === data.me ? 'You' : c.author_id === data.owner ? OWNER_NAME : TEACHER_NAME);
  const when = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const canDelete = (c) => c.author_id === data.me || data.me === data.owner;

  function renderList(all) {
    const showResolved = $('comments-show-resolved').checked;
    const shown = all.filter((t) => showResolved || !t.c.resolved);
    const key = JSON.stringify([showResolved, shown.map((t) => [t.c.id, t.c.resolved, !!t.pos, t.replies.map((r) => r.id + r.body), t.c.body])]);
    $('comments-empty').hidden = shown.length > 0 || !!draft;
    $('comments-empty').textContent = all.length ? 'No open comments.' : 'Select some text to comment on it.';
    if (key === listKey) return;
    // Don't wipe a reply being typed.
    const typing = [...$('comments-list').querySelectorAll('textarea')].some((t) => t.value.trim() || document.activeElement === t);
    if (typing) return; // tried again on the next render
    listKey = key;

    const ul = $('comments-list');
    ul.textContent = '';
    for (const t of shown) {
      const li = el('li', 'thread' + (t.c.resolved ? ' is-resolved' : '') + (t.pos ? '' : ' is-orphan') + (t.c.id === activeId ? ' is-active' : ''));
      li.dataset.id = t.c.id;
      const q = el('button', 'comment__quote', t.c.quote);
      q.type = 'button';
      q.dataset.action = 'goto';
      if (!t.pos) q.title = 'This text has changed';
      li.appendChild(q);
      if (!t.pos) li.appendChild(el('p', 'hint thread__note', 'Text changed'));
      for (const c of [t.c, ...t.replies]) {
        const item = el('div', 'comment');
        const meta = el('p', 'comment__meta');
        meta.appendChild(el('strong', null, authorName(c)));
        meta.appendChild(document.createTextNode(' · ' + when(c.created_at)));
        if (canDelete(c)) {
          const del = el('button', 'comment__del btn--link', 'Delete');
          del.type = 'button'; del.dataset.action = 'delete'; del.dataset.cid = c.id;
          meta.appendChild(del);
        }
        item.appendChild(meta);
        item.appendChild(el('p', 'comment__body', c.body));
        li.appendChild(item);
      }
      const reply = el('form', 'thread__reply');
      reply.dataset.parent = t.c.id;
      const ta = el('textarea');
      ta.rows = 1; ta.placeholder = 'Reply…'; ta.setAttribute('aria-label', 'Reply');
      reply.appendChild(ta);
      const row = el('div', 'settings__row');
      const send = el('button', 'btn', 'Reply'); send.type = 'submit';
      const res = el('button', 'btn', t.c.resolved ? 'Reopen' : 'Resolve'); res.type = 'button'; res.dataset.action = 'resolve';
      row.append(send, res);
      reply.appendChild(row);
      li.appendChild(reply);
      ul.appendChild(li);
    }
  }

  // ---------- panel ----------
  const wide = () => window.matchMedia('(min-width: 52em)').matches;

  function openPanel() {
    $('comments-panel').hidden = false;
    $('script-layout').classList.add('has-panel');
    $('comments-toggle').setAttribute('aria-expanded', 'true');
    document.body.classList.toggle('sheet-open', !wide());
  }
  function closePanel() {
    $('comments-panel').hidden = true;
    $('script-layout').classList.remove('has-panel');
    $('comments-toggle').setAttribute('aria-expanded', 'false');
    document.body.classList.remove('sheet-open');
    cancelDraft();
    setActive(null);
  }
  $('comments-toggle').addEventListener('click', () => ($('comments-panel').hidden ? openPanel() : closePanel()));
  $('comments-close').addEventListener('click', closePanel);
  $('comments-show-resolved').addEventListener('change', () => { listKey = ''; render(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('comments-panel').hidden) closePanel(); });

  function setActive(id, scrollTo) {
    activeId = id;
    for (const m of $('script-text').querySelectorAll('.script__mark')) m.classList.toggle('is-active', !!id && m.dataset.ids.split(',').includes(id));
    for (const li of $('comments-list').children) li.classList.toggle('is-active', li.dataset.id === id);
    if (!id || !scrollTo) return;
    const target = scrollTo === 'text'
      ? $('script-text').querySelector('.script__mark.is-active')
      : $('comments-list').querySelector(`[data-id="${id}"]`);
    if (target) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // Tap a highlight → open its comment.
  $('script-text').addEventListener('click', (e) => {
    const m = e.target.closest('.script__mark');
    if (!m || !window.getSelection().isCollapsed) return;
    const ids = m.dataset.ids.split(',');
    const id = ids.includes(activeId) ? ids[(ids.indexOf(activeId) + 1) % ids.length] : ids[0]; // overlapping: cycle
    openPanel();
    setActive(id, 'list');
  });

  // ---------- selecting text ----------
  function offsetIn(box, node, off) {
    const r = document.createRange();
    r.setStart(box, 0);
    r.setEnd(node, off);
    return r.toString().length;
  }

  function readSelection() {
    const sel = window.getSelection();
    const box = $('script-text');
    if (!sel.rangeCount || sel.isCollapsed || box.hidden) return null;
    const r = sel.getRangeAt(0);
    if (!box.contains(r.commonAncestorContainer) && r.commonAncestorContainer !== box) return null;
    let start = offsetIn(box, r.startContainer, r.startOffset);
    let end = offsetIn(box, r.endContainer, r.endOffset);
    const body = data.body;
    while (start < end && /\s/.test(body[start])) start++;
    while (end > start && /\s/.test(body[end - 1])) end--;
    if (end <= start) return null;
    return { quote: body.slice(start, end), prefix: body.slice(Math.max(0, start - PREFIX_LEN), start), start_at: start, rect: r.getBoundingClientRect() };
  }

  let selTimer, hideTimer;
  document.addEventListener('selectionchange', () => {
    if ($('view-script').hidden) return;
    clearTimeout(selTimer);
    selTimer = setTimeout(() => {
      const s = readSelection();
      if (!s) { clearTimeout(hideTimer); hideTimer = setTimeout(hideSelButton, 400); return; } // a tap on the button clears the selection first
      clearTimeout(hideTimer);
      lastSel = s;
      showSelButton(s.rect);
    }, 120);
  });

  function showSelButton(rect) {
    const b = $('comment-sel-btn');
    b.hidden = false;
    const w = b.offsetWidth, h = b.offsetHeight;
    const top = Math.min(rect.bottom + 10, window.innerHeight - h - 16);
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, window.innerWidth - w - 8));
    b.style.top = `${Math.max(8, top)}px`;
    b.style.left = `${left}px`;
  }
  function hideSelButton() { $('comment-sel-btn').hidden = true; }
  window.addEventListener('scroll', () => { if (!$('comment-sel-btn').hidden) { const s = readSelection(); if (s) showSelButton(s.rect); } }, { passive: true });

  $('comment-sel-btn').addEventListener('pointerdown', (e) => e.preventDefault()); // keep the selection
  $('comment-sel-btn').addEventListener('click', () => {
    const s = readSelection() || lastSel;
    hideSelButton();
    if (!s) return;
    draft = { quote: s.quote, prefix: s.prefix, start_at: s.start_at };
    window.getSelection().removeAllRanges();
    $('comment-quote').textContent = s.quote;
    $('comment-form').hidden = false;
    $('comments-empty').hidden = true;
    openPanel();
    setActive(null);
    $('comment-body').focus();
  });

  function cancelDraft() {
    draft = null;
    $('comment-form').hidden = true;
    $('comment-body').value = '';
  }
  $('comment-cancel').addEventListener('click', () => { cancelDraft(); render(); });

  async function busy(btn, fn) {
    btn.disabled = true;
    $('script-error').textContent = '';
    try { await fn(); } catch (err) { $('script-error').textContent = `Couldn't save (${err.message}). Check your connection and try again.`; if (!wide()) alert(`Couldn't save: ${err.message}`); }
    finally { btn.disabled = false; }
  }

  $('comment-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const body = $('comment-body').value.trim();
    if (!body || !draft) return;
    busy($('comment-save'), async () => {
      const c = await Sync.addComment({ ...draft, body });
      data.comments.push(c);
      saveCache();
      cancelDraft();
      activeId = c.id;
      listKey = '';
      render();
      setActive(c.id, 'list');
    });
  });

  // Reply, resolve, delete, jump to text.
  $('comments-list').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target.closest('.thread__reply');
    const ta = form.querySelector('textarea');
    const body = ta.value.trim();
    if (!body) return;
    busy(form.querySelector('[type="submit"]'), async () => {
      const c = await Sync.addComment({ parent_id: form.dataset.parent, body });
      data.comments.push(c);
      saveCache();
      ta.value = '';
      listKey = '';
      render();
    });
  });

  $('comments-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-action]');
    const li = e.target.closest('.thread');
    if (!li) return;
    if (!b) { if (!e.target.closest('textarea, button')) setActive(li.dataset.id); return; }
    const id = li.dataset.id;
    const thread = data.comments.find((c) => c.id === id);
    if (b.dataset.action === 'goto') {
      setActive(id, 'text');
      if (!wide()) closeSheetForText(id);
    } else if (b.dataset.action === 'resolve') {
      busy(b, async () => {
        await Sync.updateComment(id, { resolved: !thread.resolved });
        thread.resolved = !thread.resolved;
        saveCache(); listKey = ''; render();
      });
    } else if (b.dataset.action === 'delete') {
      const cid = b.dataset.cid;
      if (!confirm(cid === id ? 'Delete this comment and its replies?' : 'Delete this reply?')) return;
      busy(b, async () => {
        await Sync.deleteComment(cid);
        data.comments = data.comments.filter((c) => c.id !== cid && c.parent_id !== cid);
        saveCache(); listKey = ''; render();
      });
    }
  });

  // On a phone the sheet covers the text: close it to show the highlighted words.
  function closeSheetForText(id) {
    $('comments-panel').hidden = true;
    $('script-layout').classList.remove('has-panel');
    $('comments-toggle').setAttribute('aria-expanded', 'false');
    document.body.classList.remove('sheet-open');
    activeId = id;
    const m = $('script-text').querySelector('.script__mark.is-active');
    if (m) m.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  window.matchMedia('(min-width: 52em)').addEventListener('change', () => {
    document.body.classList.toggle('sheet-open', !$('comments-panel').hidden && !wide());
  });

  // ---------- editing (owner only) ----------
  $('script-edit-btn').addEventListener('click', () => {
    editing = true;
    hideSelButton();
    $('script-input').value = data.body;
    render();
    $('script-input').focus();
  });
  $('script-cancel').addEventListener('click', () => {
    if ($('script-input').value !== data.body && !confirm('Discard your changes?')) return;
    editing = false; render();
  });
  $('script-editor').addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('script-save'), async () => {
      const saved = await Sync.saveScript($('script-input').value, data.body);
      data.body = saved.body;
      data.updated_at = saved.updated_at;
      saveCache();
      editing = false;
      listKey = '';
      render();
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (started && document.visibilityState === 'visible' && !$('view-script').hidden && !editing) refresh();
  });

  return {
    // Called by app.js once signed in (or local-only).
    start() {
      started = true;
      $('tabs').hidden = !Sync.enabled; // the script lives on the server
      showView(Sync.enabled ? currentView() : 'today', false);
      if (Sync.enabled) refresh();
    },
    // Called by app.js on sign-out.
    reset() {
      started = false;
      editing = false;
      closePanel();
      data = { body: '', updated_at: null, comments: [], me: null, owner: null };
      localStorage.removeItem(CACHE_KEY);
      clearInterval(refreshTimer);
      listKey = '';
      $('comments-list').textContent = '';
      $('script-text').textContent = '';
      showView('today', true);
    },
  };
})();
