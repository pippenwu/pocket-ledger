'use strict';
const KEY = 'ledger.v1';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = n => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US');
const nowAt = () => localStamp(new Date());
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const WEEK = '日一二三四五六';

let db = { entries: [], cats: structuredClone(DEFAULT_CATS) };
let broken = false;
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (!Array.isArray(d.entries) || !Array.isArray(d.cats)) throw new Error('format');
      db = d;
    }
  } catch { broken = true; } // 讀不出來就停止寫入，避免空帳本蓋掉原資料
}
// 先寫入成功才換掉記憶體裡的資料，失敗時畫面和儲存內容仍一致。
function commit(next) {
  if (broken) { toast('讀不到原本的資料，已停止寫入'); return false; }
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { toast('沒有存成功，手機空間可能不足'); return false; }
  db = next; return true;
}
const setEntries = entries => commit({ ...db, entries });
const setCats = cats => commit({ ...db, cats });

let tab = 'add', toastTimer;
let draft, month, day, openCat = null, manageCat = null, exp;
function freshDraft(type = 'out', date = null) {
  const d = { type, amount: '', cat: '', sub: '', name: '', date, touched: false };
  if (type === 'out') pick(d);
  return d;
}
function pick(d) { const s = suggest(db.entries, db.cats, nowAt(), 1)[0]; if (s) { d.cat = s.cat; d.sub = s.sub; } }
const iconOf = n => { const c = db.cats.find(c => c.name === n); return (c && c.icon) || [...n][0] || '＋'; };

function toast(msg, undo) {
  const t = $('#toast');
  ($('#sheet').open ? $('#sheet') : document.body).append(t); // 對話框開著時，訊息要放在裡面才看得到
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>復原</button>' : ''}`;
  t.classList.add('on');
  if (undo) $('button', t).onclick = () => { t.classList.remove('on'); undo(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), undo ? 5000 : 3000);
}
function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  const v = $('#view'); v.className = tab;
  v.innerHTML = { add: addView, month: monthView, more: moreView }[tab]();
}

/* ---------- 記帳 ---------- */
function addView() {
  const d = draft, out = d.type === 'out';
  const sug = out ? suggest(db.entries, db.cats, nowAt()) : [];
  const cat = db.cats.find(c => c.name === d.cat);
  return `
  <header><div class="seg">
    <button data-a="type" data-v="out" aria-pressed="${out}">支出</button>
    <button data-a="type" data-v="in" aria-pressed="${!out}">收入</button></div>
    ${d.date ? `<button class="chip on" data-a="cleardate">補記 ${+d.date.slice(5, 7)}/${+d.date.slice(8)} ✕</button>` : ''}</header>
  <div class="amount"><span class="what">${out ? esc(d.cat ? iconOf(d.cat) + ' ' + d.cat + (d.sub ? '・' + d.sub : '') : '選一個分類') : '收入'}</span>
    <output id="amt" class="${d.amount ? '' : 'zero'}">${money(+d.amount || 0)}</output></div>
  ${out ? `
  <div class="row" aria-label="推薦">${sug.map(s => `<button class="chip ${s.cat === d.cat && s.sub === d.sub ? 'on' : ''}" data-a="sug" data-c="${esc(s.cat)}" data-s="${esc(s.sub)}">${esc(s.sub || s.cat)}</button>`).join('')}</div>
  <div class="cats">${db.cats.map(c => `<button data-a="cat" data-c="${esc(c.name)}" aria-pressed="${c.name === d.cat}"><i>${esc(iconOf(c.name))}</i>${esc(c.name)}</button>`).join('')}</div>
  <div class="row subs">${(cat ? cat.subs : []).map(s => `<button class="chip ${s === d.sub ? 'on' : ''}" data-a="sub" data-s="${esc(s)}">${esc(s)}</button>`).join('')}</div>`
    : ''}
  <input id="name" maxlength="60" placeholder="${out ? '名稱（可不填）' : '來源（可不填）'}" value="${esc(d.name)}" enterkeyhint="done" autocomplete="off">
  <div class="pad">${['7', '8', '9'].map(key).join('')}<button class="del" data-a="del" aria-label="刪除一位">⌫</button>
    ${['4', '5', '6', '1', '2', '3'].map(key).join('')}<button class="go" data-a="save">記下</button>${key('00')}${key('0')}</div>`;
}
const key = k => `<button class="k${k}" data-a="key" data-v="${k}">${k}</button>`;
function showAmount() { const o = $('#amt'); o.textContent = money(+draft.amount || 0); o.classList.toggle('zero', !draft.amount); }
function save() {
  const d = draft, amount = +d.amount;
  if (!amount) return toast('先輸入金額');
  if (d.type === 'out' && !d.cat) return toast('先選一個分類');
  const at = nowAt();
  const e = { id: newId(), type: d.type, amount, cat: d.type === 'in' ? '收入' : d.cat, sub: d.type === 'in' ? '' : d.sub, name: d.name.trim(), at: d.date ? d.date + at.slice(10) : at };
  if (d.date) e.manual = true; // 補記的鐘點不是真正消費時間，不拿來學習推薦
  if (!setEntries([...db.entries, e])) return;
  const back = d.date;
  draft = freshDraft();
  if (back) { tab = 'month'; month = back.slice(0, 7); day = back; }
  render();
  toast(`已記下 ${e.sub || e.cat} ${money(amount)}`, () => { if (setEntries(db.entries.filter(x => x.id !== e.id))) { draft = { ...d }; tab = 'add'; render(); } });
}

