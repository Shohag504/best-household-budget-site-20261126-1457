// Hearth & Ledger — household budget app (vanilla JS, no network).
// All data lives in localStorage; first visit seeds a realistic demo household.
import { HOUSEHOLD, CATEGORIES, MONTH_BUDGETS, SEED_GOALS, SEED_BILLS, SEED_TRANSACTIONS } from './data.js';

const STORE_KEY = 'hearth-ledger-v1';
const view = document.getElementById('view');
const monthLabel = document.getElementById('month-label');

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

let state = load();
let current = { y: 2026, m: 10 }; // November 2026 (0-based month)
let txFilter = { q: '', cat: 'all', type: 'all' };
let editingTx = null;
let fundingGoal = null;

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.transactions)) return parsed;
    }
  } catch { /* corrupted store: reseed below */ }
  const seeded = {
    transactions: SEED_TRANSACTIONS.map((t, i) => ({
      id: 'seed-' + i, date: t[0], desc: t[1], cat: t[2], amount: t[3], type: t[4], note: t[5] || '',
    })),
    budgets: { ...MONTH_BUDGETS },
    goals: SEED_GOALS.map(g => ({ ...g })),
    billsPaid: {},
  };
  save(seeded);
  return seeded;
}
function save(s = state) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* storage full/blocked: keep in-memory */ }
}

