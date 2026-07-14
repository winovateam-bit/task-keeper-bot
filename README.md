# Task Keeper

A Telegram reminder bot running entirely on Cloudflare's free tier — no server, no database, no cost.

Send it a time and a task; it pings you when the time comes.

## Commands

| Command | Does |
|---|---|
| `/add 18:00 call the client` | Schedules a reminder |
| `/list` | Shows your open reminders |
| `/done 2` | Clears reminder #2 |

## How it works

- **grammY** handles the Telegram Bot API
- **Cloudflare Workers** serves the webhook — the bot only runs when a message arrives
- **Workers KV** stores reminders per chat, so state survives between messages
- **Cron Triggers** fire every minute, send anything due, and clean it up

Reminders are scoped per chat, so multiple users can each keep their own list.

## Running your own

```bash
npm install
npx wrangler kv namespace create REMINDERS   # add the id to wrangler.jsonc
npx wrangler secret put BOT_TOKEN            # token from @BotFather
npx wrangler deploy
```

Then point Telegram at your Worker:

```
https://api.telegram.org/bot<TOKEN>/setWebhook?url=<your-worker-url>
```