'use strict';
const CFG = window.OUTGOINGS_CONFIG || {};
const CSV = window.OutgoingsCSV;
const $ = id => document.getElementById(id);
const DEFAULT_CATS = ['Groceries', 'Eating out', 'Transport', 'Fuel', 'Housing', 'Utilities', 'Airtime & data', 'Health', 'Insurance', 'Entertainment', 'Streaming', 'Software', 'Shopping', 'Education', 'Gifts', 'Bank fees', 'Other'];
const PER_MONTH = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
const CYCLE_LABEL = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' };
const S = { sb: null, user: null, expenses: [], subs: [], loaded: false, currency: 'ZAR', month: '', busy: false, lastLoad: 0 };

/* ---------- dates & money ---------- */
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const isIso = s => typeof s === 'string' && CSV.validIso(s);
function parseD(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
const today = () => iso(new Date());
const daysUntil = s => Math.round((parseD(s) - parseD(today())) / 86400000);
const ymOf = s => s.slice(0, 7);
function shiftYm(ym, n) { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
const fmtDate = s => new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }).format(parseD(s));
const fmtYm = (ym, style = 'long') => new Intl.DateTimeFormat('en-ZA', { month: style, year: style === 'long' ? 'numeric' : undefined }).format(parseD(ym + '-01'));
function addCycle(dateStr, cycle, anchorDay) {
  const d = parseD(dateStr);
  if (cycle === 'weekly') { d.setDate(d.getDate() + 7); return iso(d); }
  const y = d.getFullYear(), m = d.getMonth() + ({ monthly: 1, quarterly: 3, yearly: 12 }[cycle] || 1);
  const last = new Date(y, m + 1, 0).getDate();
  return iso(new Date(y, m, Math.min(anchorDay || d.getDate(), last)));
}
function nextAfter(date, cycle, day) {
  let d = date;
  for (let i = 0; i < 600 && d <= today(); i++) d = addCycle(d, cycle, day);
  return d;
}
let fmtr;
function setFmt() { try { fmtr = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: S.currency }); } catch (e) { fmtr = new Intl.NumberFormat('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); } }
const money = n => fmtr.format(Math.round(n * 100) / 100);
const parseAmt = v => parseFloat(String(v).trim().replace(/\s/g, '').replace(',', '.'));
const amtOk = v => /^\d+([.,]\d{1,2})?$/.test(String(v).trim().replace(/\s/g, '')) && parseAmt(v) > 0;
const round2 = n => Math.round(n * 100) / 100;
const sum = arr => arr.reduce((a, x) => a + x.amount, 0);
const str = v => typeof v === 'string' ? v : '';
setFmt();

/* ---------- DOM helpers: stored text always goes in as text nodes ---------- */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
function icon(id) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#' + id); s.append(u); return s; }
const narrow = () => matchMedia('(max-width: 700px)').matches;
let tt;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2800); }
function banner(msg, action) {
  const b = $('statusBanner'); b.replaceChildren();
  if (msg) b.append(h('span', {}, msg), action ? h('button', { class: 'link-btn', onclick: action.run }, action.label) : null);
  b.hidden = !msg;
}

function subStatus(s) {
  if (!s.active) return h('span', { class: 'status paused' }, 'Paused');
  const d = daysUntil(s.nextDue);
  if (d < 0) return h('span', { class: 'status overdue' }, 'Overdue ' + -d + (d === -1 ? ' day' : ' days'));
  if (d === 0) return h('span', { class: 'status soon' }, 'Due today');
  if (d <= 7) return h('span', { class: 'status soon' }, 'In ' + d + (d === 1 ? ' day' : ' days'));
  return null;
}
const SOURCE_LABEL = { statement: 'Statement', subscription: 'Subscription' };