const money = n => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = n => '$' + Math.round(Number(n)).toLocaleString('en-US');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const catById = id => CATEGORIES.find(c => c.id === id) || CATEGORIES[CATEGORIES.length - 2];
const monthKey = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`;
const inMonth = (tx, y, m) => tx.date.startsWith(monthKey(y, m));
const monthName = (y, m) => `${MONTHS[m]} ${y}`;

function monthTotals(y, m) {
  let income = 0, spent = 0;
  for (const tx of state.transactions) {
    if (!inMonth(tx, y, m)) continue;
    if (tx.type === 'income') income += tx.amount; else spent += tx.amount;
  }
  return { income, spent };
}
function spentByCategory(y, m) {
  const out = {};
  for (const tx of state.transactions) {
    if (tx.type !== 'expense' || !inMonth(tx, y, m)) continue;
    out[tx.cat] = (out[tx.cat] || 0) + tx.amount;
  }
  return out;
}
function lastMonths(n) {
  const out = [];
  let { y, m } = current;
  for (let i = n - 1; i >= 0; i--) {
    let mm = m - i, yy = y;
    while (mm < 0) { mm += 12; yy -= 1; }
    out.push({ y: yy, m: mm });
  }
  return out;
}

// ---------- routing ----------
function route() {
  const hash = location.hash || '#/';
  const parts = hash.replace(/^#\/?/, '').split('/');
  const page = parts[0] || 'dashboard';
  document.querySelectorAll('[data-nav]').forEach(a => {
    const name = a.dataset.nav;
    a.classList.toggle('active', (page === 'dashboard' && name === 'dashboard') || page === name);
  });
  monthLabel.textContent = monthName(current.y, current.m);
  if (page === 'transactions') renderTransactions();
  else if (page === 'budgets') renderBudgets();
  else if (page === 'goals') renderGoals();
  else if (page === 'insights') renderInsights();
  else renderDashboard();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

document.getElementById('prev-month').addEventListener('click', () => shiftMonth(-1));
document.getElementById('next-month').addEventListener('click', () => shiftMonth(1));
function shiftMonth(d) {
  current.m += d;
  if (current.m < 0) { current.m = 11; current.y -= 1; }
  if (current.m > 11) { current.m = 0; current.y += 1; }
  route();
}

// ---------- shared bits ----------
function statCard(label, value, sub, cls = '') {
  return `<div class="card stat"><div class="label">${label}</div><div class="num ${cls}">${value}</div><div class="sub">${sub}</div></div>`;
}
function budgetBar(catId, spent, budget) {
  const pct = budget > 0 ? Math.min(100, Math.round(spent / budget * 100)) : 0;
  const cls = spent > budget ? 'over' : pct >= 80 ? 'warn' : '';
  const left = budget - spent;
  const pill = spent > budget
    ? `<span class="pill bad">${money0(Math.abs(left))} over</span>`
    : `<span class="pill ${pct >= 80 ? 'warn' : 'good'}">${money0(left)} left</span>`;
  return `<div class="budget-row">
    <span class="cat-name">${esc(catById(catId).name)}</span>
    <span class="bar"><span class="${cls}" style="width:${pct}%"></span></span>
    <span class="cat-fig">${money0(spent)} / ${money0(budget)} ${pill}</span>
  </div>`;
}
function drawDonut(canvas, data) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const size = 190;
  canvas.width = size * dpr; canvas.height = size * dpr;
  canvas.style.width = size + 'px'; canvas.style.height = size + 'px';
  ctx.scale(dpr, dpr);
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  let angle = -Math.PI / 2;
  const cx = size / 2, cy = size / 2, r = size / 2 - 8, inner = r - 30;
  for (const d of data) {
    const sweep = d.value / total * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, angle, angle + sweep);
    ctx.arc(cx, cy, inner, angle + sweep, angle, true);
    ctx.closePath();
    ctx.fillStyle = d.color;
    ctx.fill();
    angle += sweep;
  }
  ctx.fillStyle = '#2b2620';
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(money0(total), cx, cy - 2);
  ctx.fillStyle = '#6b6259';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('spent this month', cx, cy + 16);
}

// ---------- dashboard ----------
function renderDashboard() {
  const { income, spent } = monthTotals(current.y, current.m);
  const remaining = income - spent;
  const rate = income > 0 ? Math.round(remaining / income * 100) : 0;
  const byCat = spentByCategory(current.y, current.m);
  const donutData = Object.entries(byCat)
    .map(([id, v]) => ({ id, value: v, color: catById(id).color, name: catById(id).name }))
    .sort((a, b) => b.value - a.value);
  const months = lastMonths(6);
  const maxSpent = Math.max(1, ...months.map(({ y, m }) => monthTotals(y, m).spent));
  const budgetRows = Object.entries(state.budgets)
    .map(([id, b]) => ({ id, spent: byCat[id] || 0, budget: b }))
    .sort((a, b) => (b.spent / b.budget) - (a.spent / a.budget))
    .slice(0, 5);
  const recent = [...state.transactions]
    .filter(t => inMonth(t, current.y, current.m))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);
  const today = current.y === 2026 && current.m === 10 ? 25 : 30;
  const daysInMonth = new Date(current.y, current.m + 1, 0).getDate();
  const dayNow = Math.min(today, daysInMonth);
  const paceProjected = spent / Math.max(1, dayNow) * daysInMonth;
  const paceDiff = income - paceProjected;
  const upcoming = SEED_BILLS
    .filter(b => b.day >= today)
    .sort((a, b) => a.day - b.day)
    .slice(0, 5);

  view.innerHTML = `
    <h1>${esc(HOUSEHOLD.name)} — ${monthName(current.y, current.m)}</h1>
    <p class="lede">Income, spending and savings for ${esc(HOUSEHOLD.members.join(' & '))}, all in one place. Add a transaction and every figure on this page updates. At the current pace, ${monthName(current.y, current.m)} ends at about <strong>${money(paceProjected)} spent</strong> — ${paceDiff >= 0 ? money(paceDiff) + ' under income' : money(-paceDiff) + ' over income'}.</p>
    <div class="grid cols-4">
      ${statCard('Income', money(income), `${state.transactions.filter(t => t.type === 'income' && inMonth(t, current.y, current.m)).length} payments in`, 'up')}
      ${statCard('Spent', money(spent), `${state.transactions.filter(t => t.type === 'expense' && inMonth(t, current.y, current.m)).length} expenses`, 'down')}
      ${statCard('Remaining', money(remaining), remaining >= 0 ? 'on track this month' : 'over income this month', remaining >= 0 ? 'up' : 'down')}
      ${statCard('Savings rate', rate + '%', 'of income kept this month', rate >= 20 ? 'up' : '')}
    </div>
    <div class="grid cols-2" style="margin-top:16px">
      <section class="card">
        <h2>Where the money went</h2>
        <div class="chart-wrap">
          <canvas id="donut" width="190" height="190" role="img" aria-label="Donut chart of spending by category"></canvas>
          <ul class="legend">${donutData.map(d => `<li><span class="dot" style="background:${d.color}"></span>${esc(d.name)}<span class="amt">${money0(d.value)}</span></li>`).join('')}</ul>
        </div>
      </section>
      <section class="card">
        <h2>Spending, last 6 months</h2>
        <div class="bars">${months.map(({ y, m }) => {
          const s = monthTotals(y, m).spent;
          const h = Math.max(3, Math.round(s / maxSpent * 120));
          const cur = y === current.y && m === current.m;
          return `<div class="col ${cur ? 'current' : ''}"><span class="v">${money0(s)}</span><span class="b" style="height:${h}px"></span><span class="m">${MONTHS[m].slice(0, 3)}</span></div>`;
        }).join('')}</div>
        <p class="muted">Bars show total spending per month. ${monthName(current.y, current.m)} is highlighted.</p>
      </section>
    </div>
    <div class="grid cols-2" style="margin-top:16px">
      <section class="card">
        <h2>Budgets closest to the limit</h2>
        ${budgetRows.map(r => budgetBar(r.id, r.spent, r.budget)).join('')}
        <p style="margin:12px 0 0"><a href="#/budgets">See all budgets →</a></p>
      </section>
      <section class="card">
        <h2>Recent transactions</h2>
        <table><thead><tr><th>Date</th><th>What</th><th class="amount">Amount</th></tr></thead><tbody>
        ${recent.map(t => `<tr class="${t.type}"><td>${t.date.slice(5)}</td><td>${esc(t.desc)}${t.note ? `<span class="note">${esc(t.note)}</span>` : ''}</td><td class="amount">${t.type === 'income' ? '+' : '−'}${money(t.amount)}</td></tr>`).join('')}
        </tbody></table>
        <p style="margin:12px 0 0"><a href="#/transactions">All transactions →</a> · <button type="button" class="ghost small" id="dash-add">+ Add transaction</button></p>
      </section>
    </div>
    <div class="grid cols-2" style="margin-top:16px">
      <section class="card">
        <h2>Upcoming bills</h2>
        ${upcoming.length ? upcoming.map(b => {
          const key = `${monthKey(current.y, current.m)}-${b.name}`;
          const paid = !!state.billsPaid[key];
          return `<div class="bill"><span style="${paid ? 'text-decoration:line-through;color:var(--ink-soft)' : ''}">${esc(b.name)}</span><span><strong>${money(b.amount)}</strong> <span class="due">due ${MONTHS[current.m].slice(0, 3)} ${b.day}</span> ${paid ? '<span class="pill good">Paid ✓</span>' : `<button type="button" class="ghost small" data-bill="${esc(key)}">Mark paid</button>`}</span></div>`;
        }).join('') : '<p class="muted">No bills left this month — everything is paid.</p>'}
      </section>
      <section class="card">
        <h2>Savings goals</h2>
        ${state.goals.map(g => {
          const pct = Math.min(100, Math.round(g.saved / g.target * 100));
          return `<div class="goal"><span class="g-name">${esc(g.name)}</span><span class="g-amt">${money0(g.saved)} of ${money0(g.target)}</span><span class="bar"><span style="width:${pct}%"></span></span><span class="g-meta">${pct}% there — ${money0(g.target - g.saved)} to go</span></div>`;
        }).join('')}
        <p style="margin:12px 0 0"><a href="#/goals">Manage goals →</a></p>
      </section>
    </div>`;
  const canvas = document.getElementById('donut');
  if (canvas) drawDonut(canvas, donutData);
  document.getElementById('dash-add').addEventListener('click', () => openTxDialog());
  view.querySelectorAll('[data-bill]').forEach(btn => btn.addEventListener('click', () => {
    state.billsPaid[btn.dataset.bill] = true;
    save();
    route();
  }));
}

// ---------- transactions ----------
function renderTransactions() {
  const rows = state.transactions
    .filter(t => inMonth(t, current.y, current.m))
    .filter(t => (txFilter.type === 'all' || t.type === txFilter.type)
      && (txFilter.cat === 'all' || t.cat === txFilter.cat)
      && (!txFilter.q || (t.desc + ' ' + (t.note || '')).toLowerCase().includes(txFilter.q.toLowerCase())))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const { income, spent } = monthTotals(current.y, current.m);
  view.innerHTML = `
    <h1>Transactions — ${monthName(current.y, current.m)}</h1>
    <p class="lede">${rows.length} shown · ${money(income)} in, ${money(spent)} out.</p>
    <div class="toolbar">
      <input type="search" id="f-q" placeholder="Search descriptions…" value="${esc(txFilter.q)}" aria-label="Search transactions">
      <select id="f-cat" aria-label="Filter by category">
        <option value="all">All categories</option>
        ${CATEGORIES.filter(c => c.id !== 'income').map(c => `<option value="${c.id}" ${txFilter.cat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
      </select>
      <select id="f-type" aria-label="Filter by type">
        <option value="all" ${txFilter.type === 'all' ? 'selected' : ''}>Income &amp; expenses</option>
        <option value="expense" ${txFilter.type === 'expense' ? 'selected' : ''}>Expenses only</option>
        <option value="income" ${txFilter.type === 'income' ? 'selected' : ''}>Income only</option>
      </select>
      <button type="button" class="primary" id="add-tx">+ Add transaction</button>
    </div>
    <div class="card">
      <table>
        <thead><tr><th>Date</th><th>Description</th><th>Category</th><th class="amount">Amount</th><th></th></tr></thead>
        <tbody>
        ${rows.length ? rows.map(t => `<tr class="${t.type}">
          <td>${t.date}</td>
          <td>${esc(t.desc)}${t.note ? `<span class="note">${esc(t.note)}</span>` : ''}</td>
          <td><span class="pill cat">${esc(catById(t.cat).name)}</span></td>
          <td class="amount">${t.type === 'income' ? '+' : '−'}${money(t.amount)}</td>
          <td style="white-space:nowrap"><button type="button" class="ghost small" data-edit="${t.id}">Edit</button> <button type="button" class="danger" data-del="${t.id}">Delete</button></td>
        </tr>`).join('') : `<tr><td colspan="5" class="muted">Nothing matches these filters. Try clearing the search or pick another month.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  document.getElementById('f-q').addEventListener('input', e => { txFilter.q = e.target.value; renderTransactions(); keepFocus('f-q'); });
  document.getElementById('f-cat').addEventListener('change', e => { txFilter.cat = e.target.value; renderTransactions(); });
  document.getElementById('f-type').addEventListener('change', e => { txFilter.type = e.target.value; renderTransactions(); });
  document.getElementById('add-tx').addEventListener('click', () => openTxDialog());
  view.querySelectorAll('[data-edit]').forEach(btn => btn.addEventListener('click', () => {
    const tx = state.transactions.find(t => t.id === btn.dataset.edit);
    if (tx) openTxDialog(tx);
  }));
  view.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', () => {
    state.transactions = state.transactions.filter(t => t.id !== btn.dataset.del);
    save();
    renderTransactions();
  }));
}
function keepFocus(id) {
  const el = document.getElementById(id);
  if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}

