import { kv } from '@vercel/kv';

function kUser(userId) {
  return `user:${userId}`;
}
function kMeal(mealId) {
  return `meal:${mealId}`;
}
function kMealsByUserDate(userId, date) {
  return `meals:${userId}:${date}`;
}

export async function getUser(userId) {
  return await kv.get(kUser(userId));
}

export async function upsertUser(user) {
  await kv.set(kUser(user.id), user);
  return user;
}

export async function addMeal(meal) {
  await kv.set(kMeal(meal.id), meal);
  await kv.lpush(kMealsByUserDate(meal.userId, meal.date), meal.id);
  return meal;
}

export async function listMeals(userId, date, limit = 100) {
  const ids = await kv.lrange(kMealsByUserDate(userId, date), 0, Math.max(0, limit - 1));
  if (!ids?.length) return [];
  const meals = await kv.mget(...ids.map((id) => kMeal(id)));
  return (meals || []).filter(Boolean);
}

