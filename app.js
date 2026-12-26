/* UNi Hub app. Screens are drawn with h(), which only ever writes text, never HTML from data. */
(function () {
'use strict';
const T = window.HUB_TEXT, API = window.HUB_API || '', DEMO = !API;
const OFFLINE_DAYS = 7;                       // saved customer data is locked after 7 days without the server
const $app = document.getElementById('app');

/* ---------- small tools ---------- */
const mem = {};
const store = {
  get(k, d) { try { const v = localStorage.getItem('hub:' + k); return v === null ? (k in mem ? mem[k] : d) : JSON.parse(v); } catch (e) { return k in mem ? mem[k] : d; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem('hub:' + k, JSON.stringify(v)); } catch (e) {} },
  del(k) { delete mem[k]; try { localStorage.removeItem('hub:' + k); } catch (e) {} }
};
function t(k, v) { const p = T[k] || [k, k]; let s = S.lang === 'my' ? p[1] : p[0]; for (const x in v || {}) s = s.replace('{' + x + '}', v[x]); return s; }
function h(tag, a, ...kids) {
  const el = document.createElement(tag);
  for (const k in a || {}) {
    const v = a[k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  kids.flat(9).forEach(c => { if (c !== null && c !== undefined && c !== false) el.append(c); });
  return el;
}
function icon(d) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s;
}
let tt; function toast(m) { const e = document.getElementById('toast'); e.textContent = m; e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 3500); }
function day(offset) { const d = new Date(); d.setDate(d.getDate() + (offset || 0)); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function nice(s) { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? m[3] + ' ' + MON[m[2] - 1] + ' ' + m[1] : (s || ''); }
function uid() { return self.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2); }
const L = (o, k) => (S.lang === 'my' && o[k + '_my']) || o[k + '_en'] || '';

/* ---------- state ---------- */
const S = { lang: 'en', token: '', data: null, at: 0, queue: [], filter: 'P1', q: '', offline: false, draft: {}, waiting: null, prompt: null, tempLogin: null };
S.lang = store.get('lang', 'en'); S.token = store.get('token', ''); S.data = store.get('data', null); S.at = store.get('at', 0); S.queue = store.get('queue', []);

/* ---------- server ---------- */
async function call(op, args) {
  if (DEMO) return window.HUB_DEMO(op, args || {}, S.token);
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 60000);
  try {
    // A plain-text POST needs no CORS pre-flight, which Google Script cannot answer.
    const r = await fetch(API, { method: 'POST', body: JSON.stringify({ op, token: S.token, args: args || {} }), signal: stop.signal, credentials: 'omit' });
    return await r.json();
  } catch (e) { return { ok: false, code: 'net' }; } finally { clearTimeout(timer); }
}
function wipe() { ['token', 'data', 'at', 'queue'].forEach(store.del); S.token = ''; S.data = null; S.at = 0; S.queue = []; S.draft = {}; lessons.clear(); }
async function refresh() {
  if (!S.token) return;
  const r = await call('home');
  if (r.ok) { S.data = r; S.at = Date.now(); S.offline = false; store.set('data', r); store.set('at', S.at); }
  else if (r.code === 'auth') { wipe(); location.hash = ''; }
  else S.offline = true;
  if (S.data && Date.now() - S.at > OFFLINE_DAYS * 864e5) { S.data = null; store.del('data'); }
}
let flushing = false;
async function flush() {
  if (flushing || !S.queue.length || !S.token) return 0;
  flushing = true; let n = 0;
  try {
    while (S.queue.length) {
      const r = await call('report', S.queue[0]);
      if (!r.ok && ['net', 'auth', 'srv', 'busy'].includes(r.code || 'srv')) break;   // keep it and try later
      if (!r.ok) toast(t('e_srv') + ' ' + (S.queue[0].customer || ''));
      S.queue.shift(); store.set('queue', S.queue); if (r.ok) n++;
    }
  } finally { flushing = false; }
  return n;
}

/* ---------- lessons kept on the phone ---------- */
const lessons = {
  db() { return new Promise((ok, no) => { const r = indexedDB.open('uni-hub-lessons', 1); r.onupgradeneeded = () => r.result.createObjectStore('l'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
  async run(mode, fn) { try { const d = await this.db(); return await new Promise((ok, no) => { const q = fn(d.transaction('l', mode).objectStore('l')); q.onsuccess = () => { ok(q.result); d.close(); }; q.onerror = () => { no(q.error); d.close(); }; }); } catch (e) { return undefined; } },
  get(id) { return this.run('readonly', s => s.get(id)); },
  put(id, v) { return this.run('readwrite', s => s.put(v, id)); },
  clear() { return this.run('readwrite', s => s.clear()); }
};

/* ---------- derived lists ---------- */
const D = () => S.data || {};
const can = r => (D().me && D().me.rights || []).includes(r);
const approver = () => can('APPROVE_SALES') || can('APPROVE_SERVICE') || can('ADMIN');
function reports() {
  const q = S.queue.map(x => ({ ...x, status: 'queued', staff_id: D().me.staff_id, staff_name: D().me.name }));
  return q.concat(D().reports || []);
}
function lastOf(cardId) { return reports().find(r => r.card_id === cardId); }
function pending() {
  return (D().reports || []).filter(r => r.status === 'sent' && r.staff_id !== D().me.staff_id &&
    (can('ADMIN') || (r.role === 'SALES' && can('APPROVE_SALES')) || (r.role === 'SERVICE' && can('APPROVE_SERVICE'))));
}
function lists() {
  const cards = D().cards || [], me = D().me.staff_id, today = day();
  const last = {}; reports().forEach(r => { if (!last[r.card_id]) last[r.card_id] = r; });
  return {
    returned: cards.filter(c => last[c.card_id] && last[c.card_id].status === 'returned' && last[c.card_id].staff_id === me),
    due: cards.filter(c => { const r = last[c.card_id]; return r && r.next_date && r.next_date <= today && r.status !== 'returned'; }),
    p1: cards.filter(c => c.priority === 'P1' && !last[c.card_id]),
    unread: (D().content || []).filter(c => !c.read)
  };
}

/* ---------- screens ---------- */
function top(title, sub, extra, back) {
  return h('header', { class: 'top' },
    h('div', { class: 'row' },
      back ? h('button', { class: 'back', onclick: () => { location.hash = back; } }, '‹ ' + t('close')) : [h('img', { class: 'mark', src: 'icons/mark.png', alt: '' }), h('span', { class: 'name' }, 'UNi Hub')],
      back ? h('span', { class: 'name' }) : null,
      h('button', { class: 'chip', onclick: () => setLang(S.lang === 'en' ? 'my' : 'en') }, S.lang === 'en' ? 'မြန်မာ' : 'English')),
    title ? h('h1', {}, title) : null, sub ? h('p', {}, sub) : null, extra);
}
function bars() {
  return [
    S.waiting ? h('div', { class: 'bar' }, h('span', {}, t('new_version')), h('button', { onclick: () => S.waiting.postMessage('update') }, t('update'))) : null,
    S.offline ? h('div', { class: 'bar' }, h('span', {}, t('offline')), h('button', { onclick: sync }, t('retry'))) : null,
    S.queue.length ? h('div', { class: 'bar' }, h('span', {}, t('waiting', { n: S.queue.length })), h('button', { onclick: sync }, t('send_now'))) : null];
}
const ICON = { home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', follow: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3', learn: 'M4 5h6a2 2 0 012 2v13a2 2 0 00-2-2H4zM20 5h-6a2 2 0 00-2 2v13a2 2 0 012-2h6z', me: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-4 4-6 8-6s7 2 8 6' };
function nav(on) {
  const tabs = ['home']; if (D().cards_on) tabs.push('follow'); tabs.push('learn', 'me');
  return h('nav', { class: 'nav' }, h('div', {}, tabs.map(k => h('button', { 'aria-current': k === on ? 'page' : null, onclick: () => { location.hash = k; } }, icon(ICON[k]), h('span', {}, t(k))))));
}
function page(on, ...kids) { return h('div', { class: 'page' }, bars(), kids, nav(on)); }

function vLogin() {
  const err = h('p', { class: 'err', role: 'alert' });
  if (DEMO) return h('div', { class: 'page' }, top(t('signin'), t('signin_sub')), h('div', { class: 'wrap' }, h('h2', {}, t('demo')),
    [['UNI-D1', 'd_sales'], ['UNI-D2', 'd_service'], ['UNI-D3', 'd_mgr']].map(p => h('button', { class: 'btn', onclick: () => login(p[0], '000000', err) }, t(p[1]))), err));
  if (S.tempLogin) {
    const a = h('input', { id: 'new-pin', type: 'password', inputmode: 'numeric', maxlength: 6, autocomplete: 'new-password' }), b = h('input', { id: 'new-pin-2', type: 'password', inputmode: 'numeric', maxlength: 6, autocomplete: 'new-password' });
    return h('div', { class: 'page' }, top(t('new_title')), h('form', { class: 'wrap', onsubmit: async e => {
      e.preventDefault(); if (a.value !== b.value) { err.textContent = t('e_same'); return; }
      busy(e.target, true); const r = await call('setPin', { id: S.tempLogin.id, pin: S.tempLogin.pin, next: a.value }); busy(e.target, false);
      if (!r.ok) { err.textContent = t('e_' + (r.code || 'srv')); return; }
      S.tempLogin = null; await signedIn(r.token);
    } }, h('label', { for: 'new-pin' }, t('new_pin')), a, h('label', { for: 'new-pin-2' }, t('again')), b, h('button', { class: 'btn', type: 'submit' }, t('save_pin')), err));
  }
  const id = h('input', { id: 'staff', autocomplete: 'username', autocapitalize: 'characters', placeholder: 'UNI-001', value: store.get('last_id', '') });
  const pin = h('input', { id: 'pin', type: 'password', inputmode: 'numeric', maxlength: 6, autocomplete: 'current-password' });
  return h('div', { class: 'page' }, top(t('signin'), t('signin_sub')),
    h('form', { class: 'wrap', onsubmit: async e => { e.preventDefault(); busy(e.target, true); await login(id.value.trim().toUpperCase(), pin.value, err); busy(e.target, false); } },
      h('label', { for: 'staff' }, t('staff_id')), id, h('label', { for: 'pin' }, t('pin')), pin, h('button', { class: 'btn', type: 'submit' }, t('signin')), err, installHelp()));
}
function busy(form, on) { form.querySelectorAll('button').forEach(b => { b.disabled = on; }); }
async function login(id, pin, err) {
  err.textContent = '';
  const r = await call('login', { id, pin });
  if (r.ok) { store.set('last_id', id); return signedIn(r.token); }
  if (r.code === 'new_pin') { S.tempLogin = { id, pin }; store.set('last_id', id); return draw(); }
  err.textContent = t(T['e_' + r.code] ? 'e_' + r.code : 'e_srv');
}
async function signedIn(token) { S.token = token; store.set('token', token); await refresh(); if (location.hash !== '#home') location.hash = 'home'; draw(); }

function vHome() {
  const l = lists(), me = D().me, rows = [];
  const add = (n, k, go) => rows.push([n, k, go]);
  if (l.returned.length) add(l.returned.length, 't_returned', () => openList('returned'));
  if (approver() && D().cards_on) add(pending().length, 't_confirm', () => openList('confirm'));
  if (D().cards_on && (D().cards || []).length) { add(l.due.length, 't_due', () => openList('due')); add(l.p1.length, 't_p1', () => openList('P1')); }
  add(l.unread.length, 't_unread', () => { location.hash = 'learn'; });
  const nxt = l.unread[0], apps = D().apps || [];
  return page('home',
    top(t('hello', { n: me.name }), me.position || me.role, h('ul', { class: 'today', 'aria-label': t('today') }, rows.map((r, i) => h('li', {}, h('button', { class: r[0] ? (i === 0 ? 'hot' : '') : 'none', onclick: r[2] }, h('b', {}, r[0]), h('span', {}, t(r[1])), h('span', { 'aria-hidden': 'true' }, '›')))))),
    h('div', { class: 'wrap' },
      nxt ? [h('h2', {}, t('next_lesson')), h('ul', { class: 'list' }, lessonRow(nxt))] : null,
      apps.length ? [h('h2', {}, t('tools')), h('ul', { class: 'list' }, apps.map(appRow))] : null));
}
function appRow(a) { return h('li', {}, h('a', { class: 'item', href: safeUrl(a.url), target: '_blank', rel: 'noopener noreferrer' }, h('span', { class: 't' }, h('strong', {}, L(a, 'title')), h('small', {}, L(a, 'note'))), h('span', { class: 'go' }, t('open') + ' ↗'))); }
function safeUrl(u) { return /^https:\/\//.test(u || '') ? u : '#home'; }
function openList(f) { S.filter = f; S.q = ''; if (location.hash === '#follow') draw(); else location.hash = 'follow'; }

function vFollow() {
  const cards = D().cards || [], l = lists(), pend = approver() ? pending() : [];
  if (!cards.length && !pend.length) return page('follow', top(t('follow')), h('div', { class: 'wrap' }, h('p', { class: 'empty' }, t('cards_soon')), h('ul', { class: 'list' }, (D().apps || []).filter(a => a.group === 'follow').map(appRow))));
  const n = p => cards.filter(c => c.priority === p).length;
  const segs = [];
  if (approver()) segs.push(['confirm', t('to_confirm'), pend.length]);
  if (l.returned.length) segs.push(['returned', t('s_returned'), l.returned.length]);
  if (l.due.length) segs.push(['due', t('today'), l.due.length]);
  ['P1', 'P2', 'P3', 'WB'].forEach(p => { if (n(p)) segs.push([p, p === 'WB' ? t('winback') : p, n(p)]); }); segs.push(['all', t('all'), cards.length]);
  if (!segs.some(s => s[0] === S.filter)) S.filter = 'all';
  const box = h('div', {});
  const fill = () => {
    const q = S.q.toLowerCase();
    let list = S.filter === 'due' ? l.due : S.filter === 'returned' ? l.returned : S.filter === 'all' ? cards : cards.filter(c => c.priority === S.filter);
    if (q) list = cards.filter(c => (c.customer + ' ' + c.region + ' ' + c.model).toLowerCase().includes(q));
    box.replaceChildren(list.length ? h('ul', { class: 'list' }, list.map(cardRow)) : h('p', { class: 'empty' }, t('no_cards')));
  };
  if (S.filter === 'confirm') box.append(pend.length ? h('ul', { class: 'list' }, pend.map(confirmRow)) : h('p', { class: 'empty' }, t('no_reports'))); else fill();
  return page('follow', top(t('follow'), D().cards_as_of ? 'Odoo · ' + D().cards_as_of : ''),
    h('div', { class: 'seg' }, segs.map(s => h('button', { 'aria-pressed': String(S.filter === s[0]), onclick: () => { S.filter = s[0]; S.q = ''; draw(); } }, s[1] + ' · ' + s[2]))),
    h('div', { class: 'wrap' }, S.filter === 'confirm' ? null : h('input', { class: 'search', id: 'search', type: 'search', placeholder: t('search'), 'aria-label': t('search'), value: S.q, oninput: e => { S.q = e.target.value; fill(); } }), box));
}
function status(r) { return h('small', { class: r.status === 'confirmed' ? 'done' : r.status === 'returned' ? 'bad' : 'warn' }, t('s_' + r.status)); }
function cardRow(c) {
  const r = lastOf(c.card_id);
  return h('li', {}, h('button', { class: 'item', onclick: () => { location.hash = 'card-' + encodeURIComponent(c.card_id); } }, h('span', { class: 'pri ' + c.priority }, c.priority === 'WB' ? '365+' : c.priority),
    h('span', { class: 't' }, h('strong', {}, c.customer), h('small', {}, [c.model, c.region, L(c, 'days')].filter(Boolean).join(' · ')), r ? h('div', {}, status(r)) : null), h('span', { class: 'go', 'aria-hidden': 'true' }, '›')));
}
function reportText(r) {
  return [h('strong', {}, r.customer), h('small', {}, [r.staff_name, nice(r.created_at), t('c_' + r.channel), t('r_' + r.result)].join(' · ')), h('p', {}, r.note), r.next_date ? h('small', {}, t('next_on', { d: nice(r.next_date) })) : null];
}
function confirmRow(r) {
  const why = h('textarea', { id: 'why-' + r.report_id, 'aria-label': t('ret_why'), placeholder: t('ret_why'), hidden: true }), err = h('p', { class: 'err', role: 'alert', hidden: true });
  const act = async (ok, li) => {
    if (!ok && why.hidden) { why.hidden = false; why.focus(); return; }
    if (!ok && !why.value.trim()) { why.focus(); return; }
    busy(li, true); const x = await call('decide', { report_id: r.report_id, ok, note: why.value.trim() });
    if (!x.ok) { busy(li, false); err.hidden = false; err.textContent = t(T['e_' + x.code] ? 'e_' + x.code : 'e_srv'); return; }
    toast(t('decided')); await refresh(); draw();
  };
  const li = h('li', {}, h('div', { class: 'item' }, h('div', { class: 't' }, reportText(r), why, h('div', { class: 'two' }, h('button', { class: 'btn', onclick: () => act(true, li) }, t('confirm')), h('button', { class: 'btn line', onclick: () => act(false, li) }, t('ret'))), err)));
  return li;
}
function vCard(id) {
  const c = (D().cards || []).find(x => x.card_id === id); if (!c) return vFollow();
  const d = S.draft[id] || (S.draft[id] = { channel: '', result: '', note: '', next_date: '' }), err = h('p', { class: 'err', role: 'alert' });
  const pick = (key, vals, pre) => { const g = h('div', { class: 'opts', role: 'group' }, vals.map(v => h('button', { type: 'button', 'aria-pressed': String(d[key] === v), onclick: e => { d[key] = v; g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, t(pre + v)))); return g; };
  const nd = h('input', { id: 'next', type: 'date', min: day(), value: d.next_date, oninput: e => { d.next_date = e.target.value; } });
  const past = reports().filter(r => r.card_id === id);
  return h('div', { class: 'page' }, bars(), top(c.customer, [c.priority, c.model, c.region, c.serial].filter(Boolean).join(' · '), null, 'follow'),
    h('section', { class: 'zone' }, h('h3', {}, t('why')), h('p', {}, L(c, 'reason')), h('h3', {}, t('action')), h('p', { class: 'act' }, L(c, 'action')), c.last_order ? [h('h3', {}, t('last_order')), h('p', {}, c.last_order)] : null),
    h('form', { class: 'wrap', onsubmit: async e => {
      e.preventDefault(); if (!d.channel || !d.result || !d.note.trim()) { err.textContent = t('e_fill'); return; }
      busy(e.target, true);
      S.queue.push({ report_id: uid(), card_id: id, customer: c.customer, model: c.model, channel: d.channel, result: d.result, note: d.note.trim(), next_date: d.next_date, created_at: new Date().toISOString() });
      store.set('queue', S.queue); delete S.draft[id];
      const n = await flush(); if (n) await refresh();
      toast(t(S.queue.length ? 'queued' : 'sent')); location.hash = 'follow'; draw();
    } }, h('h2', {}, t('report')), h('span', { class: 'lab' }, t('how')), pick('channel', ['phone', 'viber', 'visit'], 'c_'), h('span', { class: 'lab' }, t('result')), pick('result', ['order', 'soon', 'service', 'other', 'none'], 'r_'),
      h('label', { for: 'note' }, t('said')), h('textarea', { id: 'note', maxlength: 1500, value: d.note, oninput: e => { d.note = e.target.value; } }),
      h('label', { for: 'next' }, t('next')), nd, h('div', { class: 'opts', style: 'margin-top:8px' }, [1, 3, 7, 14].map(x => h('button', { type: 'button', onclick: () => { nd.value = d.next_date = day(x); } }, t('plus', { n: x })))),
      err, h('button', { class: 'btn', type: 'submit' }, t('send'))),
    past.length ? h('div', { class: 'wrap' }, h('h2', {}, t('history')), h('ul', { class: 'list' }, past.map(r => h('li', {}, h('div', { class: 'item' }, h('div', { class: 't' }, reportText(r), h('div', {}, status(r)), r.decide_note ? h('p', { class: 'bad' }, r.decide_note) : null)))))) : null, nav('follow'));
}

const CATS = ['foundations', 'playbook', 'battle', 'product', 'ai'];
function lessonRow(c) {
  const inner = [h('span', { class: 't' }, h('strong', {}, L(c, 'title')), h('small', {}, [L(c, 'summary'), c.minutes ? t('minutes', { n: c.minutes }) : ''].filter(Boolean).join(' · ')), c.read ? h('div', {}, h('small', { class: 'done' }, '✓ ' + t('opened'))) : null), h('span', { class: 'go', 'aria-hidden': 'true' }, c.url ? '↗' : '›')];
  if (c.url) return h('li', {}, h('a', { class: 'item', href: safeUrl(c.url), target: '_blank', rel: 'noopener noreferrer', onclick: () => markRead(c) }, inner));
  return h('li', {}, h('button', { class: 'item', onclick: () => { location.hash = 'lesson-' + encodeURIComponent(c.content_id); } }, inner));
}
function vLearn() {
  const all = D().content || [];
  return page('learn', top(t('learn'), all.filter(c => c.read).length + ' / ' + all.length + ' · ' + t('opened')), h('div', { class: 'wrap' }, all.length ? CATS.map(k => { const x = all.filter(c => c.category === k); return x.length ? [h('h2', {}, t('cat_' + k)), h('ul', { class: 'list' }, x.map(lessonRow))] : null; }) : h('p', { class: 'empty' }, t('no_lessons'))));
}
function markRead(c) { if (c.read) return; c.read = true; store.set('data', S.data); call('read', { content_id: c.content_id }); }
function vLesson(id) {
  const c = (D().content || []).find(x => x.content_id === id); if (!c) return vLearn();
  const body = h('div', { class: 'wait' }, t('loading'));
  const box = h('div', { class: 'reader' }, h('div', { class: 'hd' }, h('button', { class: 'back', onclick: () => { location.hash = 'learn'; } }, '‹ ' + t('close')), h('strong', {}, L(c, 'title'))), body);
  (async () => {
    let hit = await lessons.get(id);
    if (!hit || String(hit.version) !== String(c.version)) {
      const r = await call('content', { content_id: id });
      if (r.ok) { hit = { version: c.version, html: r.html }; if (!DEMO) lessons.put(id, hit); }
      else if (!hit) { body.textContent = t(r.code === 'net' ? 'e_net' : 'e_srv'); return; }
    }
    const f = h('iframe', { title: L(c, 'title') });
    if (DEMO) f.srcdoc = hit.html; else f.src = URL.createObjectURL(new Blob([hit.html], { type: 'text/html;charset=utf-8' }));
    body.replaceWith(f); markRead(c);
  })();
  return box;
}
function installHelp() {
  if (DEMO || matchMedia('(display-mode: standalone)').matches || navigator.standalone) return null;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return [h('h2', {}, t('install')), S.prompt ? h('button', { type: 'button', class: 'btn line', onclick: () => { S.prompt.prompt(); S.prompt = null; } }, t('install'))
    : h('ol', { class: 'steps' }, (ios ? ['ios1', 'ios2', 'ios3'] : ['and1', 'and2']).map(k => h('li', {}, t(k))))];
}
function vMe() {
  const me = D().me;
  return page('me', top(me.name, [me.staff_id, me.position || me.role, me.location].filter(Boolean).join(' · ')), h('div', { class: 'wrap' },
    h('h2', {}, t('language')), h('div', { class: 'opts' }, [['en', 'English'], ['my', 'မြန်မာ']].map(x => h('button', { 'aria-pressed': String(S.lang === x[0]), onclick: () => setLang(x[0]) }, x[1]))),
    installHelp(), h('p', { class: 'note' }, t('version') + ' ' + self.HUB_VERSION + ' · ' + t('updated') + ' ' + new Date(S.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })),
    h('button', { class: 'btn line', onclick: sync }, t('refresh')), h('button', { class: 'btn line', onclick: () => { if (S.queue.length) { toast(t('signout_wait')); return; } wipe(); location.hash = ''; draw(); } }, t('signout'))));
}

/* ---------- router and start ---------- */
function setLang(l) { S.lang = l; store.set('lang', l); draw(); }
async function sync() { const n = await flush(); await refresh(); if (n) toast(t('sent')); draw(); }
function draw() {
  document.body.className = S.lang; document.documentElement.lang = S.lang;
  let v; const [r, ...x] = decodeURIComponent(location.hash.slice(1)).split('-'), id = x.join('-');
  if (!S.token) v = vLogin();
  else if (!S.data) v = h('div', { class: 'page' }, top('UNi Hub'), h('div', { class: 'wrap' }, h('p', { class: 'empty' }, t('e_net')), h('button', { class: 'btn', onclick: sync }, t('retry'))));
  else v = r === 'card' ? vCard(id) : r === 'lesson' ? vLesson(id) : r === 'follow' && D().cards_on ? vFollow() : r === 'learn' ? vLearn() : r === 'me' ? vMe() : vHome();
  $app.replaceChildren(v);
}
addEventListener('hashchange', () => { draw(); scrollTo(0, 0); });
addEventListener('online', sync);
setInterval(() => { if (S.queue.length && S.token && !document.hidden && navigator.onLine) flush().then(n => { if (n) sync(); }); }, 20000);   // 'online' is not reliable on every phone
let seen = Date.now();
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (S.reg) S.reg.update().catch(() => {}); if (S.token && Date.now() - seen > 120000 && !/^#(card|lesson)-/.test(location.hash)) { seen = Date.now(); sync(); } });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.prompt = e; if (!S.token) draw(); });

if (!DEMO && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    S.reg = reg;
    const offer = w => { S.waiting = w; if (!/^#(card|lesson)-/.test(location.hash)) draw(); };
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
    reg.update().catch(() => {});
  }).catch(() => {});
  let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; });
}
draw();
if (S.token) sync();
})();
