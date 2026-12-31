'use strict';
// 純計算，不碰畫面，方便測試。
const DEFAULT_CATS = [
  { name: '飲食', icon: '🍚', subs: ['早餐', '午餐', '晚餐', '點心', '飲料'] },
  { name: '交通', icon: '🚇', subs: ['捷運', '火車', '單車'] },
  { name: '生活', icon: '🏠', subs: ['日常用品', '剪髮', '房租'] },
  { name: '購物', icon: '🛍️', subs: ['衣服', '電子產品'] },
  { name: '娛樂', icon: '🎬', subs: ['電影', '展覽', '夜店'] },
  { name: '運動', icon: '💪', subs: ['健身房', '乳清'] },
  { name: '訂閱', icon: '🔁', subs: ['軟體', '服務'] },
  { name: '旅行', icon: '✈️', subs: ['機票', '訂住宿', 'eSIM'] },
  { name: '醫療', icon: '💊', subs: ['掛號費', '藥品'] },
];
const pad = n => String(n).padStart(2, '0');
// 存當地時間字串而不是 UTC：出國記的帳會留在當天，不會因換時區跑到別天。
const localStamp = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const dayOf = e => e.at.slice(0, 10);
const monthOf = e => e.at.slice(0, 7);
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
  ['飲食', '飲料', 15, .8], ['交通', '捷運', 8.5, .6], ['交通', '捷運', 18, .6], ['娛樂', '夜店', 24, .6],
  ['生活', '日常用品', 20, .4],
];
// 相近時段、近期、同為平日或假日的紀錄分數較高。
function suggest(entries, cats, now, n = 4) {
  const score = new Map(), h = hourOf(now), today = utcDay(now), we = isWeekend(now);
  const near = t => { let d = Math.abs(t - h) % 24; d = Math.min(d, 24 - d); return Math.exp(-d * d / 4.5); };
  const add = (c, s, v) => { const k = JSON.stringify([c, s]); score.set(k, (score.get(k) || 0) + v); };
  for (const [c, s, t, w] of PRIORS) add(c, s, w * near(t) + w * .01);
  for (const e of entries) {
    if (e.type !== 'out' || e.manual) continue;
    const age = today - utcDay(e.at);
    if (age < 0 || age > 120) continue;
    add(e.cat, e.sub || '', near(hourOf(e.at)) * Math.pow(.5, age / 30) * (isWeekend(e.at) === we ? 1 : .6));
  }
  const ok = (c, s) => { const k = cats.find(x => x.name === c); return k && (!s || k.subs.includes(s)); };
  return [...score].map(([k, v]) => [...JSON.parse(k), v]).filter(([c, s]) => ok(c, s))
    .sort((a, b) => b[2] - a[2]).slice(0, n).map(([cat, sub]) => ({ cat, sub }));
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
    ...l.map(e => [dayOf(e), e.at.slice(11, 16), e.type === 'in' ? '收入' : '支出', e.cat, e.sub, e.name, e.amount])]);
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
if (typeof module !== 'undefined') module.exports = { DEFAULT_CATS, localStamp, suggest, totals, byCategory, detailCSV, yearCSV, shiftMonth, daysIn, firstWeekday };
