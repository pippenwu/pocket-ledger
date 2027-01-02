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
  db = next; queueBackup(); return true;
}
const setEntries = entries => commit({ ...db, entries });

let statMode = 'cat'; // 統計看分類（cat）或每一筆（each）
let tab = 'month', toastTimer, swReg;
let draft, month, day, openCat = null;
function freshDraft(type = 'out', date = null) {
  const d = { type, amount: '', cat: '', sub: '', name: '', date, cur: 'TWD', touched: false, open: null }; // open：點開細項的分類
  if (type === 'out') pick(d); else d.cat = db.entries.findLast(e => e.type === 'in' && INCOME[e.sub])?.sub || ''; // 收入先選上次用的
  return d;
}
function pick(d) { const s = suggest(db.entries, db.cats, nowAt(), 1)[0]; if (s) { d.cat = s.cat; d.sub = s.sub; } }
// 點開分類時，先幫忙選好這個時段最可能的細項；沒把握就不選。
const bestSub = cat => { const s = suggest(db.entries, db.cats, nowAt(), Infinity).find(x => x.cat === cat); return s && s.score > .2 ? s.sub : ''; };
// 自己選的圖示優先，其次依名稱猜，細項最後沿用分類的圖示。舊版存的 emoji 不在 ICONS 裡，會自動略過。
const catIcon = n => { const c = db.cats.find(c => c.name === n), k = c && c.icon; return ICONS[k] ? k : guessIcon(n) || 'tag'; };
const subIcon = (n, sub) => { const c = db.cats.find(c => c.name === n), k = c && c.subIcons && c.subIcons[sub]; return ICONS[k] ? k : guessIcon(sub) || catIcon(n); };
const colorOf = (n, sub) => n === '收入' ? INCOME[sub] || INCOME.正職 : catColor(n);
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
  if (undo) $('button', t).onclick = ev => { ev.currentTarget.onclick = null; t.classList.remove('on'); undo(); }; // 只做一次
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), undo ? 5000 : 3000);
}
function render() {
  const v = $('#view'), keep = PANES.map(k => $(k, v)?.scrollTop || 0);
  openRow = pan = null;
  v.innerHTML = duoView();
  place(false);
  PANES.forEach((k, i) => { $(k, v).scrollTop = keep[i]; }); alignBands();
}
// 月份和統計是同一個畫面：色帶平常停在右緣露出一條，往左滑就整片拉出來。--p：0 是月份，1 是統計。
const PANES = ['.mon', '.sta', '.each'];
function place(slide = true) {
  const v = $('#view');
  v.className = `duo ${tab}${slide ? ' slide' : ''}`;
  $('#plus').inert = tab !== 'month';
  setPos(page()); tweenNet();
  $('.mon', v).inert = tab !== 'month'; $('.sta', v).inert = tab !== 'stats' || statMode !== 'cat'; $('.each', v).inert = tab !== 'stats' || statMode !== 'each'; $('.mini', v).inert = tab !== 'stats'; $('.out-btn', v).inert = tab !== 'month'; $('.peek', v).hidden = tab !== 'month';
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

/* ---------- 匯率 ---------- */
// 匯率一天一版，存在手機上，沒有網路時用上次的。fx：{ at 抓取時間, day 匯率日期, rates, last 上次用的外幣 }
let fx = {}; try { fx = JSON.parse(localStorage.getItem('ledger.fx')) || {}; } catch {}
const saveFx = x => { fx = { ...fx, ...x }; try { localStorage.setItem('ledger.fx', JSON.stringify(fx)); } catch {} };
const curName = c => { try { return new Intl.DisplayNames(['zh-Hant'], { type: 'currency' }).of(c); } catch { return ''; } };
const fxText = x => `${x.cur} ${x.amt.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
async function loadRates() {
  if (fx.rates && Date.now() - fx.at < 6 * 36e5) return;
  for (const url of ['rates.json', 'rates-backup.json']) {
    try {
      const r = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout?.(8000) });
      if (!r.ok) continue;
      saveFx({ ...readRates(await r.json()), at: Date.now() });
      if ($('#entry').open) showAmount();
      return;
    } catch {}
  }
}
// 另一個幣別先放所在地的；人在台灣時放上次用的。
function otherCur() { const z = zoneCurrency(Intl.DateTimeFormat().resolvedOptions().timeZone); return z && z !== 'TWD' ? z : fx.last || 'USD'; }
let other = 'USD';
function setCur(c) {
  if (c !== 'TWD' && !fx.rates?.[c]) { loadRates(); $('#curs').value = other; toast('還沒有匯率，連上網路再試'); return; }
  if (c !== 'TWD') other = c;
  draft.cur = c; draft.touched = true; if (WHOLE.includes(c)) draft.amount = draft.amount.split('.')[0].replace(/^0+/, '');
  updateAdd();
}
const inTWD = () => draft.cur === 'TWD' ? +draft.amount : toTWD(+draft.amount, fx.rates[draft.cur]);

/* ---------- 記帳 ---------- */
function addView() {
  return `
  <header class="grip"><button class="close" data-a="shut" aria-label="取消">${ic('x')}</button><span class="what"></span><div class="seg"><i></i><button data-a="type" data-v="out">支出</button><button data-a="type" data-v="in">收入</button></div></header>
  <div class="amount grip"><div class="num"><output id="amt" aria-live="off"></output><small id="ntd"></small></div>
    <div class="cur"><button data-a="cur" data-v="TWD">NTD</button><button data-a="cur" id="other"></button><select id="curs" aria-label="其他幣別">${CURRENCIES.map(c => `<option value="${c}">${c} ${esc(curName(c))}</option>`).join('')}</select></div></div>
  <div class="kinds">
    <div class="cats" data-t="out" style="--grow:${(OPEN_W * (db.cats.length - 1) / Math.max(120, innerWidth - OPEN_W)).toFixed(2)}">${db.cats.map(c => stripe(c, catColor(c.name))).join('')}</div>
    <div class="cats" data-t="in">${Object.entries(INCOME).map(([name, k]) => stripe({ name, subs: [] }, k)).join('')}</div></div>
  <label class="field">${ic('pencil-simple')}<input id="name" maxlength="60" enterkeyhint="done" autocomplete="off"><span id="back"></span></label>
  <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map(key).join('')}<button data-a="del" aria-label="刪除一位">${ic('backspace')}</button></div>
  <button class="pull" data-a="pull"><span class="cue"><i>${ic('caret-up')}${ic('check')}</i>記下</span></button>`;
}
// 每個分類一條直色帶，點開就變寬，細項在裡面。
const OPEN_W = 180; // 和 style.css 的 --w 一致
const stripe = (c, k) => `<div class="st" data-c="${esc(c.name)}" style="--k:${k};--on:${textOn(k)}"><button class="top" data-a="cat" data-c="${esc(c.name)}">${ic(catIcon(c.name))}<span>${esc(c.name)}</span><em>${esc(c.name)}</em></button>
  <div class="g${c.subs.length > 9 ? ' many' : ''}" inert>${c.subs.map(s => `<button data-a="sub" data-s="${esc(s)}">${ic(subIcon(c.name, s))}${esc(s)}</button>`).join('')}</div></div>`;
const key = k => `<button class="k${k}" data-a="key" data-v="${k}">${k}</button>`;
// 只改有變動的部分，不重畫整頁，動畫才能接得起來。
function updateAdd(move = true) {
  const d = draft, out = d.type === 'out', v = $('#entry');
  $('.seg', v).classList.toggle('in', !out); $('#amt').className = `${$('#amt').className.replace(/\b(in|out)\b/g, '').trim()} ${d.type}`;
  v.style.setProperty('--tone', out ? 'var(--r)' : 'var(--g)');
  v.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === d.type));
  const back = d.date ? `<button class="chip on" data-a="cleardate" aria-label="取消補記">${+d.date.slice(5, 7)}/${+d.date.slice(8)}${ic('x')}</button>` : '';
  if ($('#back').dataset.d !== (d.date || '')) { $('#back').dataset.d = d.date || ''; $('#back').innerHTML = back; if (move) enter($('#back').children, POP); }
  const what = $('.what', v), label = d.cat ? esc(d.cat + (d.sub ? '・' + d.sub : '')) : '選一個分類';
  if (what.dataset.h !== label) { what.dataset.h = label; what.innerHTML = label; if (move) anim(what, RISE, 180); }
  v.querySelectorAll('.cats').forEach(c => { c.inert = c.dataset.t !== d.type; });
  const open = out && d.open || '';
  $('.cats', v).classList.toggle('some', !!open && db.cats.length > 8); // 分類多時，沒點開的只留圖示
  for (const st of v.querySelectorAll('.st')) {
    const mine = st.dataset.c === d.cat && !st.closest('[inert]'), on = st.dataset.c === open, was = st.classList.contains('open'), g = $('.g', st);
    st.classList.toggle('sel', mine); st.classList.toggle('open', on); g.inert = !on;
    const top = $('.top', st); top.setAttribute('aria-pressed', mine); top.setAttribute('aria-expanded', on);
    for (const b of g.children) b.setAttribute('aria-pressed', mine && b.dataset.s === d.sub);
    if (on && !was && move) enter(g.children, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 22);
  }
  const o = $('#other'), pt = !WHOLE.includes(d.cur), dot = $('.k00', v);
  if (o.dataset.v !== other || o.dataset.on !== d.cur) { o.dataset.v = other; o.dataset.on = d.cur; o.innerHTML = other + (d.cur === 'TWD' ? '' : ic('caret-down')); $('#curs').value = other; }
  v.querySelectorAll('.cur button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === d.cur));
  $('#curs').hidden = d.cur === 'TWD'; // 已經是外幣時，再點一次就能換別的
  dot.dataset.v = dot.textContent = pt ? '.' : '00';
  const name = $('#name'); name.placeholder = '名稱';
  if (name.value !== d.name) name.value = d.name;
  showAmount(move);
}
// 記一筆：從底下升起的一頁，蓋在目前的畫面上，存好就回到原處。
function openEntry(date = null) {
  const s = $('#entry'); if (s.open) return;
  other = otherCur(); loadRates(); draft = freshDraft('out', date); s.innerHTML = addView(); updateAdd(false); openSheet(s);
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
  const blank = ev => !ev.target.closest('button,select,.field') && ev.clientY >= s.getBoundingClientRect().top;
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
  const o = $('#amt'), [int, dec] = draft.amount.split('.'), text = money(+int || 0) + (dec === undefined ? '' : '.' + dec), zero = !draft.amount, foreign = draft.cur !== 'TWD';
  const stale = fx.day && Date.now() - Date.parse(fx.day) > 4 * 864e5; // 匯率太舊時標出日期
  $('#ntd').textContent = foreign ? `NTD ${money(inTWD())}${stale ? `（${+fx.day.slice(5, 7)}/${+fx.day.slice(8)}）` : ''}` : '';
  $('#entry .amount').classList.toggle('fx', foreign);
  if (o.dataset.t === text && o.classList.contains('zero') === zero) return;
  const wasZero = o.classList.contains('zero'), cells = [...o.children];
  const old = new Map(wasZero ? [] : cells.map(c => [c.dataset.n, c.getBoundingClientRect().left]));
  const cleared = zero && old.size > 1;
  if (move && zero && old.size) ghost(o, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(${cleared ? -34 : 16}px)` }], 240);
  let n = 0;
  o.innerHTML = [...text].map(ch => `<span data-n="${ch === ',' ? 'c' + n : n++}">${ch}</span>`).join('');
  o.dataset.t = text; o.classList.toggle('zero', zero); o.classList.toggle('long', text.length > 8); o.classList.toggle('xl', text.length > 11);
  if (!move) return;
  let fresh = 0;
  for (const c of o.children) {
    const x = old.get(c.dataset.n);
    if (x === undefined) anim(c, [{ opacity: 0, transform: 'translateY(.45em)' }, { opacity: 1, transform: 'none' }], 200, fresh++ * 25);
    else { const dx = x - c.getBoundingClientRect().left; if (dx) anim(c, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], 180); }
  }
}
const canSave = () => inTWD() > 0 && !!draft.cat;
function save() {
  const d = draft, amount = inTWD();
  if (!amount) { toast('先輸入金額'); return false; }
  if (!d.cat) { toast('先選一個分類'); return false; }
  const at = nowAt();
  const e = { id: newId(), type: d.type, amount, ...(d.type === 'in' ? { cat: '收入', sub: d.cat } : { cat: d.cat, sub: d.sub }), name: d.name.trim(), at: d.date || at };
  if (d.cur !== 'TWD') { e.fx = { cur: d.cur, amt: +d.amount }; saveFx({ last: d.cur }); }
  if (d.date) e.manual = true; // 補記只有日期，沒有時間，也不拿來學習推薦
  if (!setEntries([...db.entries, e])) return false;
  closeSheet(null, $('#entry'), true); showMonth();
  toast(`已記下 ${e.sub || e.cat} ${money(amount)}`, () => { if (setEntries(db.entries.filter(x => x.id !== e.id))) showMonth(); });
  return true;
}

