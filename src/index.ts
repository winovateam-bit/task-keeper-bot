import { Bot, webhookCallback } from "grammy";

export interface Env {
  BOT_TOKEN: string;
  REMINDERS: KVNamespace;
}

const TZ_OFFSET_MS = 5 * 60 * 60 * 1000; // Pakistan, UTC+5

type Reminder = { id: string; chatId: number; text: string; dueAt: number };

const keyFor = (chatId: number, id: string) => `rem:${chatId}:${id}`;

function parseAdd(input: string): { dueAt: number; text: string } | null {
  const m = input.match(/^(\d{1,2}):(\d{2})\s+(.+)$/s);
  if (!m) return null;
  const hh = Number(m[1]), mm = Number(m[2]);
  if (hh > 23 || mm > 59) return null;

  const now = Date.now();
  const local = new Date(now + TZ_OFFSET_MS);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  let dueAt = midnight + (hh * 60 + mm) * 60_000 - TZ_OFFSET_MS;
  if (dueAt <= now) dueAt += 24 * 60 * 60 * 1000; // already passed → tomorrow
  return { dueAt, text: m[3].trim() };
}

function fmtTime(dueAt: number): string {
  const d = new Date(dueAt + TZ_OFFSET_MS);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

async function listFor(env: Env, chatId: number): Promise<Reminder[]> {
  const { keys } = await env.REMINDERS.list({ prefix: `rem:${chatId}:` });
  const items: Reminder[] = [];
  for (const k of keys) {
    const r = await env.REMINDERS.get<Reminder>(k.name, "json");
    if (r) items.push(r);
  }
  return items.sort((a, b) => a.dueAt - b.dueAt);
}

function createBot(env: Env): Bot {
  const bot = new Bot(env.BOT_TOKEN);

  bot.command("start", (ctx) =>
    ctx.reply(
      "Task Keeper ready.\n\n" +
        "/add 18:00 call the client\n" +
        "/list — your open reminders\n" +
        "/done 2 — clear reminder #2"
    )
  );

  bot.command("add", async (ctx) => {
    const parsed = parseAdd(ctx.match ?? "");
    if (!parsed) return ctx.reply("Format: /add HH:MM what to do\nExample: /add 18:00 call the client");

    const chatId = ctx.chat.id;
    const id = crypto.randomUUID().slice(0, 8);
    const reminder: Reminder = { id, chatId, text: parsed.text, dueAt: parsed.dueAt };
    await env.REMINDERS.put(keyFor(chatId, id), JSON.stringify(reminder));
    return ctx.reply(`Saved — I'll ping you at ${fmtTime(parsed.dueAt)}.`);
  });

  bot.command("list", async (ctx) => {
    const items = await listFor(env, ctx.chat.id);
    if (!items.length) return ctx.reply("Nothing pending.");
    const lines = items.map((r, i) => `${i + 1}. ${fmtTime(r.dueAt)} — ${r.text}`);
    return ctx.reply(lines.join("\n"));
  });

  bot.command("done", async (ctx) => {
    const n = Number((ctx.match ?? "").trim());
    const items = await listFor(env, ctx.chat.id);
    if (!n || n < 1 || n > items.length) return ctx.reply("Usage: /done 2  (number from /list)");
    const target = items[n - 1];
    await env.REMINDERS.delete(keyFor(ctx.chat.id, target.id));
    return ctx.reply(`Done: ${target.text}`);
  });

  return bot;
}

export default {
  async fetch(req: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    return webhookCallback(createBot(env), "cloudflare-mod")(req);
  },

  async scheduled(_c: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    const bot = new Bot(env.BOT_TOKEN);
    const now = Date.now();
    const { keys } = await env.REMINDERS.list({ prefix: "rem:" });
    for (const k of keys) {
      const r = await env.REMINDERS.get<Reminder>(k.name, "json");
      if (!r || r.dueAt > now) continue;
      await bot.api.sendMessage(r.chatId, `⏰ ${r.text}`);
      await env.REMINDERS.delete(k.name);
    }
  },
};