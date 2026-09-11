const Transaction = require('../models/Transaction');
const Category = require('../models/Category');
const h = require('./helpers');

const m = h.formatMoney;

function approx(value) {
  const step = value >= 1e6 ? 10000 : 1000;
  return Math.round(value / step) * step;
}

const ma = (value) => m(approx(value));

function humanDays(days) {
  if (days < 60) return `${days} ${h.plural(days, ['день', 'дня', 'дней'])}`;
  if (days < 730) {
    const months = Math.round(days / 30);
    return `~${months} ${h.plural(months, ['месяц', 'месяца', 'месяцев'])}`;
  }
  const years = Math.round(days / 365);
  return `~${years} ${h.plural(years, ['год', 'года', 'лет'])}`;
}

function sumBy(rows, type) {
  return rows.filter((r) => r.type === type).reduce((sum, r) => sum + r.amount, 0);
}

function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}

function groupByCategory(rows) {
  const map = new Map();
  for (const row of rows) {
    if (!row.categoryId) continue;
    const entry = map.get(row.categoryId) || { amount: 0, count: 0 };
    entry.amount += row.amount;
    entry.count += 1;
    map.set(row.categoryId, entry);
  }
  return map;
}

function computeStreak(checkins, today) {
  const set = new Set(checkins);
  let day = set.has(today) ? today : h.addDays(today, -1);
  let streak = 0;
  while (set.has(day)) {
    streak += 1;
    day = h.addDays(day, -1);
  }
  return streak;
}

