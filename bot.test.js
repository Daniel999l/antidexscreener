import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { MongoClient } from 'mongodb';
import { tidy, Writer } from './ai.js';
import { Bot } from './bot.js';
import { asksForDex, command } from './detect.js';
import { SHUT } from './lines.js';
import { Login } from './login.js';
import { X } from './x.js';

test('tells asking from everything else', () => {
  for (const t of ['pay dex', 'Dev pay for dexscreener pls', 'DEX paid?', 'wen dex', 'when is dex', 'dex not paid 👎', 'dex when', 'did the dev pay dex yet', 'update dexscreener ser', '@proj Pay the dex', 'has team paid for dex?', 'is dex paid?', 'dexscreener paid yet?'])
    assert.ok(asksForDex(t), t);
  for (const t of ['dex is paid', 'Dex paid ✅', "don't pay dex", 'never pay for dexscreener', 'great product', 'I trade on a dex', 'stop asking them to pay dex', 'chart on dexscreener looks good', 'why would anyone pay dex', 'Every launch gets the same bots in the replies telling the dev to pay dex.', 'they keep asking us to pay dex', 'I got told to pay for dexscreener again'])
    assert.ok(!asksForDex(t), t);
  assert.equal(command('@a @bot watch', 'bot'), 'watch');
  assert.equal(command('gm @Bot Stop', 'bot'), 'stop');
  assert.equal(command('@bot', 'bot'), 'call');
  assert.equal(command('gm fam v2 is out @bot watch\n\nmore text', 'bot'), 'watch');
  assert.equal(command('@dev @bot watch this go to zero', 'bot'), 'call');
  assert.equal(command('@dev @bot stop asking', 'bot'), 'call');
});

test('every line fits in a post', () => { for (const t of SHUT) assert.ok(t.length <= 280 && !/:/.test(t)); });

let asked = [], turn = 0, account = 'antidexscreener';
let client, server, base, db, bot, clock, inbox, searchHits, sent, fail;
before(async () => {
  client = await new MongoClient(process.env.TEST_MONGO_URL || 'mongodb://127.0.0.1:27017').connect();
  server = createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x');
    let body = ''; for await (const c of q) body += c;
    const say = (code, o, h = {}) => { r.writeHead(code, h); r.end(JSON.stringify(o)); };
    const since = u.searchParams.get('since_id') ?? '0';
    if (u.pathname.endsWith('/oauth2/token')) {
      const f = new URLSearchParams(body); asked.push(Object.fromEntries(f));
      if (f.get('grant_type') === 'refresh_token' && f.get('refresh_token') !== `r${turn}`) return say(400, { error: 'invalid_request' });
      turn += 1; return say(200, { access_token: `a${turn}`, refresh_token: `r${turn}`, expires_in: 7200 });
    }
    if (u.pathname.endsWith('/users/me')) return say(200, { data: { id: '1', username: account } });
    if (u.pathname.endsWith('/mentions')) {
      const data = inbox.filter((t) => BigInt(t.id) > BigInt(since));
      return say(200, { data, includes: { users: data.map((t) => ({ id: t.author_id, username: `user${t.author_id}` })), tweets: data.filter((t) => t.parent).map((t) => t.parent) }, meta: {} });
    }
    if (u.pathname.endsWith('/search/recent')) return say(200, { data: searchHits.filter((t) => BigInt(t.id) > BigInt(since)), meta: {} });
    if (fail) { const f = fail; fail = null; return say(f, { title: 'no' }, f === 429 ? { 'x-rate-limit-reset': String(clock / 1000 + 60) } : {}); }
    const b = JSON.parse(body); sent.push({ to: b.reply.in_reply_to_tweet_id, text: b.text }); say(201, { data: { id: String(9000 + sent.length) } });
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await db?.dropDatabase(); await client.close(); server.close(); });
beforeEach(async () => {
  await db?.dropDatabase(); db = client.db(`antidex_test_${process.pid}_${Math.random().toString(36).slice(2)}`);
  clock = 1_800_000_000_000; inbox = []; searchHits = []; sent = []; fail = null; bot = make();
  await bot.prepare();
});
const make = (settings) => new Bot({ x: new X({ base, token: async () => 'token' }), db, me: { id: '1', username: 'bot' }, log() {}, now: () => clock, settings });
const tag = (id, author, text, parent, thread = 'T') => ({ id: String(id), author_id: String(author), text, conversation_id: thread, ...(parent && { parent, referenced_tweets: [{ type: 'replied_to', id: parent.id }] }) });
const run = async (b = bot) => { await b.readMentions(); await b.checkWatches(); await b.send(); };

test('answers whoever tagged it under a pay dex comment, once per comment', async () => {
  const bad = { id: '50', author_id: '7', text: 'pay dex' };
  inbox = [tag(100, 5, '@bot', bad), tag(101, 6, '@bot get him', bad), tag(102, 5, '@bot', { id: '51', author_id: '7', text: 'nice chart' }), tag(103, 5, '@bot lol', { id: '52', author_id: '1', text: 'pay dex' })];
  await run(); await run();
  assert.deepEqual(sent.map((s) => s.to), ['100']);
});

