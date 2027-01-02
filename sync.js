'use strict';
/* ---------- 自動備份 ---------- */
// 資料先在手機上用金鑰加密再送出，伺服器只存得到亂碼。沒有金鑰，誰都打不開。
// sync：{ key 金鑰, at 上次成功的時間, sent 上次送出內容的雜湊, since 從什麼時候起有還沒備份的資料 }
const SYNC = 'ledger.sync', utf8 = new TextEncoder();
let sync = {}; try { sync = JSON.parse(localStorage.getItem(SYNC)) || {}; } catch {}
const saveSync = x => { const n = { ...sync, ...x }; localStorage.setItem(SYNC, JSON.stringify(n)); sync = n; };
const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function secrets(key) {
  const base = await crypto.subtle.importKey('raw', utf8.encode(key), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const how = info => ({ name: 'HKDF', hash: 'SHA-256', salt: utf8.encode('ledger-backup-1'), info: utf8.encode(info) });
  return {
    token: b64url(await crypto.subtle.deriveBits(how('token'), base, 256)), // 只用來認人，推不回金鑰
    aes: await crypto.subtle.deriveKey(how('data'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  };
}
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
// 內容：12 位元組的 iv＋密文；解開後第一個位元組是 1 代表有壓縮。
async function seal(text, aes) {
  const raw = utf8.encode(text), zip = typeof CompressionStream === 'function', data = zip ? await through(raw, new CompressionStream('gzip')) : raw;
  const body = new Uint8Array(data.length + 1); body[0] = zip ? 1 : 0; body.set(data, 1);
  const iv = crypto.getRandomValues(new Uint8Array(12)), enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, body));
  const out = new Uint8Array(12 + enc.length); out.set(iv); out.set(enc, 12); return out;
}
async function unseal(buf, aes) {
  const b = new Uint8Array(buf), body = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, aes, b.subarray(12)));
  const data = body.subarray(1);
  return new TextDecoder().decode(body[0] ? await through(data, new DecompressionStream('gzip')) : data);
}
const call = (token, opts) => fetch('/api/backup', { ...opts, cache: 'no-store', headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(20000) });

let syncTimer, sending = null, again = false;
const syncOn = () => !!(sync.key && sync.at);
// 每次改動後等幾秒再送，連續記幾筆只送一次；送不出去就等下次打開。
function queueBackup(wait = 6000) {
  if (!syncOn()) return;
  if (!sync.since) try { saveSync({ since: Date.now() }); } catch {}
  clearTimeout(syncTimer); syncTimer = setTimeout(pushBackup, wait);
}
function pushBackup() {
  clearTimeout(syncTimer);
  if (sending) { again = true; return sending; }
  sending = doPush().catch(() => false).finally(() => { sending = null; if (again) { again = false; queueBackup(); } });
  return sending;
}
async function doPush() {
  if (!sync.key || broken || !db.entries.length) return false; // 空的帳本不送，避免蓋掉好的備份
  const text = JSON.stringify({ ledger: 1, ...db }), sent = b64url(await crypto.subtle.digest('SHA-256', utf8.encode(text)));
  if (sent === sync.sent) { if (sync.since) saveSync({ since: 0 }); return true; }
  const { token, aes } = await secrets(sync.key), body = await seal(text, aes);
  const r = await call(token, { method: 'PUT', body, keepalive: body.length < 60000 });
  if (!r.ok) return false;
  const now = text === JSON.stringify({ ledger: 1, ...db }); // 送出途中又記了新的，就還有沒備份的
  saveSync({ sent, at: Date.now(), since: now ? 0 : Date.now() });
  return true;
}
// 打開時補送上次沒送出去的；好幾天都沒成功才提醒。
async function resumeBackup() {
  if (!syncOn() || await pushBackup() || !sync.since) return;
  const days = Math.floor((Date.now() - sync.since) / 864e5);
  if (days >= 3 && navigator.onLine && !$('dialog[open]')) toast(`${days} 天沒有備份了`);
}

function syncRow() {
  const d = new Date(sync.at || 0);
  return syncOn()
    ? `<section><div><h3>自動備份</h3><p>${sync.since ? '等待中' : `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`}</p></div><button class="pri" data-a="showkey">金鑰</button></section>`
    : '<section><div><h3>自動備份</h3><p>關閉</p></div><button data-a="keyin">還原</button><button class="pri" data-a="syncon">開啟</button></section>';
}
const sheetHead = title => `<header><h2>${title}</h2><button class="close" data-a="closesheet" aria-label="關閉">${ic('x')}</button></header>`;
function keySheet() {
  const s = $('#sheet'); document.body.append($('#toast')); s.onclick = null;
  s.innerHTML = `<div class="exports vault">${sheetHead('金鑰')}<output>${showKey(sync.key)}</output><button class="save" data-a="copykey">複製</button></div>`;
  if (!s.open) openSheet();
}
function keyInput() {
  const s = $('#sheet'); document.body.append($('#toast')); s.onclick = null;
  s.innerHTML = `<div class="exports vault">${sheetHead('還原')}<textarea id="keyin" rows="2" aria-label="金鑰" placeholder="金鑰" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false"></textarea><button class="save" data-a="keyok">還原</button></div>`;
  if (!s.open) openSheet();
}
async function turnOn(b) {
  if (!db.entries.length) return toast('先記一筆再開啟');
  b.disabled = true;
  try { if (!sync.key) saveSync({ key: newKey(crypto.getRandomValues(new Uint8Array(26))) }); } catch { b.disabled = false; return toast('沒有存成功，手機空間可能不足'); }
  const ok = await pushBackup(); b.disabled = false; // 真的送出去了才算開啟；沒成功就留著同一把金鑰下次再試
  if (ok) keySheet(); else toast('沒有連上，請再試一次');
}
async function restoreKey(b) {
  const key = readKey($('#keyin').value); if (!key) return toast('金鑰不對');
  b.disabled = true;
  let list;
  try {
    const { token, aes } = await secrets(key), r = await call(token, {});
    if (r.status === 404) return toast('找不到這把金鑰的備份');
    if (!r.ok) throw new Error(r.status);
    list = readBackup(await unseal(await r.arrayBuffer(), aes));
  } catch { return toast('沒有連上，請再試一次'); } finally { b.disabled = false; }
  const n = addMissing(list); if (n < 0) return;
  try { saveSync({ key, at: Date.now(), sent: '', since: 0 }); } catch {}
  render(); exportSheet(); toast(n ? `已還原 ${n} 筆` : '都已經在這裡了'); queueBackup();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeBackup(); else if (syncOn() && sync.since) pushBackup(); });
addEventListener('online', () => { if (syncOn() && sync.since) pushBackup(); });
