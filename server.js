// server.js (без БД, сохранение в файл — идеально для Render)
const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");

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

// Папка для данных
const DATA_DIR = path.join(process.cwd(), "data");
const APPS_FILE = path.join(DATA_DIR, "applications.jsonl");

// Создаём папку data если её нет
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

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

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();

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

// Генерация ID заявки (короткий и уникальный)
function makeId() {
  // например: 20260206-9f3a2c
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const rand = crypto.randomBytes(3).toString("hex");
  return `${y}${m}${day}-${rand}`;
}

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
    const appId = makeId();

    const record = {
      id: appId,
      created_at: createdAt,
      tg_user_id: tgUserId,
      tg_username: tgUsername,
      tg_name: tgName,
      nickname: nick,
      age: years,
      activity: act,
      source: src,
    };

    // Сохраняем строкой JSON (JSONL формат)
    await fsp.appendFile(APPS_FILE, JSON.stringify(record) + "\n", "utf8");

    // Уведомление админу
    const text =
      `📝 Новая заявка #${appId}\n` +
      `TG: ${tgName || "Без имени"} ${tgUsername ? "(" + tgUsername + ")" : ""} [id:${tgUserId}]\n` +
      `Ник: ${nick}\n` +
      `Возраст: ${years}\n` +
      `Чем займётся: ${act}\n` +
      `Откуда узнал: ${src}\n` +
      `Время: ${createdAt}`;

    try {
      await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: ADMIN_CHAT_ID, text }),
      });
    } catch (e) {
      console.error("Failed to notify admin:", e);
    }

    return res.json({ ok: true, id: appId });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});
