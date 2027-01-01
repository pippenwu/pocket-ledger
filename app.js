'use strict';
const KEY = 'ledger.v1';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = n => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US');
const nowAt = () => localStamp(new Date());
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const WEEK = '一二三四五六日';

let db = { entries: [], cats: structuredClone(DEFAULT_CATS), catsV: CAT_CHANGES.length };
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
  } catch { broken = true; return; } // 讀不出來就停止寫入，避免空帳本蓋掉原資料
  let next = applyCatChanges(db, CAT_CHANGES);
  if (next.entries.some(e => e.mock === true)) next = { ...next, entries: next.entries.filter(e => e.mock !== true) }; // 清掉試用時加入的範例
  if (next !== db) commit(next);
}
// 先寫入成功才換掉記憶體裡的資料，失敗時畫面和儲存內容仍一致。
function commit(next) {
  if (broken) { toast('讀不到原本的資料，已停止寫入'); return false; }
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { toast('沒有存成功，手機空間可能不足'); return false; }
  db = next; return true;
}
const setEntries = entries => commit({ ...db, entries });

let statMode = 'cat'; // 統計看分類（cat）或每一筆（each）
let tab = 'month', toastTimer, swReg;
let draft, month, day, openCat = null, exp;
function freshDraft(type = 'out', date = null) {
  const d = { type, amount: '', cat: '', sub: '', name: '', date, touched: false, open: null }; // open：點開細項的分類
  if (type === 'out') pick(d);
  return d;
}
function pick(d) { const s = suggest(db.entries, db.cats, nowAt(), 1)[0]; if (s) { d.cat = s.cat; d.sub = s.sub; } }
// 點開分類時，先幫忙選好這個時段最可能的細項；沒把握就不選。
const bestSub = cat => { const s = suggest(db.entries, db.cats, nowAt(), Infinity).find(x => x.cat === cat); return s && s.score > .2 ? s.sub : ''; };
// 自己選的圖示優先，其次依名稱猜，細項最後沿用分類的圖示。舊版存的 emoji 不在 ICONS 裡，會自動略過。
const catIcon = n => { const c = db.cats.find(c => c.name === n), k = c && c.icon; return ICONS[k] ? k : guessIcon(n) || 'tag'; };
const subIcon = (n, sub) => { const c = db.cats.find(c => c.name === n), k = c && c.subIcons && c.subIcons[sub]; return ICONS[k] ? k : guessIcon(sub) || catIcon(n); };
const iconOf = (n, sub) => sub ? subIcon(n, sub) : catIcon(n);
const ic = k => `<svg class="ic" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${ICONS[k]}</svg>`;

const disc = (k, color) => `<span class="disc" style="--c:${color};color:${color[0] === '#' ? textOn(color) : '#fff'}">${ic(k)}</span>`;
const plain = n => money(Math.abs(n)); // 其他數字用綠和紅分辨收支，不加正負號
const signed = n => (n > 0 ? '+' : '') + money(n); // 只用在最上面的大數字和螢幕報讀

function toast(msg, undo) {
  const t = $('#toast');
  ($('dialog[open]:not([data-closing])') || document.body).append(t); // 對話框開著時，訊息要放在裡面才看得到
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>復原</button>' : ''}`;
  t.style.transform = t.style.transition = ''; t.classList.add('on');
  if (undo) $('button', t).onclick = () => { t.classList.remove('on'); undo(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), undo ? 5000 : 3000);
}
function render() {
  const v = $('#view'), keep = isDuo(tab) ? PANES.map(k => $(k, v)?.scrollTop || 0) : null;
  openRow = pan = null;
  v.innerHTML = { month: duoView, stats: duoView, more: moreView }[tab]();
  place(false);
  if (keep) { PANES.forEach((k, i) => { $(k, v).scrollTop = keep[i]; }); alignBands(); tweenNet(); }
}
// 月份和統計是同一個畫面：色帶平常停在右緣露出一條，往左滑就整片拉出來。--p：0 是月份，1 是統計。
const PANES = ['.mon', '.sta', '.each'];
const isDuo = t => t === 'month' || t === 'stats';
function place(slide = true) {
  const v = $('#view'), duo = isDuo(tab);
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  v.className = duo ? `duo ${tab} ${slide ? ' slide' : ''}` : tab; document.body.className = 'on-' + (duo ? 'duo' : tab);
  $('#plus').inert = tab !== 'month';
  if (!duo) return;
  setPos(page());
  $('.mon', v).inert = tab !== 'month'; $('.sta', v).inert = tab !== 'stats' || statMode !== 'cat'; $('.each', v).inert = tab !== 'stats' || statMode !== 'each'; $('.mini', v).inert = tab !== 'stats'; $('.peek', v).hidden = tab !== 'month';
}
// 三頁連成一排：0 月份、1 分類、2 單筆。--p 是月份到統計，--q 是分類到單筆。
const page = () => tab === 'month' ? 0 : statMode === 'cat' ? 1 : 2;
const goPage = n => slideTo(n ? 'stats' : 'month', n === 2 ? 'each' : 'cat');
function setPos(x) { document.body.style.setProperty('--p', Math.min(1, x)); document.body.style.setProperty('--q', Math.max(0, x - 1)); }
function fillEach() { const el = $('.each'); if (!el.firstChild) { el.innerHTML = eachView(); alignBands(); } }
function slideTo(t, mode = 'cat') {
  if (mode === 'each') { fillEach(); if (statMode !== 'each') $('.each').scrollTop = 0; }
  tab = t; statMode = mode;
  $('.mini').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === mode));
  place();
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

