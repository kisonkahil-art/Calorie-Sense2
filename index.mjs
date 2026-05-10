import http from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { URL } from 'node:url';
import path from 'node:path';

async function loadDotEnv() {
  try {
    const raw = await readFile(path.resolve('.env'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] == null) process.env[key] = val;
    }
  } catch {
    // no .env is fine
  }
}

await loadDotEnv();

const PORT = Number(process.env.PORT || 3000);
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
const PREMIUM_STARS = Math.max(1, Number(process.env.PREMIUM_STARS || 50));

if (!BOT_TOKEN) {
  console.error('Missing BOT_TOKEN in environment. Copy .env.example -> .env and set BOT_TOKEN.');
}
if (!PUBLIC_BASE_URL) {
  console.warn('Missing PUBLIC_BASE_URL. Mini App links will not work correctly until set to a public HTTPS URL.');
}

const DATA_DIR = path.resolve('data');
const DB_PATH = path.resolve('data', 'db.json');
const WEB_DIR = path.resolve('web');

async function ensureDb() {
  try {
    await stat(DATA_DIR);
  } catch {
    await mkdir(DATA_DIR, { recursive: true });
  }
  try {
    await stat(DB_PATH);
  } catch {
    await writeFile(DB_PATH, JSON.stringify({ users: {}, meals: [] }, null, 2), 'utf8');
  }
}

async function readDb() {
  await ensureDb();
  const raw = await readFile(DB_PATH, 'utf8');
  return JSON.parse(raw);
}

async function writeDb(db) {
  await ensureDb();
  await writeFile(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
}

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

function text(res, status, body, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': contentType, 'cache-control': 'no-store' });
  res.end(body);
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => {
      if (!data) return resolve(null);
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(e);
      }
    });
  });
}

function parseQueryString(qs) {
  const out = new Map();
  for (const part of qs.split('&')) {
    if (!part) continue;
    const [k, v = ''] = part.split('=');
    out.set(decodeURIComponent(k), decodeURIComponent(v));
  }
  return out;
}

// Telegram WebApp initData validation:
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
function validateWebAppInitData(initData, botToken) {
  if (!initData || typeof initData !== 'string') return { ok: false, reason: 'missing initData' };
  if (!botToken) return { ok: false, reason: 'missing bot token' };

  const params = parseQueryString(initData);
  const receivedHash = params.get('hash');
  if (!receivedHash) return { ok: false, reason: 'missing hash' };

  params.delete('hash');
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secretKey = createHash('sha256').update(botToken).digest();
  const calculatedHash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  try {
    const a = Buffer.from(calculatedHash, 'hex');
    const b = Buffer.from(receivedHash, 'hex');
    if (a.length !== b.length) return { ok: false, reason: 'hash length mismatch' };
    if (!timingSafeEqual(a, b)) return { ok: false, reason: 'bad hash' };
  } catch {
    return { ok: false, reason: 'hash compare failed' };
  }

  const userJson = params.get('user');
  let user = null;
  try {
    user = userJson ? JSON.parse(userJson) : null;
  } catch {
    user = null;
  }

  return { ok: true, user, params: Object.fromEntries(params.entries()) };
}

function requireTelegramUser(req) {
  const initData = req.headers['x-telegram-init-data'];
  const v = validateWebAppInitData(initData, BOT_TOKEN);
  if (!v.ok || !v.user?.id) return { ok: false, status: 401, error: v.reason || 'unauthorized' };
  return { ok: true, user: v.user, initData };
}

function calcBmr({ sex, weightKg, heightCm, age }) {
  // Mifflin-St Jeor
  if (!weightKg || !heightCm || !age) return null;
  const s = sex === 'female' ? -161 : 5;
  return 10 * weightKg + 6.25 * heightCm - 5 * age + s;
}

function activityFactor(level) {
  switch (level) {
    case 'low':
      return 1.2;
    case 'medium':
      return 1.375;
    case 'high':
      return 1.55;
    default:
      return 1.2;
  }
}

function goalDelta(goal) {
  // Simple daily calorie adjustment
  switch (goal) {
    case 'lose':
      return -400;
    case 'gain':
      return 300;
    case 'maintain':
    default:
      return 0;
  }
}

function buildDailyPlan(profile) {
  const bmr = calcBmr(profile);
  if (!bmr) {
    return {
      calories: 2000,
      macros: { proteinG: 110, fatG: 70, carbsG: 230 },
      note: 'Заполните профиль для точного расчета.',
    };
  }
  const tdee = bmr * activityFactor(profile.activityLevel);
  const calories = Math.max(1200, Math.round(tdee + goalDelta(profile.goal)));

  // Heuristic macros (grams):
  // protein: 1.6g/kg, fat: 0.9g/kg, rest carbs
  const proteinG = Math.round((profile.weightKg || 70) * 1.6);
  const fatG = Math.round((profile.weightKg || 70) * 0.9);
  const proteinKcal = proteinG * 4;
  const fatKcal = fatG * 9;
  const carbsKcal = Math.max(0, calories - proteinKcal - fatKcal);
  const carbsG = Math.round(carbsKcal / 4);

  return {
    calories,
    macros: { proteinG, fatG, carbsG },
    note: 'План рассчитан по Mifflin–St Jeor и уровню активности.',
  };
}

