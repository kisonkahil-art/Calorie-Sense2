# Calorie Sense — Telegram Bot + Mini App (MVP)

MVP из спеки: бот с командами `/start`, `/plan`, `/progress` + Mini App (Telegram WebApp) для профиля, плана питания и прогресса.

## Требования

- Node.js (у вас уже есть).

## Быстрый старт (локально)

1. Создайте бота в [@BotFather](https://t.me/BotFather) и возьмите токен.
2. Скопируйте `.env.example` → `.env` и заполните:
   - `BOT_TOKEN`
   - `PUBLIC_BASE_URL` (для локального теста лучше поднять HTTPS-туннель, например ngrok/Cloudflare Tunnel)
3. Запуск:

```bash
node index.mjs
```

Сервер стартует на `http://localhost:3000`.

## Важно про Telegram WebApp

- У Mini App должен быть **публичный HTTPS URL**. Telegram WebApp **не** откроется с `http://localhost`.

## Деплой на Vercel (объяснение для новичка)

Почему так: Vercel **не держит вечный процесс** (long polling), поэтому бот работает через **webhook**, а Mini App и API — как обычный Vercel-проект.

### Шаг 1 — залейте проект в GitHub

1. Создайте новый репозиторий на GitHub.
2. Загрузите туда содержимое папки `fggrf` (можно через кнопку “Upload files” на сайте GitHub).

### Шаг 2 — создайте проект в Vercel

1. Откройте `https://vercel.com/` и войдите через GitHub.
2. Нажмите **Add New → Project**.
3. Выберите ваш репозиторий и нажмите **Deploy**.

### Шаг 3 — подключите Vercel KV (хранилище)

1. В Vercel откройте ваш проект.
2. Перейдите **Storage → Create Database → KV**.
3. Создайте KV. Vercel сам добавит нужные переменные окружения для KV в проект.

### Шаг 4 — добавьте переменные окружения (ENV)

В Vercel откройте **Settings → Environment Variables** и добавьте:

- `BOT_TOKEN` — токен из `@BotFather`
- `PUBLIC_BASE_URL` — домен Vercel проекта, например `https://calorie-sense.vercel.app`
- `PREMIUM_STARS` — например `50`

После добавления нажмите **Redeploy**.

### Шаг 5 — включите webhook Telegram → Vercel

После деплоя сделайте 2 вещи:

1) Поставьте webhook:

- Откройте в браузере:
  - `https://api.telegram.org/bot<BOT_TOKEN>/setWebhook?url=https://<ваш-домен>/api/telegram`

2) Настройте команды и кнопку меню (один раз):

- Отправьте POST-запрос на:
  - `https://<ваш-домен>/api/setup-bot`

Если вы не умеете отправлять POST — скажите, я дам самый простой способ через PowerShell.

### Шаг 6 — настройте Mini App URL в BotFather

В `@BotFather` установите **Web App URL** = `https://<ваш-домен>/`

## Фичи MVP

- **Bot**
  - `/start`: приветствие + кнопка открытия Mini App
  - `/plan`: простой дневной план (ккал/БЖУ) на основе профиля
  - `/progress`: сводка за сегодня (ккал + приемы пищи)
- **Mini App**
  - онбординг/профиль (цель, пол, возраст, рост, вес, активность)
  - план на день
  - логирование приема пищи (название + ккал)
  - прогресс (за сегодня)
- **Backend**
  - проверка `Telegram.WebApp.initData` (HMAC SHA-256)
  - JSON-хранилище в `data/db.json`

## Структура

- `public/` — фронтенд Mini App (Vercel static)
- `api/` — API + webhook бота (Vercel serverless)
- `index.mjs` — локальный режим (старый запуск, необязателен для Vercel)
- `data/db.json` — локальная база (только локально)

## Stars / платежи

В MVP есть заготовка под Stars-инвойс (XTR) — действие “Премиум” в будущем можно привязать к оплате.

## Локальный запуск (опционально)

Для локального режима можно запускать старый сервер:

```bash
node index.mjs
```

Но для Telegram WebApp нужен публичный HTTPS URL, поэтому для реального теста удобнее Vercel.