// 點卡片外面就收起；手機上點背景不一定有 click，所以看 pointer。
{
  const outside = ev => { const s = ev.target; if (s.tagName !== 'DIALOG') return null; const b = s.getBoundingClientRect(); return ev.clientY < b.top || ev.clientY > b.bottom || ev.clientX < b.left || ev.clientX > b.right ? s : null; };
  let at = null;
  document.addEventListener('pointerdown', ev => { at = ev.isPrimary ? outside(ev) : null; });
  document.addEventListener('pointerup', ev => { if (at && at === outside(ev)) { muteUntil = performance.now() + 80; closeSheet(null, at); } at = null; });
}

/* ---------- 記帳 ---------- */
function addView() {
  return `
  <header class="grip"><button class="close" data-a="shut" aria-label="取消">${ic('x')}</button><span class="what"></span><div class="seg"><i></i><button data-a="type" data-v="out">支出</button><button data-a="type" data-v="in">收入</button></div></header>
  <div class="amount grip"><output id="amt" aria-live="off"></output><span id="back"></span></div>
  <div class="fold" id="outonly"><div>
    <div class="cats" style="--grow:${(OPEN_W * (db.cats.length - 1) / Math.max(120, innerWidth - OPEN_W)).toFixed(2)}">${db.cats.map(stripe).join('')}</div></div></div>
  <label class="field">${ic('pencil-simple')}<input id="name" maxlength="60" enterkeyhint="done" autocomplete="off"></label>
  <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map(key).join('')}<button data-a="del" aria-label="刪除一位">${ic('backspace')}</button></div>
  <button class="pull" data-a="pull"><span class="cue"><i>${ic('caret-up')}${ic('check')}</i>記下</span></button>`;
}
// 每個分類一條直色帶，點開就變寬，細項在裡面。
const OPEN_W = 180; // 和 style.css 的 --w 一致
const stripe = c => { const k = catColor(c.name); return `<div class="st" data-c="${esc(c.name)}" style="--k:${k};--on:${textOn(k)}"><button class="top" data-a="cat" data-c="${esc(c.name)}">${ic(catIcon(c.name))}<span>${esc(c.name)}</span><em>${esc(c.name)}</em></button>
  <div class="g${c.subs.length > 9 ? ' many' : ''}" inert>${c.subs.map(s => `<button data-a="sub" data-s="${esc(s)}">${ic(subIcon(c.name, s))}${esc(s)}</button>`).join('')}</div></div>`; };