// ---------- budgets ----------
function renderBudgets() {
  const byCat = spentByCategory(current.y, current.m);
  const totalBudget = Object.values(state.budgets).reduce((s, v) => s + v, 0);
  const totalSpent = Object.keys(state.budgets).reduce((s, id) => s + (byCat[id] || 0), 0);
  view.innerHTML = `
    <h1>Budgets — ${monthName(current.y, current.m)}</h1>
    <p class="lede">Set a monthly limit per category. ${money(totalSpent)} of ${money(totalBudget)} budgeted so far — ${totalBudget - totalSpent >= 0 ? money(totalBudget - totalSpent) + ' still unspent' : money(totalSpent - totalBudget) + ' over budget'}.</p>
    <div class="card">
      ${Object.entries(state.budgets).map(([id, b]) => budgetBar(id, byCat[id] || 0, b)).join('')}
    </div>
    <div class="card" style="margin-top:16px">
      <h2>Change a monthly budget</h2>
      <form class="inline-form" id="budget-form">
        <label>Category
          <select id="b-cat">${Object.keys(state.budgets).map(id => `<option value="${id}">${esc(catById(id).name)}</option>`).join('')}</select>
        </label>
        <label>Monthly limit ($)
          <input type="number" id="b-amount" min="0" step="5" value="${state.budgets.groceries}" required>
        </label>
        <button type="submit" class="primary">Save budget</button>
      </form>
      <p class="muted" id="budget-msg">Pick a category to see its current limit.</p>
    </div>`;
  const catSel = document.getElementById('b-cat');
  const amt = document.getElementById('b-amount');
  const msg = document.getElementById('budget-msg');
  catSel.addEventListener('change', () => { amt.value = state.budgets[catSel.value]; });
  document.getElementById('budget-form').addEventListener('submit', e => {
    e.preventDefault();
    const v = Math.max(0, Math.round(Number(amt.value) || 0));
    state.budgets[catSel.value] = v;
    save();
    msg.textContent = `${catById(catSel.value).name} budget set to ${money(v)} for every month.`;
    renderBudgets();
    document.getElementById('budget-msg').textContent = msg.textContent;
  });
}

