// О чём помощник заговаривает сам: вечером — как прошёл день, раз в неделю — отчёт и советы, а когда его позвали поговорить — первые слова
const Message = require('../models/Message');
const { textsFor } = require('../i18n');
const { begin } = require('./assistant');
const { roundTo } = require('./currency');
const { reportData, reportOf } = require('./messages');
const h = require('./helpers');

// Советы нужны раз в неделю, зато толковые: для них модель посильнее
const MENTOR = { model: 'gpt-6.1-terra', timeout: 60000 };

// Сказанное первым остаётся в разговоре: на него и отвечают
async function opening(user, occasion, options) {
  const say = await begin(user, occasion, options);
  await Message.create({ userId: user.id, role: 'assistant', text: say, spoken: true });
  return say;
}

const callEvening = (user) => opening(user, 'evening');

async function callWeek(user, from, to) {
  const t = textsFor(user.language);
  const weekOf = async (since, until) => {
    const report = reportData(await reportOf(user, { from: since, to: until }, t));
    return { ...report, left: roundTo(report.income - report.spent, report.currency) };
  };
  const [week, before] = await Promise.all([weekOf(from, to), weekOf(h.addDays(from, -7), h.addDays(to, -7))]);
  return opening(user, 'week', { facts: { week, week_before: before }, ...MENTOR });
}

// Пока открывается линия, он придумывает, с чего начать. В разговор эти слова попадут, только если на них ответят
async function greet(user) {
  const [last] = await Message.listLast(user.id, { take: 1 });
  const facts = { how: 'live', ...(last && { minutes_since_talk: Math.round((Date.now() - last.createdAt) / 60000) }) };
  return begin(user, 'live', { facts, effort: 'low', isUrgent: true, timeout: 5000 });
}

module.exports = { callEvening, callWeek, greet };
