import { requireTelegramUser } from './_lib/telegram.js';
import { buildDailyPlan } from './_lib/logic.js';
import { getUser, upsertUser } from './_lib/store.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });

  const BOT_TOKEN = process.env.BOT_TOKEN || '';
  const auth = requireTelegramUser(req, BOT_TOKEN);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

  const tgUser = auth.user;
  const userId = String(tgUser.id);
  const body = req.body || {};

  const profile = {
    goal: body.goal || 'maintain',
    sex: body.sex || 'male',
    age: Number(body.age || 0) || null,
    heightCm: Number(body.heightCm || 0) || null,
    weightKg: Number(body.weightKg || 0) || null,
    activityLevel: body.activityLevel || 'low',
  };

  let user = await getUser(userId);
  if (!user) {
    user = { id: userId, tg: tgUser, profile: null, createdAt: Date.now(), updatedAt: Date.now() };
  }
  user.tg = tgUser;
  user.profile = profile;
  user.updatedAt = Date.now();
  await upsertUser(user);

  return res.status(200).json({ ok: true, profile, plan: buildDailyPlan(profile) });
}