/* ---------- 月份 ---------- */
const monthHead = () => `<header class="mhead"><h1><button data-a="months" aria-haspopup="dialog">${month.slice(0, 4)} 年 ${+month.slice(5)} 月${ic('caret-down')}</button></h1><div class="slot"><button class="out-btn" data-a="exports" aria-label="匯出">${ic('export')}</button><div class="seg mini"><i></i>${[['cat', '分類'], ['each', '單筆']].map(([k, t]) => `<button data-a="mode" data-v="${k}" aria-pressed="${k === statMode}">${t}</button>`).join('')}</div></div></header>`;
const tone = n => n > 0 ? 'in' : n < 0 ? 'out' : '';
// 大數字放在會滑動的頁面外面：月份是盈餘，統計是支出，左右滑時數字留在原位跟著跑。
function duoView() {
  const t = totals(db.entries.filter(e => monthOf(e) === month)); nets = [t.net, -t.out];
  return `${monthHead()}<section class="net"><strong></strong></section><div class="panes"><div class="pane mon">${monthView()}</div><div class="pane sta">${statsView()}</div><div class="pane each">${statMode === 'each' ? eachView() : ''}</div><button class="peek" data-a="peek" aria-label="統計"></button></div>`;
}
function monthView() {
  const list = db.entries.filter(e => monthOf(e) === month), today = nowAt().slice(0, 10);
  const nets = {};
  for (const e of list) nets[dayOf(e)] = (nets[dayOf(e)] || 0) + (e.type === 'in' ? e.amount : -e.amount);
  const ds = list.filter(e => dayOf(e) === day).sort((a, b) => a.at < b.at ? 1 : -1);
  let cells = '<span></span>'.repeat((firstWeekday(month) + 6) % 7);
  for (let i = 1; i <= daysIn(month); i++) {
    const k = `${month}-${pad(i)}`, s = nets[k], none = s === undefined;
    const text = none ? '' : Math.abs(s) >= 1e5 ? Math.round(Math.abs(s) / 1e4) + '萬' : plain(s);
    cells += `<button data-a="day" data-d="${k}" aria-pressed="${k === day}" class="${k === today ? 'today' : ''}" aria-label="${i}日 ${none ? '' : signed(s)}"><b>${i}</b><small class="${tone(s)}">${text}</small></button>`;
  }
  return `<div class="cal">${[...WEEK].map(w => `<em>${w}</em>`).join('')}${cells}</div>
  ${day ? `<section class="dayl"><div class="h"><h2>${+day.slice(5, 7)} 月 ${+day.slice(8)} 日</h2></div>
    ${ds.length ? ds.map(rowView).join('') : '<p class="hint">沒有紀錄</p>'}</section>` : ''}`;
}
function rowView(e) {
  const where = e.cat + (e.sub ? '・' + e.sub : ''), title = e.name || e.sub || e.cat;
  const small = title === where ? '' : e.name ? where : e.cat;
  return `<div class="swipe" data-k="${esc(e.id)}" data-id="${esc(e.id)}"><span class="under ed">${ic('pencil-simple')}修改</span><button class="under rm" data-a="delrow" tabindex="-1" aria-label="刪除 ${esc(title)}">${ic('trash')}刪除</button>
    <div class="item" tabindex="0" role="group" aria-label="${esc(title)} ${money(e.amount)}，按 Enter 修改">${disc(iconOf(e.cat, e.sub), colorOf(e.cat, e.sub))}<span>${esc(title)}<small>${esc([small, e.fx && fxText(e.fx)].filter(Boolean).join('\u2002'))}</small></span><b class="${e.type}">${plain(e.amount)}<small>${timeOf(e)}</small></b></div></div>`;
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
  pan = ev.isPrimary && ev.target.closest('#view') && !ev.target.closest('.swipe') ? { x: ev.clientX, y: ev.clientY, on: false } : null;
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
  pan.now = Math.max(0, pan.cur - 1, Math.min(2, pan.cur + 1, p)); setPos(pan.now); dragNet(pan.now);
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
      if (ev.type !== 'pointerup') return;
      const b = ev.target.closest('button'); if (b) { b.click(); muteUntil = performance.now() + 120; return; } // 不等 click，有時候不會來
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
  return `<section class="bands">${groups.length ? groups.map(g => { const c = catColor(g.cat), p = g.sum / t.out, n = Math.round(p * 100), open = openCat === g.cat;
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
  $('.each').style.setProperty('--aw', Math.max(0, ...[...document.querySelectorAll('.card b')].map(b => b.offsetWidth)) + 'px');
}
// 金額從上次看到的數字跑到新的數字；手指拖著時跟著手指走。
let nets = [0, 0], shown = null, tweenId = 0;
function showNet(v) { const e = $('.net strong'); shown = Math.round(v); e.textContent = signed(shown); e.className = shown < 0 ? 'out' : 'in'; }
function dragNet(x) { tweenId++; showNet(nets[0] + (nets[1] - nets[0]) * Math.min(1, x)); }
function tweenNet() {
  const from = shown, to = nets[tab === 'month' ? 0 : 1], id = ++tweenId, t0 = performance.now();
  if (calm.matches || from === null || from === to) return showNet(to);
  const step = now => {
    if (id !== tweenId) return;
    const p = Math.max(0, Math.min(1, (now - t0) / 450));
    showNet(from + (to - from) * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  step(t0);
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
  const opts = out ? db.cats.flatMap(c => [[c.name, ''], ...c.subs.map(x => [c.name, x])]) : Object.keys(INCOME).map(x => ['收入', x]);
  if (!opts.some(o => o[0] === e.cat && o[1] === (e.sub || ''))) opts.unshift([e.cat, e.sub || '']);
  s.innerHTML = `<form method="dialog"><header>${disc(iconOf(e.cat, e.sub), colorOf(e.cat, e.sub))}<h2>修改</h2><button type="button" class="close" data-s="no" aria-label="取消">${ic('x')}</button></header>
    <div class="big ${out ? 'out' : 'in'}"><input name="amount" inputmode="numeric" aria-label="金額" value="${e.amount}"></div>
    <label><span>分類</span><select name="cat">${opts.map(o => `<option value="${esc(JSON.stringify(o))}" ${o[0] === e.cat && o[1] === (e.sub || '') ? 'selected' : ''}>${esc(out ? o[0] + (o[1] ? '・' + o[1] : '') : o[1] || '未分類')}</option>`).join('')}</select></label>
    ${e.fx ? `<label><span>原幣</span><input readonly tabindex="-1" value="${esc(fxText(e.fx))}"></label>` : ''}
    <label><span>名稱</span><input name="name" maxlength="60" autocomplete="off" value="${esc(e.name)}"></label>
    <label><span>日期</span><input name="date" type="date" value="${dayOf(e)}"></label>
    <label><span>時間</span><input name="time" type="time" value="${timeOf(e)}"></label>
    <button type="button" class="save" data-s="ok">儲存</button></form>`;
  const sel = $('select', s); // 換分類時，標頭的圖示跟著換
  sel.onchange = () => { const [c, x] = JSON.parse(sel.value); $('.disc', s).outerHTML = disc(iconOf(c, x), colorOf(c, x)); };
  s.onclick = ev => {
    if (s.dataset.closing) return;
    const b = ev.target.closest('[data-s]'), a = b && b.dataset.s; if (a === 'no') return closeSheet();
    const f = $('form', s).elements;
    if (a === 'ok') {
      const amount = parseAmount(f.amount.value), date = f.date.value, time = f.time.value.slice(0, 5);
      if (!amount) return toast('金額要是大於 0 的整數');
      if (!/^\d{4}-\d\d-\d\d$/.test(date)) return toast('請選日期');
      const n = { ...e, amount, name: f.name.value.trim() };
      [n.cat, n.sub] = JSON.parse(f.cat.value); if (n.cat !== e.cat || n.sub !== (e.sub || '')) delete n.was;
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
function showPicked(m) {
  if (m === month) return;
  const x = m > month ? 40 : -40, t = nowAt(); month = m; day = t.startsWith(month) ? t.slice(0, 10) : null; openCat = null;
  fadeBands(render); $('.each').scrollTop = 0; anim($('.cards'), [{ opacity: 0 }, { opacity: 1 }], 240);
  enter(document.querySelectorAll('.cal,.mhead h1'), [{ opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: 'none' }], 0);
  enter(document.querySelectorAll('.dayl .swipe'), RISE);
}
// 選月份：沒有紀錄的月份顏色淡一點，但一樣能選。
function monthSheet(year) {
  const s = $('#sheet'), now = nowAt().slice(0, 7), has = new Set(db.entries.map(monthOf));
  document.body.append($('#toast')); s.onclick = null;
  s.innerHTML = `<div class="months"><header><button data-a="year" data-v="${+year - 1}" aria-label="前一年">${ic('caret-left')}</button><h2>${year} 年</h2><button data-a="year" data-v="${+year + 1}" aria-label="後一年">${ic('caret-right')}</button></header>
    <div>${Array.from({ length: 12 }, (_, i) => { const m = `${year}-${pad(i + 1)}`; return `<button data-a="pickmonth" data-v="${m}" aria-pressed="${m === month}" class="${has.has(m) ? '' : 'none'} ${m === now ? 'today' : ''}">${i + 1} 月</button>`; }).join('')}</div></div>`;
  if (!s.open) openSheet();
}
function exportSheet() {
  const s = $('#sheet'), now = nowAt().slice(0, 7);
  const months = [...new Set([now, ...db.entries.map(monthOf)])].sort().reverse();
  const years = [...new Set(months.map(m => m.slice(0, 4)))];
  const row = (title, under, btns) => `<section><div><h3>${title}</h3>${under}</div>${btns}</section>`;
  const csv = k => `<button data-a="copy" data-k="${k}">複製</button><button class="pri" data-a="share" data-k="${k}">CSV</button>`;
  document.body.append($('#toast')); s.onclick = null;
  s.innerHTML = `<div class="exports"><header><h2>匯出</h2><button class="close" data-a="closesheet" aria-label="關閉">${ic('x')}</button></header>
    ${row('每筆明細', `<select id="exm" aria-label="明細範圍">${months.map(m => `<option value="${m}" ${m === month ? 'selected' : ''}>${m.slice(0, 4)} 年 ${+m.slice(5)} 月</option>`).join('')}${years.map(y => `<option value="${y}">${y} 整年</option>`).join('')}</select>`, csv('detail'))}
    ${row('年度總表', `<select id="exy" aria-label="總表年份">${years.map(y => `<option value="${y}" ${y === month.slice(0, 4) ? 'selected' : ''}>${y} 年</option>`).join('')}</select>`, csv('year'))}
    ${row('全部資料', `<p>${money(db.entries.length)} 筆</p>`, '<button data-a="restore">還原</button><button class="pri" data-a="backup">備份</button>')}
    ${syncRow()}
    <input id="bak" type="file" hidden></div>`;
  if (!s.open) openSheet();
}
function makeCSV(k) {
  return k === 'year' ? { text: yearCSV(db.entries, db.cats, $('#exy').value), name: `ledger-summary-${$('#exy').value}.csv` }
    : { text: detailCSV(db.entries, $('#exm').value), name: `ledger-${$('#exm').value}.csv` };
}
const share = k => { const { text, name } = makeCSV(k); return send(new File(['\ufeff' + text], name, { type: 'text/csv' })); }; // BOM 讓 Excel 正確顯示中文
// 備份用純文字檔，各種分享目的地都收得下。
const backup = () => send(new File([JSON.stringify({ ledger: 1, ...db })], `ledger-backup-${nowAt().slice(0, 10)}.txt`, { type: 'text/plain' }));
async function restore(file) {
  let list;
  try { list = readBackup(await file.text()); } catch { toast('這不是記帳的備份檔'); return; }
  const n = addMissing(list); if (n < 0) return;
  render(); exportSheet(); toast(n ? `已還原 ${n} 筆` : '都已經在這裡了');
}
// 只加不蓋，重複還原也不會多出來。沒存成功回傳 -1。
function addMissing(list) {
  const have = new Set(db.entries.map(e => e.id)), add = list.filter(e => !have.has(e.id));
  return add.length && !setEntries([...db.entries, ...add]) ? -1 : add.length;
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
  type: b => { const { amount, name, date, cur } = draft; if (b.dataset.v === draft.type) return; draft = { ...freshDraft(b.dataset.v, date), amount, name, cur }; document.body.classList.add('retone'); updateAdd(); setTimeout(() => document.body.classList.remove('retone'), 300); },
  cleardate: () => { draft.date = null; updateAdd(); },
  cat: b => {
    const c = b.dataset.c, shut = draft.open === c;
    if (draft.type === 'in') { Object.assign(draft, { cat: c, touched: true }); return updateAdd(); }
    Object.assign(draft, { cat: c, sub: draft.cat === c ? draft.sub || (shut ? '' : bestSub(c)) : bestSub(c), touched: true, open: shut ? null : c }); updateAdd();
  },
  sub: b => { draft.sub = draft.sub === b.dataset.s ? '' : b.dataset.s; draft.touched = true; updateAdd(); },
  key: b => {
    const k = b.dataset.v, v = k === '.' ? (draft.amount || '0') + '.' : (draft.amount + k).replace(/^0+(?!\.)/, '');
    if (/^\d{0,9}(\.\d{0,2})?$/.test(v)) draft.amount = v; showAmount();
  },
  cur: b => { if (b.dataset.v !== draft.cur) setCur(b.dataset.v); },
  del: () => { draft.amount = draft.amount.slice(0, -1); showAmount(); },
  pull: () => save(), // 平常看不到也點不到；給鍵盤和螢幕報讀用
  pickmonth: b => { showPicked(b.dataset.v); closeSheet(); },
  day: b => { if (day === b.dataset.d) return; day = b.dataset.d; render(); enter(document.querySelectorAll('.dayl .swipe,.dayl .hint'), RISE); },
  shut: () => closeEntry(),
  mode: b => { if (b.dataset.v !== statMode) slideTo('stats', b.dataset.v); },
  peek: () => slideTo('stats'),
  delrow: b => removeEntry(b.closest('.swipe').dataset.id),
  group: b => { openCat = openCat === b.dataset.c ? null : b.dataset.c; folds('group', openCat); },
  months: () => monthSheet(month.slice(0, 4)),
  year: b => monthSheet(b.dataset.v),
  exports: () => exportSheet(),
  closesheet: () => closeSheet(),
  share: b => share(b.dataset.k),
  syncon: b => turnOn(b), showkey: () => keySheet(), keyin: () => keyInput(), keyok: b => restoreKey(b),
  copykey: async () => { try { await navigator.clipboard.writeText(showKey(sync.key)); toast('已複製'); } catch { toast('沒有複製成功'); } },
  backup, restore: () => $('#bak').click(),
  copy: async b => { try { await navigator.clipboard.writeText(makeCSV(b.dataset.k).text); toast('已複製'); } catch { toast('沒有複製成功，請改用匯出 CSV'); } },
};
document.addEventListener('click', ev => {
  if (ev.target.closest('#plus')) return openEntry(day && day !== nowAt().slice(0, 10) ? day : null); // 選了別天就記在那天，只有日期
  const b = ev.target.closest('#view [data-a],dialog:not([data-closing]) [data-a]');
  if (!b) return;
  $('#toast').classList.remove('on'); // 開始下一步就收起提示，不擋住上方按鈕
  acts[b.dataset.a](b);
});
document.addEventListener('input', ev => {
  if (ev.target.id === 'name') draft.name = ev.target.value;
});
document.addEventListener('change', ev => {
  if (ev.target.id === 'curs') setCur(ev.target.value);
  if (ev.target.id === 'bak' && ev.target.files[0]) restore(ev.target.files[0]); });
document.addEventListener('keydown', ev => {
  if (!$('dialog[open]') && /^Arrow(Left|Right)$/.test(ev.key)) return goPage(Math.max(0, Math.min(2, page() + (ev.key === 'ArrowRight' ? 1 : -1))));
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
  loadRates();
  if ($('#sheet').open) return;
  const now = nowAt().slice(0, 10); // 隔天再打開時，回到今天
  if (now !== today) { today = now; month = now.slice(0, 7); day = now; render(); }
  if ($('#entry').open && !draft.amount && !draft.touched && !draft.name && !draft.date) { draft = freshDraft(draft.type); updateAdd(); }
});

$('#plus').innerHTML = ic('plus');
load();
month = nowAt().slice(0, 7); day = nowAt().slice(0, 10);
render();
if (broken) toast('讀不到原本的資料，已停止寫入');
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
  // 新版裝好就換上：剛打開時直接換，已經在用了就等離開畫面再換。
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; if (performance.now() < 4000 && !$('dialog[open]')) location.reload(); else renew = true; });
}
loadRates();
resumeBackup();
