const MONTHS_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

function plural(count, [one, few, many]) {
  const tens = count % 100;
  const last = count % 10;
  if (tens > 10 && tens < 20) return many;
  if (last === 1) return one;
  return last > 1 && last < 5 ? few : many;
}

export default {
  language: 'Русский',
  sum: 'сум',

  // ── Дни ──
  months: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
  day: (date, month) => `${date} ${MONTHS_OF[month]}`,
  today: 'Сегодня',
  yesterday: 'Вчера',
  dueToday: 'сегодня',
  dueTomorrow: 'завтра',
  late: (days) => `просрочен на ${days} ${plural(days, ['день', 'дня', 'дней'])}`,

  // ── Общее ──
  tabs: { overview: 'Обзор', day: 'Записать', payments: 'Платежи', goals: 'Цели' },
  kinds: { income: 'Доход', fixed: 'Платежи', vital: 'Важное', extra: 'Необязательное', goal: 'Цели', invest: 'Инвестиции' },
  back: 'Назад',
  add: 'Добавить',
  save: 'Сохранить',
  saved: 'Сохранено',
  edit: 'Изменить',
  undo: 'Отменить',
  remove: 'Удалить',
  removeSure: 'Нажми ещё раз, чтобы удалить',
  amount: 'Сумма',
  addZeros: 'Добавить три нуля',
  date: 'Дата',
  prevMonth: 'Прошлый месяц',
  nextMonth: 'Следующий месяц',
  prevDay: 'Прошлый день',
  nextDay: 'Следующий день',
  loading: 'Загружаю',
  failed: 'Не загрузилось',
  again: 'Ещё раз',
  offline: 'Нет связи с сервером',
  noAnswer: 'Сервер не отвечает, попробуй ещё раз',
  outside: 'Открой в Telegram',
  outsideText: 'Приложение открывается из бота, кнопкой слева от поля ввода.',

  // ── Обзор ──
  allTime: 'Всё время',
  forAllTime: 'за всё время',
  left: 'Осталось',
  result: 'Итог',
  spent: 'Расход',
  whereMoney: 'Где у тебя деньги?',
  whereMoneyText: 'Добавь карты и наличные. У каждого счёта свой остаток в своей валюте, дальше он считается сам.',
  whereTo: 'Куда пришли деньги?',

  // ── Счета ──
  accounts: 'Счета',
  account: 'Счёт',
  newAccount: 'Новый счёт',
  addAccount: 'Добавить счёт',
  accountKinds: { card: 'Карта', cash: 'Наличные' },
  accountKind: 'Карта или наличные',
  accountTitle: 'Название',
  currency: 'Валюта',
  digits: 'Последние 4 цифры карты',
  balanceNow: 'Сколько там сейчас',
  isMain: 'Основной счёт',
  isMainHint: 'Расходы уходят с него, если не выбран другой',
  closeWarning: 'Записи останутся, а деньги этого счёта уйдут из остатка',
  closedAccount: 'Закрытый счёт',
  nothingInMonth: 'В этом месяце по счёту ничего не было.',

  // ── Перевод и обмен ──
  transfer: 'Перевести',
  transferTitle: 'Перевод или обмен',
  transferTo: (title) => `Перевод: ${title}`,
  transferFrom: (title) => `Перевод из: ${title}`,
  from: 'Откуда',
  to: 'Куда',
  sent: 'Сколько ушло',
  received: 'Сколько пришло',
  byRate: 'Посчитано по курсу Центробанка. Если пришло другое, исправь.',

  // ── Записи ──
  record: 'Записать',
  recorded: 'Записано',
  recordTitle: 'Запись',
  whatIsIt: 'Что это',
  whatFor: 'На что',
  name: 'Название',
  note: 'Комментарий',
  closesDue: (day) => `Закроет срок: ${day}`,
  paidFrom: 'С какого счёта',
  cameTo: 'Куда пришли деньги',

  // ── Платежи ──
  payment: 'Платёж',
  newPayment: 'Новый платёж',
  addPayment: 'Добавить платёж',
  paymentsEmpty: 'Аренда, школа, подписки: всё, что платишь по расписанию. Бот напомнит накануне, в срок и каждый день после, пока не отметишь оплату.',
  perMonth: 'в месяц',
  paid: 'Оплачено',
  paidWhat: (title) => `${title}: оплачено`,
  willCharge: (day) => `спишется ${day}`,
  auto: 'Списывается само',
  autoHint: 'Запишется в расходы без напоминаний',
  paymentFor: 'За что',
  howMuch: 'Сколько',
  nextPayment: 'Следующий платёж',
  howOften: 'Как часто',
  periods: { week: 'Неделя', month: 'Месяц', quarter: 'Квартал', year: 'Год' },
  ideas: 'Подсказки',
  rent: 'Аренда дома',
  carRent: 'Аренда машины',
  school: 'Школа',

  // ── Цели ──
  goal: 'Цель',
  newGoal: 'Новая цель',
  addGoal: 'Добавить цель',
  goalsEmpty: 'MacBook, машина: то, на что копишь. Здесь видно, сколько уже отложено.',
  savedOf: (saved, amount) => `${saved} из ${amount}`,
  putAside: (title) => `Отложить: ${title}`,
  invest: 'Инвестировать',
  bought: 'Куплено',
  boughtPrice: 'куплено',
  goalFor: 'На что',
  price: 'Сколько стоит',
  missing: (money) => `Ещё ${money} запишется в расходы`,
  savedToo: 'Её пополнения тоже удалятся',
  returnGoal: 'Вернуть в цели',

  // ── Настройки ──
  settings: 'Настройки',
  chooseLanguage: 'Язык',
  botOff: 'Бот не подключён: вопросы и напоминания не придут.',
  connect: 'Подключить',
  evening: 'Вечерний вопрос',
  eveningHint: 'Бот спросит, сколько заработано и потрачено',
  eveningTime: 'Во сколько',
};
