import { telegramApi, webAppUrl } from './_lib/telegram.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });

  const BOT_TOKEN = process.env.BOT_TOKEN || '';
  const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || '';
  if (!BOT_TOKEN) return res.status(500).json({ ok: false, error: 'BOT_TOKEN not set' });
  if (!PUBLIC_BASE_URL) return res.status(500).json({ ok: false, error: 'PUBLIC_BASE_URL not set' });

  const url = webAppUrl(PUBLIC_BASE_URL);
  await telegramApi(BOT_TOKEN, 'setMyCommands', {
    commands: [
      { command: 'start', description: 'Открыть Calorie Sense' },
      { command: 'plan', description: 'План на сегодня' },
      { command: 'progress', description: 'Прогресс за сегодня' },
      { command: 'premium', description: 'Премиум (Stars)' },
    ],
  });

  await telegramApi(BOT_TOKEN, 'setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'Calorie Sense',
      web_app: { url },
    },
  });

  return res.status(200).json({ ok: true, webAppUrl: url });
}