/* ---------- views ---------- */
const VIEWS = ['overview', 'expenses', 'subscriptions', 'import'];
function route() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  for (const name of VIEWS) $('v-' + name).hidden = name !== v;
  document.querySelectorAll('.nav a').forEach(a => { if (a.dataset.view === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
}
window.addEventListener('hashchange', route);
function render() { renderOverview(); renderExpenses(); renderSubs(); renderCats(); }

function renderOverview() {
  const ym = S.month, now = today();
  $('mLabel').textContent = fmtYm(ym);
  $('mNext').disabled = ym >= ymOf(now);
  const exps = S.expenses.filter(e => ymOf(e.date) === ym);
  const prev = sum(S.expenses.filter(e => ymOf(e.date) === shiftYm(ym, -1)));
  const spent = sum(exps);
  $('t1k').textContent = ym === ymOf(now) ? 'Spent this month' : 'Spent in ' + fmtYm(ym, 'short');
  $('t1v').textContent = money(spent);
  $('t1s').textContent = exps.length + (exps.length === 1 ? ' expense' : ' expenses') + ' · ' + fmtYm(shiftYm(ym, -1), 'short') + ': ' + money(prev);
  const active = S.subs.filter(s => s.active);
  const perMonth = active.reduce((a, s) => a + s.amount * PER_MONTH[s.cycle], 0);
  $('t2v').textContent = money(perMonth);
  $('t2s').textContent = active.length + ' active' + (S.subs.length > active.length ? ' · ' + (S.subs.length - active.length) + ' paused' : '');
  const due = active.filter(s => daysUntil(s.nextDue) <= 30).sort((a, b) => a.nextDue.localeCompare(b.nextDue));
  const overdue = due.filter(s => s.nextDue < now).length;
  $('t3v').textContent = money(sum(due));
  $('t3s').textContent = due.length + (due.length === 1 ? ' payment' : ' payments') + (overdue ? ' · ' + overdue + ' overdue' : '');
  $('t4v').textContent = money(perMonth * 12);

  const list = $('dueList'); list.replaceChildren();
  if (!S.loaded) list.append(h('li', { class: 'muted-note' }, 'Loading your subscriptions…'));
  else if (!due.length) list.append(h('p', { class: 'muted-note' }, S.subs.length ? 'Nothing due in the next 30 days.' : 'No subscriptions yet. Add them on the Subscriptions page to see renewals here.'));
  for (const s of due) {
    list.append(h('li', {},
      h('div', {}, h('span', { class: 'name' }, s.name), h('span', { class: 'sub-text' }, fmtDate(s.nextDue), ' ', subStatus(s))),
      h('span', { class: 'num' }, money(s.amount)),
      h('button', { class: 'icon-btn log', 'aria-label': 'Log payment for ' + s.name, title: 'Log payment', onclick: () => openLog(s) }, icon('i-check'))));
  }

  $('catSub').textContent = fmtYm(ym);
  const byCat = {};
  for (const e of exps) byCat[e.category] = (byCat[e.category] || 0) + e.amount;
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const bars = $('catBars'); bars.replaceChildren();
  if (!cats.length) bars.append(h('p', { class: 'muted-note' }, S.loaded ? (S.expenses.length ? 'No expenses in ' + fmtYm(ym) + '.' : 'No expenses yet. Add one, or import a bank statement.') : 'Loading your expenses…'));
  const max = cats.length ? cats[0][1] : 1;
  for (const [c, v] of cats) {
    const fill = h('div', { class: 'bar-fill' }); fill.style.width = (v / max * 100).toFixed(1) + '%';
    bars.append(h('div', { class: 'bar-row' }, h('span', { class: 'cat', title: c }, c), h('div', { class: 'bar-track', 'aria-hidden': 'true' }, fill),
      h('span', { class: 'amt' }, money(v), h('span', { class: 'pct' }, Math.round(v / spent * 100) + '%'))));
  }

  const months = [5, 4, 3, 2, 1, 0].map(n => shiftYm(ym, -n));
  const totals = months.map(m => sum(S.expenses.filter(e => ymOf(e.date) === m)));
  const tmax = Math.max(...totals, 1);
  const cols = $('cols'), labels = $('colLabels'); cols.replaceChildren(); labels.replaceChildren();
  months.forEach((m, i) => {
    const bar = h('div', { class: 'bar' }); bar.style.height = (totals[i] / tmax * 100).toFixed(1) + '%';
    const sel = m === ym;
    const col = h('button', { class: 'col' + (sel ? ' sel' : ''), 'aria-label': fmtYm(m) + ': ' + money(totals[i]), 'aria-pressed': sel ? 'true' : 'false',
      onclick: () => { S.month = m; renderOverview(); },
      onmouseenter: () => showTip(col, m, totals[i]), onmouseleave: hideTip, onfocus: () => showTip(col, m, totals[i]), onblur: hideTip }, bar);
    if (sel) { const val = h('span', { class: 'val' }, money(totals[i])); val.style.bottom = bar.style.height; col.append(val); }
    cols.append(col);
    labels.append(h('span', { class: sel ? 'sel' : '' }, fmtYm(m, 'short')));
  });
}
function showTip(col, m, v) {
  const tip = $('tip'), r = col.getBoundingClientRect(), p = $('trend').getBoundingClientRect();
  tip.textContent = fmtYm(m) + ' · ' + money(v);
  tip.style.left = Math.min(Math.max(r.left - p.left + r.width / 2, 70), p.width - 70) + 'px';
  tip.style.top = (r.top - p.top + 20) + 'px';
  tip.hidden = false;
}
function hideTip() { $('tip').hidden = true; }

function filteredExpenses() {
  const m = $('expMonth').value || ymOf(today()), q = $('expSearch').value.trim().toLowerCase();
  return S.expenses.filter(e => (m === 'all' || ymOf(e.date) === m) && (!q || [e.title, e.category, e.note].some(v => v.toLowerCase().includes(q))))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}
function renderExpenses() {
  const sel = $('expMonth'), cur = sel.value || ymOf(today());
  const months = [...new Set([ymOf(today()), ...S.expenses.map(e => ymOf(e.date))])].sort().reverse();
  sel.replaceChildren(h('option', { value: 'all' }, 'All months'), ...months.map(m => h('option', { value: m }, fmtYm(m))));
  sel.value = months.includes(cur) || cur === 'all' ? cur : ymOf(today());
  const m = sel.value, q = $('expSearch').value.trim();
  const rows = filteredExpenses();
  const tb = $('expRows'); tb.replaceChildren(); $('expFoot').replaceChildren();
  $('exportCsv').hidden = !rows.length;
  if (!rows.length) {
    const msg = !S.loaded ? 'Loading your expenses…' : q ? 'No expenses match "' + q + '".' : S.expenses.length ? 'No expenses in ' + (m === 'all' ? 'any month' : fmtYm(m)) + '.' : 'No expenses yet. Add the first one, or import a bank statement.';
    tb.append(h('tr', { class: 'empty' }, h('td', { colspan: 5 }, msg))); return;
  }
  for (const e of rows) {
    tb.append(h('tr', {},
      h('td', { class: 'nowrap' }, fmtDate(e.date)),
      h('td', {}, e.title, SOURCE_LABEL[e.source] ? h('span', { class: 'chip src' }, SOURCE_LABEL[e.source]) : null, e.note ? h('span', { class: 'sub-text' }, e.note) : null),
      h('td', { class: 'hide-sm' }, e.category),
      h('td', { class: 'r num nowrap' }, money(e.amount)),
      h('td', { class: 'actions' },
        h('button', { class: 'icon-btn edit', 'aria-label': 'Edit ' + e.title, onclick: () => openExpense(e) }, icon('i-edit')),
        h('button', { class: 'icon-btn delete', 'aria-label': 'Delete ' + e.title, onclick: () => askDelete('expense', e) }, icon('i-trash')))));
  }
  $('expFoot').append(h('tr', {}, h('td', { colspan: narrow() ? 2 : 3 }, rows.length + (rows.length === 1 ? ' expense' : ' expenses')), h('td', { class: 'r num nowrap' }, money(sum(rows))), h('td', {})));
}

function renderSubs() {
  const q = $('subSearch').value.trim().toLowerCase();
  const rows = S.subs.filter(s => !q || [s.name, s.category, s.note].some(v => v.toLowerCase().includes(q)))
    .sort((a, b) => (b.active - a.active) || a.nextDue.localeCompare(b.nextDue));
  const tb = $('subRows'); tb.replaceChildren(); $('subFoot').replaceChildren();
  if (!rows.length) {
    const msg = !S.loaded ? 'Loading your subscriptions…' : q ? 'No subscriptions match "' + $('subSearch').value.trim() + '".' : 'No subscriptions yet. Add the first one.';
    tb.append(h('tr', { class: 'empty' }, h('td', { colspan: 5 }, msg))); return;
  }
  for (const s of rows) {
    tb.append(h('tr', {},
      h('td', {}, s.name, h('span', { class: 'sub-text' }, s.category + (s.note ? ' · ' + s.note : ''))),
      h('td', { class: 'r nowrap' }, h('span', { class: 'num' }, money(s.amount)), h('span', { class: 'sub-text' }, CYCLE_LABEL[s.cycle])),
      h('td', { class: 'nowrap' }, s.active ? fmtDate(s.nextDue) : '-', h('span', { class: 'sub-text' }, subStatus(s))),
      h('td', { class: 'r num nowrap hide-sm' }, s.active ? money(s.amount * PER_MONTH[s.cycle]) : '-'),
      h('td', { class: 'actions' },
        h('button', { class: 'icon-btn log', 'aria-label': 'Log payment for ' + s.name, title: 'Log payment', disabled: !s.active, onclick: () => openLog(s) }, icon('i-check')),
        h('button', { class: 'icon-btn edit', 'aria-label': 'Edit ' + s.name, onclick: () => openSub(s) }, icon('i-edit')),
        h('button', { class: 'icon-btn delete', 'aria-label': 'Delete ' + s.name, onclick: () => askDelete('subscription', s) }, icon('i-trash')))));
  }
  const pm = rows.filter(s => s.active).reduce((a, s) => a + s.amount * PER_MONTH[s.cycle], 0);
  $('subFoot').append(h('tr', {}, h('td', { colspan: narrow() ? 1 : 3 }, 'Active total per month'), h('td', { class: 'r num nowrap' }, money(pm)), h('td', { colspan: narrow() ? 2 : 1 })));
}
function renderCats() {
  const all = [...new Set([...DEFAULT_CATS, ...S.expenses.map(e => e.category), ...S.subs.map(s => s.category)])].filter(Boolean).sort();
  $('cats').replaceChildren(...all.map(c => h('option', { value: c })));
}

/* ---------- forms: commit stays disabled until valid; errors show after touch ---------- */
function makeForm(prefix, btnId, fields) {
  const touched = new Set();
  function validate() {
    let ok = true;
    for (const [k, f] of Object.entries(fields)) {
      const el = $(prefix + k), good = f.test(el.value);
      ok = ok && good;
      const show = touched.has(k) && !good;
      el.setAttribute('aria-invalid', show);
      $(prefix + k + '-err').textContent = show ? f.msg : '';
    }
    $(btnId).disabled = !ok || S.busy;
    return ok;
  }
  for (const k of Object.keys(fields)) {
    $(prefix + k).addEventListener('input', validate);
    $(prefix + k).addEventListener('blur', () => { touched.add(k); validate(); });
  }
  return { validate, reset() { touched.clear(); validate(); }, touchAll() { Object.keys(fields).forEach(k => touched.add(k)); return validate(); } };
}
const notBlank = v => v.trim().length > 0;
const expF = makeForm('ex-', 'expSave', {
  title: { test: notBlank, msg: 'Enter what the expense was for.' },
  amount: { test: amtOk, msg: 'Enter an amount above zero, e.g. 249.99.' },
  date: { test: isIso, msg: 'Pick the date you paid.' },
  category: { test: notBlank, msg: 'Pick or type a category.' },
});
const subF = makeForm('sb-', 'subSave', {
  name: { test: notBlank, msg: 'Enter the subscription name.' },
  amount: { test: amtOk, msg: 'Enter an amount above zero, e.g. 199.' },
  next: { test: isIso, msg: 'Pick the date of the next payment.' },
  category: { test: notBlank, msg: 'Pick or type a category.' },
});

let editingExp = null, editingSub = null, logging = null, deleting = null;
function openExpense(e = null) {
  editingExp = e;
  $('expTitle').textContent = e ? 'Edit expense' : 'Add expense';
  $('expSave').textContent = e ? 'Save changes' : 'Add expense';
  $('ex-title').value = e ? e.title : '';
  $('ex-amount').value = e ? e.amount.toFixed(2) : '';
  $('ex-date').value = e ? e.date : today();
  $('ex-category').value = e ? e.category : '';
  $('ex-note').value = e ? e.note : '';
  expF.reset(); $('expModal').showModal();
}
function openSub(s = null) {
  editingSub = s;
  $('subTitle').textContent = s ? 'Edit subscription' : 'Add subscription';
  $('subSave').textContent = s ? 'Save changes' : 'Add subscription';
  $('sb-name').value = s ? s.name : '';
  $('sb-amount').value = s ? s.amount.toFixed(2) : '';
  $('sb-cycle').value = s ? s.cycle : 'monthly';
  $('sb-next').value = s ? s.nextDue : '';
  $('sb-category').value = s ? s.category : '';
  $('sb-note').value = s ? s.note : '';
  $('sb-active').checked = s ? s.active : true;
  subF.reset(); $('subModal').showModal();
}
function openLog(s) {
  logging = s;
  $('lg-date').value = s.nextDue <= today() ? s.nextDue : today();
  $('logTitle').textContent = 'Log payment for ' + s.name;
  $('logText').textContent = 'Adds ' + money(s.amount) + ' to your expenses and moves the next payment to ' + fmtDate(addCycle(s.nextDue, s.cycle, s.billingDay)) + '.';
  $('lg-date-err').textContent = '';
  $('logModal').showModal();
}
function askDelete(kind, r) {
  deleting = { kind, r };
  const name = r.title || r.name;
  $('delTitle').textContent = 'Delete ' + kind + '?';
  $('delText').textContent = kind === 'subscription'
    ? 'Delete ' + name + '? Payments you already logged stay in your expenses. This can\'t be undone.'
    : 'Delete ' + name + ' (' + money(r.amount) + ', ' + fmtDate(r.date) + ')? This can\'t be undone.';
  $('delConfirm').textContent = 'Delete ' + kind;
  $('delModal').showModal();
}

/* ---------- data: Supabase, with a per-device cache for instant and offline reads ---------- */
const q = async p => { const { data, error } = await p; if (error) throw error; return data; };
function cleanExpense(x) {
  return { id: x.id, title: str(x.title) || 'Untitled', amount: Number(x.amount) || 0, date: isIso(x.date) ? x.date : today(),
    category: str(x.category) || 'Other', note: str(x.note), source: str(x.source), createdAt: str(x.created_at) };
}
function cleanSub(x) {
  const next = isIso(x.next_due) ? x.next_due : today();
  return { id: x.id, name: str(x.name) || 'Untitled', amount: Number(x.amount) || 0, cycle: PER_MONTH[x.cycle] ? x.cycle : 'monthly', nextDue: next,
    billingDay: Number(x.billing_day) || parseD(next).getDate(), category: str(x.category) || 'Other', note: str(x.note), active: x.active !== false };
}
const toExpenseRow = e => ({ id: e.id, title: e.title, amount: e.amount, date: e.date, category: e.category, note: e.note, source: e.source, created_at: e.createdAt });
const toSubRow = s => ({ id: s.id, name: s.name, amount: s.amount, cycle: s.cycle, next_due: s.nextDue, billing_day: s.billingDay, category: s.category, note: s.note, active: s.active });
const cacheKey = () => 'outgoings:' + S.user.id;
function saveCache() {
  try { localStorage.setItem(cacheKey(), JSON.stringify({ expenses: S.expenses.map(toExpenseRow), subs: S.subs.map(toSubRow), currency: S.currency })); } catch (e) { /* storage full or blocked: the app still works online */ }
}
function loadCache() {
  try {
    const c = JSON.parse(localStorage.getItem(cacheKey()) || 'null');
    if (!c) return false;
    S.expenses = (c.expenses || []).map(cleanExpense); S.subs = (c.subs || []).map(cleanSub);
    if (/^[A-Z]{3}$/.test(c.currency)) { S.currency = c.currency; setFmt(); }
    return true;
  } catch (e) { return false; }
}
async function fetchAll(table, orderCol) {
  let all = [];
  for (let from = 0; ; from += 1000) {
    const page = await q(S.sb.from(table).select('*').order(orderCol, { ascending: false }).range(from, from + 999));
    all = all.concat(page);
    if (page.length < 1000) return all;
  }
}
async function loadAll() {
  if (!S.user) return;
  S.lastLoad = Date.now();
  try {
    const [ex, subs, settings] = await Promise.all([
      fetchAll('expenses', 'date'), fetchAll('subscriptions', 'next_due'),
      S.sb.from('settings').select('currency').maybeSingle(),
    ]);
    S.expenses = ex.map(cleanExpense); S.subs = subs.map(cleanSub);
    const cur = settings && settings.data && settings.data.currency;
    if (cur && /^[A-Z]{3}$/.test(cur)) { S.currency = cur; $('currency').value = cur; setFmt(); }
    S.loaded = true; banner(''); saveCache();
  } catch (e) {
    if (isAuthError(e)) return sessionEnded();
    S.loaded = true;
    banner(navigator.onLine ? 'Couldn\'t load your latest entries.' : 'You\'re offline. Showing what was last saved on this device.',
      navigator.onLine ? { label: 'Try again', run: loadAll } : null);
  }
  render();
}
const isAuthError = e => e && (e.status === 401 || e.code === 'PGRST301' || /jwt/i.test(str(e.message)));
function sessionEnded() { toast('Your session ended. Sign in again.'); S.sb.auth.signOut(); }

async function save(work, okMsg, dialog) {
  if (S.busy) return;
  if (!navigator.onLine) { toast('You\'re offline. Connect to the internet to save changes.'); return; }
  S.busy = true;
  document.querySelectorAll('dialog [type="submit"], #delConfirm').forEach(b => { b.disabled = true; });
  try { await work(); if (dialog) dialog.close(); toast(okMsg); saveCache(); render(); }
  catch (e) { if (isAuthError(e)) sessionEnded(); else toast('Couldn\'t save. Check your connection and try again.'); }
  finally {
    S.busy = false;
    document.querySelectorAll('#logSave, #delConfirm').forEach(b => { b.disabled = false; });
    expF.validate(); subF.validate();
  }
}
const replaceIn = (arr, item) => { const i = arr.findIndex(x => x.id === item.id); if (i > -1) arr[i] = item; else arr.push(item); };

$('expForm').addEventListener('submit', ev => {
  ev.preventDefault(); if (!expF.touchAll()) return;
  const body = { title: $('ex-title').value.trim(), amount: round2(parseAmt($('ex-amount').value)), date: $('ex-date').value,
    category: $('ex-category').value.trim(), note: $('ex-note').value.trim() };
  const was = editingExp;
  save(async () => {
    const row = was
      ? await q(S.sb.from('expenses').update(body).eq('id', was.id).select().single())
      : await q(S.sb.from('expenses').insert(body).select().single());
    replaceIn(S.expenses, cleanExpense(row));
  }, was ? 'Expense updated.' : 'Expense added.', $('expModal'));
});
$('subForm').addEventListener('submit', ev => {
  ev.preventDefault(); if (!subF.touchAll()) return;
  const next = $('sb-next').value;
  const body = { name: $('sb-name').value.trim(), amount: round2(parseAmt($('sb-amount').value)), cycle: $('sb-cycle').value,
    next_due: next, billing_day: parseD(next).getDate(), category: $('sb-category').value.trim(), note: $('sb-note').value.trim(), active: $('sb-active').checked };
  const was = editingSub;
  save(async () => {
    const row = was
      ? await q(S.sb.from('subscriptions').update(body).eq('id', was.id).select().single())
      : await q(S.sb.from('subscriptions').insert(body).select().single());
    replaceIn(S.subs, cleanSub(row));
  }, was ? 'Subscription updated.' : 'Subscription added.', $('subModal'));
});
$('logForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const paid = $('lg-date').value;
  if (!isIso(paid)) { $('lg-date-err').textContent = 'Pick the date you paid.'; return; }
  const s = logging, next = addCycle(s.nextDue, s.cycle, s.billingDay);
  save(async () => {
    const ex = await q(S.sb.from('expenses').insert({ title: s.name, amount: s.amount, date: paid, category: s.category, note: CYCLE_LABEL[s.cycle] + ' subscription', source: 'subscription' }).select().single());
    S.expenses.push(cleanExpense(ex));
    const sub = await q(S.sb.from('subscriptions').update({ next_due: next }).eq('id', s.id).select().single());
    replaceIn(S.subs, cleanSub(sub));
  }, 'Payment logged. Next one ' + fmtDate(next) + '.', $('logModal'));
});
$('delConfirm').addEventListener('click', () => {
  const { kind, r } = deleting;
  const table = kind === 'expense' ? 'expenses' : 'subscriptions';
  save(async () => {
    await q(S.sb.from(table).delete().eq('id', r.id));
    if (kind === 'expense') S.expenses = S.expenses.filter(x => x.id !== r.id); else S.subs = S.subs.filter(x => x.id !== r.id);
  }, (kind === 'expense' ? 'Expense' : 'Subscription') + ' deleted.', $('delModal'));
});

/* ---------- export ---------- */
$('exportCsv').onclick = () => {
  const rows = filteredExpenses();
  // A leading = + - @ would run as a formula when the file opens in a spreadsheet
  const cell = v => { let s = String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const lines = [['Date', 'Description', 'Category', 'Amount', 'Note'].map(cell).join(','),
    ...rows.map(e => [cell(e.date), cell(e.title), cell(e.category), e.amount.toFixed(2), cell(e.note)].join(','))];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
  const m = $('expMonth').value;
  a.download = 'outgoings-' + (m === 'all' ? 'all' : m) + '.csv';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

/* ---------- statement import ---------- */
const IMP = { items: [], table: null, fileName: '', running: false };
const importMsg = msg => { $('importBanner').textContent = msg || ''; $('importBanner').hidden = !msg; };
const layoutSig = table => {
  const widths = table.slice(0, 30).map(r => r.length);
  const width = widths.sort((a, b) => widths.filter(v => v === b).length - widths.filter(v => v === a).length)[0] || 0;
  return 'map:' + width + ':' + (table[0] || []).map(c => c.replace(/\d/g, '9').slice(0, 14)).join('|');
};
function savedMap(sig) { try { return JSON.parse(localStorage.getItem('outgoings:' + sig) || 'null'); } catch (e) { return null; } }
function rememberMap(sig, map) { try { localStorage.setItem('outgoings:' + sig, JSON.stringify(map)); } catch (e) { /* not essential */ } }

async function importFile(file) {
  if (!file || IMP.running) return;
  importMsg(''); $('review').hidden = true; $('mapper').hidden = true;
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') { importMsg('PDF statements can\'t be read here. In Absa online banking, download your transactions as a CSV file instead.'); return; }
  if (file.size > 5 * 1024 * 1024) { importMsg('That file is over 5 MB. Download a shorter date range.'); return; }
  let table;
  try { table = CSV.parseCSV(await file.text()); } catch (e) { importMsg('That file couldn\'t be read. Choose a CSV statement.'); return; }
  if (table.length < 2) { importMsg('That file has no transactions in it.'); return; }
  IMP.table = table; IMP.fileName = file.name;
  const sig = layoutSig(table);
  const map = savedMap(sig) || CSV.detectMap(table);
  const rows = map && CSV.csvRows(table, map);
  if (!rows || !rows.length) { openMapper(sig); return; }
  finishImport(rows, map);
}
const colName = i => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : '');
function openMapper(sig) {
  const t = IMP.table, width = Math.max(...t.slice(0, 30).map(r => r.length));
  $('mapFile').textContent = IMP.fileName;
  const prev = $('mapPreview'); prev.replaceChildren();
  prev.append(h('tr', {}, h('th', {}, '#'), ...Array.from({ length: width }, (_, i) => h('th', {}, colName(i)))));
  t.slice(0, 8).forEach((r, i) => prev.append(h('tr', {}, h('td', {}, i + 1), ...Array.from({ length: width }, (_, c) => h('td', { title: r[c] || '' }, r[c] || '')))));
  const sample = c => { const v = (t.find((r, i) => i > 0 && r[c]) || [])[c] || ''; return v.length > 18 ? v.slice(0, 18) + '…' : v; };
  const colOpts = none => [h('option', { value: '-1' }, none), ...Array.from({ length: width }, (_, c) => h('option', { value: String(c) }, 'Column ' + colName(c) + (sample(c) ? ': ' + sample(c) : '')))];
  $('mp-header').replaceChildren(h('option', { value: '-1' }, 'No header row'), ...t.slice(0, 10).map((_, i) => h('option', { value: String(i) }, 'Row ' + (i + 1))));
  $('mp-date').replaceChildren(...colOpts('Choose a column'));
  $('mp-desc').replaceChildren(...colOpts('None'));
  $('mp-amount').replaceChildren(...colOpts('None, use debit and credit'));
  $('mp-debit').replaceChildren(...colOpts('None'));
  $('mp-credit').replaceChildren(...colOpts('None'));
  // Best guesses from the data itself: the column most often holding a date, a number, or text
  const data = t.slice(1, 40);
  const score = test => Array.from({ length: width }, (_, c) => data.filter(r => r[c] && test(r[c])).length);
  const best = arr => arr.indexOf(Math.max(...arr));
  const d = best(score(v => !!CSV.parseAnyDate(v)));
  // Negative numbers mark the amount column; a balance column is numeric too but rarely negative
  const neg = score(v => CSV.parseNum(v) < 0);
  const n = score(v => !isNaN(CSV.parseNum(v)) && !CSV.parseAnyDate(v)).map((c, i) => c + neg[i]); n[d] = -1;
  const txt = score(v => isNaN(CSV.parseNum(v)) && !CSV.parseAnyDate(v)); txt[d] = -1;
  $('mp-date').value = String(d); $('mp-amount').value = String(best(n)); $('mp-desc').value = String(best(txt));
  $('mp-debit').value = $('mp-credit').value = '-1'; $('mp-header').value = '-1';
  $('mapErr').textContent = '';
  $('mapper').dataset.sig = sig;
  $('mapper').hidden = false;
  $('mapper').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
$('mapGo').onclick = () => {
  const v = id => Number($(id).value);
  const map = { headerRow: v('mp-header'), date: v('mp-date'), description: v('mp-desc'), amount: v('mp-amount'), debit: v('mp-debit'), credit: v('mp-credit'), debitsNegative: $('mp-neg').checked };
  if (map.date < 0) { $('mapErr').textContent = 'Choose the column with the dates.'; return; }
  if (map.amount < 0 && map.debit < 0) { $('mapErr').textContent = 'Choose an amount column, or a debit column.'; return; }
  const rows = CSV.csvRows(IMP.table, map);
  if (!rows || !rows.length) { $('mapErr').textContent = 'No rows matched. Check the date and amount columns.'; return; }
  rememberMap($('mapper').dataset.sig, map);
  $('mapper').hidden = true;
  finishImport(rows, map);
};
$('mapCancel').onclick = () => { $('mapper').hidden = true; };

function finishImport(rows, map) {
  let extra = '';
  if (map.amount >= 0 && !rows.some(r => r.out)) { rows.forEach(r => { r.out = true; }); extra = ' Money in and out couldn\'t be told apart, so untick any deposits.'; }
  const outs = rows.filter(r => r.out), ins = rows.length - outs.length;
  const learned = new Map();
  for (const e of [...S.expenses].sort((a, b) => a.date.localeCompare(b.date))) learned.set(e.title.toLowerCase(), e.category);
  const items = outs.map(r => {
    const c = CSV.categorise(r.description, learned);
    return { date: r.date, amount: round2(r.amount), title: c.merchant, detail: r.description.slice(0, 140), category: c.category,
      recurring: c.recurring, cycle: 'monthly', preFlags: c.transfer ? ['Transfer?'] : [] };
  });
  startReview(items, IMP.fileName + ': ' + outs.length + ' out' + (ins ? ', ' + ins + ' money in skipped' : '') + '.' + extra);
}
const isDup = (date, amount, pool) => pool.some(e => Math.abs(e.amount - amount) < 0.005 && Math.abs((parseD(e.date) - parseD(date)) / 86400000) <= 2);
function startReview(items, note) {
  for (const it of items) {
    it.flags = [...it.preFlags];
    if (isDup(it.date, it.amount, S.expenses)) it.flags.push('Possible duplicate');
    it.checked = !it.flags.length;
    it.addSub = it.recurring && !S.subs.some(s => s.name.toLowerCase() === it.title.toLowerCase());
  }
  IMP.items = items.sort((a, b) => b.date.localeCompare(a.date));
  $('revTitle').textContent = items.length ? 'Review ' + items.length + (items.length === 1 ? ' payment' : ' payments') : 'Nothing to import';
  $('revSub').textContent = note;
  $('review').hidden = false;
  renderReview();
  $('review').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function renderReview() {
  const tb = $('revRows'); tb.replaceChildren();
  if (!IMP.items.length) tb.append(h('tr', { class: 'empty' }, h('td', { colspan: 6 }, 'No payments out in this statement.')));
  IMP.items.forEach((it, i) => {
    const cb = h('input', { type: 'checkbox', id: 'rv-' + i, 'aria-label': 'Include ' + it.title + ', ' + money(it.amount) });
    cb.checked = it.checked; cb.onchange = () => { it.checked = cb.checked; revCount(); };
    const cat = h('input', { class: 'field', id: 'rvc-' + i, list: 'cats', value: it.category, maxlength: '40', 'aria-label': 'Category for ' + it.title });
    cat.oninput = () => { it.category = cat.value; };
    let subCell = '-';
    if (it.recurring) {
      const sc = h('input', { type: 'checkbox', id: 'rvs-' + i });
      sc.checked = it.addSub; sc.onchange = () => { it.addSub = sc.checked; };
      subCell = h('label', { class: 'check', for: 'rvs-' + i }, sc, 'Add monthly');
    }
    tb.append(h('tr', {},
      h('td', { class: 'c' }, cb),
      h('td', { class: 'nowrap' }, fmtDate(it.date)),
      h('td', {}, it.title, it.flags.map(f => h('span', { class: 'chip warn' }, f)), h('span', { class: 'sub-text' }, it.detail)),
      h('td', { style: 'min-width:9rem' }, cat),
      h('td', { class: 'r num nowrap' }, money(it.amount)),
      h('td', { class: 'nowrap' }, subCell)));
  });
  revCount();
}
function revCount() {
  const n = IMP.items.filter(i => i.checked).length, all = IMP.items.length;
  $('revSave').textContent = n ? 'Save ' + n + ' selected' : 'Save selected';
  $('revSave').disabled = !n || IMP.running;
  $('revSave').hidden = !all;
  $('revAll').checked = all > 0 && n === all;
  $('revAll').indeterminate = n > 0 && n < all;
}
$('revAll').onchange = () => { const v = $('revAll').checked; IMP.items.forEach(i => { i.checked = v; }); renderReview(); };
$('revDiscard').onclick = () => { IMP.items = []; $('review').hidden = true; };
$('revSave').onclick = async () => {
  const sel = IMP.items.filter(i => i.checked);
  if (!sel.length || IMP.running) return;
  if (!navigator.onLine) { importMsg('You\'re offline. Connect to the internet to save.'); return; }
  IMP.running = true; revCount();
  let saved = 0;
  try {
    for (let i = 0; i < sel.length; i += 200) {
      const part = sel.slice(i, i + 200);
      const rows = await q(S.sb.from('expenses').insert(part.map(it => ({ title: it.title, amount: it.amount, date: it.date,
        category: it.category.trim().slice(0, 40) || 'Other', note: it.detail, source: 'statement' }))).select());
      S.expenses.push(...rows.map(cleanExpense));
      saved += part.length;
    }
    const subs = sel.filter(it => it.recurring && it.addSub).map(it => {
      const day = parseD(it.date).getDate();
      return { name: it.title, amount: it.amount, cycle: 'monthly', next_due: nextAfter(it.date, 'monthly', day), billing_day: day,
        category: it.category.trim().slice(0, 40) || 'Other', note: 'Found in a bank statement', active: true };
    });
    if (subs.length) S.subs.push(...(await q(S.sb.from('subscriptions').insert(subs).select())).map(cleanSub));
    IMP.items = []; $('review').hidden = true;
    toast('Saved ' + saved + (saved === 1 ? ' expense' : ' expenses') + (subs.length ? ' and ' + subs.length + (subs.length === 1 ? ' subscription.' : ' subscriptions.') : '.'));
  } catch (e) {
    IMP.items = IMP.items.filter(it => !sel.slice(0, saved).includes(it));
    renderReview();
    importMsg((saved ? 'Saved ' + saved + ', then stopped. ' : '') + 'Couldn\'t save. Check your connection and try again.');
  } finally { IMP.running = false; revCount(); saveCache(); render(); }
};
$('stFile').onchange = () => { importFile($('stFile').files[0]); $('stFile').value = ''; };
const drop = $('drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('over')));
drop.addEventListener('drop', e => { e.preventDefault(); importFile(e.dataTransfer.files[0]); });

/* ---------- account, install ---------- */
$('accountBtn').onclick = () => { updateInstall(); $('accModal').showModal(); };
$('currency').onchange = async () => {
  S.currency = $('currency').value; setFmt(); render(); saveCache();
  try { await q(S.sb.from('settings').upsert({ user_id: S.user.id, currency: S.currency }, { onConflict: 'user_id' })); toast('Currency saved.'); }
  catch (e) { toast('Couldn\'t save the currency on your account. It\'s set on this device.'); }
};
$('signOut').onclick = async () => { $('accModal').close(); await S.sb.auth.signOut(); };
let installPrompt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; updateInstall(); });
window.addEventListener('appinstalled', () => { installPrompt = null; updateInstall(); toast('Outgoings installed.'); });
function updateInstall() {
  $('installBox').hidden = standalone();
  $('installBtn').hidden = !installPrompt;
  $('installHint').textContent = installPrompt ? 'Adds Outgoings to your home screen or Start menu so it opens in its own window.'
    : isIOS ? 'In Safari, tap the Share button, then Add to Home Screen.'
    : 'In your browser menu, choose Install app or Add to Home screen.';
}
$('installBtn').onclick = async () => { if (!installPrompt) return; installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; updateInstall(); };

/* ---------- sign-in ---------- */
let authMode = 'signin';
const emailOk = v => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v.trim());
const authF = makeForm('au-', 'authSubmit', {
  email: { test: emailOk, msg: 'Enter your email address.' },
  password: { test: v => authMode === 'signin' ? v.length > 0 : v.length >= 8, msg: '' },
});
function setAuthMode(mode) {
  authMode = mode;
  const up = mode === 'signup';
  $('authTitle').textContent = up ? 'Create your account' : 'Sign in to Outgoings';
  $('authSubmit').textContent = up ? 'Create account' : 'Sign in';
  $('authSwitchText').textContent = up ? 'Already have an account?' : 'New here?';
  $('authSwitch').textContent = up ? 'Sign in' : 'Create an account';
  $('au-password').autocomplete = up ? 'new-password' : 'current-password';
  authMsg('');
  authF.reset();
}
function authMsg(msg) { $('authMsg').textContent = msg; $('authMsg').hidden = !msg; }
$('au-password').addEventListener('input', () => {
  $('au-password-err').textContent = authMode === 'signup' && $('au-password').value && $('au-password').value.length < 8 ? 'Use at least 8 characters.' : '';
});
$('authSwitch').onclick = () => setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
$('authForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  if (!authF.touchAll()) return;
  const email = $('au-email').value.trim(), password = $('au-password').value;
  $('authSubmit').disabled = true; authMsg('');
  try {
    if (authMode === 'signin') {
      const { error } = await S.sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } else {
      const { data, error } = await S.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
      if (!data.session) { setAuthMode('signin'); $('au-email').value = email; authMsg('Check ' + email + ' for a confirmation link. Once you\'ve confirmed, sign in here.'); }
    }
  } catch (e) {
    const code = str(e && e.code), m = str(e && e.message).toLowerCase();
    authMsg(code === 'invalid_credentials' || m.includes('invalid login') ? 'That email and password don\'t match. Check them and try again.'
      : code === 'email_not_confirmed' || m.includes('not confirmed') ? 'Confirm your email first. Open the link we sent you, then sign in.'
      : code === 'user_already_exists' || m.includes('already registered') ? 'That email already has an account. Sign in instead.'
      : code === 'signup_disabled' || m.includes('signups not allowed') ? 'New accounts are switched off for this app.'
      : code === 'weak_password' ? 'Choose a stronger password: longer, with a mix of letters and numbers.'
      : code.includes('rate_limit') || m.includes('rate limit') ? 'Too many attempts. Wait a few minutes and try again.'
      : !navigator.onLine ? 'You\'re offline. Connect to the internet to sign in.'
      : 'Couldn\'t sign in right now. Try again in a moment.');
  } finally { authF.validate(); }
});