test('two copies running together still answer once', async () => {
  inbox = Array.from({ length: 6 }, (_, i) => tag(100 + i, 20 + i, '@bot', { id: String(50 + i), author_id: '7', text: 'wen dex' }));
  await Promise.all([run(bot), run(make())]); await run();
  assert.equal(sent.length, 6); assert.equal(new Set(sent.map((s) => s.to)).size, 6);
});

test('a watch starts, reports, and ends after a day', async () => {
  searchHits = [{ id: '40', author_id: '8', text: 'pay dex' }, { id: '41', author_id: '9', text: 'love it' }];
  inbox = [tag(100, 5, '@bot watch')];
  await run(); assert.match(sent[0].text, /found 1 pay dex comment under user5/);
  searchHits.push({ id: '200', author_id: '8', text: 'dex paid?' }, { id: '201', author_id: '10', text: 'when dex' });
  clock += 10 * 60_000; await run(); assert.equal(sent.length, 1, 'too early for an update');
  clock += 4 * 3_600_000; await run();
  assert.equal(sent.length, 2); assert.match(sent[1].text, /2 people have told user5/);
  clock += 4 * 3_600_000; await run(); assert.equal(sent.length, 2, 'nothing new to report');
});

test('the watch closes itself and stop closes it early', async () => {
  inbox = [tag(100, 5, '@bot watch'), tag(101, 6, '@bot watch')];
  await run(); assert.equal(sent.length, 2);
  inbox.push(tag(102, 6, '@bot stop')); clock += 60_000; await run();
  assert.match(sent.at(-1).text, /Done watching user6/);
  clock += 24 * 3_600_000; await run(); await run();
  assert.equal(sent.filter((s) => /Watch over/.test(s.text)).length, 1);
  assert.equal(await db.collection('watches').countDocuments({ live: true }), 0);
});

test('rate limits wait, unclear failures are never repeated', async () => {
  inbox = [tag(100, 5, '@bot', { id: '50', author_id: '7', text: 'pay dex' })];
  fail = 429; await run(); assert.equal(sent.length, 0);
  clock += 61_000; await run(); assert.equal(sent.length, 1);
  inbox.push(tag(110, 5, '@bot', { id: '60', author_id: '7', text: 'pay dex' }));
  fail = 503; await run(); await run(); assert.equal(sent.length, 1);
});

test('stops at the daily budget and goes on the next day', async () => {
  const b = make({ dailyUsd: 3 });
  await b.charge(2.995); inbox = [tag(100, 5, '@bot', { id: '50', author_id: '7', text: 'pay dex' })];
  await run(b); assert.equal(sent.length, 0);
  clock += 24 * 3_600_000; await run(b); assert.equal(sent.length, 1);
});

test('one person or one thread cannot be flooded', async () => {
  inbox = Array.from({ length: 30 }, (_, i) => tag(100 + i, 5, '@bot', { id: String(50 + i), author_id: '7', text: 'pay dex' }, i % 2 ? 'A' : 'B'));
  await run(); await run(); assert.equal(sent.length, 15);
});

const devPost = { id: '90', author_id: '5', text: 'v2 is live @bot watch' };
test('under a watched post, pay dex comments are answered directly, once per person', async () => {
  inbox = [tag(90, 5, devPost.text, null, '90')]; await run(); sent.length = 0;
  inbox.push(tag(100, 7, '@user5 @bot pay dex', devPost, '90'), tag(101, 7, '@user5 @bot dex when', devPost, '90'), tag(102, 8, '@user5 @bot great work', devPost, '90'), tag(103, 9, '@user5 @bot wen dex', devPost, '90'));
  await run(); assert.deepEqual(sent.map((s) => s.to), ['100', '103']);
  inbox.push(tag(110, 10, '@user5 @bot stop', devPost, '90')); await run();
  inbox.push(tag(111, 10, '@user5 @bot pay dex', devPost, '90')); await run();
  assert.equal(sent.length, 2, 'people who said stop are left alone');
});

test('nobody is answered directly without a watch', async () => {
  inbox = [tag(100, 7, '@user5 @bot pay dex', { id: '90', author_id: '5', text: 'hi @bot' }, '90')];
  await run(); assert.equal(sent.length, 0);
});

test('when X refuses direct answers they stop, and tagging still works', async () => {
  inbox = [tag(90, 5, devPost.text, null, '90')]; await run(); sent.length = 0;
  inbox.push(tag(100, 7, '@user5 @bot pay dex', devPost, '90'), tag(101, 8, '@user5 @bot pay dex', devPost, '90'));
  fail = 403; await run(); await run(); assert.equal(sent.length, 0);
  inbox.push(tag(120, 11, '@bot', { id: '100', author_id: '7', text: '@user5 @bot pay dex' }, 'Z')); await run();
  assert.deepEqual(sent.map((s) => s.to), ['120']);
});

