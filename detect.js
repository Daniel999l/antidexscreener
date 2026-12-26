const DEX = String.raw`(?:the\s+)?(?:dex\s*-?\s*screener|dex|ds)`;
const ASKS = [
  new RegExp(String.raw`\b(?:pay|paying|buy|get|update|do|fund|boost|sort)\s+(?:for\s+|ur\s+|your\s+|out\s+)?${DEX}\b`),
  new RegExp(String.raw`\b(?:when|wen|where|where's|wheres|no)\s+(?:is\s+)?(?:the\s+)?(?:paid\s+)?${DEX}\b`),
  new RegExp(String.raw`\b${DEX}\s+(?:payment\s+)?(?:when|wen|pls|plz|please|not\s+paid|isn'?t\s+paid|unpaid|update\s+(?:when|pls|please))\b`),
  new RegExp(String.raw`\b${DEX}\s+(?:is\s+)?paid\s*(?:yet\s*)?\?`),
  new RegExp(String.raw`\b(?:is|did|has|have|can|will|u|you|dev|devs|team)\b[^.!?]{0,30}\b(?:paid|pay|paying)\b[^.!?]{0,12}\b${DEX}\b`),
];
const DEFENDS = /\b(?:don'?t|do\s+not|never|no\s+need\s+to|stop|not\s+going\s+to|won'?t|refuse\s+to|instead\s+of|why\s+would\s+(?:you|anyone|they)|(?:tell|tells|telling|told|ask|asks|asking|asked|beg|begging|spam|spamming|force|forced|forcing)\s+(?:\w+\s+){0,4}to)\s+(?:\w+\s+){0,3}(?:pay|paying|buy|boost)/;

export const clean = (text) => text.toLowerCase().replace(/[’‘]/g, "'").replace(/https?:\/\/\S+/g, ' ').replace(/@\w+/g, ' ').replace(/\s+/g, ' ').trim();

export function asksForDex(text) {
  const t = clean(text);
  return !DEFENDS.test(t) && ASKS.some((r) => r.test(t));
}

export function command(text, handle) {
  const t = text.toLowerCase();
  const at = `@${handle.toLowerCase()}`;
  const after = t.slice(t.lastIndexOf(at) + at.length).trim().split('\n')[0].replace(/[.!,]+$/, '').trim();
  if (/^(?:(?:pls|please)\s+)?(?:watch|guard|protect)(?:\s+(?:us|over us|my posts|my replies|my comments|pls|please))?$/.test(after)) return 'watch';
  if (/^(?:stop|unwatch)(?:\s+(?:pls|please|it))?$/.test(after)) return 'stop';
  return 'call';
}