let authKnown = false;
function setUser(user) {
  // The first auth event must always run: when nobody is signed in it's the one that shows the sign-in screen
  if (authKnown && (user && user.id) === (S.user && S.user.id)) return;
  authKnown = true;
  S.user = user || null;
  if (!S.user) {
    S.expenses = []; S.subs = []; S.loaded = false;
    $('auth').hidden = false; setAuthMode('signin');
    render();
    return;
  }
  $('auth').hidden = true;
  $('who').textContent = S.user.email || '';
  $('accEmail').textContent = S.user.email || '';
  S.loaded = loadCache();
  $('currency').value = S.currency;
  render();
  loadAll();
}

/* ---------- shared wiring & boot ---------- */
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));
$('addExpense').onclick = () => openExpense();
$('addSub').onclick = () => openSub();
$('expSearch').oninput = renderExpenses;
$('expMonth').onchange = renderExpenses;
$('subSearch').oninput = renderSubs;
$('mPrev').onclick = () => { S.month = shiftYm(S.month, -1); renderOverview(); };
$('mNext').onclick = () => { S.month = shiftYm(S.month, 1); renderOverview(); };
$('brand').onclick = () => {
  const c = $('sidenav').classList.toggle('collapsed');
  $('brand').setAttribute('aria-expanded', !c);
  $('brand').title = c ? 'Expand menu' : 'Collapse menu';
};
matchMedia('(max-width: 700px)').addEventListener('change', render);
// Changes made on another device show up when this one comes back to the foreground
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - S.lastLoad > 15000) loadAll(); });
window.addEventListener('online', loadAll);

S.month = ymOf(today());
route(); render();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (!CFG.supabaseUrl || !CFG.supabaseAnonKey || !window.supabase) {
  $('setup').hidden = false;
} else {
  S.sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  // Supabase advises against awaiting its own calls inside this callback, so defer the work
  S.sb.auth.onAuthStateChange((event, session) => setTimeout(() => setUser(session ? session.user : null), 0));
}