function todayKey() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function serveStatic(req, res, urlObj) {
  let rel = urlObj.pathname.replace(/^\/+/, '');
  if (!rel || rel === 'app') rel = 'web/index.html';
  if (rel === 'web') rel = 'web/index.html';
  if (!rel.startsWith('web/')) return false;

  const filePath = path.resolve(rel);
  if (!filePath.startsWith(WEB_DIR)) return false;

  try {
    const buf = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const ct =
      ext === '.html'
        ? 'text/html; charset=utf-8'
        : ext === '.js'
          ? 'application/javascript; charset=utf-8'
          : ext === '.css'
            ? 'text/css; charset=utf-8'
            : 'application/octet-stream';
    res.writeHead(200, { 'content-type': ct, 'cache-control': 'no-store' });
    res.end(buf);
    return true;
  } catch {
    return false;
  }
}

async function handleApi(req, res, urlObj) {
  if (!urlObj.pathname.startsWith('/api/')) return false;

  const auth = requireTelegramUser(req);
  if (!auth.ok) return json(res, auth.status, { ok: false, error: auth.error });
  const tgUser = auth.user;
  const userId = String(tgUser.id);

  const db = await readDb();
  db.users[userId] ||= {
    id: userId,
    tg: tgUser,
    profile: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  if (req.method === 'GET' && urlObj.pathname === '/api/me') {
    return json(res, 200, { ok: true, user: db.users[userId] });
  }

  if (req.method === 'POST' && urlObj.pathname === '/api/profile') {
    const body = await parseJsonBody(req).catch(() => null);
    if (!body) return json(res, 400, { ok: false, error: 'bad json' });

    const profile = {
      goal: body.goal || 'maintain', // lose|maintain|gain
      sex: body.sex || 'male', // male|female
      age: Number(body.age || 0) || null,
      heightCm: Number(body.heightCm || 0) || null,
      weightKg: Number(body.weightKg || 0) || null,
      activityLevel: body.activityLevel || 'low', // low|medium|high
    };

    db.users[userId].profile = profile;
    db.users[userId].updatedAt = Date.now();
    await writeDb(db);
    return json(res, 200, { ok: true, profile, plan: buildDailyPlan(profile) });
  }

  if (req.method === 'GET' && urlObj.pathname === '/api/plan') {
    const profile = db.users[userId].profile;
    const plan = buildDailyPlan(profile || {});
    return json(res, 200, { ok: true, profile, plan });
  }

  if (req.method === 'POST' && urlObj.pathname === '/api/meals') {
    const body = await parseJsonBody(req).catch(() => null);
    if (!body) return json(res, 400, { ok: false, error: 'bad json' });

    const entry = {
      id: `${Date.now()}_${Math.random().toString(16).slice(2)}`,
      userId,
      date: todayKey(),
      name: String(body.name || '').slice(0, 120),
      calories: Math.max(0, Math.round(Number(body.calories || 0) || 0)),
      createdAt: Date.now(),
    };
    if (!entry.name) return json(res, 400, { ok: false, error: 'name required' });
    if (!entry.calories) return json(res, 400, { ok: false, error: 'calories required' });

    db.meals.push(entry);
    db.users[userId].updatedAt = Date.now();
    await writeDb(db);
    return json(res, 200, { ok: true, meal: entry });
  }

  if (req.method === 'GET' && urlObj.pathname === '/api/progress') {
    const date = urlObj.searchParams.get('date') || todayKey();
    const meals = db.meals.filter((m) => m.userId === userId && m.date === date);
    const totalCalories = meals.reduce((s, m) => s + (m.calories || 0), 0);
    const profile = db.users[userId].profile;
    const plan = buildDailyPlan(profile || {});
    return json(res, 200, {
      ok: true,
      date,
      totalCalories,
      targetCalories: plan.calories,
      remainingCalories: Math.max(0, plan.calories - totalCalories),
      meals,
    });
  }

  return json(res, 404, { ok: false, error: 'not found' });
}

async function telegramApi(method, payload) {
  const url = `https://api.telegram.org/bot${BOT_TOKEN}/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });
  const data = await res.json().catch(() => null);
  if (!data?.ok) {
    const err = new Error(`Telegram API error on ${method}: ${JSON.stringify(data)}`);
    err.response = data;
    throw err;
  }
  return data.result;
}

function webAppUrl() {
  if (!PUBLIC_BASE_URL) return null;
  return `${PUBLIC_BASE_URL}/web/index.html`;
}

async function botSetup() {
  if (!BOT_TOKEN || !PUBLIC_BASE_URL) return;
  const url = webAppUrl();
  if (!url) return;

  await telegramApi('setMyCommands', {
    commands: [
      { command: 'start', description: 'Открыть Calorie Sense' },
      { command: 'plan', description: 'План на сегодня' },
      { command: 'progress', description: 'Прогресс за сегодня' },
      { command: 'premium', description: 'Премиум (Stars)' },
    ],
  });

  await telegramApi('setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'Calorie Sense',
      web_app: { url },
    },
  });
}

function startKeyboard() {
  const url = webAppUrl();
  if (!url) return undefined;
  return {
    inline_keyboard: [[{ text: 'Открыть Calorie Sense', web_app: { url } }]],
  };
}

async function handleCommand(chatId, fromUser, text) {
  const cmd = text.split(' ')[0].trim().toLowerCase();

  if (cmd === '/start') {
    const name = fromUser?.first_name || 'друг';
    const msg =
      `Привет, ${escapeHtml(name)}!\n\n` +
      `Я Calorie Sense: помогу посчитать калории и собрать план на день.\n\n` +
      `1) Открой Mini App\n` +
      `2) Заполни профиль\n` +
      `3) Логируй приемы пищи\n\n` +
      `Команды: /plan, /progress`;

    await telegramApi('sendMessage', {
      chat_id: chatId,
      text: msg,
      parse_mode: 'HTML',
      reply_markup: startKeyboard(),
    });
    return;
  }

  if (cmd === '/plan') {
    const db = await readDb();
    const userId = String(fromUser.id);
    const profile = db.users?.[userId]?.profile || {};
    const plan = buildDailyPlan(profile);
    const msg =
      `План на сегодня:\n` +
      `- Ккал: <b>${plan.calories}</b>\n` +
      `- Белки: <b>${plan.macros.proteinG}г</b>\n` +
      `- Жиры: <b>${plan.macros.fatG}г</b>\n` +
      `- Углеводы: <b>${plan.macros.carbsG}г</b>\n\n` +
      `<i>${escapeHtml(plan.note || '')}</i>`;

    await telegramApi('sendMessage', { chat_id: chatId, text: msg, parse_mode: 'HTML', reply_markup: startKeyboard() });
    return;
  }

  if (cmd === '/progress') {
    const db = await readDb();
    const userId = String(fromUser.id);
    const date = todayKey();
    const meals = (db.meals || []).filter((m) => m.userId === userId && m.date === date);
    const total = meals.reduce((s, m) => s + (m.calories || 0), 0);
    const profile = db.users?.[userId]?.profile || {};
    const plan = buildDailyPlan(profile);

    const lines = meals.slice(-10).map((m) => `- ${escapeHtml(m.name)}: ${m.calories} ккал`);
    const msg =
      `Сегодня (${date}):\n` +
      `- Съедено: <b>${total}</b> ккал\n` +
      `- Цель: <b>${plan.calories}</b> ккал\n` +
      `- Осталось: <b>${Math.max(0, plan.calories - total)}</b> ккал\n\n` +
      (lines.length ? `Последние приемы пищи:\n${lines.join('\n')}` : `Пока нет записей. Добавь еду в Mini App.`);

    await telegramApi('sendMessage', { chat_id: chatId, text: msg, parse_mode: 'HTML', reply_markup: startKeyboard() });
    return;
  }

  if (cmd === '/premium') {
    // Stars invoice (XTR). Provider token is not used for Stars; keep it empty.
    const payload = `premium_${fromUser.id}_${Date.now()}`;
    await telegramApi('sendInvoice', {
      chat_id: chatId,
      title: 'Calorie Sense Premium',
      description: 'Премиум-доступ (MVP: тестовая покупка).',
      payload,
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: 'Premium', amount: PREMIUM_STARS }],
    });
    return;
  }
}

async function botLoop() {
  if (!BOT_TOKEN) return;

  let offset = 0;
  while (true) {
    try {
      const url = `https://api.telegram.org/bot${BOT_TOKEN}/getUpdates?timeout=50&offset=${offset}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!data.ok) throw new Error(JSON.stringify(data));

      for (const upd of data.result || []) {
        offset = Math.max(offset, (upd.update_id || 0) + 1);

        const msg = upd.message || upd.edited_message;
        if (msg?.text && msg.chat?.id && msg.from?.id) {
          const text = msg.text.trim();
          if (text.startsWith('/')) {
            await handleCommand(msg.chat.id, msg.from, text);
          }
        }
      }
    } catch (e) {
      console.error('botLoop error:', e?.message || e);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  try {
    if (req.method === 'GET' && urlObj.pathname === '/') {
      return text(
        res,
        200,
        `Calorie Sense server is running.\n\nMini App: ${webAppUrl() || '(set PUBLIC_BASE_URL)'}\n`,
      );
    }

    if (await handleApi(req, res, urlObj)) return;
    if (await serveStatic(req, res, urlObj)) return;

    return text(res, 404, 'Not found');
  } catch (e) {
    console.error('HTTP handler error:', e?.message || e);
    return json(res, 500, { ok: false, error: 'server error' });
  }
});

await ensureDb();
server.listen(PORT, async () => {
  console.log(`Server listening on http://localhost:${PORT}`);
  if (PUBLIC_BASE_URL) console.log(`Public base url: ${PUBLIC_BASE_URL}`);
  try {
    await botSetup();
    console.log('Bot setup done.');
  } catch (e) {
    console.error('Bot setup failed:', e?.message || e);
  }
});

// Run bot long polling in background
botLoop();

