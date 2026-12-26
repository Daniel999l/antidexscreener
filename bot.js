import { asksForDex, clean, command } from './detect.js';
import * as lines from './lines.js';

const HOUR = 3_600_000;
export const PRICE = { read: 0.005, user: 0.01, reply: 0.01 };
const newest = (a, b) => (!a || BigInt(b) > BigInt(a) ? b : a);

export class Bot {
  constructor({ x, db, me, writer = null, log = console.log, now = Date.now, settings = {} }) {
    Object.assign(this, { x, me, writer, log, now });
    this.set = { dailyUsd: 50, watchHours: 24, updateHours: 3, callsPerPerson: 15, callsPerThread: 8, autoPerThread: 40, watches: 200, ...settings };
    this.state = db.collection('state');
    this.outbox = db.collection('outbox');
    this.watches = db.collection('watches');
    this.found = db.collection('found');
    this.spend = db.collection('spend');
    this.quiet = db.collection('quiet');
  }

  async prepare() {
    await Promise.all([
      this.outbox.createIndex({ status: 1, after: 1 }), this.outbox.createIndex({ caller: 1, at: 1 }), this.outbox.createIndex({ thread: 1, at: 1 }),
      this.watches.createIndex({ live: 1, checkAt: 1 }), this.found.createIndex({ watch: 1 }),
    ]);
    await this.state.updateOne({ _id: 'mentions' }, { $setOnInsert: { from: new Date(this.now()).toISOString() } }, { upsert: true });
  }

  day = () => new Date(this.now()).toISOString().slice(0, 10);
  spent = async () => (await this.spend.findOne({ _id: this.day() }))?.usd ?? 0;
  charge = (usd) => usd && this.spend.updateOne({ _id: this.day() }, { $inc: { usd } }, { upsert: true });
  // Reads are billed per item returned, so room for the largest possible page is checked first.
  affords = async (usd) => (await this.spent()) + usd <= this.set.dailyUsd;

  // The id makes each answer unique: queueing it again changes nothing.
  async queue(id, to, text, extra = {}) {
    const r = await this.outbox.updateOne({ _id: id }, { $setOnInsert: { to, text, status: 'queued', after: 0, at: this.now(), ...extra } }, { upsert: true });
    return r.upsertedCount === 1;
  }