async function buildStats(user) {
  const today = h.todayStr(user.timezone);
  const monthFrom = h.monthStart(today);
  const prevMonthFrom = h.prevMonthStart(today);
  const from = [prevMonthFrom, h.addDays(today, -35)].sort()[0];

  const [rows, categories, savedTotal] = await Promise.all([
    Transaction.listByUser(user.id, { from, to: today }),
    Category.listActive(),
    Transaction.savingsTotal(user.id),
  ]);

  const range = (a, b) => rows.filter((r) => r.date >= a && r.date <= b);
  const todayRows = range(today, today);
  const monthRows = range(monthFrom, today);
  const prevMonthRows = range(prevMonthFrom, h.addDays(monthFrom, -1));
  const weekRows = range(h.addDays(today, -6), today);
  const prevWeekRows = range(h.addDays(today, -13), h.addDays(today, -7));

  const dayOfMonth = Number(today.slice(8, 10));
  const monthDays = h.daysInMonth(today);
  const daysLeft = monthDays - dayOfMonth + 1;

  const earliest = rows.length ? rows[rows.length - 1].date : today;
  const avgFrom = [h.addDays(today, -30), earliest].sort()[1];
  const pastRows = rows.filter((r) => r.date >= avgFrom && r.date < today);
  const avgDailyExpense = pastRows.length ? sumBy(pastRows, 'EXPENSE') / Math.max(1, daysBetween(avgFrom, today)) : 0;

  const today$ = { income: sumBy(todayRows, 'INCOME'), expense: sumBy(todayRows, 'EXPENSE'), saving: sumBy(todayRows, 'SAVING') };
  const month$ = { income: sumBy(monthRows, 'INCOME'), expense: sumBy(monthRows, 'EXPENSE'), saving: sumBy(monthRows, 'SAVING') };
  const prevMonth$ = { income: sumBy(prevMonthRows, 'INCOME'), expense: sumBy(prevMonthRows, 'EXPENSE'), saving: sumBy(prevMonthRows, 'SAVING') };
  const week$ = { income: sumBy(weekRows, 'INCOME'), expense: sumBy(weekRows, 'EXPENSE') };
  const prevWeek$ = { income: sumBy(prevWeekRows, 'INCOME'), expense: sumBy(prevWeekRows, 'EXPENSE') };

  const byMonth = groupByCategory(monthRows);
  const byPrevMonth = groupByCategory(prevMonthRows);
  const byWeek = groupByCategory(weekRows);
  const byPrevWeek = groupByCategory(prevWeekRows);

  const byCategory = categories.map((c) => {
    const month = byMonth.get(c.id) || { amount: 0, count: 0 };
    return {
      id: c.id,
      name: c.name,
      emoji: c.emoji,
      imageUrl: c.imageUrl,
      description: c.description,
      color: c.color,
      type: c.type,
      kind: c.kind,
      monthlyLimit: c.monthlyLimit,
      month: month.amount,
      monthCount: month.count,
      prevMonth: byPrevMonth.get(c.id)?.amount || 0,
      week: byWeek.get(c.id)?.amount || 0,
      prevWeek: byPrevWeek.get(c.id)?.amount || 0,
      limitPct: c.monthlyLimit > 0 ? Math.round((month.amount / c.monthlyLimit) * 100) : null,
    };
  });

  const kindOf = new Map(categories.map((c) => [c.id, c.kind]));
  const monthExpenses = monthRows.filter((r) => r.type === 'EXPENSE');
  const needs = monthExpenses.filter((r) => kindOf.get(r.categoryId) === 'need').reduce((s, r) => s + r.amount, 0);
  const wants = month$.expense - needs;

  const last7 = Array.from({ length: 7 }, (_, i) => {
    const day = h.addDays(today, i - 6);
    const dayRows = range(day, day);
    return { date: day, income: sumBy(dayRows, 'INCOME'), expense: sumBy(dayRows, 'EXPENSE') };
  });

  const checkins = Array.isArray(user.checkins) ? user.checkins : [];
  const expenseDays = new Set(monthExpenses.map((r) => r.date));
  const noSpendDays = checkins.filter((d) => d >= monthFrom && d <= today && !expenseDays.has(d)).length;

  const incomeBasis = Math.max(month$.income, prevMonth$.income);
  const spendable = user.monthlyBudget > 0 ? user.monthlyBudget : incomeBasis * (1 - user.savingsPercent / 100);
  let allowance = null;
  if (spendable > 0) {
    const daily = Math.floor(Math.max(0, (spendable - (month$.expense - today$.expense)) / daysLeft) / 1000) * 1000;
    allowance = {
      basis: user.monthlyBudget > 0 ? 'budget' : 'income',
      spendable: Math.round(spendable),
      daily,
      leftToday: Math.round(daily - today$.expense),
      leftMonth: Math.round(spendable - month$.expense),
    };
  }

  const saved30 = sumBy(range(h.addDays(today, -29), today), 'SAVING');
  const goal = user.goalAmount > 0
    ? {
        title: user.goalTitle || 'Моя цель',
        amount: user.goalAmount,
        saved: savedTotal,
        left: Math.max(0, user.goalAmount - savedTotal),
        pct: Math.min(100, Math.round((savedTotal / user.goalAmount) * 100)),
        pacePerDay: saved30 / 30,
      }
    : null;

  return {
    today,
    dayOfMonth,
    monthDays,
    daysLeft,
    todayTotals: today$,
    month: month$,
    prevMonth: prevMonth$,
    week: week$,
    prevWeek: prevWeek$,
    avgDailyExpense: Math.round(avgDailyExpense),
    forecastExpense: dayOfMonth >= 3 ? Math.round((month$.expense / dayOfMonth) * monthDays) : null,
    savingsRate: month$.income > 0 ? Math.round(((month$.income - month$.expense) / month$.income) * 100) : null,
    needs,
    wants,
    byCategory,
    last7,
    todayItems: todayRows,
    checkedToday: checkins.includes(today),
    streak: computeStreak(checkins, today),
    noSpendDays,
    savedTotal,
    goal,
    allowance,
    hasData: rows.length > 0,
  };
}

// ── Советы ─────────────────────────────────────────────────────
const GENERAL_TIPS = [
  'Правило 24 часов: хочешь купить что-то не из списка — подожди сутки. Часто желание просто проходит.',
  'Иди в магазин со списком и не голодным — так корзина выходит заметно дешевле.',
  'Проверь подписки: музыка, кино, облака. Отключи те, которыми не пользовался последний месяц.',
  'Подушка безопасности — это 3–6 месяцев твоих расходов. Начни с цели в один месяц.',
  'Готовь еду дома хотя бы 5 дней из 7 — это одна из самых быстрых экономий.',
  'Для «желаний» плати наличными: расставаться с купюрами психологически тяжелее, чем с картой.',
  'Сначала заплати себе: откладывай в день зарплаты, а не то, «что останется в конце месяца».',
  'Считай покупки в часах работы. Если час твоего труда стоит 50 000, то кроссовки за 1 000 000 — это 20 часов.',
  'Большие покупки планируй заранее и лови скидки — спонтанные траты почти всегда дороже.',
  'Доход растёт от навыков. Выдели час в день на то, за что платят больше.',
  'Продай вещи, которыми не пользовался больше года, — это быстрые деньги в копилку.',
  'Перед покупкой дороже 300 000 сравни цены минимум в двух местах.',
];