// ---------- goals ----------
function renderGoals() {
  const totalSaved = state.goals.reduce((s, g) => s + g.saved, 0);
  const totalTarget = state.goals.reduce((s, g) => s + g.target, 0);
  view.innerHTML = `
    <h1>Savings goals</h1>
    <p class="lede">${money(totalSaved)} saved toward ${money(totalTarget)} of goals. Add money whenever there is some left over at the end of a month.</p>
    <div class="card">
      ${state.goals.map(g => {
        const pct = Math.min(100, Math.round(g.saved / g.target * 100));
        return `<div class="goal">
          <span class="g-name">${esc(g.name)}</span>
          <span class="g-amt">${money(g.saved)} of ${money(g.target)}</span>
          <span class="bar"><span style="width:${pct}%"></span></span>
          <span class="g-meta">${esc(g.note)} · ${pct}% there · ${money(g.target - g.saved)} to go</span>
          <span><button type="button" class="ghost small" data-fund="${g.id}">+ Add money</button></span>
        </div>`;
      }).join('')}
    </div>
    <div class="card" style="margin-top:16px">
      <h2>Start a new goal</h2>
      <form class="inline-form" id="goal-new-form">
        <label>Goal name <input type="text" id="ng-name" maxlength="60" placeholder="e.g. New sofa" required></label>
        <label>Target ($) <input type="number" id="ng-target" min="1" step="1" placeholder="1000" required></label>
        <label>Already saved ($) <input type="number" id="ng-saved" min="0" step="1" value="0"></label>
        <button type="submit" class="primary">Create goal</button>
      </form>
    </div>`;
  view.querySelectorAll('[data-fund]').forEach(btn => btn.addEventListener('click', () => openGoalDialog(btn.dataset.fund)));
  document.getElementById('goal-new-form').addEventListener('submit', e => {
    e.preventDefault();
    const name = document.getElementById('ng-name').value.trim();
    const target = Math.max(1, Math.round(Number(document.getElementById('ng-target').value) || 0));
    const saved = Math.max(0, Math.round(Number(document.getElementById('ng-saved').value) || 0));
    if (!name) return;
    state.goals.push({ id: 'g-' + Date.now(), name, target, saved: Math.min(saved, target), note: 'Started ' + monthName(current.y, current.m) + '.' });
    save();
    renderGoals();
  });
}