/* ---------- 月份 ---------- */
function monthView() {
  const list = db.entries.filter(e => monthOf(e) === month), t = totals(list), today = nowAt().slice(0, 10);
  const spend = {}, has = {};
  for (const e of list) { const k = dayOf(e); has[k] = 1; if (e.type === 'out') spend[k] = (spend[k] || 0) + e.amount; }
  const groups = byCategory(list), max = groups.length ? groups[0].sum : 1;
  const ds = list.filter(e => dayOf(e) === day).sort((a, b) => a.at < b.at ? 1 : -1);
  let cells = '<span></span>'.repeat(firstWeekday(month));
  for (let i = 1; i <= daysIn(month); i++) {
    const k = `${month}-${pad(i)}`, s = spend[k];
    cells += `<button data-a="day" data-d="${k}" aria-pressed="${k === day}" class="${k === today ? 'today' : ''}" aria-label="${i}日${s ? ' 支出' + s : ''}"><b>${i}</b><small>${s ? (s >= 1e5 ? Math.round(s / 1e4) + '萬' : money(s)) : has[k] ? '收入' : ''}</small></button>`;
  }
  return `
  <header class="mhead"><button data-a="mon" data-v="-1" aria-label="上個月">‹</button><h1>${month.slice(0, 4)} 年 ${+month.slice(5)} 月</h1><button data-a="mon" data-v="1" aria-label="下個月">›</button></header>
  <section class="net ${t.net < 0 ? 'neg' : 'pos'}"><span>${t.net < 0 ? '這個月透支' : '這個月盈餘'}</span><strong>${money(Math.abs(t.net))}</strong>
    <p>收入 ${money(t.inc)}<br>支出 ${money(t.out)}</p></section>
  <div class="cal">${[...WEEK].map(w => `<em>${w}</em>`).join('')}${cells}</div>
  ${day ? `<section><div class="h"><h2>${+day.slice(5, 7)} 月 ${+day.slice(8)} 日</h2><button class="link" data-a="backfill">補記這天</button></div>
    ${ds.length ? ds.map(e => `<button class="item" data-a="edit" data-id="${esc(e.id)}"><i>${e.type === 'in' ? '💰' : esc(iconOf(e.cat))}</i><span>${esc(e.name || e.sub || e.cat)}<small>${e.at.slice(11, 16)}　${esc(e.cat)}${e.sub ? '・' + esc(e.sub) : ''}</small></span><b class="${e.type}">${e.type === 'in' ? '+' : ''}${money(e.amount)}</b></button>`).join('') : '<p class="hint">這天沒有紀錄。</p>'}</section>` : ''}
  <section><h2>各分類支出</h2>${groups.length ? groups.map(g => `<button class="bar" data-a="group" data-c="${esc(g.cat)}" aria-expanded="${openCat === g.cat}"><span>${esc(iconOf(g.cat))} ${esc(g.cat)}</span><b>${money(g.sum)}</b><u style="width:${Math.max(1, g.sum / max * 100)}%"></u></button>
    ${openCat === g.cat ? `<ul>${[...g.subs].sort((a, b) => b[1] - a[1]).map(([s, v]) => `<li>${esc(s)}<b>${money(v)}</b></li>`).join('')}</ul>` : ''}`).join('') : '<p class="hint">這個月還沒有支出。</p>'}</section>`;
}
function editSheet(id) {
  const e = db.entries.find(x => x.id === id); if (!e) return;
  document.body.append($('#toast'));
  const s = $('#sheet'), out = e.type === 'out';
  const opts = db.cats.flatMap(c => [[c.name, ''], ...c.subs.map(x => [c.name, x])]);
  if (out && !opts.some(o => o[0] === e.cat && o[1] === (e.sub || ''))) opts.unshift([e.cat, e.sub || '']);
  s.innerHTML = `<form method="dialog"><h2>修改這筆${out ? '支出' : '收入'}</h2>
    <label>金額<input name="amount" inputmode="numeric" value="${e.amount}"></label>
    ${out ? `<label>分類<select name="cat">${opts.map(o => `<option value="${esc(JSON.stringify(o))}" ${o[0] === e.cat && o[1] === (e.sub || '') ? 'selected' : ''}>${esc(o[0] + (o[1] ? '・' + o[1] : ''))}</option>`).join('')}</select></label>` : ''}
    <label>名稱<input name="name" maxlength="60" value="${esc(e.name)}"></label>
    <label>時間<input name="at" type="datetime-local" value="${e.at.slice(0, 16)}"></label>
    <div class="btns"><button type="button" class="danger" data-s="del">刪除</button><button type="button" data-s="no">取消</button><button type="button" class="pri" data-s="ok">儲存</button></div></form>`;
  s.onclick = ev => {
    const a = ev.target.dataset.s; if (ev.target === s || a === 'no') return s.close();
    const f = $('form', s).elements;
    if (a === 'del') { const before = db.entries; if (setEntries(before.filter(x => x.id !== id))) { s.close(); render(); toast('已刪除', () => { if (setEntries([...db.entries, e])) render(); }); } }
    if (a === 'ok') {
      const amount = parseAmount(f.amount.value), at = f.at.value;
      if (!amount) return toast('金額要是大於 0 的整數');
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(at)) return toast('請選時間');
      const n = { ...e, amount, name: f.name.value.trim() };
      if (out) [n.cat, n.sub] = JSON.parse(f.cat.value);
      if (at.slice(0, 16) !== e.at.slice(0, 16)) { n.at = at.slice(0, 16) + ':00'; n.manual = false; }
      if (setEntries(db.entries.map(x => x.id === id ? n : x))) { month = monthOf(n); day = dayOf(n); s.close(); render(); toast('已更新'); }
    }
  };
  s.showModal();
}
function parseAmount(v) {
  const t = v.trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/[,，]/g, '');
  return /^\d{1,9}$/.test(t) ? +t : 0;
}

