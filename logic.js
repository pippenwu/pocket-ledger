'use strict';
// 純計算，不碰畫面，方便測試。
const DEFAULT_CATS = [
  { name: '飲食', icon: 'fork-knife', subs: ['早餐', '午餐', '晚餐', '宵夜', '點心', '飲料'] },
  { name: '生活', icon: 'house-line', subs: ['日常用品', '剪髮', '房租', '掛號費', '藥品'] },
  { name: '成長', icon: 'plant', subs: ['健身房', '乳清', 'AI 訂閱', '課程', '書籍', '保養品'] },
  { name: '娛樂', icon: 'popcorn', subs: ['電影', '展覽', '夜店', '遊戲'] },
  { name: '購物', icon: 'shopping-bag', subs: ['衣服', '電子產品'] },
  { name: '交通', icon: 'car-profile', subs: ['捷運', '公車', '火車', '高鐵', '單車'] },
  { name: '旅行', icon: 'suitcase-rolling', subs: ['機票', '訂住宿', 'eSIM'] },
];
// 分類顏色取自午夜藍、焦茶、象牙白三個色系。綠和紅留給收入和支出，分類不要用。
const INK = '#31271e';
const CAT_COLORS = { 生活: '#252c36', 飲食: '#a98a63', 購物: '#66758a', 交通: '#31271e', 成長: '#cdbb95', 訂閱: '#94a0ae', 運動: '#6e5844', 旅行: '#46566b', 醫療: '#bba588', 娛樂: '#8c7444' };
const SPARE_COLORS = ['#7d6a55', '#55657a', '#b7a47f', '#7f8c9c', '#4a3b2e'];
const catColor = n => CAT_COLORS[n] || SPARE_COLORS[[...n].reduce((a, c) => a + c.codePointAt(0), 0) % SPARE_COLORS.length];
// 底色淺用深字，底色深用淺字：挑對比較高的那個。
const lum = h => [1, 3, 5].reduce((a, i, k) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return a + [.2126, .7152, .0722][k] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); }, 0);
const textOn = h => (lum('#f6f1e6') + .05) / (lum(h) + .05) > (lum(h) + .05) / (lum(INK) + .05) ? '#f6f1e6' : INK;
// 要改分類時（新分類的顏色加在 CAT_COLORS）：上面的預設改成最新的樣子（給新安裝用），同時在這裡「往後加」一筆（給已經在用的手機用）。
// 已經發布的項目不可修改或刪除，手機靠 catsV 記得做到第幾筆。帳目不會被刪除，改名時會跟著改。
//   { add: '寵物' }  { add: '寵物', sub: '飼料' }  { remove: '旅行' }  { remove: '旅行', sub: 'eSIM' }
//   { rename: '生活', to: '居家' }  { rename: '生活', sub: '剪髮', to: '理髮' }
//   { move: '運動', to: '成長' }  { move: '訂閱', sub: '軟體', to: '成長', as: 'AI 訂閱' }  移到別的分類，帳目用 was 記住原本的分類，日後可以還原
//   { restore: '運動' }  把 was 記著這個分類的帳目還原（分類和細項要另外 add 或 move 回來）
//   { order: [['飲食', '早餐', '午餐'], ['交通']] }  排順序，沒列到的排在後面
const CAT_CHANGES = [
  { add: '飲食', sub: '宵夜' }, { add: '交通', sub: '公車' }, { add: '交通', sub: '高鐵' }, { add: '購物', sub: '保養品' },
  { add: '娛樂', sub: '遊戲' }, { add: '學習', sub: '課程' }, { add: '學習', sub: '書籍' },
  // 10 類併成 6 類
  { move: '運動', to: '成長' }, { move: '訂閱', sub: '軟體', to: '成長', as: 'AI 訂閱' }, { move: '訂閱', to: '成長' }, { remove: '成長', sub: '服務' },
  { move: '學習', to: '成長' }, { move: '購物', sub: '保養品', to: '成長' }, { move: '醫療', to: '生活' }, { move: '娛樂', to: '購物' },
  { order: [['飲食', '早餐', '午餐', '晚餐', '宵夜', '點心', '飲料'], ['交通', '捷運', '公車', '火車', '高鐵', '單車'], ['生活', '日常用品', '剪髮', '房租', '掛號費', '藥品'],
    ['成長', '健身房', '乳清', 'AI 訂閱', '課程', '書籍', '保養品'], ['購物', '衣服', '電子產品', '電影', '展覽', '夜店', '遊戲'], ['旅行', '機票', '訂住宿', 'eSIM']] },
  // 娛樂獨立回來
  { restore: '娛樂' }, { move: '購物', sub: '電影', to: '娛樂' }, { move: '購物', sub: '展覽', to: '娛樂' }, { move: '購物', sub: '夜店', to: '娛樂' }, { move: '購物', sub: '遊戲', to: '娛樂' },
  { order: [['飲食'], ['交通'], ['生活'], ['成長'], ['購物'], ['娛樂', '電影', '展覽', '夜店', '遊戲'], ['旅行']] },
  { order: [['飲食'], ['生活'], ['成長'], ['娛樂'], ['購物'], ['交通'], ['旅行']] },
];
function applyCatChanges(db, changes) {
  const from = db.catsV || 0;
  if (from >= changes.length) return db;
  let cats = structuredClone(db.cats), entries = db.entries;
  const sortBy = (list, key, want) => { const at = x => { const i = want.indexOf(key(x)); return i < 0 ? want.length : i; }; return [...list].sort((a, b) => at(a) - at(b)); };
  for (const c of changes.slice(from)) {
    if (c.order) {
      cats = sortBy(cats, x => x.name, c.order.map(o => o[0]));
      for (const [n, ...subs] of c.order) { const k = cats.find(x => x.name === n); if (k && subs.length) k.subs = sortBy(k.subs, x => x, subs); }
      continue;
    }
    if (c.restore) {
      entries = entries.map(e => { if (!e.was || e.was[0] !== c.restore) return e; const { was, ...x } = e; return { ...x, cat: was[0], sub: was[1] }; });
      continue;
    }
    if (c.move) {
      const src = cats.find(x => x.name === c.move), hit = s => !c.sub || s === c.sub, as = s => c.sub && c.as || s;
      if (src) {
        let dst = cats.find(x => x.name === c.to); if (!dst) cats.push(dst = { name: c.to, subs: [] });
        dst.subs = [...new Set([...dst.subs, ...src.subs.filter(hit).map(as)])];
        if (c.sub) src.subs = src.subs.filter(s => s !== c.sub); else cats = cats.filter(x => x !== src);
      }
      entries = entries.map(e => e.type === 'out' && e.cat === c.move && hit(e.sub || '') ? { ...e, cat: c.to, sub: as(e.sub || ''), was: e.was || [e.cat, e.sub || ''] } : e);
      continue;
    }
    const name = c.add || c.remove || c.rename, cat = cats.find(x => x.name === name);
    if (c.add) {
      if (!cat) cats.push({ name, subs: c.sub ? [c.sub] : [] });
      else if (c.sub && !cat.subs.includes(c.sub)) cat.subs.push(c.sub);
    } else if (c.remove) {
      if (!c.sub) cats = cats.filter(x => x.name !== name);
      else if (cat) cat.subs = cat.subs.filter(s => s !== c.sub);
    } else if (c.sub) {
      if (cat) cat.subs = [...new Set(cat.subs.map(s => s === c.sub ? c.to : s))];
      entries = entries.map(e => e.type === 'out' && e.cat === name && e.sub === c.sub ? { ...e, sub: c.to } : e);
    } else {
      const other = cats.find(x => x.name === c.to);
      if (cat && other) { other.subs = [...new Set([...other.subs, ...cat.subs])]; cats = cats.filter(x => x !== cat); } else if (cat) cat.name = c.to;
      entries = entries.map(e => e.type === 'out' && e.cat === name ? { ...e, cat: c.to } : e);
    }
  }
  return { ...db, cats, entries, catsV: changes.length };
}
// 依名稱猜圖示，由上往下第一個符合的為準；自己新增的分類和細項也適用，猜不到才用標籤圖示。
const ICON_WORDS = [
  [/^成長/, 'plant'],
  [/宵夜|消夜/, 'moon-stars'], [/高鐵/, 'train-simple'], [/保養|化妝/, 'hand-soap'], [/^課程/, 'chalkboard-teacher'],
  [/^飲食|餐廳|聚餐/, 'fork-knife'], [/早餐|早午餐|麵包/, 'bread'], [/午餐|便當/, 'bowl-food'], [/晚餐|火鍋|拉麵/, 'bowl-steam'],
  [/點心|零食|餅乾/, 'cookie'], [/蛋糕|甜點/, 'cake'], [/冰/, 'ice-cream'], [/水果/, 'orange-slice'], [/菜/, 'carrot'], [/酒/, 'wine'], [/飲料|咖啡|茶/, 'coffee'],
  [/^交通|開車|停車|租車/, 'car-profile'], [/捷運|地鐵/, 'subway'], [/火車|台鐵/, 'train'], [/單車|腳踏車|自行車|bike/i, 'bicycle'], [/公車|客運|巴士/, 'bus'], [/計程車|uber|taxi/i, 'taxi'], [/機車/, 'motorcycle'], [/加油|油錢/, 'gas-pump'],
  [/^生活/, 'house-line'], [/日常|日用|雜貨/, 'basket'], [/剪髮|理髮|美髮/, 'scissors'], [/房租|租金/, 'key'], [/水費/, 'drop'], [/電費/, 'lightbulb'], [/網路|wifi/i, 'wifi-high'], [/電話|手機|電信/, 'phone'], [/洗衣/, 'washing-machine'], [/家具/, 'couch'], [/維修|修理/, 'wrench'],
  [/^購物/, 'shopping-bag'], [/衣|服飾|褲/, 't-shirt'], [/鞋/, 'sneaker'], [/包包/, 'handbag'], [/電子|3c/i, 'devices'], [/電腦/, 'laptop'], [/超市|超商|便利商店/, 'shopping-cart'],
  [/^娛樂/, 'popcorn'], [/電影/, 'film-slate'], [/展|美術|博物/, 'palette'], [/夜店|派對/, 'disco-ball'], [/演唱會|音樂/, 'music-notes'], [/ktv|唱歌/i, 'microphone-stage'], [/遊戲/, 'game-controller'], [/書/, 'book-open'], [/門票/, 'ticket'],
  [/^運動/, 'person-simple-run'], [/健身|重訓/, 'barbell'], [/乳清|蛋白/, 'jar-label'], [/球/, 'basketball'], [/游泳/, 'person-simple-swim'], [/登山|爬山/, 'mountains'],
  [/^訂閱/, 'repeat'], [/軟體|app/i, 'app-window'], [/^服務|雲端/, 'cloud'], [/影音|netflix/i, 'television-simple'], [/ai|claude|gpt/i, 'robot'],
  [/^旅行|旅遊/, 'suitcase-rolling'], [/機票/, 'airplane-tilt'], [/住宿|飯店|旅館/, 'bed'], [/e?sim/i, 'sim-card'], [/行程/, 'map-trifold'],
  [/^醫療|保健/, 'first-aid-kit'], [/掛號|醫院|診所|看醫生/, 'hospital'], [/藥/, 'pill'], [/牙/, 'tooth'], [/眼/, 'eye'],
  [/寵物|飼料/, 'paw-print'], [/狗/, 'dog'], [/貓/, 'cat'], [/小孩|育兒/, 'baby'], [/學|課/, 'graduation-cap'], [/禮/, 'gift'], [/保險/, 'shield-check'], [/稅|帳單/, 'receipt'], [/捐/, 'heart'], [/投資|存/, 'piggy-bank'], [/手續費/, 'percent'],
];
const guessIcon = n => (ICON_WORDS.find(([r]) => r.test(n)) || [])[1];
const pad = n => String(n).padStart(2, '0');
// 存當地時間字串而不是 UTC：出國記的帳會留在當天，不會因換時區跑到別天。
const localStamp = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const dayOf = e => e.at.slice(0, 10);
const monthOf = e => e.at.slice(0, 7);
// 補記的帳不知道實際時間。舊版會填入補記當下的時間，一樣不顯示。
const timeOf = e => e.manual ? '' : e.at.slice(11, 16);
const hourOf = at => +at.slice(11, 13) + +at.slice(14, 16) / 60;
const utcDay = at => Date.UTC(+at.slice(0, 4), +at.slice(5, 7) - 1, +at.slice(8, 10)) / 864e5;
const isWeekend = at => [0, 6].includes(new Date(utcDay(at) * 864e5).getUTCDay());
function shiftMonth(m, n) {
  const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
const daysIn = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const firstWeekday = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 1)).getUTCDay();

