const { Bot, InlineKeyboard } = require("grammy");

const BOT_TOKEN = process.env.BOT_TOKEN;
const WEBAPP_URL = process.env.WEBAPP_URL; // https://tg-mc-apply145.pages.dev/

if (!BOT_TOKEN) {
  console.error("BOT_TOKEN not set");
  process.exit(1);
}
if (!WEBAPP_URL) {
  console.error("WEBAPP_URL not set");
  process.exit(1);
}

const bot = new Bot(BOT_TOKEN);

bot.command("start", async (ctx) => {
  const kb = new InlineKeyboard().webApp("📝 Подать заявку", WEBAPP_URL);
  await ctx.reply(
    "Добро пожаловать!\n\nНажмите кнопку ниже, чтобы подать заявку на сервер:",
    { reply_markup: kb }
  );
});

// На всякий случай — чтобы бот не падал молча
bot.catch((err) => console.error("Bot error:", err));

bot.start();
console.log("Bot started");
