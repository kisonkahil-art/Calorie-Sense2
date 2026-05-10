const tg = window.Telegram?.WebApp;

function qs(sel) {
  return document.querySelector(sel);
}
function qsa(sel) {
  return [...document.querySelectorAll(sel)];
}

function setSubtitle(text) {
  qs('#subtitle').textContent = text;
}

function initTelegramUi() {
  if (!tg) return;
  tg.ready();
  tg.expand();

  const theme = tg.themeParams || {};
  if (theme.bg_color) document.documentElement.style.setProperty('--bg', theme.bg_color);
  if (theme.text_color) document.documentElement.style.setProperty('--text', theme.text_color);
  if (theme.hint_color) document.documentElement.style.setProperty('--muted', theme.hint_color);
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (tg?.initData) headers['x-telegram-init-data'] = tg.initData;

  const res = await fetch(path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    const msg = data?.error || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function fmtKcal(n) {
  if (n == null) return '—';
  return `${n} ккал`;
}

function activateTab(name) {
  qsa('.tab').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === name));
  qsa('.panel').forEach((p) => p.classList.toggle('is-active', p.id === `panel-${name}`));
}

function bindTabs() {
  qsa('.tab').forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });
}

function fillProfileForm(profile) {
  if (!profile) return;
  qs('#goal').value = profile.goal || 'maintain';
  qs('#sex').value = profile.sex || 'male';
  qs('#age').value = profile.age ?? '';
  qs('#heightCm').value = profile.heightCm ?? '';
  qs('#weightKg').value = profile.weightKg ?? '';
  qs('#activityLevel').value = profile.activityLevel || 'low';
}

async function loadPlanAndProgress() {
  const planData = await api('/api/plan');
  const progData = await api('/api/progress');

  const plan = planData.plan;
  qs('#planCalories').textContent = fmtKcal(plan.calories);
  qs('#planProtein').textContent = `${plan.macros.proteinG} г`;
  qs('#planFat').textContent = `${plan.macros.fatG} г`;
  qs('#planCarbs').textContent = `${plan.macros.carbsG} г`;
  qs('#planNote').textContent = plan.note || '';

  qs('#planRemaining').textContent = fmtKcal(progData.remainingCalories);

  qs('#progTotal').textContent = fmtKcal(progData.totalCalories);
  qs('#progTarget').textContent = fmtKcal(progData.targetCalories);
  qs('#progRemaining').textContent = fmtKcal(progData.remainingCalories);

  const list = qs('#mealList');
  list.innerHTML = '';
  if (!progData.meals?.length) {
    const div = document.createElement('div');
    div.className = 'hint';
    div.textContent = 'Пока нет записей. Добавьте прием пищи во вкладке “Добавить”.';
    list.appendChild(div);
    return;
  }
  for (const m of progData.meals.slice().reverse()) {
    const row = document.createElement('div');
    row.className = 'list-item';
    row.innerHTML = `<div>${escapeHtml(m.name)}</div><div class="pill">${m.calories} ккал</div>`;
    list.appendChild(row);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function boot() {
  initTelegramUi();
  bindTabs();

  if (!tg?.initData) {
    setSubtitle('Откройте внутри Telegram (демо-режим)');
    qs('#planNote').textContent =
      'Демо-режим: в обычном браузере нет Telegram-авторизации, поэтому API недоступно. Откройте Mini App внутри Telegram.';
    return;
  } else {
    const u = tg.initDataUnsafe?.user;
    setSubtitle(u ? `Привет, ${u.first_name}` : 'Готово');
  }

  try {
    const me = await api('/api/me');
    fillProfileForm(me.user?.profile);
  } catch (e) {
    setSubtitle(`Ошибка авторизации: ${e.message}`);
  }

  qs('#refreshBtn').addEventListener('click', async () => {
    try {
      await loadPlanAndProgress();
    } catch (e) {
      qs('#planNote').textContent = `Ошибка: ${e.message}`;
    }
  });

  qs('#addMealBtn').addEventListener('click', async () => {
    const name = qs('#mealName').value.trim();
    const calories = Number(qs('#mealCalories').value);
    const hint = qs('#logHint');
    hint.textContent = '';
    try {
      await api('/api/meals', { method: 'POST', body: { name, calories } });
      qs('#mealName').value = '';
      qs('#mealCalories').value = '';
      hint.textContent = 'Добавлено.';
      await loadPlanAndProgress();
      activateTab('progress');
    } catch (e) {
      hint.textContent = `Ошибка: ${e.message}`;
    }
  });

  qs('#saveProfileBtn').addEventListener('click', async () => {
    const hint = qs('#profileHint');
    hint.textContent = '';
    const body = {
      goal: qs('#goal').value,
      sex: qs('#sex').value,
      age: Number(qs('#age').value || 0),
      heightCm: Number(qs('#heightCm').value || 0),
      weightKg: Number(qs('#weightKg').value || 0),
      activityLevel: qs('#activityLevel').value,
    };
    try {
      const data = await api('/api/profile', { method: 'POST', body });
      hint.textContent = `Сохранено. План: ${data.plan.calories} ккал/день`;
      await loadPlanAndProgress();
      activateTab('plan');
    } catch (e) {
      hint.textContent = `Ошибка: ${e.message}`;
    }
  });

  try {
    await loadPlanAndProgress();
  } catch {
    // ignore
  }
}

boot();

