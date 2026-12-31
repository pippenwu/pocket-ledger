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

let tab = 'add', toastTimer, swReg;
let draft, month, day, openCat = null, manageCat = null, exp;
function freshDraft(type = 'out', date = null) {
  const d = { type, amount: '', cat: '', sub: '', name: '', date, touched: false, open: null }; // open：點開細項的分類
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
  if (tab === 'add') updateAdd(false);
  if (tab === 'month') tweenNet();
}

/* ---------- 動畫 ---------- */
// 狀態一律先更新，動畫只是疊在上面播放，所以連續點按不會被擋住。
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.2,.8,.2,1)';
const anim = (el, frames, ms = 220, delay = 0) => calm.matches || !el ? null : el.animate(frames, { duration: ms, delay, easing: EASE, fill: 'backwards' });
const enter = (els, frames, step = 18) => [...els].forEach((el, i) => anim(el, frames, 220, Math.min(i, 8) * step));
const RISE = [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }];
const POP = [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }];
// 留一份舊畫面淡出，新內容可以立刻放上去並接受點按。
function ghost(el, frames, ms = 160) {
  if (calm.matches || !el || !el.childNodes.length) return;
  const g = el.cloneNode(true), p = el.offsetParent;
  g.removeAttribute('id'); g.setAttribute('aria-hidden', 'true'); g.inert = true;
  Object.assign(g.style, { position: 'absolute', margin: 0, pointerEvents: 'none', left: el.offsetLeft + 'px', top: el.offsetTop + 'px', width: el.offsetWidth + 'px', height: el.offsetHeight + 'px' });
  p.append(g); g.scrollLeft = el.scrollLeft;
  const done = () => g.remove();
  const a = g.animate(frames, { duration: ms, easing: 'ease-out', fill: 'forwards' }); a.onfinish = done; a.oncancel = done;
}
// 重畫前後以 data-k 對應同一個元素：留下的滑到新位置，新出現的淡入。
function flip(root, change) {
  const old = new Map([...document.querySelectorAll(`${root} [data-k]`)].map(e => [e.dataset.k, e.getBoundingClientRect()]));
  change();
  let n = 0;
  document.querySelectorAll(`${root} [data-k]`).forEach(e => {
    const a = old.get(e.dataset.k);
    if (!a) return anim(e, POP, 220, Math.min(n++, 8) * 18);
    const b = e.getBoundingClientRect(), x = a.left - b.left, y = a.top - b.top;
    if (x || y) anim(e, [{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], 240);
  });
}
function setFold(el, open) { el.classList.toggle('open', open); el.inert = !open; }

/* ---------- 記帳 ---------- */
function addView() {
  return `
  <header><div class="seg"><i></i><button data-a="type" data-v="out">支出</button><button data-a="type" data-v="in">收入</button></div><span id="back"></span></header>
  <div class="amount"><span class="what"></span><output id="amt" aria-live="off"></output></div>
  <div class="fold" id="outonly"><div>
    <div class="sug"><span>推薦</span><div class="row"></div></div>
    <div class="cats">${db.cats.map(c => `<button data-a="cat" data-c="${esc(c.name)}"><i>${esc(iconOf(c.name))}</i>${esc(c.name)}</button>`).join('')}</div>
    <div class="slot"><div class="row subs"></div></div></div></div>
  <input id="name" maxlength="60" enterkeyhint="done" autocomplete="off">
  <div class="pad">${['7', '8', '9'].map(key).join('')}<button class="del" data-a="del" aria-label="刪除一位">⌫</button>
    ${['4', '5', '6', '1', '2', '3'].map(key).join('')}<button class="go" data-a="save">記下</button>${key('00')}${key('0')}</div>`;
}
const key = k => `<button class="k${k}" data-a="key" data-v="${k}">${k}</button>`;
// 只改有變動的部分，不重畫整頁，動畫才能接得起來。
function updateAdd(move = true) {
  const d = draft, out = d.type === 'out', v = $('#view');
  $('.seg', v).classList.toggle('in', !out);
  document.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === d.type));
  const back = d.date ? `<button class="chip on" data-a="cleardate">補記 ${+d.date.slice(5, 7)}/${+d.date.slice(8)} ✕</button>` : '';
  if ($('#back').innerHTML !== back) { $('#back').innerHTML = back; if (move) enter($('#back').children, POP); }
  const what = $('.what', v), label = out ? (d.cat ? `${iconOf(d.cat)} ${d.cat}${d.sub ? '・' + d.sub : ''}` : '選一個分類') : '收入';
  if (what.textContent !== label) { what.textContent = label; if (move) anim(what, RISE, 180); }
  setFold($('#outonly'), out);
  if (out) {
    const row = $('.sug .row', v), html = suggest(db.entries, db.cats, nowAt()).map(s => `<button data-a="sug" data-k="${esc(s.cat + '/' + s.sub)}" data-c="${esc(s.cat)}" data-s="${esc(s.sub)}">${esc(iconOf(s.cat))} ${esc(s.sub || s.cat)}</button>`).join('');
    if (row.dataset.html !== html) {
      const change = () => { row.innerHTML = html; row.dataset.html = html; };
      move ? flip('.sug', change) : change();
      row.scrollLeft = 0;
    }
    for (const b of row.children) b.setAttribute('aria-pressed', b.dataset.c === d.cat && b.dataset.s === d.sub);
    document.querySelectorAll('.cats button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === d.cat));
  }
  const subs = $('.subs', v), open = out && d.open ? d.open : '';
  if ((subs.dataset.open || '') !== open) {
    if (move) ghost(subs, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: open ? 'translateX(-14px)' : 'translateY(-8px)' }]);
    const cat = db.cats.find(c => c.name === open);
    subs.dataset.open = open; subs.scrollLeft = 0;
    subs.innerHTML = (cat ? cat.subs : []).map(s => `<button class="chip" data-a="sub" data-s="${esc(s)}">${esc(s)}</button>`).join('');
    if (move) enter(subs.children, [{ opacity: 0, transform: 'translateY(-10px) scale(.92)' }, { opacity: 1, transform: 'none' }], 24);
  }
  for (const b of subs.children) { const on = b.dataset.s === d.sub; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  const name = $('#name'); name.placeholder = out ? '名稱（可不填）' : '來源（可不填）';
  if (name.value !== d.name) name.value = d.name;
  showAmount(move);
}
const showAdd = () => $('#amt') ? updateAdd() : render();
// 每個數字各自一格：新數字升上來，其餘滑到新位置。
function showAmount(move = true) {
  const o = $('#amt'), text = money(+draft.amount || 0), zero = !draft.amount;
  if (o.dataset.t === text && o.classList.contains('zero') === zero) return;
  const wasZero = o.classList.contains('zero'), cells = [...o.children];
  const old = new Map(wasZero ? [] : cells.map(c => [c.dataset.n, c.getBoundingClientRect().left]));
  const cleared = zero && old.size > 1;
  if (move && zero && old.size) ghost(o, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(${cleared ? -34 : 16}px)` }], 240);
  let n = 0;
  o.innerHTML = [...text].map(ch => `<span data-n="${ch === ',' ? 'c' + n : n++}">${ch}</span>`).join('');
  o.dataset.t = text; o.classList.toggle('zero', zero); o.classList.toggle('long', text.length > 9);
  if (!move) return;
  let fresh = 0;
  for (const c of o.children) {
    const x = old.get(c.dataset.n);
    if (x === undefined) anim(c, [{ opacity: 0, transform: 'translateY(.45em)' }, { opacity: 1, transform: 'none' }], 200, fresh++ * 25);
    else { const dx = x - c.getBoundingClientRect().left; if (dx) anim(c, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], 180); }
  }
}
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
  if (back) { tab = 'month'; month = back.slice(0, 7); day = back; render(); enter(document.querySelectorAll('.item'), RISE); }
  else { updateAdd(); anim($('.go'), [{ transform: 'scale(.94)' }, { transform: 'scale(1.03)' }, { transform: 'none' }], 260); }
  toast(`已記下 ${e.sub || e.cat} ${money(amount)}`, () => { if (setEntries(db.entries.filter(x => x.id !== e.id))) { draft = { ...d }; if (tab !== 'add') { tab = 'add'; render(); } else showAdd(); } });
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
  <section class="net ${t.net < 0 ? 'neg' : 'pos'}"><span>${t.net < 0 ? '這個月透支' : '這個月盈餘'}</span><strong data-to="${Math.abs(t.net)}">${money(Math.abs(t.net))}</strong>
    <p>收入 <b data-to="${t.inc}">${money(t.inc)}</b><br>支出 <b data-to="${t.out}">${money(t.out)}</b></p></section>
  <div class="cal">${[...WEEK].map(w => `<em>${w}</em>`).join('')}${cells}</div>
  ${day ? `<section class="dayl"><div class="h"><h2>${+day.slice(5, 7)} 月 ${+day.slice(8)} 日</h2><button class="link" data-a="backfill">補記這天</button></div>
    ${ds.length ? ds.map(e => `<button class="item" data-k="${esc(e.id)}" data-a="edit" data-id="${esc(e.id)}"><i>${e.type === 'in' ? '💰' : esc(iconOf(e.cat))}</i><span>${esc(e.name || e.sub || e.cat)}<small>${e.at.slice(11, 16)}　${esc(e.cat)}${e.sub ? '・' + esc(e.sub) : ''}</small></span><b class="${e.type}">${e.type === 'in' ? '+' : ''}${money(e.amount)}</b></button>`).join('') : '<p class="hint">這天沒有紀錄。</p>'}</section>` : ''}
  <section class="groups"><h2>各分類支出</h2>${groups.length ? groups.map(g => `<div data-k="${esc(g.cat)}"><button class="bar" data-a="group" data-c="${esc(g.cat)}" aria-expanded="${openCat === g.cat}"><span>${esc(iconOf(g.cat))} ${esc(g.cat)}</span><b>${money(g.sum)}</b><u style="width:${Math.max(1, g.sum / max * 100)}%"></u></button>
    <div class="fold ${openCat === g.cat ? 'open' : ''}" ${openCat === g.cat ? '' : 'inert'}><ul>${[...g.subs].sort((a, b) => b[1] - a[1]).map(([s, v]) => `<li>${esc(s)}<b>${money(v)}</b></li>`).join('')}</ul></div></div>`).join('') : '<p class="hint">這個月還沒有支出。</p>'}</section>`;
}
// 金額從上次看到的數字跑到新的數字。
let shown = [], tweenId = 0;
function tweenNet() {
  const els = [...document.querySelectorAll('.net [data-to]')], from = shown, to = els.map(e => +e.dataset.to), id = ++tweenId;
  shown = to;
  if (calm.matches || !from.length || from.every((v, i) => v === to[i])) return;
  const t0 = performance.now();
  const step = now => {
    if (id !== tweenId || !els[0].isConnected) return;
    const p = Math.max(0, Math.min(1, (now - t0) / 450)), k = 1 - Math.pow(1 - p, 3);
    els.forEach((e, i) => { e.textContent = money(Math.round(from[i] + (to[i] - from[i]) * k)); });
    if (p < 1) requestAnimationFrame(step);
  };
  step(t0);
}
const growBars = () => enter(document.querySelectorAll('.bar u'), [{ transform: 'scaleX(0)' }, { transform: 'none' }], 30);
function closeSheet(then) {
  const s = $('#sheet'); if (s.dataset.closing) return;
  const end = () => { delete s.dataset.closing; s.close(); if (then) then(); };
  if (calm.matches) return end();
  s.dataset.closing = '1';
  s.animate([{ transform: 'none' }, { transform: 'translateY(100%)' }], { duration: 160, easing: 'ease-in', fill: 'none' }).onfinish = end;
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
    if (s.dataset.closing) return;
    const a = ev.target.dataset.s; if (ev.target === s || a === 'no') return closeSheet();
    const f = $('form', s).elements;
    if (a === 'del') { const before = db.entries; if (setEntries(before.filter(x => x.id !== id))) closeSheet(() => { flip('.month', render); toast('已刪除', () => { if (setEntries([...db.entries, e])) showMonth(); }); }); }
    if (a === 'ok') {
      const amount = parseAmount(f.amount.value), at = f.at.value;
      if (!amount) return toast('金額要是大於 0 的整數');
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(at)) return toast('請選時間');
      const n = { ...e, amount, name: f.name.value.trim() };
      if (out) [n.cat, n.sub] = JSON.parse(f.cat.value);
      if (at.slice(0, 16) !== e.at.slice(0, 16)) { n.at = at.slice(0, 16) + ':00'; n.manual = false; }
      if (setEntries(db.entries.map(x => x.id === id ? n : x))) closeSheet(() => { month = monthOf(n); day = dayOf(n); flip('.month', render); toast('已更新'); });
    }
  };
  s.showModal();
  anim(s, [{ transform: 'translateY(100%)' }, { transform: 'none' }], 280);
}
const showMonth = () => tab === 'month' ? flip('.month', render) : render();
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
     ${db.cats.map(c => `<div data-k="${esc(c.name)}"><button class="bar" data-a="manage" data-c="${esc(c.name)}" aria-expanded="${manageCat === c.name}"><span>${esc(iconOf(c.name))} ${esc(c.name)}</span><b>${manageCat === c.name ? '收合' : '編輯'}</b></button>
    <div class="fold ${manageCat === c.name ? 'open' : ''}" ${manageCat === c.name ? '' : 'inert'}><div class="manage"><div class="wrap">${c.subs.map(s => `<button class="chip" data-k="${esc(c.name + '/' + s)}" data-a="delsub" data-s="${esc(s)}" aria-label="刪除 ${esc(s)}">${esc(s)} ✕</button>`).join('')}</div>
      <form data-f="sub"><input maxlength="12" placeholder="新增細項" aria-label="新增細項"><button>加入</button></form><button class="link danger" data-a="delcat">刪除「${esc(c.name)}」</button></div></div></div>`).join('')}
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
function folds(kind, open) {
  document.querySelectorAll(`[data-a=${kind}]`).forEach(b => {
    const on = b.dataset.c === open; b.setAttribute('aria-expanded', on); setFold(b.nextElementSibling, on);
    if (kind === 'manage') $('b', b).textContent = on ? '收合' : '編輯';
  });
}
const acts = {
  type: b => { const { amount, name, date } = draft; if (b.dataset.v === draft.type) return; draft = { ...freshDraft(b.dataset.v, date), amount, name }; updateAdd(); },
  cleardate: () => { draft.date = null; updateAdd(); },
  sug: b => { Object.assign(draft, { cat: b.dataset.c, sub: b.dataset.s, touched: true, open: null }); updateAdd(); },
  cat: b => {
    const c = b.dataset.c, shut = draft.open === c;
    Object.assign(draft, { cat: c, sub: draft.cat === c ? draft.sub : '', touched: true, open: shut ? null : c }); updateAdd();
  },
  sub: b => { draft.sub = draft.sub === b.dataset.s ? '' : b.dataset.s; draft.touched = true; updateAdd(); },
  key: b => { const v = (draft.amount + b.dataset.v).replace(/^0+/, ''); if (v.length <= 9) draft.amount = v; showAmount(); },
  del: () => { draft.amount = draft.amount.slice(0, -1); showAmount(); },
  save,
  mon: b => { month = shiftMonth(month, +b.dataset.v); const t = nowAt(); day = t.startsWith(month) ? t.slice(0, 10) : null; openCat = null; render();
    const x = +b.dataset.v * 40; enter(document.querySelectorAll('.cal,.mhead h1'), [{ opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: 'none' }], 0);
    enter(document.querySelectorAll('.dayl .item'), RISE); growBars(); },
  day: b => { if (day === b.dataset.d) return; const y = $('#view').scrollTop; day = b.dataset.d; render(); $('#view').scrollTop = y; enter(document.querySelectorAll('.dayl .item,.dayl .hint'), RISE); },
  backfill: () => { draft = freshDraft('out', day === nowAt().slice(0, 10) ? null : day); tab = 'add'; render(); },
  edit: b => editSheet(b.dataset.id),
  group: b => { openCat = openCat === b.dataset.c ? null : b.dataset.c; folds('group', openCat); },
  manage: b => { manageCat = manageCat === b.dataset.c ? null : b.dataset.c; folds('manage', manageCat); },
  delsub: b => changeCats(cs => cs.map(c => c.name === manageCat ? { ...c, subs: c.subs.filter(s => s !== b.dataset.s) } : c), `已刪除細項「${b.dataset.s}」`),
  delcat: () => { if (db.cats.length === 1) return toast('至少要留一個分類'); changeCats(cs => cs.filter(c => c.name !== manageCat), `已刪除分類「${manageCat}」`); },
  share: b => share(b.dataset.k),
  copy: async b => { try { await navigator.clipboard.writeText(makeCSV(b.dataset.k).text); toast('已複製，可以直接貼給 AI'); } catch { toast('沒有複製成功，請改用匯出 CSV'); } },
};
function changeCats(f, msg) {
  const before = db.cats;
  if (!setCats(f(before))) return;
  draft = freshDraft(); tab === 'more' ? flip('.more', render) : render();
  if (msg) toast(msg, () => { if (setCats(before)) { draft = freshDraft(); tab === 'more' ? flip('.more', render) : render(); } });
}
document.addEventListener('click', ev => {
  const t = ev.target.closest('#tabs button');
  if (t) { const was = tab; tab = t.dataset.tab; if (tab === 'month') { const n = nowAt(); month = n.slice(0, 7); day = n.slice(0, 10); } render(); $('#view').scrollTop = 0; if (was !== tab) { anim($('#view'), [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 180); if (tab === 'month') growBars(); } return; }
  const b = ev.target.closest('#view [data-a]'); if (!b) return;
  $('#toast').classList.remove('on'); // 開始下一步就收起提示，不擋住上方按鈕
  acts[b.dataset.a](b);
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
  if (tab === 'add' && !draft.amount && !draft.touched && !draft.name && !draft.date) { draft = freshDraft(draft.type); updateAdd(); }
  if (swReg) swReg.update().catch(() => {});
});

load();
draft = freshDraft(); month = nowAt().slice(0, 7); day = nowAt().slice(0, 10); exp = { month, year: month.slice(0, 4) };
render();
if (broken) toast('讀不到原本的資料，已停止寫入');
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
  // 新版裝好就換上；正在輸入或修改時不打斷，下次開啟再換。
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && tab === 'add' && !draft.amount && !draft.name && !draft.touched && !draft.date) location.reload(); });
}
