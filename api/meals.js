import { requireTelegramUser } from './_lib/telegram.js';
import { todayKey } from './_lib/logic.js';
import { getUser, upsertUser, addMeal } from './_lib/store.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });

  const BOT_TOKEN = process.env.BOT_TOKEN || '';
  const auth = requireTelegramUser(req, BOT_TOKEN);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

  const tgUser = auth.user;
  const userId = String(tgUser.id);
  const body = req.body || {};

  const entry = {
    id: `${Date.now()}_${Math.random().toString(16).slice(2)}`,
    userId,
    date: todayKey(),
    name: String(body.name || '').slice(0, 120),
    calories: Math.max(0, Math.round(Number(body.calories || 0) || 0)),
    createdAt: Date.now(),
  };
  if (!entry.name) return res.status(400).json({ ok: false, error: 'name required' });
  if (!entry.calories) return res.status(400).json({ ok: false, error: 'calories required' });

  let user = await getUser(userId);
  if (!user) user = { id: userId, tg: tgUser, profile: null, createdAt: Date.now(), updatedAt: Date.now() };
  user.tg = tgUser;
  user.updatedAt = Date.now();
  await upsertUser(user);

  await addMeal(entry);
  return res.status(200).json({ ok: true, meal: entry });
}