/* ---------- 匯出與分類 ---------- */
function moreView() {
  const months = [...new Set([nowAt().slice(0, 7), ...db.entries.map(monthOf)])].sort().reverse();
  const years = [...new Set(months.map(m => m.slice(0, 4)))];
  if (![...months, ...years].includes(exp.month)) exp.month = months[0];
  if (!years.includes(exp.year)) exp.year = years[0];
  return `<header><h1>匯出與分類</h1></header>
  <section><h2>每筆明細</h2><p class="hint">一列一筆，可以直接丟給 AI 總結。</p>
    <select id="exm" aria-label="明細範圍">${months.map(m => `<option value="${m}" ${m === exp.month ? 'selected' : ''}>${m.slice(0, 4)} 年 ${+m.slice(5)} 月</option>`).join('')}${years.map(y => `<option value="${y}" ${y === exp.month ? 'selected' : ''}>${y} 整年</option>`).join('')}</select>
    <div class="btns"><button data-a="copy" data-k="detail">複製文字</button><button class="pri" data-a="share" data-k="detail">匯出 CSV</button></div></section>
  <section><h2>年度總表</h2><p class="hint">一列一個分類、一欄一個月，附支出、收入和盈餘，方便貼進你的 Excel。</p>
    <select id="exy" aria-label="總表年份">${years.map(y => `<option ${y === exp.year ? 'selected' : ''}>${y}</option>`).join('')}</select>
    <div class="btns"><button data-a="copy" data-k="year">複製文字</button><button class="pri" data-a="share" data-k="year">匯出 CSV</button></div></section>
  <section><h2>分類</h2><p class="hint">刪掉分類不會影響已經記下的帳。</p>
    ${db.cats.map(c => `<button class="bar" data-a="manage" data-c="${esc(c.name)}" aria-expanded="${manageCat === c.name}"><span>${esc(iconOf(c.name))} ${esc(c.name)}</span><b>${manageCat === c.name ? '收合' : '編輯'}</b></button>
    ${manageCat === c.name ? `<div class="manage"><div class="wrap">${c.subs.map(s => `<button class="chip" data-a="delsub" data-s="${esc(s)}" aria-label="刪除 ${esc(s)}">${esc(s)} ✕</button>`).join('')}</div>
      <form data-f="sub"><input maxlength="12" placeholder="新增細項" aria-label="新增細項"><button>加入</button></form><button class="link danger" data-a="delcat">刪除「${esc(c.name)}」</button></div>` : ''}`).join('')}
    <form data-f="cat"><input maxlength="6" placeholder="新增分類" aria-label="新增分類"><button>加入</button></form></section>
  <p class="hint foot">帳目只存在這支手機的這個 app 裡，不會上傳。刪除主畫面圖示會一併刪掉所有帳目。</p>`;
}
function makeCSV(k) {
  return k === 'year' ? { text: yearCSV(db.entries, db.cats, exp.year), name: `ledger-summary-${exp.year}.csv` }
    : { text: detailCSV(db.entries, $('#exm').value), name: `ledger-${$('#exm').value}.csv` };
}
async function share(k) {
  const { text, name } = makeCSV(k);
  const file = new File(['\ufeff' + text], name, { type: 'text/csv' }); // BOM 讓 Excel 正確顯示中文
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- 事件 ---------- */
const acts = {
  type: b => { const { amount, name, date } = draft; draft = { ...freshDraft(b.dataset.v, date), amount, name }; render(); },
  cleardate: () => { draft.date = null; render(); },
  sug: b => { Object.assign(draft, { cat: b.dataset.c, sub: b.dataset.s, touched: true }); render(); },
  cat: b => { Object.assign(draft, { cat: b.dataset.c, sub: '', touched: true }); render(); },
  sub: b => { draft.sub = draft.sub === b.dataset.s ? '' : b.dataset.s; draft.touched = true; render(); },
  key: b => { const v = (draft.amount + b.dataset.v).replace(/^0+/, ''); if (v.length <= 9) draft.amount = v; showAmount(); },
  del: () => { draft.amount = draft.amount.slice(0, -1); showAmount(); },
  save,
  mon: b => { month = shiftMonth(month, +b.dataset.v); const t = nowAt(); day = t.startsWith(month) ? t.slice(0, 10) : null; openCat = null; render(); },
  day: b => { day = b.dataset.d; render(); },
  backfill: () => { draft = freshDraft('out', day === nowAt().slice(0, 10) ? null : day); tab = 'add'; render(); },
  edit: b => editSheet(b.dataset.id),
  group: b => { openCat = openCat === b.dataset.c ? null : b.dataset.c; render(); },
  manage: b => { manageCat = manageCat === b.dataset.c ? null : b.dataset.c; render(); },
  delsub: b => changeCats(cs => cs.map(c => c.name === manageCat ? { ...c, subs: c.subs.filter(s => s !== b.dataset.s) } : c), `已刪除細項「${b.dataset.s}」`),
  delcat: () => { if (db.cats.length === 1) return toast('至少要留一個分類'); changeCats(cs => cs.filter(c => c.name !== manageCat), `已刪除分類「${manageCat}」`); },
  share: b => share(b.dataset.k),
  copy: async b => { try { await navigator.clipboard.writeText(makeCSV(b.dataset.k).text); toast('已複製，可以直接貼給 AI'); } catch { toast('沒有複製成功，請改用匯出 CSV'); } },
};
function changeCats(f, msg) {
  const before = db.cats;
  if (!setCats(f(before))) return;
  draft = freshDraft(); render();
  if (msg) toast(msg, () => { if (setCats(before)) { draft = freshDraft(); render(); } });
}
document.addEventListener('click', ev => {
  const t = ev.target.closest('#tabs button');
  if (t) { tab = t.dataset.tab; if (tab === 'month') { const n = nowAt(); month = n.slice(0, 7); day = n.slice(0, 10); } render(); $('#view').scrollTop = 0; return; }
  const b = ev.target.closest('#view [data-a]'); if (b) acts[b.dataset.a](b);
});
document.addEventListener('input', ev => {
  if (ev.target.id === 'name') draft.name = ev.target.value;
  if (ev.target.id === 'exm') exp.month = ev.target.value;
  if (ev.target.id === 'exy') exp.year = ev.target.value;
});
document.addEventListener('keydown', ev => { if (ev.target.id === 'name' && ev.key === 'Enter' && !ev.isComposing) ev.target.blur(); });
document.addEventListener('submit', ev => {
  ev.preventDefault();
  const kind = ev.target.dataset.f; if (!kind) return;
  const v = $('input', ev.target).value.trim(); if (!v) return;
  if (kind === 'cat') {
    if (db.cats.some(c => c.name === v)) return toast('已經有這個分類');
    manageCat = v; changeCats(cs => [...cs, { name: v, icon: '', subs: [] }]);
  } else {
    if (db.cats.find(c => c.name === manageCat).subs.includes(v)) return toast('已經有這個細項');
    changeCats(cs => cs.map(c => c.name === manageCat ? { ...c, subs: [...c.subs, v] } : c));
  }
});
// 從背景切回來時，依現在的時間重新推薦；已經開始輸入就不動。
document.addEventListener('visibilitychange', () => {
  if (document.hidden || $('#sheet').open) return;
  if (tab === 'add' && !draft.amount && !draft.touched && !draft.name && !draft.date) { draft = freshDraft(draft.type); render(); }
});

load();
draft = freshDraft(); month = nowAt().slice(0, 7); day = nowAt().slice(0, 10); exp = { month, year: month.slice(0, 4) };
render();
if (broken) toast('讀不到原本的資料，已停止寫入');
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
