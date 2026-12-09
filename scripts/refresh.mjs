// 定期檢查各平台的公開網頁，並把結果寫回 data.json 的 checks 欄位。
//
// 刻意只做「安全且不會誤報」的事：
//   - 只抓平台公開首頁／申請頁，不登入、不爬案源（登入後內容通常違反服務條款）
//   - 只記錄：每個跳轉連結（官網、註冊頁、公開任務頁、登入頁）可否連線、HTTP 狀態，以及官網是否提到 PayPal
//   - 絕不自動改動報酬、難度、門檻等人工整理欄位（網頁文字太不穩定，自動改容易寫錯）
//   - 被網站擋掉（403/429/503 的 bot 防護）記為 "blocked"，不代表網站失效
//
// 用法：node scripts/refresh.mjs        （需要 Node 18+）

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const FILE = process.env.DATA_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data.json');
const TIMEOUT_MS = 15000;
const UA = 'Mozilla/5.0 (compatible; research-platform-checker/1.0; +personal-use)';

async function check(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': UA, 'accept-language': 'en' } });
    const status = res.status;
    let paypal = null;
    if (res.ok) {
      const text = (await res.text()).slice(0, 2_000_000);
      paypal = /paypal/i.test(text);
    }
    const blocked = [403, 429, 503].includes(status);
    return { reachable: res.ok ? true : blocked ? 'blocked' : false, status, paypal_mentioned: paypal };
  } catch (err) {
    return { reachable: false, status: null, paypal_mentioned: null, error: String(err.name || err) };
  } finally {
    clearTimeout(timer);
  }
}

const data = JSON.parse(await readFile(FILE, 'utf8'));
const now = new Date().toISOString();
const LINK_FIELDS = ['url', 'signup_url', 'tasks_url', 'login_url'];

// 同一個網址只抓一次
const cache = new Map();
const checkOnce = u => { if (!cache.has(u)) cache.set(u, check(u)); return cache.get(u); };

const results = await Promise.all(data.platforms.map(async p => {
  const links = {};
  await Promise.all(LINK_FIELDS.filter(f => p[f]).map(async f => {
    const { reachable, status, error, paypal_mentioned } = await checkOnce(p[f]);
    links[f] = { reachable, status, ...(error ? { error } : {}) };
    if (f === 'url') links._paypal = paypal_mentioned;
  }));
  const paypal_mentioned = links._paypal ?? null;
  delete links._paypal;
  return { p, links, paypal_mentioned };
}));

for (const { p, links, paypal_mentioned } of results) {
  p.checks = { checked_at: now, paypal_mentioned, links };
  const summary = Object.entries(links).map(([f, l]) => `${f}=${l.reachable === true ? 'ok' : l.reachable === 'blocked' ? 'blocked' : 'FAIL'}(${l.status})`).join(' ');
  console.log(`${p.id.padEnd(15)} paypal=${String(paypal_mentioned).padEnd(5)} ${summary}`);
}

// 所有連結都連不上，多半是執行環境的網路問題，不是平台的問題：不要覆蓋掉上次的有效結果。
const all = results.flatMap(({ links }) => Object.values(links));
if (all.every(l => l.reachable === false)) {
  console.error('所有連結都無法連線，疑似執行環境網路受限，不寫入 data.json。');
  process.exit(1);
}

data.updated_at = now;
await writeFile(FILE, JSON.stringify(data, null, 2) + '\n', 'utf8');
console.log('data.json 已更新。');
