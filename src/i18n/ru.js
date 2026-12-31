const h = require('../core/helpers');

const MONTHS_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

function plural(count, [one, few, many]) {
  const tens = count % 100;
  const last = count % 10;
  if (tens > 10 && tens < 20) return many;
  if (last === 1) return one;
  return last > 1 && last < 5 ? few : many;
}

function day(date) {
  const { month, day: number } = h.partsOf(date);
  return `${number} ${MONTHS_OF[month]}`;
}

module.exports = {
  language: 'Русский',
  sum: 'сум',

  // ── Дни ──
  day,
  month: (date) => MONTHS[h.partsOf(date).month],
  when(date, today) {
    const ago = h.daysBetween(date, today);
    if (ago === 0) return 'сегодня';
    return ago === 1 ? 'вчера' : day(date);
  },
  due(date, today) {
    const left = h.daysBetween(today, date);
    if (left === 0) return 'сегодня';
    if (left === 1) return 'завтра';
    return left < 0 ? `просрочен на ${-left} ${plural(-left, ['день', 'дня', 'дней'])}` : day(date);
  },
  payBack(date, today) {
    return date < today ? this.due(date, today) : `отдать ${this.due(date, today)}`;
  },

  // ── Названия ──
  kinds: {
    income: 'Доход',
    loan: 'Взято в долг',
    fixed: 'Платежи',
    debt: 'Долги',
    vital: 'Важное',
    extra: 'Необязательное',
    goal: 'Цели',
    invest: 'Инвестиции',
  },
  debtRecords: { loan: (who) => `Взято в долг (${who})`, debt: (who) => `Долг (${who})` },
  names: {}, // общие категории в базе и так названы по-русски
  commands: {
    checkin: 'Записать день',
    accounts: 'Сколько денег на счетах',
    debts: 'Кому и сколько отдать',
    today: 'Что записано сегодня',
    week: 'Последние 7 дней',
    language: 'Til / Язык',
    help: 'Как пользоваться',
  },
  buttons: {
    open: 'Открыть',
    write: 'Записать',
    answer: 'Ответить здесь',
    nothing: 'Ничего',
    nothingMore: 'Больше ничего',
    undo: 'Отменить',
    account: 'Другой счёт',
    fix: 'Исправить',
    other: 'Другое',
    paid: (title) => `Оплачено: ${title}`,
    repaid: (who) => `Отдано: ${who}`,
  },

  // ── Знакомство ──
  hello: (name) => (name ? `Привет, ${name}.` : 'Привет.'),
  everyEvening: (time) => `Каждый вечер в ${time} я спрошу, сколько заработано и потрачено.`,
  eveningOff: 'Вечерний вопрос сейчас выключен, его можно включить в настройках приложения.',
  aboutPayments: 'О платежах и долгах напомню накануне, в срок и каждый день после, пока не отметишь оплату.',
  writeHere: 'Записать можно и прямо здесь, одним сообщением:',
  examples: ['бензин 120к', 'маме 500к, энергетик 15к', '+3 млн зарплата'],
  inApp: 'Сколько денег на счетах и куда они уходят — в приложении.',
  languageSet: 'Готово, дальше говорим по-русски.',
  oldMenu: 'Этих кнопок больше нет: приложение открывается слева от поля ввода, команды — в меню «/».',
  help: {
    write: 'Напиши, на что и сколько:',
    currency: 'Другую валюту и счёт можно назвать там же:',
    currencyExample: 'клиент 300$ на ФОП',
    payment: 'Регулярный платёж закроется сам, если назвать его и сумму:',
    paymentExample: 'аренда дома 3 млн',
    app: 'Счета, платежи, долги, цели и время вечернего вопроса — в приложении, кнопка слева от поля ввода.',
  },

  // ── Записи ──
  saved: 'Записано',
  cancelled: 'Отменено',
  gone: 'Эти записи уже удалены.',
  next: (title, date) => `${title}, следующий платёж: ${day(date)}`,
  whatIsIt: (money) => `${money}. Что это?`,
  noAmount: 'Не вижу суммы. Напиши, например:',
  noAmountInAnswer: 'Не вижу суммы. Например: <code>250к</code>. Если ничего не было, напиши <code>0</code>.',
  whereTo: 'Куда пришли деньги?',
  income: 'Доход',
  spent: 'Расходы',
  left: 'Осталось',
  total: 'Всего',
  accounts: 'Счета',
  noAccounts: 'Счетов пока нет. Добавь в приложении карты и наличные, и я буду знать, где сколько денег.',
  debtWas: (money) => `всего было ${money}`,
  debtLeft: (who, money) => `${who}: осталось отдать ${money}`,
  debtClosed: (who) => `${who}: долг отдан`,
  noDebts: 'Долгов нет. Новый долг заводится в приложении, во вкладке «Платежи».',
  newDebt: 'Новый долг заводится в приложении: кто одолжил, сколько и когда отдать. Из этого сообщения ничего не записано.',
  todayTitle: (date) => `Сегодня, ${day(date)}`,
  nothingToday: 'Ничего не записано.',
  more: (count) => `…и ещё ${count}`,
  last7: (from, to) => `7 дней: ${day(from)} — ${day(to)}`,
  nothingLast7: 'За последние 7 дней ничего не записано.',

  // ── Запись дня ──
  askIncome: (when) => `Сколько заработано ${when}?`,
  askSpent: (when) => `Сколько потрачено ${when}?`,
  already: (money) => `Уже записано: ${money}`,
  incomeExample: 'Например: <code>зарплата 3 млн</code>',
  spentExample: 'Можно списком: <code>бензин 120к, маме 500к, энергетик 15к</code>',
  dayDone: (date) => `${day(date)}: день записан`,

  // ── Бот пишет сам ──
  evening: 'Сколько сегодня заработано и потрачено?',
  eveningAlready: (income, spent) => `Уже записано: доход ${income}, расходы ${spent}`,
  reminder: 'Напоминание',
  unpaid: 'Не оплачено:',
  allPaid: 'Всё отмечено.',
  weekTitle: (from, to) => `Неделя: ${day(from)} — ${day(to)}`,

  // ── Ошибки ──
  crashed: 'Что-то пошло не так. Проверь, что записано: /today',
  errors: {
    failed: 'Не получилось, попробуй ещё раз',
    kind: 'Выбери, что это за деньги',
    amount: 'Укажи сумму',
    date: 'Проверь дату',
    future: 'Эта дата ещё не наступила',
    record: 'Запись не найдена',
    category: 'Категория не найдена',
    account: 'Счёт не найден',
    accountTitle: 'Напиши название счёта',
    currency: 'Выбери валюту',
    sameAccount: 'Выбери два разных счёта',
    transfer: 'Перевод не найден',
    payment: 'Платёж не найден',
    paid: 'Этот платёж уже отмечен',
    paymentTitle: 'Напиши, за что платишь',
    period: 'Выбери, как часто платишь',
    paymentDate: 'Выбери дату платежа',
    autoPast: 'Эта дата уже прошла, выбери следующее списание',
    tooOld: 'Слишком давняя дата',
    debt: 'Долг не найден',
    debtTitle: 'Напиши, кто одолжил',
    repaid: 'Этот долг уже отдан',
    goal: 'Цель не найдена',
    goalTitle: 'Напиши, на что копишь',
    time: 'Время в формате ЧЧ:ММ',
  },
};
