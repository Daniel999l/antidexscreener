export const SHUT = [
  'Shut it. Nobody here is paying for a banner.',
  'Pay it yourself if you love it that much.',
  'Another one asking a team to burn money on a logo. Shut it.',
  'The chart works without the payment. Go look at it.',
  'You found the token without it. Think about that and shut it.',
  'That money can build something. A paid profile builds nothing. Shut it.',
  'Your bags are not going up because of a header image. Shut it.',
  'Wrong reply section. The team is busy building.',
  'Imagine typing this and pressing post. Shut it.',
  'The answer is no. It was no yesterday too.',
  'Send your own card details then. No? Then shut it.',
  'Ask about the product next time. This one is shut.',
  'A profile picture on a chart site is not a roadmap. Shut it.',
  'Tell your group chat we said no.',
  'You are doing free sales work for a chart site. Shut it.',
  'Somebody had to say it. Shut it.',
  'Read the pinned post, use the product, leave the invoice alone.',
  'If a paid logo is your whole thesis, sell.',
  'We checked. The token still trades without it. Shut it.',
  'This comment has been heard, judged and ignored.',
  'Buy the token or do not. Stop shopping with the team money.',
  'Copy and paste comment, copy and paste answer. Shut it.',
  'The chart is free to read. Keep it that way and shut it.',
  'Every token has one of you in the replies. Shut it.',
];

const s = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const started = (name, n, hours) => n
  ? `On it. Already found ${s(n, 'pay dex comment', 'pay dex comments')} under ${name} from the last week. Watching for the next ${hours} hours. Tag me under any of them and I will answer it.`
  : `On it. Watching the replies under ${name} for the next ${hours} hours. Tag me under any pay dex comment and I will answer it.`;
export const update = (name, n) => `${s(n, 'person has', 'people have')} told ${name} to pay dex so far. All of them can shut it.`;
export const ended = (name, n) => n
  ? `Watch over. ${s(n, 'pay dex comment', 'pay dex comments')} under ${name}, and the team paid nothing. Tag me with watch to go again.`
  : `Watch over. Not one pay dex comment under ${name}. Good community. Tag me with watch to go again.`;
export const stopped = (name) => `Done watching ${name}. Tag me with watch when you need me.`;
