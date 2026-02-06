const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const Database = require("better-sqlite3");

// Node 18+ обычно имеет fetch, но на всякий случай:
const fetch = global.fetch ?? ((...args) => import("node-fetch").then(({ default: f }) => f(...args)));

const app = express();
app.use(cors());
app.use(express.json());

const BOT_TOKEN = process.env.BOT_TOKEN;          // токен бота из BotFather
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;  // куда слать заявки (твой id)
const PORT = process.env.PORT || 3000;

function verifyTelegramWebAppInitData(initData, botToken) {
  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  if (!receivedHash) return { ok: false, error: "No hash in initData" };

  params.delete("hash");
  const pairs = [];
  for (const [key, value] of params.entries()) pairs.push([key, value]);
  pairs.sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculatedHash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");

  const ok = crypto.timingSafeEqual(Buffer.from(calculatedHash), Buffer.from(receivedHash));
  if (!ok) return { ok: false, error: "Bad initData signature" };

  const userJson = params.get("user");
  let user = null;
  try { user = userJson ? JSON.parse(userJson) : null; } catch {}

  return { ok: true, user, auth_date: params.get("auth_date") };
}

// База SQLite рядом с проектом
const db = new Database("data.sqlite");
db.exec(`
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  tg_user_id INTEGER NOT NULL,
  tg_username TEXT,
  tg_name TEXT,
  nickname TEXT NOT NULL,
  age INTEGER NOT NULL,
  activity TEXT NOT NULL,
  source TEXT NOT NULL
);
`);

app.get("/health", (req, res) => res.send("ok"));

app.post("/api/apply", async (req, res) => {
  try {
    const { initData, nickname, age, activity, source } = req.body || {};

    if (!BOT_TOKEN || !ADMIN_CHAT_ID) {
      return res.status(500).json({ ok: false, error: "BOT_TOKEN/ADMIN_CHAT_ID not set" });
    }
    if (!initData) return res.status(400).json({ ok: false, error: "initData required" });

    const v = verifyTelegramWebAppInitData(initData, BOT_TOKEN);
    if (!v.ok) return res.status(401).json({ ok: false, error: v.error });

    const nick = String(nickname || "").trim();
    const act = String(activity || "").trim();
    const src = String(source || "").trim();
    const years = Number(age);

    if (nick.length < 3 || nick.length > 16) return res.status(400).json({ ok: false, error: "Никнейм 3–16 символов" });
    if (!Number.isInteger(years) || years < 6 || years > 120) return res.status(400).json({ ok: false, error: "Возраст — целое число" });
    if (act.length < 5 || act.length > 500) return res.status(400).json({ ok: false, error: "Занятия: 5–500 символов" });
    if (src.length < 2 || src.length > 200) return res.status(400).json({ ok: false, error: "Источник: 2–200 символов" });

    const user = v.user || {};
    const tgUserId = user.id;
    if (!tgUserId) return res.status(400).json({ ok: false, error: "Нет данных пользователя Telegram" });

    const tgUsername = user.username ? `@${user.username}` : "";
    const tgName = [user.first_name, user.last_name].filter(Boolean).join(" ");

    const createdAt = new Date().toISOString();
    const info = db.prepare(`
      INSERT INTO applications (created_at, tg_user_id, tg_username, tg_name, nickname, age, activity, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(createdAt, tgUserId, tgUsername, tgName, nick, years, act, src);

    const text =
      `📝 Новая заявка #${info.lastInsertRowid}\n` +
      `TG: ${tgName || "Без имени"} ${tgUsername ? "(" + tgUsername + ")" : ""} [id:${tgUserId}]\n` +
      `Ник: ${nick}\n` +
      `Возраст: ${years}\n` +
      `Чем займётся: ${act}\n` +
      `Откуда узнал: ${src}\n` +
      `Время: ${createdAt}`;

    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: ADMIN_CHAT_ID, text })
    });

    res.json({ ok: true, id: info.lastInsertRowid });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
