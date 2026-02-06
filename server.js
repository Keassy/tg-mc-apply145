// server.js
const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const sqlite3 = require("sqlite3").verbose();

// Node 18+ обычно имеет fetch, но на всякий случай:
const fetch =
  global.fetch ??
  ((...args) => import("node-fetch").then(({ default: f }) => f(...args)));

const app = express();
app.use(cors());
app.use(express.json());

const BOT_TOKEN = process.env.BOT_TOKEN; // токен бота из BotFather
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID; // твой TG id (число)
const PORT = process.env.PORT || 3000;

// ===== Telegram WebApp initData verify =====
function verifyTelegramWebAppInitData(initData, botToken) {
  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  if (!receivedHash) return { ok: false, error: "No hash in initData" };

  params.delete("hash");

  const pairs = [];
  for (const [key, value] of params.entries()) pairs.push([key, value]);
  pairs.sort(([a], [b]) => a.localeCompare(b));

  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join("\n");

  // secret_key = HMAC_SHA256("WebAppData", bot_token)
  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();

  // calculated_hash = HMAC_SHA256(secret_key, data_check_string)
  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const ok = crypto.timingSafeEqual(
    Buffer.from(calculatedHash),
    Buffer.from(receivedHash)
  );

  if (!ok) return { ok: false, error: "Bad initData signature" };

  const userJson = params.get("user");
  let user = null;
  try {
    user = userJson ? JSON.parse(userJson) : null;
  } catch {
    user = null;
  }

  return { ok: true, user, auth_date: params.get("auth_date") };
}

// ===== SQLite DB =====
const db = new sqlite3.Database("data.sqlite");

db.serialize(() => {
  db.run(`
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
    )
  `);
});

// ===== Routes =====
app.get("/health", (req, res) => res.send("ok"));

app.post("/api/apply", async (req, res) => {
  try {
    if (!BOT_TOKEN || !ADMIN_CHAT_ID) {
      return res
        .status(500)
        .json({ ok: false, error: "BOT_TOKEN/ADMIN_CHAT_ID not set" });
    }

    const { initData, nickname, age, activity, source } = req.body || {};
    if (!initData)
      return res.status(400).json({ ok: false, error: "initData required" });

    // Проверяем подпись Telegram
    const v = verifyTelegramWebAppInitData(initData, BOT_TOKEN);
    if (!v.ok) return res.status(401).json({ ok: false, error: v.error });

    // Валидация полей
    const nick = String(nickname || "").trim();
    const act = String(activity || "").trim();
    const src = String(source || "").trim();
    const years = Number(age);

    if (nick.length < 3 || nick.length > 16) {
      return res
        .status(400)
        .json({ ok: false, error: "Никнейм 3–16 символов" });
    }
    if (!Number.isInteger(years) || years < 6 || years > 120) {
      return res
        .status(400)
        .json({ ok: false, error: "Возраст — целое число (полных лет)" });
    }
    if (act.length < 5 || act.length > 500) {
      return res
        .status(400)
        .json({ ok: false, error: "Занятия: 5–500 символов" });
    }
    if (src.length < 2 || src.length > 200) {
      return res
        .status(400)
        .json({ ok: false, error: "Откуда узнали: 2–200 символов" });
    }

    const user = v.user || {};
    const tgUserId = user.id;
    if (!tgUserId) {
      return res
        .status(400)
        .json({ ok: false, error: "Нет данных пользователя Telegram" });
    }

    const tgUsername = user.username ? `@${user.username}` : "";
    const tgName = [user.first_name, user.last_name]
      .filter(Boolean)
      .join(" ")
      .trim();

    const createdAt = new Date().toISOString();

    // Сохраняем в БД (sqlite3 работает через callback)
    db.run(
      `
      INSERT INTO applications
      (created_at, tg_user_id, tg_username, tg_name, nickname, age, activity, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [createdAt, tgUserId, tgUsername, tgName, nick, years, act, src],
      async function (err) {
        if (err) {
          console.error("DB error:", err);
          return res.status(500).json({ ok: false, error: "DB error" });
        }

        const appId = this.lastID;

        // Уведомление админу
        const text =
          `📝 Новая заявка #${appId}\n` +
          `TG: ${tgName || "Без имени"} ${
            tgUsername ? "(" + tgUsername + ")" : ""
          } [id:${tgUserId}]\n` +
          `Ник: ${nick}\n` +
          `Возраст: ${years}\n` +
          `Чем займётся: ${act}\n` +
          `Откуда узнал: ${src}\n` +
          `Время: ${createdAt}`;

        try {
          await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              chat_id: ADMIN_CHAT_ID,
              text,
            }),
          });
        } catch (e) {
          console.error("Failed to notify admin:", e);
        }

        return res.json({ ok: true, id: appId });
      }
    );
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
