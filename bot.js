const { Bot, InlineKeyboard } = require("grammy");

const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
  console.error("BOT_TOKEN not set");
  process.exit(1);
}

const bot = new Bot(BOT_TOKEN);

bot.command("start", async (ctx) => {
  const kb = new InlineKeyboard().webApp(
    "📝 Подать заявку",
    "http://localhost:3000" // ПОКА локально
  );

  await ctx.reply(
    "Добро пожаловать!\n\nНажмите кнопку ниже, чтобы подать заявку на сервер:",
    { reply_markup: kb }
  );
});

bot.start();
console.log("Bot started");