const key = k => `<button class="k${k}" data-a="key" data-v="${k}">${k}</button>`;
// 只改有變動的部分，不重畫整頁，動畫才能接得起來。
function updateAdd(move = true) {
  const d = draft, out = d.type === 'out', v = $('#entry');
  $('.seg', v).classList.toggle('in', !out); $('#amt').className = `${$('#amt').className.replace(/\b(in|out)\b/g, '').trim()} ${d.type}`;
  v.style.setProperty('--tone', out ? 'var(--r)' : 'var(--g)');
  v.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === d.type));
  const back = d.date ? `<button class="chip on" data-a="cleardate" aria-label="取消補記">${+d.date.slice(5, 7)}/${+d.date.slice(8)}${ic('x')}</button>` : '';
  if ($('#back').dataset.d !== (d.date || '')) { $('#back').dataset.d = d.date || ''; $('#back').innerHTML = back; if (move) enter($('#back').children, POP); }
  const what = $('.what', v), label = out ? (d.cat ? esc(d.cat + (d.sub ? '・' + d.sub : '')) : '選一個分類') : '收入';
  if (what.dataset.h !== label) { what.dataset.h = label; what.innerHTML = label; if (move) anim(what, RISE, 180); }
  setFold($('#outonly'), out);
  const open = out && d.open || '';
  $('.cats', v).classList.toggle('some', !!open && db.cats.length > 8); // 分類多時，沒點開的只留圖示
  for (const st of v.querySelectorAll('.st')) {
    const mine = st.dataset.c === d.cat, on = st.dataset.c === open, was = st.classList.contains('open'), g = $('.g', st);
    st.classList.toggle('sel', mine); st.classList.toggle('open', on); g.inert = !on;
    const top = $('.top', st); top.setAttribute('aria-pressed', mine); top.setAttribute('aria-expanded', on);
    for (const b of g.children) b.setAttribute('aria-pressed', mine && b.dataset.s === d.sub);
    if (on && !was && move) enter(g.children, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 22);
  }
  const name = $('#name'); name.placeholder = out ? '名稱' : '來源';
  if (name.value !== d.name) name.value = d.name;
  showAmount(move);
}
// 記一筆：從底下升起的一頁，蓋在目前的畫面上，存好就回到原處。
function openEntry(date = null) {
  const s = $('#entry'); if (s.open) return;
  draft = freshDraft('out', date); s.innerHTML = addView(); updateAdd(false); openSheet(s);
}
const closeEntry = () => closeSheet(null, $('#entry'));
{
  // 整頁往上拉，底下的色塊露出來，拉過 PULL 放開就記下；從上半部往下拉就收起。
  // 鍵盤上打字時手指難免滑一點，所以要明顯往上拉才算；沒拉多少就放開，仍算按到那顆鍵。
  const s = $('#entry'), PULL = 84; let g = null;
  const reveal = d => { s.style.setProperty('--d', d + 'px'); s.style.setProperty('--o', Math.min(1, d / 60)); };
  const lift = d => { s.style.transform = d ? `translateY(${d}px)` : ''; reveal(Math.max(0, -d)); };
  s.addEventListener('cancel', ev => { ev.preventDefault(); closeEntry(); });
  s.addEventListener('pointerdown', ev => {
    g = ev.isPrimary && !s.dataset.closing && ev.clientY >= s.getBoundingClientRect().top && !ev.target.closest('.g.many')
      ? { x: ev.clientX, y: ev.clientY, d: 0, grip: ev.target.closest('.grip'), btn: ev.target.closest('.pad button') } : null;
    if (g) s.getAnimations().forEach(a => a.cancel());
  });
  s.addEventListener('pointermove', ev => {
    if (!g || !ev.isPrimary) return;
    const dy = ev.clientY - g.y, dx = Math.abs(ev.clientX - g.x);
    if (!g.on) {
      if (Math.max(Math.abs(dy), dx) < 12) return;
      if (Math.abs(dy) < dx || (dy > 0 && !g.grip)) { g = null; return; }
      g.on = dy < 0 ? 'up' : 'down'; try { s.setPointerCapture(ev.pointerId); } catch {}
      if (document.activeElement === $('#name')) $('#name').blur(); // 收起鍵盤，才看得到底下
    }
    if (g.on === 'up') {
      const d = Math.max(0, -dy - 12); g.d = d <= PULL + 20 ? d : PULL + 20 + (d - PULL - 20) * .3;
      lift(-g.d); s.classList.toggle('armed', g.d >= PULL && canSave());
    } else { g.d = Math.max(0, dy); lift(g.d); }
    g.v = (g.d - (g.ld || 0)) / Math.max(1, ev.timeStamp - (g.lt || 0)); g.ld = g.d; g.lt = ev.timeStamp;
  });
  // 點空白處收回展開的色帶，選好的分類不變。空白處在手機上不一定有 click，所以看 pointer。
  let tap = null;
  const blank = ev => !ev.target.closest('button,.field') && ev.clientY >= s.getBoundingClientRect().top;
  s.addEventListener('pointerdown', ev => { tap = ev.isPrimary && draft.open && blank(ev) ? { x: ev.clientX, y: ev.clientY } : null; });
  s.addEventListener('pointerup', ev => {
    if (tap && draft.open && blank(ev) && Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) < 10) { draft.open = null; updateAdd(); }
    tap = null;
  });
  const end = ev => {
    if (!g || !ev.isPrimary) return;
    const { on, d, v, lt, btn } = g, up = ev.type === 'pointerup'; g = null; if (!on) return;
    s.classList.remove('armed');
    if (on === 'down' && up && (d > 110 || v > .5 && ev.timeStamp - lt < 80)) { muteUntil = performance.now() + 80; return closeEntry(); }
    if (on === 'up' && up && d >= PULL && save()) { muteUntil = performance.now() + 80; return; }
    s.style.transform = '';
    const back = anim(s, [{ transform: `translateY(${on === 'up' ? -d : d}px)` }, { transform: 'none' }], 240); // 彈回時字跟著一起退出畫面
    if (back) back.onfinish = () => { if (!g || !g.on) reveal(0); }; else reveal(0);
    if (on === 'up' && up && btn && d < 14) btn.click();
    muteUntil = performance.now() + 80;
  };
  s.addEventListener('pointerup', end); s.addEventListener('pointercancel', end);
}
// 每個數字各自一格：新數字升上來，其餘滑到新位置。
function showAmount(move = true) {
  $('#entry').classList.toggle('ready', canSave());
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
const canSave = () => +draft.amount > 0 && (draft.type === 'in' || !!draft.cat);
function save() {
  const d = draft, amount = +d.amount;
  if (!amount) { toast('先輸入金額'); return false; }
  if (d.type === 'out' && !d.cat) { toast('先選一個分類'); return false; }
  const at = nowAt();
  const e = { id: newId(), type: d.type, amount, cat: d.type === 'in' ? '收入' : d.cat, sub: d.type === 'in' ? '' : d.sub, name: d.name.trim(), at: d.date || at };
  if (d.date) e.manual = true; // 補記只有日期，沒有時間，也不拿來學習推薦
  if (!setEntries([...db.entries, e])) return false;
  closeSheet(null, $('#entry'), true); showMonth();
  toast(`已記下 ${e.sub || e.cat} ${money(amount)}`, () => { if (setEntries(db.entries.filter(x => x.id !== e.id))) showMonth(); });
  return true;
}

/* ---------- 月份 ---------- */
const monthHead = () => `<header class="mhead"><h1>${month.slice(0, 4)} 年 ${+month.slice(5)} 月</h1><div class="seg mini"><i></i>${[['cat', '分類'], ['each', '單筆']].map(([k, t]) => `<button data-a="mode" data-v="${k}" aria-pressed="${k === statMode}">${t}</button>`).join('')}</div><button data-a="mon" data-v="-1" aria-label="上個月">${ic('caret-left')}</button><button data-a="mon" data-v="1" aria-label="下個月">${ic('caret-right')}</button></header>`;
const tone = n => n > 0 ? 'in' : n < 0 ? 'out' : '';
const duoView = () => `${monthHead()}<div class="panes"><div class="pane mon">${monthView()}</div><div class="pane sta">${statsView()}</div><div class="pane each">${statMode === 'each' ? eachView() : ''}</div><button class="peek" data-a="peek" aria-label="統計"></button></div>`;
function monthView() {
  const list = db.entries.filter(e => monthOf(e) === month), t = totals(list), today = nowAt().slice(0, 10);
  const nets = {};
  for (const e of list) nets[dayOf(e)] = (nets[dayOf(e)] || 0) + (e.type === 'in' ? e.amount : -e.amount);
  const ds = list.filter(e => dayOf(e) === day).sort((a, b) => a.at < b.at ? 1 : -1);
  let cells = '<span></span>'.repeat((firstWeekday(month) + 6) % 7);
  for (let i = 1; i <= daysIn(month); i++) {
    const k = `${month}-${pad(i)}`, s = nets[k], none = s === undefined;
    const text = none ? '' : Math.abs(s) >= 1e5 ? Math.round(Math.abs(s) / 1e4) + '萬' : plain(s);
    cells += `<button data-a="day" data-d="${k}" aria-pressed="${k === day}" class="${k === today ? 'today' : ''}" aria-label="${i}日 ${none ? '' : signed(s)}"><b>${i}</b><small class="${tone(s)}">${text}</small></button>`;
  }
  return `<section class="net"><strong class="${t.net < 0 ? 'out' : 'in'}" data-to="${t.net}">${signed(t.net)}</strong></section>
  <div class="cal">${[...WEEK].map(w => `<em>${w}</em>`).join('')}${cells}</div>
  ${day ? `<section class="dayl"><div class="h"><h2>${+day.slice(5, 7)} 月 ${+day.slice(8)} 日</h2></div>
    ${ds.length ? ds.map(rowView).join('') : '<p class="hint">沒有紀錄</p>'}</section>` : ''}`;
}
function rowView(e) {
  const inn = e.type === 'in', where = inn ? '收入' : e.cat + (e.sub ? '・' + e.sub : ''), title = e.name || (inn ? '收入' : e.sub || e.cat);
  const small = title === where ? '' : e.name || inn ? where : e.cat;
  return `<div class="swipe" data-k="${esc(e.id)}" data-id="${esc(e.id)}"><span class="under ed">${ic('pencil-simple')}修改</span><button class="under rm" data-a="delrow" tabindex="-1" aria-label="刪除 ${esc(title)}">${ic('trash')}刪除</button>
    <div class="item" tabindex="0" role="group" aria-label="${esc(title)} ${money(e.amount)}，按 Enter 修改">${disc(inn ? 'hand-coins' : iconOf(e.cat, e.sub), inn ? 'var(--g)' : catColor(e.cat))}<span>${esc(title)}<small>${esc(small)}</small></span><b class="${e.type}">${plain(e.amount)}<small>${timeOf(e)}</small></b></div></div>`;
}
function removeEntry(id) {
  const e = db.entries.find(x => x.id === id);
  if (e && setEntries(db.entries.filter(x => x.id !== id))) { showMonth(); toast('已刪除', () => { if (setEntries([...db.entries, e])) showMonth(); }); }
}

/* 滑動：右滑過門檻放開就修改，左滑停住露出刪除鍵，按下才真的刪。上下捲動不受影響。 */
const OPEN = -88, EDIT_AT = 88;
let sw = null, openRow = null;
function settle(row, x) {
  const it = $('.item', row); it.style.transition = ''; it.style.transform = x ? `translateX(${x}px)` : '';
  row.classList.toggle('open', x < 0); row.classList.remove('ready');
  $('.rm', row).tabIndex = x < 0 ? 0 : -1;
  if (x < 0) openRow = row; else if (openRow === row) openRow = null;
}
document.addEventListener('pointerdown', ev => {
  const row = ev.target.closest('.swipe');
  if (openRow && openRow !== row) settle(openRow, 0);
  sw = row && ev.isPrimary && ev.target.closest('.item') ? { row, x: ev.clientX, y: ev.clientY, base: openRow === row ? OPEN : 0, now: 0, on: false } : null;
});
document.addEventListener('pointermove', ev => {
  if (!sw || !ev.isPrimary) return;
  const dx = ev.clientX - sw.x, dy = ev.clientY - sw.y, it = $('.item', sw.row);
  if (!sw.on) {
    if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { sw = null; return; }
    if (Math.abs(dx) < 8) return;
    sw.on = true; it.style.transition = 'none'; try { it.setPointerCapture(ev.pointerId); } catch {}
  }
  let x = sw.base + dx;
  if (x < OPEN) x = OPEN + (x - OPEN) * .25;
  if (x > EDIT_AT) x = EDIT_AT + (x - EDIT_AT) * .35;
  sw.now = x; it.style.transform = `translateX(${x}px)`;
  sw.row.classList.toggle('right', x > 0); sw.row.classList.toggle('ready', x >= EDIT_AT);
});
function endSwipe(ev) {
  if (!sw || !ev.isPrimary) return;
  const { row, on, now, base } = sw; sw = null;
  if (ev.type === 'pointercancel') return settle(row, base);
  if (!on) { if (base) settle(row, 0); return; }
  if (now >= EDIT_AT) { settle(row, 0); editSheet(row.dataset.id); } else settle(row, now < OPEN / 2 ? OPEN : 0);
}
document.addEventListener('pointerup', endSwipe);
document.addEventListener('pointercancel', endSwipe);

/* 月份和統計之間左右滑。從某一筆開始滑的，仍歸那一筆。 */
let pan = null, muteUntil = 0;
document.addEventListener('pointerdown', ev => {
  pan = ev.isPrimary && isDuo(tab) && ev.target.closest('#view') && !ev.target.closest('.swipe') ? { x: ev.clientX, y: ev.clientY, on: false } : null;
});
document.addEventListener('pointermove', ev => {
  if (!pan || !ev.isPrimary) return;
  const v = $('#view'), dx = ev.clientX - pan.x, dy = ev.clientY - pan.y;
  if (!pan.on) {
    if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { pan = null; return; }
    if (Math.abs(dx) < 8) return;
    // 上一次還在滑動時也能接手，從目前的位置開始。一次最多滑一頁。
    const L = v.getBoundingClientRect().left, w = v.clientWidth - 20, cur = page();
    if (cur) fillEach();
    const p = 1 - ($('.sta').getBoundingClientRect().left - L) / w, q = 1 - ($('.each').getBoundingClientRect().left - L) / v.clientWidth;
    Object.assign(pan, { on: true, w, cur, p: p < .999 ? p : 1 + Math.max(0, q), x: ev.clientX, lx: ev.clientX, lt: ev.timeStamp, v: 0 });
    v.classList.remove('slide'); try { v.setPointerCapture(ev.pointerId); } catch {}
  }
  const dt = ev.timeStamp - pan.lt;
  if (dt > 0) { pan.v = pan.v * .4 + (ev.clientX - pan.lx) / dt * .6; pan.lx = ev.clientX; pan.lt = ev.timeStamp; }
  const p = pan.p - (ev.clientX - pan.x) / pan.w;
  pan.now = Math.max(0, pan.cur - 1, Math.min(2, pan.cur + 1, p)); setPos(pan.now);
});
function endPan(ev) {
  if (!pan || !ev.isPrimary) return;
  const q = pan; pan = null; if (!q.on) return;
  muteUntil = performance.now() + 80; // 滑完放開不算點按
  const fast = ev.timeStamp - q.lt < 80 && Math.abs(q.v) > .3;
  const d = q.now - q.cur, go = ev.type !== 'pointercancel' && (fast ? d * q.v < 0 : Math.abs(d) > .25);
  goPage(q.cur + (go ? Math.sign(d) : 0));
}
document.addEventListener('pointerup', endPan);
document.addEventListener('pointercancel', endPan);
document.addEventListener('click', ev => { if (performance.now() < muteUntil) { ev.stopPropagation(); ev.preventDefault(); } }, true);

/* 提示往上滑就收起；只是點一下的話，點到的是它底下的按鈕。 */
{
  const t = $('#toast'); let g = null;
  t.addEventListener('pointerdown', ev => { if (ev.isPrimary && t.classList.contains('on')) g = { y: ev.clientY, d: 0 }; });
  t.addEventListener('pointermove', ev => {
    if (!g || !ev.isPrimary) return;
    g.d = ev.clientY - g.y;
    if (!g.on && Math.abs(g.d) < 6) return;
    if (!g.on) { g.on = true; t.setPointerCapture(ev.pointerId); clearTimeout(toastTimer); t.style.transition = 'none'; }
    t.style.transform = `translateY(${g.d < 0 ? g.d : g.d * .2}px)`;
  });
  const end = ev => {
    if (!g || !ev.isPrimary) return;
    const { on, d } = g; g = null;
    if (!on) { // 手機上點一般區塊不一定有 click，所以在這裡把點按轉給底下的按鈕
      if (ev.type !== 'pointerup' || ev.target.closest('button')) return;
      t.classList.remove('on');
      const u = document.elementFromPoint(ev.clientX, ev.clientY); if (u && !t.contains(u)) { u.focus?.(); u.click?.(); }
      muteUntil = performance.now() + 120; return;
    }
    muteUntil = performance.now() + 80; t.style.transition = '';
    if (d < -14 && ev.type === 'pointerup') { t.style.transform = 'translateY(-90px)'; t.classList.remove('on'); }
    else { t.style.transform = ''; toastTimer = setTimeout(() => t.classList.remove('on'), 2500); }
  };
  t.addEventListener('pointerup', end); t.addEventListener('pointercancel', end);
}

/* ---------- 統計 ---------- */
// 每個分類一條滿版色帶，高度依金額比例，太小的至少留得下一行字。
function statsView() {
  const list = db.entries.filter(e => monthOf(e) === month), t = totals(list), groups = byCategory(list);
  return `<section class="net"><strong class="out" data-to="${-t.out}">${signed(-t.out)}</strong></section>
  <section class="bands">${groups.length ? groups.map(g => { const c = catColor(g.cat), p = g.sum / t.out, n = Math.round(p * 100), open = openCat === g.cat;
    return `<div class="band" data-k="${esc(g.cat)}" style="flex-grow:${(p * 100).toFixed(2)};background:${c};color:${textOn(c)}"><button data-a="group" data-c="${esc(g.cat)}" aria-expanded="${open}">${ic(catIcon(g.cat))}<span>${esc(g.cat)}</span><small>${money(g.sum)}</small><b style="font-size:${Math.round(20 + Math.min(p, .5) * 32)}px">${n || '<1'}%</b></button>
    <div class="fold ${open ? 'open' : ''}" ${open ? '' : 'inert'}><ul>${[...g.subs].sort((a, b) => b[1] - a[1]).map(([s, v]) => `<li>${ic(s === '未分細項' ? catIcon(g.cat) : subIcon(g.cat, s))}<span>${esc(s)}</span><b>${money(v)}</b></li>`).join('')}</ul></div></div>`; }).join('') : '<p class="hint">沒有支出</p>'}</section>`;
}
// 這個月每一筆支出各一張卡，由大到小疊起來；金額大的高一點。
function eachView() {
  const list = db.entries.filter(e => e.type === 'out' && monthOf(e) === month).sort((a, b) => b.amount - a.amount || (a.at < b.at ? 1 : -1)), all = totals(list).out;
  return `<div class="cards">${list.length ? list.map(e => { const c = catColor(e.cat), p = e.amount / all;
    return `<div class="card" style="flex:${(p * 100).toFixed(2)} 0 ${Math.round(72 + p * 160)}px;background:${c};color:${textOn(c)}">${ic(iconOf(e.cat, e.sub))}<span>${esc(e.name || e.sub || e.cat)}</span><small>${+e.at.slice(5, 7)}/${+e.at.slice(8, 10)}</small><b style="font-size:${Math.round(18 + Math.min(p, .5) * 24)}px">${money(e.amount)}</b></div>`; }).join('') : '<p class="hint">沒有支出</p>'}</div>`;
}
// 百分比的欄寬以最寬的那個為準，金額才會對齊。
function alignBands() {
  const w = Math.max(0, ...[...document.querySelectorAll('.band button b')].map(b => b.offsetWidth));
  $('.bands').style.setProperty('--pw', w + 'px');
  $('.each').style.top = $('.bands').offsetTop + 'px';
  $('.each').style.setProperty('--aw', Math.max(0, ...[...document.querySelectorAll('.card b')].map(b => b.offsetWidth)) + 'px');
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
    els.forEach((e, i) => { e.textContent = signed(Math.round(from[i] + (to[i] - from[i]) * k)); });
    if (p < 1) requestAnimationFrame(step);
  };
  step(t0);
}
// 進到別的分頁：文字淡入，色塊整片一起動，不逐條移動，也不和分頁列分開。
function arrive() {
  if (isDuo(tab)) {
    enter(document.querySelectorAll('.mhead,.mon>*,.sta>.net'), [{ opacity: 0 }, { opacity: 1 }], 0);
    anim($('.bands'), [{ transform: `translateX(${tab === 'month' ? '20px' : '100%'})` }, { transform: 'none' }], 320);
    if (tab === 'month') anim($('#plus'), [{ transform: 'scale(0)' }, { transform: 'none' }], 240, 80);
  } else enter(document.querySelectorAll('#view>*'), [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 0);
}
// 換月份：色塊留在原位，新舊交疊淡換。
function fadeBands(change) {
  const old = $('.bands')?.cloneNode(true); change();
  const now = $('.bands'); if (!old || !now || calm.matches) return;
  old.inert = true; old.setAttribute('aria-hidden', 'true'); old.querySelectorAll('[data-k]').forEach(e => e.removeAttribute('data-k'));
  Object.assign(old.style, { position: 'absolute', margin: 0, left: 0, right: 0, top: now.offsetTop + 'px', height: now.offsetHeight + 'px', pointerEvents: 'none' });
  now.after(old); old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: 'ease-out', fill: 'forwards' }).onfinish = () => old.remove();
}
function closeSheet(then, s = $('#sheet'), up = false) { // up：記下時順著手勢往上送出
  if (!s.open || s.dataset.closing) return;
  const from = s.style.transform || 'none', end = () => { delete s.dataset.closing; s.style.transform = ''; s.style.removeProperty('--d'); s.style.removeProperty('--o'); s.close(); if (then) then(); };
  s.dataset.closing = '1'; if (calm.matches) return end();
  s.animate([{ transform: from }, { transform: up ? 'translateY(calc(-100% - 420px))' : 'translateY(calc(100% + 60px))' }], { duration: up ? 260 : 160, easing: 'ease-in', fill: 'none' }).onfinish = end;
}
function editSheet(id) {
  const e = db.entries.find(x => x.id === id); if (!e) return;
  document.body.append($('#toast'));
  const s = $('#sheet'), out = e.type === 'out';
  const opts = db.cats.flatMap(c => [[c.name, ''], ...c.subs.map(x => [c.name, x])]);
  if (out && !opts.some(o => o[0] === e.cat && o[1] === (e.sub || ''))) opts.unshift([e.cat, e.sub || '']);
  const [icon, color] = out ? [iconOf(e.cat, e.sub), catColor(e.cat)] : ['hand-coins', 'var(--g)'];
  s.innerHTML = `<form method="dialog"><header>${disc(icon, color)}<h2>修改</h2><button type="button" class="close" data-s="no" aria-label="取消">${ic('x')}</button></header>
    <div class="big ${out ? 'out' : 'in'}"><input name="amount" inputmode="numeric" aria-label="金額" value="${e.amount}"></div>
    ${out ? `<label><span>分類</span><select name="cat">${opts.map(o => `<option value="${esc(JSON.stringify(o))}" ${o[0] === e.cat && o[1] === (e.sub || '') ? 'selected' : ''}>${esc(o[0] + (o[1] ? '・' + o[1] : ''))}</option>`).join('')}</select></label>` : ''}
    <label><span>名稱</span><input name="name" maxlength="60" autocomplete="off" value="${esc(e.name)}"></label>
    <label><span>日期</span><input name="date" type="date" value="${dayOf(e)}"></label>
    <label><span>時間</span><input name="time" type="time" value="${timeOf(e)}"></label>
    <button type="button" class="save" data-s="ok">儲存</button></form>`;
  const sel = $('select', s); // 換分類時，標頭的圖示跟著換
  if (sel) sel.onchange = () => { const [c, x] = JSON.parse(sel.value); $('.disc', s).outerHTML = disc(iconOf(c, x), catColor(c)); };
  s.onclick = ev => {
    if (s.dataset.closing) return;
    const b = ev.target.closest('[data-s]'), a = b && b.dataset.s; if (a === 'no') return closeSheet();
    const f = $('form', s).elements;
    if (a === 'ok') {
      const amount = parseAmount(f.amount.value), date = f.date.value, time = f.time.value.slice(0, 5);
      if (!amount) return toast('金額要是大於 0 的整數');
      if (!/^\d{4}-\d\d-\d\d$/.test(date)) return toast('請選日期');
      const n = { ...e, amount, name: f.name.value.trim() };
      if (out) { [n.cat, n.sub] = JSON.parse(f.cat.value); if (n.cat !== e.cat || n.sub !== (e.sub || '')) delete n.was; }
      if (date !== dayOf(e) || time !== timeOf(e)) { n.at = date + (time ? `T${time}:00` : ''); n.manual = !time; }
      if (setEntries(db.entries.map(x => x.id === id ? n : x))) closeSheet(() => { month = monthOf(n); day = dayOf(n); flip('.duo', render); toast('已更新'); });
    }
  };
  openSheet();
}
function openSheet(s = $('#sheet')) { s.showModal(); s.focus(); s.scrollTop = 0; anim(s, [{ transform: 'translateY(calc(100% + 60px))' }, { transform: 'none' }], 240); }
const showMonth = () => tab === 'month' ? flip('.duo', render) : render();
function parseAmount(v) {
  const t = v.trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/[,，]/g, '');
  return /^\d{1,9}$/.test(t) ? +t : 0;
}

