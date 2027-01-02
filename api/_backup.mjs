import { createHash } from 'node:crypto';

// 免費額度每月 2,000 次寫入：2 把金鑰 × 每天 30 次 × 31 天不會超過，別人也沒辦法把額度用完。
const MAX_OWNERS = 2, PER_DAY = 30, MAX_BYTES = 1_500_000, FRESH = 10_000;
const OWNERS = 'owners.json', access = 'private';
const reply = (status, body = null, type = 'text/plain') => new Response(body, { status, headers: { 'content-type': type, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });

export function makeHandler({ get, put, list }, now = () => new Date()) {
  let known = { ids: [], etag: null, at: -Infinity };
  const readJSON = async path => {
    const r = await get(path, { access, useCache: false });
    return r && r.statusCode === 200 ? { data: await new Response(r.stream).json(), etag: r.blob.etag } : null;
  };
  const write = (path, data, opts) => put(path, JSON.stringify(data), { access, contentType: 'application/json', cacheControlMaxAge: 60, ...opts });
  async function isOwner(id) {
    if (known.ids.includes(id)) return true;
    if (known.ids.length < MAX_OWNERS && now() - known.at > FRESH) await refresh(); // 不認得的金鑰不會一直去讀儲存空間
    return known.ids.includes(id);
  }
  async function refresh() {
    const r = await readJSON(OWNERS);
    known = { ids: r ? r.data.ids : [], etag: r ? r.etag : null, at: +now() };
  }
  async function join(id) {
    if (known.ids.length >= MAX_OWNERS) return false; // 名單只會變長，滿了就不用再讀
    await refresh();
    if (known.ids.includes(id)) return true;
    if (known.ids.length >= MAX_OWNERS) return false;
    await write(OWNERS, { ids: [...known.ids, id] }, known.etag ? { allowOverwrite: true, ifMatch: known.etag } : { allowOverwrite: false });
    await refresh();
    return known.ids.includes(id);
  }

  return async function handler(request) {
    const token = /^Bearer ([\w-]{43})$/.exec(request.headers.get('authorization') || '')?.[1];
    if (!token) return reply(401);
    const id = createHash('sha256').update(token).digest('hex');
    try {
      if (request.method === 'GET') {
        if (!await isOwner(id)) return reply(404);
        const { blobs } = await list({ prefix: `b/${id}/`, limit: 100 });
        const last = blobs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))[0];
        const r = last && await readJSON(last.pathname);
        return r ? reply(200, Buffer.from(r.data.body, 'base64'), 'application/octet-stream') : reply(404);
      }
      if (+request.headers.get('content-length') > MAX_BYTES) return reply(413);
      const body = Buffer.from(await request.arrayBuffer());
      if (body.length > MAX_BYTES) return reply(413);
      if (body.length < 32) return reply(400);
      if (!await isOwner(id) && !await join(id)) return reply(403);
      const day = now().toISOString().slice(0, 10), path = `b/${id}/${day.slice(8)}`;
      const old = await readJSON(path), n = old && old.data.day === day ? old.data.n : 0;
      if (n >= PER_DAY) return reply(429);
      await write(path, { day, n: n + 1, body: body.toString('base64') }, { allowOverwrite: true });
      return reply(204);
    } catch (e) {
      console.error('backup', e?.name, e?.message);
      return reply(503);
    }
  };
}
