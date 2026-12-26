# antidexscreener

Open source tools to end Dexscreener grifting. Devs shouldn't pay 299 just to stop "pay dex" spam. Send ideas, open PRs, build with us.

Dev [@liquidated0x](https://x.com/liquidated0x) on X

## The bot

[@antidexscreener](https://x.com/antidexscreener) answers "pay dex" comments on X.

**Under one comment.** Reply `@antidexscreener` to anyone asking a team to pay dex and the bot tells them to shut it.

**On your own posts.** Write `@antidexscreener watch` in a post. For the next 24 hours the bot answers pay dex comments under your posts that tag it, counts them and posts the total.

**To stop.** Reply `@antidexscreener stop`. This ends your watch, and it also works for anyone who wants the bot to leave them alone.

"dex paid?" and "wen dex" get an answer. "dex is paid" and "don't pay dex" do not.

Each answer is written for that comment by Claude. Without a Claude key, or when Claude takes too long, the bot uses a line from `lines.js`.

## Run your own

You need Node 22, MongoDB and an app from [console.x.com](https://console.x.com) with OAuth 2.0, read and write.

```bash
npm install
npm start
```

| Variable | |
| --- | --- |
| `X_CLIENT_ID` | From your X app |
| `X_CLIENT_SECRET` | From your X app |
| `MONGO_URL` | Your MongoDB address |
| `ANTHROPIC_API_KEY` | From your Claude Console. Leave it out to answer from `lines.js` |
| `CLAUDE_MODEL` | The model that writes. Default `claude-haiku-5-5` |
| `BOT_HANDLE` | The account the bot posts from. Default `antidexscreener` |
| `SITE_URL` | Public address of the bot. Set by itself on Railway |
| `DAILY_USD` | Most to spend on the X API in a day. Default `50` |

On the first start the log shows the callback address for your X app and a private link that connects the account.

## Add a line

The saved answers are in `lines.js`, and how Claude writes is at the top of `ai.js`. Keep them under 280 characters and open a PR.

## Tests

```bash
TEST_MONGO_URL=mongodb://127.0.0.1:27017 npm test
```

## Licence

MIT
