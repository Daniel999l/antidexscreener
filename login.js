import { createHash, createHmac, randomBytes } from 'node:crypto';
import { X } from './x.js';

const SCOPES = 'tweet.read tweet.write users.read offline.access';
const b64 = (b) => b.toString('base64url');

// OAuth 2.0 with PKCE. X gives a new refresh token on every refresh and retires the old one, so only one process may refresh at a time.
export class Login {
  constructor({ db, clientId, clientSecret, callback, handle, base = 'https://api.x.com', authorize = 'https://x.com/i/oauth2/authorize', now = Date.now, fetch = globalThis.fetch }) {
    Object.assign(this, { clientId, clientSecret, callback, handle, base, authorize, now, fetch });
    this.tokens = db.collection('login');
    this.states = db.collection('loginStates');
    this.door = createHmac('sha256', clientSecret).update('connect page').digest('base64url').slice(0, 24);
  }

  async start() {
    const state = b64(randomBytes(24));
    const verifier = b64(randomBytes(48));
    await this.states.deleteMany({ until: { $lt: this.now() } });
    await this.states.insertOne({ _id: state, verifier, until: this.now() + 600_000 });
    return `${this.authorize}?${new URLSearchParams({ response_type: 'code', client_id: this.clientId, redirect_uri: this.callback, scope: SCOPES, state,
      code_challenge: b64(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' })}`;
  }

  async finish({ code, state }) {
    const s = await this.states.findOneAndDelete({ _id: String(state) });
    if (!s || s.until < this.now()) throw new Error('This link has expired. Open the connect page again.');
    const t = await this.ask({ grant_type: 'authorization_code', code: String(code), redirect_uri: this.callback, code_verifier: s.verifier });
    const me = await new X({ base: this.base, fetch: this.fetch, token: async () => t.access_token }).me();
    if (me.username.toLowerCase() !== this.handle.toLowerCase()) throw new Error(`You are signed in to X as @${me.username}. Switch to @${this.handle} and open the connect page again.`);
    await this.tokens.updateOne({ _id: 'x' }, { $set: { ...this.kept(t), me, lock: 0 } }, { upsert: true });
    return me;
  }

  kept = (t) => ({ access: t.access_token, refresh: t.refresh_token, until: this.now() + t.expires_in * 1000 });
  who = async () => (await this.tokens.findOne({ _id: 'x' }))?.me ?? null;

  async ask(form) {
    const r = await this.fetch(`${this.base}/2/oauth2/token`, { method: 'POST', body: new URLSearchParams(form), signal: AbortSignal.timeout(20_000),
      headers: { authorization: `Basic ${Buffer.from(`${encodeURIComponent(this.clientId)}:${encodeURIComponent(this.clientSecret)}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' } });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`X refused the login: ${body.error_description ?? body.error ?? r.status}`), { status: r.status });
    return body;
  }

  token = async () => {
    for (let tries = 0; tries < 40; tries += 1) {
      const t = await this.tokens.findOne({ _id: 'x' });
      if (!t?.refresh) throw new Error('Not connected to X yet');
      if (t.until - this.now() > 300_000) return t.access;
      const mine = await this.tokens.findOneAndUpdate({ _id: 'x', refresh: t.refresh, lock: { $lt: this.now() } }, { $set: { lock: this.now() + 60_000 } });
      if (mine) {
        try {
          const fresh = await this.ask({ grant_type: 'refresh_token', refresh_token: t.refresh });
          await this.tokens.updateOne({ _id: 'x', refresh: t.refresh }, { $set: { ...this.kept(fresh), lock: 0 } });
          return fresh.access_token;
        } catch (e) {
          await this.tokens.updateOne({ _id: 'x', refresh: t.refresh }, { $set: { lock: 0, ...(e.status === 400 && { refresh: null }) } });
          throw e;
        }
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('Could not get a login for X');
  };
}