const newLogin = () => new Login({ db, clientId: 'id', clientSecret: 'secret', callback: 'http://x/callback', handle: 'antidexscreener', base, now: () => clock });
test('connects, refreshes once even with many callers, and keeps the newest token', async () => {
  asked = []; turn = 0; account = 'antidexscreener';
  const login = newLogin(); const u = new URL(await login.start());
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  await assert.rejects(login.token(), /Not connected/);
  await login.finish({ code: 'c', state: u.searchParams.get('state') });
  await assert.rejects(login.finish({ code: 'c', state: u.searchParams.get('state') }), /expired/);
  assert.equal(await login.token(), 'a1');
  clock += 7_200_000;
  const all = await Promise.all([login, newLogin(), newLogin()].flatMap((l) => [l.token(), l.token(), l.token()]));
  assert.deepEqual([...new Set(all)], ['a2']);
  assert.equal(asked.filter((a) => a.grant_type === 'refresh_token').length, 1);
});

test('refuses to connect the wrong account', async () => {
  account = 'someoneelse'; const login = newLogin(); const u = new URL(await login.start());
  await assert.rejects(login.finish({ code: 'c', state: u.searchParams.get('state') }), /Switch to @antidexscreener/);
  assert.equal(await login.who(), null); account = 'antidexscreener';
});

test('Claude writes the answer once per comment, and a saved line covers every failure', async () => {
  let n = 0, say = 'You typed two words and both were wrong.', code = 200, stop = 'end_turn', last;
  const claude = createServer(async (q, r) => {
    let body = ''; for await (const c of q) body += c; last = JSON.parse(body); n += 1;
    r.writeHead(code); r.end(JSON.stringify({ stop_reason: stop, content: [{ type: 'text', text: say }], usage: { input_tokens: 400, output_tokens: 20 } }));
  });
  await new Promise((r) => claude.listen(0, r));
  const b = make(); b.writer = new Writer({ key: 'k', base: `http://127.0.0.1:${claude.address().port}`, log() {}, now: () => clock });
  const ask = (id, text = 'pay dex') => inbox.push(tag(id, 100 + id, '@bot', { id: String(id - 50), author_id: '7', text }, `T${id}`));
  try {
    const bad = { id: '40', author_id: '7', text: '@dev pay dex or im out https://t.co/x' };
    inbox = [tag(100, 5, '@bot', bad), tag(101, 6, '@bot', bad)]; await run(b);
    assert.equal(n, 1); assert.equal(sent[0].text, say); assert.equal(JSON.parse(last.messages[0].content).comment, 'pay dex or im out');
    ask(110); await run(b); assert.ok(SHUT.includes(sent[1].text), 'a repeat becomes a saved line');
    say = 'Buy $SCAM at scam.fun'; ask(120); await run(b); assert.ok(SHUT.includes(sent[2].text), 'banned words');
    say = 'Fine words here.'; stop = 'refusal'; ask(130); await run(b); assert.ok(SHUT.includes(sent[3].text), 'refusal');
    stop = 'end_turn'; code = 500; ask(140); await run(b); assert.ok(SHUT.includes(sent[4].text), 'outage');
    const calls = n; ask(150); await run(b); assert.equal(n, calls, 'rests after an outage'); assert.equal(sent.length, 6);
    clock += 61_000; code = 200; ask(160); fail = 429; await run(b); const after = n; clock += 61_000; await run(b);
    assert.equal(sent.at(-1).text, 'Fine words here.'); assert.equal(n, after, 'a rate limited answer is not written twice');
  } finally { claude.close(); }
});

test('only clean replies pass', () => {
  assert.equal(tidy('"Door is open, wen moon."'), 'Door is open, wen moon.');
  for (const t of ['', 'gm @elonmusk go away', 'visit pump.fun now', 'send $5 please', 'As an AI I will not', 'lol 😂 shut it now', 'x'.repeat(201), 'line one\nline two']) assert.equal(tidy(t), null, t);
  assert.ok(SHUT.every((t) => t.length <= 200));
});

test('a post that tags the bot, and anyone with a watch, is never told to shut it', async () => {
  const news = { id: '90', author_id: '5', text: 'When people say pay dex you tag @bot under it' };
  inbox = [tag(100, 7, '@user5 @bot interesting', news, '90'), tag(101, 8, '@user5 @bot love it', news, '90')];
  await run(); assert.equal(sent.length, 0);
  inbox.push(tag(110, 5, '@bot watch')); await run(); sent.length = 0;
  inbox.push(tag(120, 9, '@bot', { id: '95', author_id: '5', text: 'pay dex' }, 'Z')); await run(); assert.equal(sent.length, 0);
  inbox.push(tag(130, 9, '@bot', { id: '96', author_id: '7', text: '@user5 @bot pay dex' }, '90')); await run();
  assert.deepEqual(sent.map((s) => s.to), ['130']);
});