// ---------- insights ----------
function renderInsights() {
  const { income, spent } = monthTotals(current.y, current.m);
  const byCat = spentByCategory(current.y, current.m);
  const top = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
  const daysInMonth = new Date(current.y, current.m + 1, 0).getDate();
  const dayNow = current.y === 2026 && current.m === 10 ? 25 : daysInMonth;
  const dailyAvg = spent / Math.max(1, dayNow);
  const projected = dailyAvg * daysInMonth;
  const months = lastMonths(6);
  const avgSpent = months.reduce((s, { y, m }) => s + monthTotals(y, m).spent, 0) / months.length;
  const avgIncome = months.reduce((s, { y, m }) => s + monthTotals(y, m).income, 0) / months.length;
  const bestMonth = months.map(({ y, m }) => ({ y, m, spent: monthTotals(y, m).spent })).sort((a, b) => a.spent - b.spent)[0];
  const groceryShare = spent > 0 ? Math.round((byCat.groceries || 0) / spent * 100) : 0;
  view.innerHTML = `
    <h1>Insights — ${monthName(current.y, current.m)}</h1>
    <p class="lede">What the numbers say about this household, in plain words.</p>
    <div class="grid cols-2">
      <section class="card">
        <h2>This month at a glance</h2>
        <div class="kv"><span>Biggest spending category</span><strong>${top ? esc(catById(top[0]).name) + ' — ' + money(top[1]) : '—'}</strong></div>
        <div class="kv"><span>Average spent per day</span><strong>${money(dailyAvg)}</strong></div>
        <div class="kv"><span>Projected month-end spending</span><strong>${money(projected)}</strong></div>
        <div class="kv"><span>Groceries share of spending</span><strong>${groceryShare}%</strong></div>
        <div class="kv"><span>Income vs spending</span><strong>${money(income)} in · ${money(spent)} out</strong></div>
      </section>
      <section class="card">
        <h2>Six-month habits</h2>
        <div class="kv"><span>Average monthly spending</span><strong>${money(avgSpent)}</strong></div>
        <div class="kv"><span>Average monthly income</span><strong>${money(avgIncome)}</strong></div>
        <div class="kv"><span>Cheapest month</span><strong>${monthName(bestMonth.y, bestMonth.m)} — ${money(bestMonth.spent)}</strong></div>
        <div class="kv"><span>This month vs the average</span><strong>${spent > avgSpent ? money(spent - avgSpent) + ' above' : money(avgSpent - spent) + ' below'} average</strong></div>
        <div class="kv"><span>Budget health</span><strong>${Object.entries(state.budgets).filter(([id, b]) => (byCat[id] || 0) > b).length} categor${Object.entries(state.budgets).filter(([id, b]) => (byCat[id] || 0) > b).length === 1 ? 'y' : 'ies'} over budget</strong></div>
      </section>
    </div>
    <div class="card" style="margin-top:16px">
      <h2>How to read this</h2>
      <p>The projection assumes the rest of the month spends like the days so far. A month is “on track” when projected spending stays under income and no more than one category is over its budget. Groceries usually run about a quarter of spending for this household — if that share climbs past a third, the weekly shop is the first place to look.</p>
    </div>`;
}