/* ---------- 匯出 ---------- */
function moreView() {
  const months = [...new Set([nowAt().slice(0, 7), ...db.entries.map(monthOf)])].sort().reverse();
  const years = [...new Set(months.map(m => m.slice(0, 4)))];
  if (![...months, ...years].includes(exp.month)) exp.month = months[0];
  if (!years.includes(exp.year)) exp.year = years[0];
  return `
  <section><h2>每筆明細</h2>
    <select id="exm" aria-label="明細範圍">${months.map(m => `<option value="${m}" ${m === exp.month ? 'selected' : ''}>${m.slice(0, 4)} 年 ${+m.slice(5)} 月</option>`).join('')}${years.map(y => `<option value="${y}" ${y === exp.month ? 'selected' : ''}>${y} 整年</option>`).join('')}</select>
    <div class="btns"><button data-a="copy" data-k="detail">${ic('copy-simple')}複製</button><button class="pri" data-a="share" data-k="detail">${ic('export')}CSV</button></div></section>
  <section><h2>年度總表</h2>
    <select id="exy" aria-label="總表年份">${years.map(y => `<option ${y === exp.year ? 'selected' : ''}>${y}</option>`).join('')}</select>
    <div class="btns"><button data-a="copy" data-k="year">${ic('copy-simple')}複製</button><button class="pri" data-a="share" data-k="year">${ic('export')}CSV</button></div></section>
  <section><h2>全部資料</h2>
    <div class="btns"><button data-a="restore">${ic('download-simple')}還原</button><button class="pri" data-a="backup">${ic('export')}備份</button></div><input id="bak" type="file" hidden></section>`;
}
function makeCSV(k) {
  return k === 'year' ? { text: yearCSV(db.entries, db.cats, exp.year), name: `ledger-summary-${exp.year}.csv` }
    : { text: detailCSV(db.entries, $('#exm').value), name: `ledger-${$('#exm').value}.csv` };
}
const share = k => { const { text, name } = makeCSV(k); return send(new File(['\ufeff' + text], name, { type: 'text/csv' })); }; // BOM 讓 Excel 正確顯示中文
// 備份用純文字檔，各種分享目的地都收得下。
const backup = () => send(new File([JSON.stringify({ ledger: 1, ...db })], `ledger-backup-${nowAt().slice(0, 10)}.txt`, { type: 'text/plain' }));
async function restore(file) {
  let list;
  try { list = readBackup(await file.text()); } catch { toast('這不是記帳的備份檔'); return; }
  const have = new Set(db.entries.map(e => e.id)), add = list.filter(e => !have.has(e.id)); // 只加不蓋，重複還原也不會多出來
  if (add.length && !setEntries([...db.entries, ...add])) return;
  render(); toast(add.length ? `已還原 ${add.length} 筆` : '都已經在這裡了');
}
async function send(file) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- 事件 ---------- */
function folds(kind, open) {
  document.querySelectorAll(`[data-a=${kind}]`).forEach(b => {
    const on = b.dataset.c === open; b.setAttribute('aria-expanded', on); setFold(b.nextElementSibling, on);
  });
}
const acts = {
  type: b => { const { amount, name, date } = draft; if (b.dataset.v === draft.type) return; draft = { ...freshDraft(b.dataset.v, date), amount, name }; document.body.classList.add('retone'); updateAdd(); setTimeout(() => document.body.classList.remove('retone'), 300); },
  cleardate: () => { draft.date = null; updateAdd(); },
  cat: b => {
    const c = b.dataset.c, shut = draft.open === c;
    Object.assign(draft, { cat: c, sub: draft.cat === c ? draft.sub || (shut ? '' : bestSub(c)) : bestSub(c), touched: true, open: shut ? null : c }); updateAdd();
  },
  sub: b => { draft.sub = draft.sub === b.dataset.s ? '' : b.dataset.s; draft.touched = true; updateAdd(); },
  key: b => { const v = (draft.amount + b.dataset.v).replace(/^0+/, ''); if (v.length <= 9) draft.amount = v; showAmount(); },
  del: () => { draft.amount = draft.amount.slice(0, -1); showAmount(); },
  pull: () => save(), // 平常看不到也點不到；給鍵盤和螢幕報讀用
  mon: b => { month = shiftMonth(month, +b.dataset.v); const t = nowAt(); day = t.startsWith(month) ? t.slice(0, 10) : null; openCat = null; fadeBands(render); $('.each').scrollTop = 0; anim($('.cards'), [{ opacity: 0 }, { opacity: 1 }], 240);
    const x = +b.dataset.v * 40; enter(document.querySelectorAll('.cal,.mhead h1'), [{ opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: 'none' }], 0);
    enter(document.querySelectorAll('.dayl .swipe'), RISE); },
  day: b => { if (day === b.dataset.d) return; day = b.dataset.d; render(); enter(document.querySelectorAll('.dayl .swipe,.dayl .hint'), RISE); },
  shut: () => closeEntry(),
  mode: b => { if (b.dataset.v !== statMode) slideTo('stats', b.dataset.v); },
  peek: () => slideTo('stats'),
  delrow: b => removeEntry(b.closest('.swipe').dataset.id),
  group: b => { openCat = openCat === b.dataset.c ? null : b.dataset.c; folds('group', openCat); },
  share: b => share(b.dataset.k),
  backup, restore: () => $('#bak').click(),
  copy: async b => { try { await navigator.clipboard.writeText(makeCSV(b.dataset.k).text); toast('已複製'); } catch { toast('沒有複製成功，請改用匯出 CSV'); } },
};
document.addEventListener('click', ev => {
  if (ev.target.closest('#plus')) return openEntry(day && day !== nowAt().slice(0, 10) ? day : null); // 選了別天就記在那天，只有日期
  const t = ev.target.closest('#tabs [data-tab]');
  if (t) {
    const was = tab, to = t.dataset.tab;
    if (isDuo(was) && isDuo(to)) { if (was === to) $(to === 'month' ? '.mon' : statMode === 'each' ? '.each' : '.sta').scrollTo({ top: 0, behavior: 'smooth' }); else slideTo(to); return; }
    tab = to; if (isDuo(tab)) { const n = nowAt(); month = n.slice(0, 7); day = n.slice(0, 10); openCat = null; statMode = 'cat'; }
    render(); $('#view').scrollTop = 0;
    if (was !== tab) arrive();
    return;
  }
  const b = ev.target.closest('#view [data-a],#entry [data-a]');
  if (!b) return;
  $('#toast').classList.remove('on'); // 開始下一步就收起提示，不擋住上方按鈕
  acts[b.dataset.a](b);
});
document.addEventListener('input', ev => {
  if (ev.target.id === 'name') draft.name = ev.target.value;
  if (ev.target.id === 'exm') exp.month = ev.target.value;
  if (ev.target.id === 'exy') exp.year = ev.target.value;
});
document.addEventListener('change', ev => { if (ev.target.id === 'bak' && ev.target.files[0]) restore(ev.target.files[0]); });
document.addEventListener('keydown', ev => {
  if (ev.target.classList.contains('item')) { // 鍵盤操作
    const id = ev.target.parentNode.dataset.id;
    if (ev.key === 'Enter') { ev.preventDefault(); editSheet(id); } else if (ev.key === 'Delete') removeEntry(id);
    return;
  }
  if (ev.target.id === 'name' && ev.key === 'Enter' && !ev.isComposing) ev.target.blur(); });
document.addEventListener('submit', ev => ev.preventDefault());
// 從背景切回來時，依現在的時間重新推薦；已經開始輸入就不動。
let today = nowAt().slice(0, 10), renew = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (renew && !$('dialog[open]')) location.reload(); return; }
  if (swReg) swReg.update().catch(() => {});
  if ($('#sheet').open) return;
  const now = nowAt().slice(0, 10); // 隔天再打開時，回到今天
  if (now !== today) { today = now; month = now.slice(0, 7); day = now; render(); }
  if ($('#entry').open && !draft.amount && !draft.touched && !draft.name && !draft.date) { draft = freshDraft(draft.type); updateAdd(); }
});

document.querySelectorAll('#tabs [data-i],#plus').forEach(b => b.insertAdjacentHTML('afterbegin', ic(b.dataset.i)));
load();
month = nowAt().slice(0, 7); day = nowAt().slice(0, 10); exp = { month, year: month.slice(0, 4) };
render();
if (broken) toast('讀不到原本的資料，已停止寫入');
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
  // 新版裝好就換上：剛打開時直接換，已經在用了就等離開畫面再換。
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; if (performance.now() < 4000 && !$('dialog[open]')) location.reload(); else renew = true; });
}
