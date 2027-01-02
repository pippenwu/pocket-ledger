// 存放加密後的備份。內容在手機上就加密了，這裡只看得到亂碼，也拿不到金鑰。
// owners.json：誰可以用；b/<id>/<日>：每天一份，滿一個月就輪流覆蓋。
import * as store from '@vercel/blob';
import { makeHandler } from './_backup.mjs';
const handler = makeHandler(store);
export const GET = handler, PUT = handler;
