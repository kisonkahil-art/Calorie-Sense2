export function calcBmr({ sex, weightKg, heightCm, age }) {
  if (!weightKg || !heightCm || !age) return null;
  const s = sex === 'female' ? -161 : 5;
  return 10 * weightKg + 6.25 * heightCm - 5 * age + s;
}

export function activityFactor(level) {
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

export function goalDelta(goal) {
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

export function buildDailyPlan(profile) {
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

export function todayKey() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