  async readMentions() {
    if (!(await this.affords(2.5))) return;
    const { since, from } = await this.state.findOne({ _id: 'mentions' });
    const posts = [];
    let next;
    let top = since;
    do {
      const page = await this.x.mentions(this.me.id, { ...(since ? { since_id: since } : { start_time: from }), ...(next && { pagination_token: next }) });
      const users = new Map((page.includes?.users ?? []).map((u) => [u.id, u.username]));
      const parents = new Map((page.includes?.tweets ?? []).map((t) => [t.id, t]));
      await this.charge((page.data?.length ?? 0) * PRICE.read + parents.size * PRICE.read + users.size * PRICE.user);
      for (const p of page.data ?? []) {
        const ref = p.referenced_tweets?.find((r) => r.type === 'replied_to');
        posts.push({ ...p, username: users.get(p.author_id), parent: ref && parents.get(ref.id) });
        top = newest(top, p.id);
      }
      next = page.meta?.next_token;
    } while (next && posts.length < 500 && (await this.affords(2.5)));
    for (const p of posts.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))) await this.answer(p);
    if (top && top !== since) await this.state.updateOne({ _id: 'mentions' }, { $set: { since: top } });
  }

  async answer(p) {
    if (p.author_id === this.me.id) return;
    const what = command(p.text, this.me.username);
    if (what === 'watch') return this.watch(p);
    if (what === 'stop') return this.stop(p);
    if (p.parent && asksForDex(p.text) && (await this.direct(p))) return;
    if (!p.parent || [this.me.id, p.author_id].includes(p.parent.author_id) || !asksForDex(p.parent.text)) return;
    // Replies under a post that tags the bot carry its handle without anyone calling it, and a post being watched is never the one to answer.
    if (p.parent.id === p.conversation_id && p.parent.text.toLowerCase().includes(`@${this.me.username.toLowerCase()}`)) return;
    if (await this.watches.findOne({ user: p.parent.author_id, live: true, until: { $gt: this.now() } })) return;
    const recent = { at: { $gt: this.now() - 24 * HOUR } };
    const [byPerson, inThread] = await Promise.all([
      this.outbox.countDocuments({ caller: p.author_id, ...recent }), this.outbox.countDocuments({ thread: p.conversation_id, ...recent })]);
    if (byPerson >= this.set.callsPerPerson || inThread >= this.set.callsPerThread) return;
    // Keyed by the comment, so ten people tagging the bot under it still get one answer.
    await this.queue(`shut:${p.parent.id}`, p.id, await this.line(), { about: clean(p.parent.text), caller: p.author_id, thread: p.conversation_id });
  }

  // Replies under a post that tags the bot carry its handle too. While that post's author has a watch on, those are answered directly.
  async direct(p) {
    if (p.parent.author_id === p.author_id || !(await this.watches.findOne({ user: p.parent.author_id, live: true, until: { $gt: this.now() } }))) return false;
    if ((await this.state.findOne({ _id: 'direct' }))?.blockedUntil > this.now() || (await this.quiet.findOne({ _id: p.author_id }))) return true;
    const day = { at: { $gt: this.now() - 24 * HOUR } };
    if ((await this.outbox.countDocuments({ target: p.author_id, ...day })) || (await this.outbox.countDocuments({ thread: p.conversation_id, target: { $exists: true }, ...day })) >= this.set.autoPerThread) return true;
    await this.queue(`shut:${p.id}`, p.id, await this.line(), { about: clean(p.text), target: p.author_id, thread: p.conversation_id });
    return true;
  }

  async line() {
    const used = new Set((await this.outbox.find({ thread: { $exists: true } }).sort({ at: -1 }).limit(12).toArray()).map((o) => o.text));
    const fresh = lines.SHUT.filter((t) => !used.has(t));
    return fresh[Math.floor(Math.random() * fresh.length)];
  }

  // Written when it is sent, so a comment tagged by many people is only written once. A rate limited answer keeps its words.
  async words(o) {
    if (!this.writer || !o.about || o.written) return o.text;
    const recent = (await this.outbox.find({ about: { $exists: true }, status: 'sent' }).sort({ at: -1 }).limit(8).toArray()).map((s) => s.text);
    const { text, usd } = await this.writer.write(o.about, recent);
    if (usd) await this.charge(usd);
    if (!text || recent.includes(text)) return o.text;
    await this.outbox.updateOne({ _id: o._id }, { $set: { text, written: true } });
    return text;
  }

  async watch(p) {
    if (!p.username) return;
    if (await this.watches.findOne({ user: p.author_id, live: true, _id: { $ne: p.id } })) return;
    if ((await this.watches.countDocuments({ live: true })) >= this.set.watches) return this.log('no room for another watch', p.username);
    await this.watches.updateOne({ _id: p.id }, { $setOnInsert: {
      user: p.author_id, name: p.username, live: true, until: this.now() + this.set.watchHours * HOUR, checkAt: 0, since: null, told: 0, toldAt: 0 } }, { upsert: true });
  }

  async stop(p) {
    const w = await this.watches.findOneAndUpdate({ user: p.author_id, live: true }, { $set: { live: false } });
    if (w) await this.queue(`stop:${w._id}`, p.id, lines.stopped(w.name));
    else await this.quiet.updateOne({ _id: p.author_id }, { $setOnInsert: { at: this.now() } }, { upsert: true });
  }

  async checkWatches() {
    for (const w of await this.watches.find({ live: true, checkAt: { $lte: this.now() } }).limit(50).toArray()) {
      if (!(await this.affords(0.5))) return;
      const page = await this.x.search({
        query: `to:${w.name} (dex OR dexscreener OR "dex screener") -from:${w.name} -from:${this.me.username} -is:retweet`,
        ...(w.since ? { since_id: w.since } : { start_time: new Date(this.now() - 6.9 * 24 * HOUR).toISOString() }),
      });
      await this.charge((page.data?.length ?? 0) * PRICE.read);
      let since = w.since;
      for (const t of page.data ?? []) {
        since = newest(since, t.id);
        if (asksForDex(t.text)) await this.found.updateOne({ _id: t.id }, { $setOnInsert: { watch: w._id, author: t.author_id } }, { upsert: true });
      }
      const n = await this.found.countDocuments({ watch: w._id });
      const people = (await this.found.distinct('author', { watch: w._id })).length;
      const first = w.toldAt === 0;
      const over = this.now() >= w.until;
      const due = n > w.told && this.now() - w.toldAt >= this.set.updateHours * HOUR;
      if (first) await this.queue(`watch:${w._id}`, w._id, lines.started(w.name, n, this.set.watchHours));
      else if (over) await this.queue(`over:${w._id}`, w._id, lines.ended(w.name, n));
      else if (due) await this.queue(`count:${w._id}:${n}`, w._id, lines.update(w.name, people));
      await this.watches.updateOne({ _id: w._id }, { $set: {
        since, checkAt: this.now() + 5 * 60_000, ...(over && !first && { live: false }), ...((first || due) && { told: n, toldAt: this.now() }) } });
    }
  }

  async send() {
    for (let i = 0; i < 20 && (await this.affords(PRICE.reply)); i += 1) {
      const o = await this.outbox.findOneAndUpdate({ status: 'queued', after: { $lte: this.now() } }, { $set: { status: 'sending' } }, { sort: { at: 1 } });
      if (!o) return;
      const mark = (set) => this.outbox.updateOne({ _id: o._id }, { $set: set });
      try {
        const text = await this.words(o);
        const post = await this.x.reply(o.to, text);
        await Promise.all([mark({ status: 'sent', post, text }), this.charge(PRICE.reply)]);
        this.log(`answered ${o._id}${text === o.text ? '' : ' with Claude'}`);
      } catch (e) {
        if (e.status === 429) { await mark({ status: 'queued', after: e.resetAt ?? this.now() + 60_000 }); return; }
        // A timeout or a 5xx may have posted it. Repeating it could double post, so it is left.
        await mark({ status: e.status >= 400 && e.status < 500 ? 'refused' : 'unknown', error: e.message });
        this.log(`not answered ${o._id}`, e.message);
        if (e.status === 403 && o.target) {
          await this.state.updateOne({ _id: 'direct' }, { $set: { blockedUntil: this.now() + 12 * HOUR } }, { upsert: true });
          // Neither was posted, so a later tag under the same comment can still be answered.
          await this.outbox.deleteMany({ $or: [{ _id: o._id }, { status: 'queued', target: { $exists: true } }] });
          this.log('X refuses direct answers, only tags are answered for the next 12 hours');
        }
        if (e.status === 401) throw e;
      }
    }
  }
}