function buildTips(stats) {
  const tips = [];
  const add = (priority, text) => tips.push({ priority, text });
  const { todayTotals, month, prevMonth, avgDailyExpense, allowance, goal } = stats;

  for (const c of stats.byCategory.filter((x) => x.type === 'EXPENSE' && x.limitPct !== null)) {
    if (c.limitPct >= 100) {
      add(95, `Лимит на «${c.name}» уже превышен: ${m(c.month)} из ${m(c.monthlyLimit)}. До конца месяца лучше поставить эту категорию на паузу.`);
    } else if (c.limitPct >= 80) {
      const left = c.monthlyLimit - c.month;
      add(85, `На «${c.name}» ушло ${c.limitPct}% месячного лимита, а до конца месяца ещё ${stats.daysLeft} ${h.plural(stats.daysLeft, ['день', 'дня', 'дней'])}. Осталось ${m(left)} — это ~${ma(left / stats.daysLeft)} в день.`);
    }
  }

  if (avgDailyExpense > 0 && todayTotals.expense > avgDailyExpense * 1.5) {
    const ratio = (todayTotals.expense / avgDailyExpense).toFixed(1).replace('.', ',');
    add(90, `Сегодня ты потратил ${m(todayTotals.expense)} — это в ${ratio} раза больше обычного дня (~${ma(avgDailyExpense)}). Завтра попробуй режим «только необходимое»: без кафе и покупок.`);
  }

  if (stats.forecastExpense && allowance && allowance.basis === 'income' && month.income > 0 && stats.forecastExpense > month.income) {
    add(88, `При нынешнем темпе расходы к концу месяца дойдут до ~${ma(stats.forecastExpense)}, а доход пока ${m(month.income)}. Чтобы выйти в плюс, держи траты до ${ma(allowance.daily)} в день.`);
  }

  for (const c of stats.byCategory.filter((x) => x.type === 'EXPENSE')) {
    const growth = c.prevWeek > 0 ? (c.week - c.prevWeek) / c.prevWeek : 0;
    if (growth >= 0.3 && c.week - c.prevWeek >= Math.max(20000, avgDailyExpense * 0.5)) {
      const monthly = (c.week / 7) * 30 * 0.5;
      add(80, `${c.emoji} «${c.name}» за неделю выросли на ${Math.round(growth * 100)}% (${m(c.prevWeek)} → ${m(c.week)}). Урежешь эту категорию вдвое — сэкономишь ~${ma(monthly)} в месяц и ~${ma(monthly * 12)} в год.`);
    }
  }

  if (month.income > 0 && stats.wants / month.income > 0.3) {
    const pct = Math.round((stats.wants / month.income) * 100);
    const diff = stats.wants - month.income * 0.3;
    add(75, `На желания (кафе, покупки, развлечения) уходит ${pct}% дохода. По правилу 50/30/20 — не больше 30%. Сократи желания на ~${ma(diff)}, и эти деньги пойдут в копилку.`);
  }

  if (stats.checkedToday && todayTotals.expense === 0) {
    add(70, avgDailyExpense > 0
      ? `День без трат — это мощно 💪 Такой день экономит тебе в среднем ~${ma(avgDailyExpense)}. Два таких дня в неделю — это ~${ma(avgDailyExpense * 8)} в месяц.`
      : 'День без трат — это мощно 💪 Попробуй устраивать два таких дня в неделю.');
  }

  const small = stats.byCategory
    .filter((c) => c.type === 'EXPENSE' && c.kind === 'want' && c.monthCount >= 5 && c.month / c.monthCount <= 100000)
    .sort((a, b) => b.month - a.month)[0];
  if (small) {
    const yearly = (small.month / stats.dayOfMonth) * 365;
    add(65, `Мелочи тоже считаются: ${small.monthCount} раз «${small.name}» в этом месяце — ${m(small.month)}. За год это ~${ma(yearly)}. Сократи наполовину — и в копилке будет лишних ~${ma(yearly / 2)}.`);
  }

  if (stats.savingsRate !== null && stats.savingsRate < 10 && stats.dayOfMonth >= 7) {
    add(60, `Сейчас у тебя остаётся только ${Math.max(0, stats.savingsRate)}% дохода. Правило «сначала заплати себе»: в день дохода сразу отложи 10% в копилку, остальное трать спокойно.`);
  }

  if (prevMonth.income > 0 && stats.dayOfMonth >= 20 && month.income < prevMonth.income * 0.8) {
    const pct = Math.round((1 - month.income / prevMonth.income) * 100);
    add(55, `Доход в этом месяце пока на ${pct}% ниже прошлого. Подумай о втором источнике: подработка, фриланс, продажа ненужных вещей.`);
  }

  if (!month.income && stats.dayOfMonth >= 10 && stats.hasData) {
    add(50, 'В этом месяце ещё нет записей о доходах. Запиши их — тогда я посчитаю, сколько тебе можно тратить в день.');
  }

  if (prevMonth.income > 0 && month.income > prevMonth.income) {
    const raise = month.income - prevMonth.income;
    add(50, `Доход вырос на ${Math.round((raise / prevMonth.income) * 100)}% к прошлому месяцу 🚀 Не поднимай расходы следом — отложи хотя бы половину прибавки: ~${ma(raise / 2)}.`);
  }

  if (goal && goal.left > 0) {
    if (goal.pacePerDay > 0) {
      const days = Math.ceil(goal.left / goal.pacePerDay);
      add(45, `До цели «${goal.title}» осталось ${m(goal.left)}. При нынешнем темпе (~${ma(goal.pacePerDay)} в день) дойдёшь за ${humanDays(days)}. Добавь ещё столько же в день — и срок сократится вдвое.`);
    } else {
      add(45, `До цели «${goal.title}» осталось ${m(goal.left)}. Откладывай по ~${ma(goal.left / 90)} в день — и через 3 месяца она твоя.`);
    }
  }

  if (stats.savingsRate !== null && stats.savingsRate >= 20) {
    add(40, `У тебя остаётся ${stats.savingsRate}% дохода — отличный результат 👏 Продолжай и думай, куда направить накопленное.`);
  }

  if (stats.streak >= 3) {
    add(30, `🔥 ${stats.streak} ${h.plural(stats.streak, ['день', 'дня', 'дней'])} подряд ты ведёшь учёт. Привычка записывать траты — главный шаг к контролю над деньгами.`);
  }

  return tips;
}

