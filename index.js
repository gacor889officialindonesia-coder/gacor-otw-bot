import TelegramBot from "node-telegram-bot-api";
import { google } from "googleapis";
import http from "http";
import url from "url";
import fs from "fs";

/* =======================
   ENV
======================= */
const BOT_TOKEN = process.env.BOT_TOKEN;
const SHEET_ID = process.env.SHEET_ID;
const GOOGLE_CREDENTIALS = process.env.GOOGLE_CREDENTIALS;
const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.RENDER_EXTERNAL_URL;

/* =======================
   WHITELIST SECURITY
======================= */

const OWNER_ID = Number(process.env.OWNER_ID);
const ALLOWED_GROUP_ID = Number(process.env.ALLOWED_GROUP_ID);
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;

const ALLOWED_USER_IDS = new Set(
  (process.env.ALLOWED_USER_IDS || "")
    .split(",")
    .map(id => id.trim())
    .filter(Boolean)
    .map(Number)
    .filter(id => Number.isSafeInteger(id) && id > 0)
);

function isAllowed(userId) {
  return userId === OWNER_ID ||
    ALLOWED_USER_IDS.has(userId);
}

if (
  !Number.isSafeInteger(OWNER_ID) ||
  OWNER_ID <= 0 ||
  !Number.isSafeInteger(ALLOWED_GROUP_ID) ||
  ALLOWED_GROUP_ID >= 0 ||
  !WEBHOOK_SECRET ||
  !/^[A-Za-z0-9_-]{1,256}$/.test(WEBHOOK_SECRET)
) {
  console.error("❌ ENV keamanan belum lengkap atau tidak valid");
  process.exit(1);
}

const WEBHOOK_PATH = "/webhook";
const SHEET_NAME = "db fresh";

if (!BOT_TOKEN || !SHEET_ID || !GOOGLE_CREDENTIALS || !BASE_URL) {
  console.error("❌ ENV belum lengkap");
  process.exit(1);
}

/* =======================
   GOOGLE SHEETS
======================= */
const auth = new google.auth.GoogleAuth({
  credentials: JSON.parse(GOOGLE_CREDENTIALS),
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});
const sheets = google.sheets({ version: "v4", auth });

/* =======================
   TELEGRAM BOT (WEBHOOK)
======================= */
const bot = new TelegramBot(BOT_TOKEN, { polling: false });


/* =======================
   HTTP SERVER
======================= */
http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);

  if (req.method === "POST" && parsed.pathname === WEBHOOK_PATH) {

        if (
      req.headers["x-telegram-bot-api-secret-token"] !== WEBHOOK_SECRET
    ) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    let body = "";
    req.on("data", c => (body += c));
   req.on("end", () => {
  // Balas cepat ke Telegram biar gak retry/delay
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("OK");

  // Proses update setelah response dikirim
  try {
    bot.processUpdate(JSON.parse(body));
  } catch (e) {
    console.error("processUpdate error:", e);
  }
});

  } else if (req.method === "GET" && parsed.pathname === "/keepalive") {
    console.log("🔄 Keep alive ping");
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("OK");
  } else {
    res.end("Bot running");
  }
}).listen(Number(PORT), "0.0.0.0", async () => {
  console.log(`✅ HTTP Server running on port ${PORT}`);

  try {
    await bot.setWebHook(`${BASE_URL}${WEBHOOK_PATH}`, {
      allowed_updates: ["message"],
      secret_token: WEBHOOK_SECRET,
    });

    console.log("✅ Telegram Webhook berhasil dipasang");
  } catch (e) {
    console.error("❌ Webhook gagal:", e.code || "UNKNOWN");
    process.exit(1);
  }
});

function keepAliveLog() {
  console.log("🟢 Bot vcard masih hidup:", new Date().toLocaleString("id-ID"));
}

// log tiap 3 jam
keepAliveLog();

setInterval(() => {
  keepAliveLog();
}, 3 * 60 * 60 * 1000);