// 還沒有紀錄時的起始猜測：[分類, 細項, 最可能的鐘點, 權重]
const PRIORS = [
  ['飲食', '早餐', 8, 1], ['飲食', '午餐', 12.5, 1], ['飲食', '晚餐', 19, 1], ['飲食', '點心', 15.5, .7],
  ['飲食', '飲料', 15, .8], ['交通', '捷運', 8.5, .6], ['交通', '捷運', 18, .6], ['飲食', '宵夜', 23.5, 1], ['娛樂', '夜店', 24, .6],
  ['生活', '日常用品', 20, .4],
];
// 相近時段、近期、同為平日或假日的紀錄分數較高。
function suggest(entries, cats, now, n = 4) {
  const score = new Map(), h = hourOf(now), today = utcDay(now), we = isWeekend(now);
  const near = t => { let d = Math.abs(t - h) % 24; d = Math.min(d, 24 - d); return Math.exp(-d * d / 4.5); };
  const add = (c, s, v) => { const k = JSON.stringify([c, s]); score.set(k, (score.get(k) || 0) + v); };
  for (const [c, s, t, w] of PRIORS) add(c, s, w * near(t) + w * .01);
  for (const e of entries) {
    if (e.type !== 'out' || e.manual || e.mock) continue;
    const age = today - utcDay(e.at);
    if (age < 0 || age > 120) continue;
    add(e.cat, e.sub || '', near(hourOf(e.at)) * Math.pow(.5, age / 30) * (isWeekend(e.at) === we ? 1 : .6));
  }
  const ok = (c, s) => { const k = cats.find(x => x.name === c); return k && (!s || k.subs.includes(s)); };
  return [...score].map(([k, v]) => [...JSON.parse(k), v]).filter(([c, s]) => ok(c, s))
    .sort((a, b) => b[2] - a[2]).slice(0, n).map(([cat, sub, score]) => ({ cat, sub, score }));
}
function totals(list) {
  let inc = 0, out = 0;
  for (const e of list) e.type === 'in' ? inc += e.amount : out += e.amount;
  return { inc, out, net: inc - out };
}
function byCategory(list) {
  const m = new Map();
  for (const e of list) {
    if (e.type !== 'out') continue;
    if (!m.has(e.cat)) m.set(e.cat, { cat: e.cat, sum: 0, subs: new Map() });
    const g = m.get(e.cat); g.sum += e.amount;
    g.subs.set(e.sub || '未分細項', (g.subs.get(e.sub || '未分細項') || 0) + e.amount);
  }
  return [...m.values()].sort((a, b) => b.sum - a.sum);
}
const cell = v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const toCSV = rows => rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
function detailCSV(entries, prefix) {
  const l = entries.filter(e => e.at.startsWith(prefix)).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
  return toCSV([['日期', '時間', '類型', '分類', '細項', '名稱', '金額'],
    ...l.map(e => [dayOf(e), timeOf(e), e.type === 'in' ? '收入' : '支出', e.cat, e.sub, e.name, e.amount])]);
}
// 年度總表：一列一個分類、一欄一個月。
function yearCSV(entries, cats, year) {
  const l = entries.filter(e => e.at.startsWith(year + '-'));
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`);
  const per = months.map(m => l.filter(e => monthOf(e) === m));
  const names = [...new Set([...cats.map(c => c.name), ...l.filter(e => e.type === 'out').map(e => e.cat)])];
  const row = (label, f) => { const v = per.map(f); return [label, ...v, v.reduce((a, b) => a + b, 0)]; };
  return toCSV([['分類', ...months.map((_, i) => `${i + 1}月`), '合計'],
    ...names.map(n => row(n, p => totals(p.filter(e => e.type === 'out' && e.cat === n)).out)),
    row('支出合計', p => totals(p).out), row('收入', p => totals(p).inc), row('盈餘', p => totals(p).net)]);
}
if (typeof module !== 'undefined') module.exports = { DEFAULT_CATS, applyCatChanges, localStamp, suggest, totals, byCategory, detailCSV, yearCSV, shiftMonth, daysIn, firstWeekday };

// 範例資料：這個月和前三個月，盈餘有正有負，每個分類和細項都會出現；只到現在為止，不會有未來的紀錄。
function mockEntries(cats, now) {
  const PRICE = { 早餐: 65, 午餐: 120, 晚餐: 180, 點心: 70, 飲料: 60, 宵夜: 110, 捷運: 30, 公車: 15, 單車: 20, 火車: 240, 高鐵: 1490, 日常用品: 320, 剪髮: 600, 房租: 12000, 衣服: 1280, 電子產品: 2490, 保養品: 680, 電影: 330, 展覽: 380, 夜店: 700, 遊戲: 890, 健身房: 1288, 乳清: 1450, 'AI 訂閱': 650, 機票: 7800, 訂住宿: 3200, eSIM: 350, 掛號費: 200, 藥品: 260, 課程: 1800, 書籍: 420 };
  const HOUR = { 早餐: 8, 午餐: 12, 晚餐: 19, 點心: 15, 飲料: 15, 宵夜: 23, 夜店: 23, 電影: 20 };
  const DAILY = ['早餐', '午餐', '晚餐', '捷運'], INCOME = [30000, 52000, 18000, 45000]; // 由舊到新
  const list = [];
  let seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const add = (date, hour, e) => {
    const at = `${date}T${pad(hour)}:${pad(Math.floor(rnd() * 60))}:00`;
    if (at <= now) list.push({ id: 'mock' + list.length, name: '', ...e, at, mock: true });
  };
  const all = cats.flatMap(c => (c.subs.length ? c.subs : ['']).map(s => [c.name, s]));
  for (let m = 0; m < 4; m++) {
    const ym = shiftMonth(now.slice(0, 7), m - 3), days = daysIn(ym);
    const spend = (d, [cat, sub]) => add(`${ym}-${pad(d)}`, HOUR[sub] || 10 + Math.floor(rnd() * 9), { type: 'out', cat, sub, amount: Math.round((PRICE[sub] || 300) * (sub === '房租' ? 1 : .8 + rnd() * .4)) });
    all.forEach((x, i) => {
      if (DAILY.includes(x[1])) { for (let d = 1; d <= days; d++) if (rnd() < .6) spend(d, x); }
      else if (x[1] === '房租') spend(1, x);
      else if (x[1] === '飲料') { for (let d = 2; d <= days; d += 3) spend(d, x); }
      else if ((i + m) % 2 === 0) spend(1 + Math.floor(rnd() * days), x);
    });
    add(`${ym}-05`, 10, { type: 'in', cat: '收入', sub: '', name: '', amount: INCOME[m] });
  }
  return list;
}
