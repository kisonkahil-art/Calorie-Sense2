import { escapeHtml, buildDailyPlan, todayKey } from './_lib/logic.js';
import { telegramApi, webAppUrl } from './_lib/telegram.js';
import { getUser, upsertUser, listMeals } from './_lib/store.js';

function startKeyboard(publicBaseUrl) {
  const url = webAppUrl(publicBaseUrl);
  if (!url) return undefined;
  return {
    inline_keyboard: [[{ text: 'Открыть Calorie Sense', web_app: { url } }]],
  };
}

async function sendText(botToken, chatId, text, extra = {}) {
  await telegramApi(botToken, 'sendMessage', { chat_id: chatId, text, ...extra });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });

  const BOT_TOKEN = process.env.BOT_TOKEN || '';
  const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || '';
  const PREMIUM_STARS = Math.max(1, Number(process.env.PREMIUM_STARS || 50));

  if (!BOT_TOKEN) return res.status(500).json({ ok: false, error: 'BOT_TOKEN not set' });

  const update = req.body;

  // 1) Pre-checkout for Stars invoice
  if (update?.pre_checkout_query) {
    await telegramApi(BOT_TOKEN, 'answerPreCheckoutQuery', {
      pre_checkout_query_id: update.pre_checkout_query.id,
      ok: true,
    });
    return res.status(200).json({ ok: true });
  }

  // 2) Successful payment
  const msgPay = update?.message;
  if (msgPay?.successful_payment) {
    const chatId = msgPay.chat?.id;
    const fromUser = msgPay.from;
    if (chatId && fromUser?.id) {
      const userId = String(fromUser.id);
      let user = await getUser(userId);
      if (!user) user = { id: userId, tg: fromUser, profile: null, createdAt: Date.now(), updatedAt: Date.now() };
      user.premium = true;
      user.updatedAt = Date.now();
      await upsertUser(user);

      await sendText(BOT_TOKEN, chatId, `Оплата прошла успешно. Премиум активирован.`, {
        reply_markup: startKeyboard(PUBLIC_BASE_URL),
      });
    }
    return res.status(200).json({ ok: true });
  }

  // 3) Regular messages / commands
  const msg = update?.message || update?.edited_message;
  if (!msg?.text || !msg.chat?.id || !msg.from?.id) return res.status(200).json({ ok: true });

  const chatId = msg.chat.id;
  const fromUser = msg.from;
  const text = String(msg.text || '').trim();
  if (!text.startsWith('/')) return res.status(200).json({ ok: true });

  const cmd = text.split(' ')[0].trim().toLowerCase();

  if (cmd === '/start') {
    const name = fromUser?.first_name || 'друг';
    const m =
      `Привет, ${escapeHtml(name)}!\n\n` +
      `Я Calorie Sense: помогу посчитать калории и собрать план на день.\n\n` +
      `1) Открой Mini App\n` +
      `2) Заполни профиль\n` +
      `3) Логируй приемы пищи\n\n` +
      `Команды: /plan, /progress, /premium`;

    await sendText(BOT_TOKEN, chatId, m, { parse_mode: 'HTML', reply_markup: startKeyboard(PUBLIC_BASE_URL) });
    return res.status(200).json({ ok: true });
  }

  if (cmd === '/plan') {
    const userId = String(fromUser.id);
    let user = await getUser(userId);
    if (!user) {
      user = { id: userId, tg: fromUser, profile: null, createdAt: Date.now(), updatedAt: Date.now() };
      await upsertUser(user);
    }
    const plan = buildDailyPlan(user.profile || {});
    const m =
      `План на сегодня:\n` +
      `- Ккал: <b>${plan.calories}</b>\n` +
      `- Белки: <b>${plan.macros.proteinG}г</b>\n` +
      `- Жиры: <b>${plan.macros.fatG}г</b>\n` +
      `- Углеводы: <b>${plan.macros.carbsG}г</b>\n\n` +
      `<i>${escapeHtml(plan.note || '')}</i>`;

    await sendText(BOT_TOKEN, chatId, m, { parse_mode: 'HTML', reply_markup: startKeyboard(PUBLIC_BASE_URL) });
    return res.status(200).json({ ok: true });
  }

  if (cmd === '/progress') {
    const userId = String(fromUser.id);
    let user = await getUser(userId);
    if (!user) {
      user = { id: userId, tg: fromUser, profile: null, createdAt: Date.now(), updatedAt: Date.now() };
      await upsertUser(user);
    }

    const date = todayKey();
    const meals = await listMeals(userId, date, 100);
    const total = meals.reduce((s, m) => s + (m?.calories || 0), 0);
    const plan = buildDailyPlan(user.profile || {});
    const lines = meals.slice(0, 10).map((m) => `- ${escapeHtml(m.name)}: ${m.calories} ккал`);

    const m =
      `Сегодня (${date}):\n` +
      `- Съедено: <b>${total}</b> ккал\n` +
      `- Цель: <b>${plan.calories}</b> ккал\n` +
      `- Осталось: <b>${Math.max(0, plan.calories - total)}</b> ккал\n\n` +
      (lines.length ? `Приемы пищи:\n${lines.join('\n')}` : `Пока нет записей. Добавь еду в Mini App.`);

    await sendText(BOT_TOKEN, chatId, m, { parse_mode: 'HTML', reply_markup: startKeyboard(PUBLIC_BASE_URL) });
    return res.status(200).json({ ok: true });
  }

  if (cmd === '/premium') {
    const payload = `premium_${fromUser.id}_${Date.now()}`;
    await telegramApi(BOT_TOKEN, 'sendInvoice', {
      chat_id: chatId,
      title: 'Calorie Sense Premium',
      description: 'Премиум-доступ (MVP).',
      payload,
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: 'Premium', amount: PREMIUM_STARS }],
    });
    return res.status(200).json({ ok: true });
  }

  return res.status(200).json({ ok: true });
}