function rotate(list, shift) {
  if (!list.length) return list;
  const k = shift % list.length;
  return [...list.slice(k), ...list.slice(0, k)];
}

function pickAdvice(stats, count = 1) {
  const dayIndex = Math.floor(Date.parse(stats.today) / 86400000);
  const tips = buildTips(stats);
  const urgent = tips.filter((t) => t.priority >= 80).sort((a, b) => b.priority - a.priority);
  const regular = rotate(tips.filter((t) => t.priority < 80).sort((a, b) => b.priority - a.priority), dayIndex);
  const general = rotate(GENERAL_TIPS.map((text) => ({ text })), dayIndex);
  return [...urgent, ...regular, ...general].slice(0, count).map((t) => t.text);
}

// ── Отчёты за период ──────────────────────────────────────────
async function buildPeriodReport(user, from, to, prevFrom, prevTo) {
  const rows = await Transaction.listByUser(user.id, { from: prevFrom, to });
  const cur = rows.filter((r) => r.date >= from && r.date <= to);
  const prev = rows.filter((r) => r.date >= prevFrom && r.date <= prevTo);

  const byCat = new Map();
  const byDay = new Map();
  for (const r of cur.filter((x) => x.type === 'EXPENSE')) {
    const key = r.category ? `${r.category.emoji} ${r.category.name}` : '📦 Без категории';
    byCat.set(key, (byCat.get(key) || 0) + r.amount);
    byDay.set(r.date, (byDay.get(r.date) || 0) + r.amount);
  }
  const days = [...byDay.entries()].sort((a, b) => b[1] - a[1]);

  return {
    income: sumBy(cur, 'INCOME'),
    expense: sumBy(cur, 'EXPENSE'),
    saving: sumBy(cur, 'SAVING'),
    prevIncome: sumBy(prev, 'INCOME'),
    prevExpense: sumBy(prev, 'EXPENSE'),
    top: [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3),
    maxDay: days[0] || null,
    count: cur.length,
  };
}

module.exports = { buildStats, pickAdvice, buildPeriodReport, GENERAL_TIPS };