// ---------- dialogs ----------
const txDialog = document.getElementById('tx-dialog');
const txForm = document.getElementById('tx-form');
const txCat = document.getElementById('tx-category');
txCat.innerHTML = CATEGORIES.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
document.getElementById('tx-type').addEventListener('change', e => {
  txCat.innerHTML = e.target.value === 'income'
    ? '<option value="income">Income</option>'
    : CATEGORIES.filter(c => c.id !== 'income').map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
});
function openTxDialog(existing) {
  editingTx = existing || null;
  document.getElementById('tx-dialog-title').textContent = existing ? 'Edit transaction' : 'Add transaction';
  txForm.reset();
  if (existing) {
    document.getElementById('tx-date').value = existing.date;
    document.getElementById('tx-desc').value = existing.desc;
    document.getElementById('tx-type').value = existing.type;
    document.getElementById('tx-type').dispatchEvent(new Event('change'));
    document.getElementById('tx-category').value = existing.cat;
    document.getElementById('tx-amount').value = existing.amount;
    document.getElementById('tx-note').value = existing.note || '';
  } else {
    document.getElementById('tx-date').value = `${monthKey(current.y, current.m)}-${String(Math.min(25, new Date(current.y, current.m + 1, 0).getDate())).padStart(2, '0')}`;
  }
  txDialog.showModal();
}
document.getElementById('tx-cancel').addEventListener('click', () => txDialog.close());
txForm.addEventListener('submit', () => {
  const date = document.getElementById('tx-date').value;
  const desc = document.getElementById('tx-desc').value.trim();
  const type = document.getElementById('tx-type').value;
  const cat = document.getElementById('tx-category').value;
  const amount = Math.round(Number(document.getElementById('tx-amount').value) * 100) / 100;
  const note = document.getElementById('tx-note').value.trim();
  if (!date || !desc || !(amount > 0)) return;
  if (editingTx) {
    Object.assign(editingTx, { date, desc, cat, amount, type, note });
  } else {
    state.transactions.push({ id: 'tx-' + Date.now(), date, desc, cat, amount, type, note });
  }
  editingTx = null;
  save();
  txDialog.close();
  route();
});

const goalDialog = document.getElementById('goal-dialog');
function openGoalDialog(goalId) {
  fundingGoal = goalId;
  const g = state.goals.find(x => x.id === goalId);
  if (!g) return;
  document.getElementById('goal-dialog-text').textContent = `${g.name}: ${money(g.saved)} saved of ${money(g.target)}.`;
  document.getElementById('goal-amount').value = '';
  goalDialog.showModal();
}
document.getElementById('goal-cancel').addEventListener('click', () => goalDialog.close());
document.getElementById('goal-form').addEventListener('submit', () => {
  const amount = Math.round(Number(document.getElementById('goal-amount').value) * 100) / 100;
  const g = state.goals.find(x => x.id === fundingGoal);
  if (g && amount > 0) {
    g.saved = Math.min(g.target, Math.round((g.saved + amount) * 100) / 100);
    save();
  }
  goalDialog.close();
  route();
});

// ---------- footer actions ----------
document.getElementById('reset-demo').addEventListener('click', () => {
  if (confirm('Restore the demo household? Your changes will be replaced.')) {
    localStorage.removeItem(STORE_KEY);
    state = load();
    route();
  }
});
document.getElementById('export-csv').addEventListener('click', () => {
  const rows = [['Date', 'Description', 'Category', 'Type', 'Amount', 'Note']];
  for (const t of [...state.transactions].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([t.date, t.desc, catById(t.cat).name, t.type, t.amount.toFixed(2), t.note || '']);
  }
  const csv = rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `hearth-ledger-${monthKey(current.y, current.m)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
});

route();
