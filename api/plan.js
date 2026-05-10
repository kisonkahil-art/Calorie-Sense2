import { requireTelegramUser } from './_lib/telegram.js';
import { buildDailyPlan } from './_lib/logic.js';
import { getUser, upsertUser } from './_lib/store.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'method not allowed' });

  const BOT_TOKEN = process.env.BOT_TOKEN || '';
  const auth = requireTelegramUser(req, BOT_TOKEN);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

  const tgUser = auth.user;
  const userId = String(tgUser.id);

  let user = await getUser(userId);
  if (!user) {
    user = { id: userId, tg: tgUser, profile: null, createdAt: Date.now(), updatedAt: Date.now() };
    await upsertUser(user);
  }

  const plan = buildDailyPlan(user.profile || {});
  return res.status(200).json({ ok: true, profile: user.profile, plan });
}