/* =======================
   UTIL
======================= */

const MARVEL_NAMES = [
  "Ironman", "Spiderman", "Thor", "Hulk",
  "CaptainAmerica", "Thanos", "Loki", "Deadpool",
  "Wolverine", "Venom", "Carnage", "BlackPanther",
  "DoctorStrange", "Hawkeye", "BlackWidow",
  "Antman", "Wasp", "Vision", "Ultron",
  "ScarletWitch", "Falcon", "WinterSoldier",
  "MoonKnight", "GhostRider", "Daredevil",
  "Punisher", "Blade", "Groot", "Rocket",
  "StarLord", "Gamora", "Drax", "Nebula",
  "Mantis", "Magneto", "Cyclops", "Storm",
  "Phoenix", "Mystique", "Beast", "Gambit",
  "Rogue", "Colossus", "SilverSurfer",
  "Galactus", "DoctorDoom", "RedSkull",
  "Sandman", "Electro", "Mysterio"
];

function randomMarvelNames(count = 5) {
  const names = [...MARVEL_NAMES];

  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }

  return names.slice(0, count);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const chunk = (arr, parts) => {
  const size = Math.ceil(arr.length / parts);
  return Array.from({ length: parts }, (_, i) =>
    arr.slice(i * size, (i + 1) * size)
  );
};

const buildVcard = (nums, label) =>
  nums.map((n, i) => `BEGIN:VCARD
VERSION:3.0
FN:${label}-${i + 1}
TEL;TYPE=CELL:${n}
END:VCARD`).join("\n");

/* =======================
   COMMAND MAP
======================= */
const COMMANDS = {
  vcardfresh: { col: "A", label: "FRESH" },
  vcardfu: { col: "D", label: "FU" },
  vcardfake: { col: "F", label: "FAKE" },
};

/* =======================
   QUEUE
======================= */
const queue = [];
let busy = false;

async function processQueue() {
  if (busy || queue.length === 0) return;
  busy = true;

  const { chatId, userId, take, type } = queue.shift();
  const { col, label } = COMMANDS[type];

  try {

  if (
    chatId !== ALLOWED_GROUP_ID ||
    !isAllowed(userId)
  ) {
    try {
      await bot.sendMessage(
        chatId,
        "❌ Anda tidak memiliki izin."
      );
    } finally {
      busy = false;
      processQueue();
    }

    return;
  }

  await bot.sendMessage(chatId, "⏳ mana lagi?");
    await bot.sendMessage(userId, "📦 Paket jadi nihh...");

    // AMBIL DATA SHEET
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SHEET_ID,
      range: `${SHEET_NAME}!${col}:${col}`,
    });

    // NORMALISASI + FILTER
    const rawNumbers = (res.data.values || [])
      .map(v => String(v?.[0] ?? "").replace(/[^0-9]/g, ""))
      .filter(v => v.startsWith("62"))
      .filter(v => v.length >= 10);

    // DEDUPE (ANTI NOMOR KEMBAR)
    const seen = new Set();
    const numbers = [];
    for (const n of rawNumbers) {
      if (!seen.has(n)) {
        seen.add(n);
        numbers.push(n);
      }
    }

    if (numbers.length < take) {
      await bot.sendMessage(chatId, "❌ Stok db habis chat spv atau assist");
      busy = false;
      return processQueue();
    }

    const selected = numbers.slice(0, take);
    const remain = numbers.slice(take);
    const files = chunk(selected, 5); // SELALU 5 VCARD

// KIRIM VCARD DENGAN LABEL MARVEL
const marvelNames = randomMarvelNames(files.length);

