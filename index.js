import { createServer } from 'node:http';
import { MongoClient } from 'mongodb';
import { Bot } from './bot.js';
import { Writer } from './ai.js';
import { Login } from './login.js';
import { X } from './x.js';

const env = process.env;
const missing = ['X_CLIENT_ID', 'X_CLIENT_SECRET', 'MONGO_URL'].filter((k) => !env[k]);
const site = env.SITE_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${env.PORT || 3000}`);
let login;
let running = false;
let stopping = false;

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (r, code, text) => {
  r.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  r.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>AntiDexscreener</title><body style="font:600 20px/1.5 system-ui;margin:15vh auto;max-width:520px;padding:0 20px">${esc(text)}`);
};
createServer(async (q, r) => {
  const u = new URL(q.url, site);
  try {
    if (u.pathname === '/api/health') {
      r.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return r.end(JSON.stringify({ ok: true, running, missing, replies: env.ANTHROPIC_API_KEY ? 'claude' : 'lines' }));
    }
    if (login && u.pathname === `/connect/${login.door}`) { r.writeHead(302, { location: await login.start(), 'cache-control': 'no-store' }); return r.end(); }
    if (login && u.pathname === '/callback') {
      if (!u.searchParams.get('code')) return page(r, 400, 'X did not connect the account. Open the connect page again.');
      const me = await login.finish({ code: u.searchParams.get('code'), state: u.searchParams.get('state') });
      page(r, 200, `@${me.username} is connected. You can close this page.`);
      return run();
    }
    page(r, 404, 'Tag @antidexscreener under any pay dex comment on X.');
  } catch (e) { console.error(u.pathname.startsWith('/connect') ? 'connect' : u.pathname, e.message); page(r, 400, e.message); }
}).listen(env.PORT || 3000);

const loop = (name, ms, job) => {
  let wait = ms;
  const turn = async () => {
    if (stopping) return;
    try { await job(); wait = ms; } catch (e) {
      wait = Math.min(Math.max(wait * 2, 30_000), 900_000);
      if (e.resetAt) wait = Math.max(wait, e.resetAt - Date.now());
      console.error(name, e.message);
    }
    setTimeout(turn, wait);
  };
  turn();
};

let db;
async function run() {
  const me = await login.who();
  if (running || !me) return;
  running = true;
  const writer = env.ANTHROPIC_API_KEY ? new Writer({ key: env.ANTHROPIC_API_KEY, model: env.CLAUDE_MODEL, base: env.ANTHROPIC_BASE_URL }) : null;
  const bot = new Bot({ writer, x: new X({ token: login.token, base: env.X_API_BASE }), me, db, settings: { ...(env.DAILY_USD && { dailyUsd: Number(env.DAILY_USD) }) } });
  await bot.prepare();
  console.log(`Running as @${me.username}, replies from ${writer ? writer.model : 'lines.js'}`);
  loop('mentions', 20_000, () => bot.readMentions());
  loop('watches', 15_000, () => bot.checkWatches());
  loop('sending', 3_000, () => bot.send());
}

if (missing.length) console.log(`Waiting for ${missing.join(', ')}. Nothing is sent until they are set.`);
else {
  db = (await new MongoClient(env.MONGO_URL).connect()).db(env.DATABASE_NAME || 'antidex');
  login = new Login({ db, clientId: env.X_CLIENT_ID, clientSecret: env.X_CLIENT_SECRET, callback: `${site}/callback`, handle: env.BOT_HANDLE || 'antidexscreener', base: env.X_API_BASE, authorize: env.X_AUTHORIZE_URL });
  console.log(`Callback address for the X app: ${site}/callback`);
  if (!(await login.who())) console.log(`Connect the bot account here, and keep this address private: ${site}/connect/${login.door}`);
  await run();
}
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { stopping = true; setTimeout(() => process.exit(0), 5000); });
