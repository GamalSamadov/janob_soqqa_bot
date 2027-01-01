export function num(value) {
  const rounded = Math.round(Number(value) || 0);
  const sign = rounded < 0 ? '−' : '';
  return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function money(value) {
  return `${num(value)} сум`;
}

export function compact(value) {
  const abs = Math.abs(Number(value) || 0);
  const sign = Number(value) < 0 ? '−' : '';
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(1).replace('.0', '').replace('.', ',')} млрд`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1).replace('.0', '').replace('.', ',')} млн`;
  if (abs >= 1e3) return `${sign}${Math.round(abs / 1e3)} тыс`;
  return `${sign}${Math.round(abs)}`;
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

export function dayLabel(day) {
  const [, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS_NOM[m - 1]} ${y}`;
}

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

export function timeLabel(iso) {
  return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export function parseAmount(text) {
  const digits = String(text).replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

export const TYPE_LABEL = { INCOME: 'Доход', EXPENSE: 'Расход', SAVING: 'Накопления' };
export const TYPE_CLASS = { INCOME: 'income', EXPENSE: 'expense', SAVING: 'saving', LOAN: 'income', LENT: 'expense' };
export const TYPE_SIGN = { INCOME: '+', EXPENSE: '−', SAVING: '→ ', LOAN: '+', LENT: '−' };
// Те же группы, что в src/core/kinds.js
export const KINDS = {
  income: { label: 'Доход', type: 'INCOME' },
  fixed: { label: 'Платежи', type: 'EXPENSE' },
  vital: { label: 'Важное', type: 'EXPENSE' },
  extra: { label: 'Необязательное', type: 'EXPENSE' },
  goal: { label: 'Цели', type: 'SAVING' },
  invest: { label: 'Инвестиции', type: 'SAVING' },
};
export const SOURCE_LABEL = { app: 'Mini App', bot: 'Бот', voice: 'Голос', checkin: 'Итог дня', auto: 'Автосписание', purchase: 'Покупка цели', school: 'Онлайн-школа', admin: 'Админка' };
