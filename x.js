export class XError extends Error {
  constructor(status, body, resetAt) {
    super(`X answered ${status}: ${String(body).slice(0, 300)}`);
    this.status = status;
    this.resetAt = resetAt;
  }
}

export class X {
  constructor({ token, base = 'https://api.x.com', fetch = globalThis.fetch }) {
    Object.assign(this, { token, base, fetch });
  }

  async call(method, path, { query = {}, body } = {}) {
    const url = this.base + path;
    const search = new URLSearchParams(query).toString();
    const token = await this.token();
    const res = await this.fetch(search ? `${url}?${search}` : url, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    if (!res.ok) throw new XError(res.status, text, Number(res.headers.get('x-rate-limit-reset')) * 1000 || null);
    return JSON.parse(text);
  }

  me = () => this.call('GET', '/2/users/me').then((r) => r.data);

  mentions = (userId, query) => this.call('GET', `/2/users/${userId}/mentions`, { query: {
    max_results: 100, expansions: 'author_id,referenced_tweets.id', 'user.fields': 'username',
    'tweet.fields': 'author_id,created_at,conversation_id,referenced_tweets', ...query } });

  search = (query) => this.call('GET', '/2/tweets/search/recent', { query: { max_results: 100, 'tweet.fields': 'author_id,created_at', ...query } });

  reply = (to, text) => this.call('POST', '/2/tweets', { body: { text, reply: { in_reply_to_tweet_id: to } } }).then((r) => r.data.id);
}