for (let i = 0; i < files.length; i++) {
  const character = marvelNames[i];

  if (files[i].length === 0) continue;

  const vcardText = files[i]
    .map((n, index) => {
      const number = String(index + 1).padStart(3, "0");
      const contactName = `${character} ${number}`;

      return [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `FN:${contactName}`,
        `N:${contactName};;;;`,
        `TEL;TYPE=CELL:${n}`,
        "END:VCARD",
        ""
      ].join("\r\n");
    })
    .join("");

  const buffer = Buffer.from(vcardText, "utf8");

  await bot.sendDocument(
    userId,
    buffer,
    {},
    {
      filename: `${character}.vcf`,
      contentType: "text/vcard",
    }
  );

  await sleep(1200);
}
    // UPDATE SHEET (CLEAR SESUAI DATA KEBACA, BUKAN take)
    const lastRow = (res.data.values || []).length;

    await sheets.spreadsheets.values.clear({
      spreadsheetId: SHEET_ID,
      range: `${SHEET_NAME}!${col}1:${col}${lastRow}`,
    });

    if (remain.length) {
      await sheets.spreadsheets.values.append({
        spreadsheetId: SHEET_ID,
        range: `${SHEET_NAME}!${col}1`,
        valueInputOption: "RAW",
        requestBody: {
          values: remain.map(v => [v]),
        },
      });
    }

    await bot.sendMessage(userId, "✅ VCARD dikirim semua");

  } catch (e) {
    console.error("❌ ERROR:", e);
    await bot.sendMessage(chatId, "❌ Gagal kirim file. Pastikan kamu sudah /start bot.");
  }

  busy = false;
  processQueue();
}
/* =======================
   MESSAGE HANDLER
======================= */

bot.on("message", async msg => {
  try {
    if (!msg.text || !msg.from) return;
    if (msg.from.is_bot || msg.sender_chat) return;

    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const text = msg.text.trim();

    const reply = message =>
      bot.sendMessage(chatId, message, {
        reply_to_message_id: msg.message_id,
        allow_sending_without_reply: true,
      });

    /* CEK ID SENDIRI */

    if (/^\/id(?:@\w+)?$/i.test(text)) {
      return await reply(
        `👤 User ID: ${userId}\n` +
        `💬 Chat ID: ${chatId}`
      );
    }

    /* START BOT */

    if (/^\/start(?:@\w+)?$/i.test(text)) {

      if (!isAllowed(userId)) {
        return await reply(
          "❌ Anda tidak memiliki izin."
        );
      }

      return await reply(
        "✅ Bot aktif.\n\n" +
        "Request hanya melalui grup resmi.\n\n" +
        "#vcardfresh JUMLAH\n" +
        "#vcardfu JUMLAH\n" +
        "#vcardfake JUMLAH"
      );
    }

    /* DETEKSI COMMAND */

    const m = text.match(
      /^#(vcardfresh|vcardfu|vcardfake)\s+(\d+)$/i
    );

    if (!m) return;

    /* BLOKIR JAPRI DAN GRUP LAIN */

    if (
      !["group", "supergroup"].includes(msg.chat.type) ||
      chatId !== ALLOWED_GROUP_ID
    ) {
      return await reply(
        "❌ Anda tidak memiliki izin."
      );
    }

    /* VALIDASI WHITELIST */

    if (!isAllowed(userId)) {
      return await reply(
        "❌ Anda tidak memiliki izin."
      );
    }

    /* VALIDASI JUMLAH */

    const take = Number(m[2]);

    if (
      !Number.isSafeInteger(take) ||
      take <= 0
    ) {
      return await reply(
        "❌ Jumlah request tidak valid."
      );
    }

    /* MASUK ANTRIAN */

    queue.push({
      chatId,
      userId,
      type: m[1].toLowerCase(),
      take,
    });

    const pos = queue.length;

    try {
      await reply(
        `📥 Request masuk.\n` +
        `⏳ Posisi antrian: ${busy ? pos : 1}`
      );
    } finally {
      processQueue();
    }

  } catch (e) {
    console.error("❌ MESSAGE ERROR:", e);
  }
});

console.log(
  "🤖 BOT ACTIVE — WHITELIST SECURITY ENABLED"
);

console.log(
  `🔐 Total whitelist: ${ALLOWED_USER_IDS.size}`
);








