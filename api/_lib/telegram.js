import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

function parseQueryString(qs) {
  const out = new Map();
  for (const part of String(qs).split('&')) {
    if (!part) continue;
    const [k, v = ''] = part.split('=');
    out.set(decodeURIComponent(k), decodeURIComponent(v));
  }
  return out;
}

export function validateWebAppInitData(initData, botToken) {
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

export function requireTelegramUser(req, botToken) {
  const initData = req.headers['x-telegram-init-data'];
  const v = validateWebAppInitData(initData, botToken);
  if (!v.ok || !v.user?.id) return { ok: false, status: 401, error: v.reason || 'unauthorized' };
  return { ok: true, user: v.user, initData };
}

export async function telegramApi(botToken, method, payload) {
  const url = `https://api.telegram.org/bot${botToken}/${method}`;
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

export function webAppUrl(publicBaseUrl) {
  const base = String(publicBaseUrl || '').replace(/\/+$/, '');
  if (!base) return null;
  return `${base}/index.html`;
}

