const h = require('../core/helpers');

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

// Год нужен, только если без него день примут за ближайший
function day(date, today = date) {
  const { year, month, day: number } = h.partsOf(date);
  return `${h.isFar(date, today) ? `${year}-yil ` : ''}${number}-${MONTHS[month]}`;
}

module.exports = {
  language: 'O‘zbekcha',
  sum: 'so‘m',

  // ── Дни ──
  day,
  weekdays: ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'],
  month(date) {
    const name = MONTHS[h.partsOf(date).month];
    return name[0].toUpperCase() + name.slice(1);
  },
  when(date, today) {
    const ago = h.daysBetween(date, today);
    if (ago === 0) return 'Bugun';
    return ago === 1 ? 'Kecha' : `${day(date, today)} kuni`;
  },
  due(date, today) {
    const left = h.daysBetween(today, date);
    if (left === 0) return 'bugun';
    if (left === 1) return 'ertaga';
    return left < 0 ? `${-left} kun kechikdi` : day(date, today);
  },

  // ── Названия ──
  kinds: {
    income: 'Daromad',
    loan: 'Qarzga olindi',
    lent: 'Qarzga berildi',
    returned: 'Qarz qaytdi',
    fixed: 'To‘lovlar',
    debt: 'Qarzlar',
    vital: 'Muhim',
    extra: 'Ixtiyoriy',
    goal: 'Maqsadlar',
    invest: 'Investitsiya',
  },
  debtRecords: {
    loan: (who) => `Qarzga olindi (${who})`,
    debt: (who) => `Qarz (${who})`,
    lent: (who) => `Qarzga berildi (${who})`,
    returned: (who) => `Qarz qaytdi (${who})`,
  },
  refund: 'Qaytgan pul',
  was: (sum) => `avval ${sum}`,
  debts: {
    mine: {
      title: 'Qarzlar',
      name: (who) => `Qarz (${who})`,
      what: (who) => `Qarz (${who})`,
      due: (when) => `qaytarish: ${when}`,
      left: (who, money) => `${who}: yana ${money} qaytarish kerak`,
      closed: (who) => `${who}: qarz to‘liq qaytarildi`,
      button: (who) => `Qaytarildi: ${who}`,
    },
    lent: {
      title: 'Sizdan qarzdorlar',
      name: (who) => `Sizdan qarzdor (${who})`,
      what: (who) => `Qarzni qaytarib olish (${who})`,
      due: (when) => `qaytaradi: ${when}`,
      left: (who, money) => `${who}: yana ${money} qaytarishi kerak`,
      closed: (who) => `${who}: qarz to‘liq qaytdi`,
      button: (who) => `Qaytardi: ${who}`,
    },
    earned: {
      name: (who) => `Ish uchun to‘lashi kerak (${who})`,
      what: (who) => `To‘lovni olish (${who})`,
      due: (when) => `to‘laydi: ${when}`,
      closed: (who) => `${who}: hammasini to‘ladi`,
      button: (who) => `To‘ladi: ${who}`,
    },
  },
  names: {
    'Семья': 'Oila',
    'Бензин': 'Benzin',
    'Продукты': 'Oziq-ovqat',
    'Для себя': 'O‘zim uchun',
    'Транспорт': 'Transport',
    'Здоровье и спорт': 'Sog‘liq va sport',
    'Образование': 'Ta’lim',
    'Дом и счета': 'Uy va kommunal',
    'Кафе и рестораны': 'Kafe va restoran',
    'Мелочи': 'Mayda-chuyda',
    'Покупки': 'Xaridlar',
    'Развлечения': 'Ko‘ngilochar',
    'Подарки и помощь': 'Sovg‘a va yordam',
    'Другое': 'Boshqa',
    'Зарплата': 'Oylik',
    'Фриланс и проекты': 'Frilans va loyihalar',
    'Бизнес и продажи': 'Biznes va savdo',
    'Другие доходы': 'Boshqa daromad',
    'Копилка': 'Jamg‘arma',
    'Инвестиции': 'Investitsiya',
  },
  commands: {
    checkin: 'Kunni yozish',
    accounts: 'Hisoblarda qancha pul bor',
    debts: 'Kimga qarzsiz va kim sizdan qarzdor',
    today: 'Bugun nima yozilgan',
    week: 'Oxirgi 7 kun',
    language: 'Til / Язык',
    help: 'Qanday foydalaniladi',
  },
  buttons: {
    open: 'Ochish',
    write: 'Yozish',
    talk: 'Gaplashish',
    answer: 'Shu yerda javob berish',
    nothing: 'Hech narsa',
    nothingMore: 'Boshqa hech narsa',
    undo: 'Bekor qilish',
    account: 'Boshqa hisob',
    fix: 'Tuzatish',
    other: 'Boshqa',
    back: 'Orqaga',
    paid: (title) => `To‘landi: ${title}`,
    later: 'Muddatni surish',
    voice: 'Ulash',
    topUp: 'To‘ldirish',
  },

  // ── Знакомство ──
  closed: (id) => `Bu shaxsiy bot, undan boshqalar foydalana olmaydi. Shu akkauntning ID raqami: ${id}`,
  hello: (name) => (name ? `Assalomu alaykum, ${name}.` : 'Assalomu alaykum.'),
  everyEvening: (time) => `Har kuni soat ${time} da qancha topganingiz va sarflaganingizni so‘rayman.`,
  eveningOff: 'Kechki suhbat hozir o‘chirilgan, uni ilova sozlamalarida yoqish mumkin.',
  aboutPayments: 'To‘lov va qarzlarni bir kun oldin, o‘z kunida va to‘landi deb belgilamaguningizcha har kuni eslataman.',
  writeHere: 'Shu yerning o‘zida bitta xabar bilan yozsangiz ham bo‘ladi:',
  examples: ['benzin 120 ming', 'onamga 500 ming, energetik 15 ming', '+3 mln oylik'],
  inApp: 'Hisoblarda qancha pul bor va u qayerga ketyapti — hammasi ilovada.',
  languageSet: 'Tayyor, endi o‘zbekcha gaplashamiz.',
  currencySet: (inCurrency) => `Tayyor, umumiy summalarni endi ${inCurrency} ko‘rsataman.`,
  oldMenu: 'Bu tugmalar endi yo‘q: ilova yozish maydonining chap tomonidan ochiladi, buyruqlar «/» menyusida.',
  help: {
    write: 'Nimaga va qancha ketganini yozing:',
    currency: 'Boshqa valyuta va hisobni ham shu yerda aytish mumkin:',
    currencyExample: 'mijoz 300$ kartaga',
    payment: 'Doimiy to‘lovning nomi va summasini yozsangiz, u o‘zi yopiladi:',
    paymentExample: 'uy ijarasi 3 mln',
    app: 'Hisoblar, to‘lovlar, qarzlar, maqsadlar va kechki suhbat vaqti ilovada, tugmasi yozish maydonining chap tomonida.',
  },

  // ── Голосовые и ИИ ──
  ai: {
    help: 'Qancha topganingiz, sarflaganingiz, o‘tkazganingiz, qarzga olganingiz yoki berganingizni ovozli xabarda ayting yoki yozing, hammasini o‘zim ajratib, hisoblab chiqaman. Yozuvni tuzatish, hisob, to‘lov yoki qarz qo‘shish va bir oyda qancha ketganini so‘rash ham mumkin. O‘zbekcha, ruscha yoki aralash gapiravering.',
    evening: 'Ovozli xabarda ayting yoki yozing, hammasini yozib qo‘yaman.',
    okay: 'Xo‘p',
    simple: 'Oddiy qoidalar bo‘yicha yozyapman, natijani tekshiring.',
    again: 'Hech narsa yozilmadi. Ovozli xabarni keyinroq yana yuboring yoki yozib yuboring.',
    noKey: 'Ovozli xabarlarni tushunishim uchun sun’iy intellekt kerak. U ilovada bir marta ulanadi.',
    tooLong: 'Yozuv juda uzun. 10 daqiqagacha bo‘lgan ovozli xabar yuboring.',
    notHeard: 'So‘zlar eshitilmadi. Yana bir marta ayting yoki yozing.',
  },
  live: {
    hello: ['Salom! Xo‘sh, bugun qancha ketdi?', 'O, salom! Qani, pullar nima bo‘ldi?', 'Salom! Nima gap, nimaga sarflading, nima topding?'],
    again: ['Ha, eshitaman.', 'Ha, shu yerdaman. Gapir.', 'Xo‘sh, yana nima?'],
  },

  // ── Записи ──
  saved: 'Yozildi',
  changed: 'Tuzatildi',
  removed: 'O‘chirildi',
  cancelled: 'Bekor qilindi',
  lines: {
    account: (title) => `«${title}» hisobi`,
    payment: (title, money, period, due) => `«${title}» to‘lovi: ${period} ${money}, muddati ${due}`,
    goal: (title, money) => `«${title}» maqsadi: ${money}`,
    bought: (title) => `Sotib olindi: ${title}`,
  },
  periods: { once: 'bir marta', week: 'har hafta', month: 'har oy', quarter: 'har chorakda', year: 'har yili' },
  times: (count) => `yana ${count} marta`,
  gone: 'Bu yozuvlar allaqachon o‘chirilgan.',
  next: (title, date) => `${title}, keyingi to‘lov: ${day(date)}`,
  whatIsIt: (money) => `${money}. Bu nima?`,
  noAmount: 'Summani ko‘rmayapman. Masalan, shunday yozing:',
  noAmountInAnswer: 'Summani ko‘rmayapman. Masalan: <code>250 ming</code>. Hech narsa bo‘lmagan bo‘lsa, <code>0</code> deb yozing.',
  whereTo: 'Pul qayerga tushdi?',
  whereFrom: 'Qaysi hisobdan?',
  income: 'Daromad',
  spent: 'Xarajat',
  left: 'Qoldi',
  frozen: 'Maqsadlar uchun muzlatilgan',
  total: 'Jami',
  accounts: 'Hisoblar',
  noAccounts: 'Hozircha hisob yo‘q. Ilovada kartalaringiz va naqd pulingizni qo‘shing, shunda qayerda qancha pul borligini bilib turaman.',
  debtWas: (money) => `jami ${money} edi`,
  noDebts: 'Qarz yo‘q. Olingan qarz ilovada, «To‘lovlar» bo‘limida, berilgan qarz esa asosiy ekranda, kartalar yonida qo‘shiladi.',
  inAppOnly: {
    debt: 'Yangi qarz ilovada qo‘shiladi: kim berdi, qancha va qachon qaytarish kerak. Bu xabardan hech narsa yozilmadi.',
    lent: 'Qarzga berilgan pul ilovada qo‘shiladi: kimga, qancha va qachon qaytaradi. Bu xabardan hech narsa yozilmadi.',
  },
  postpone: 'Qancha muddatga suramiz?',
  postponeFor: { 3: '3 kunga', 7: 'Bir haftaga', 30: '30 kunga' },
  todayTitle: (date) => `Bugun, ${day(date)}`,
  nothing: 'Hech narsa yozilmagan.',
  more: (count) => `…va yana ${count} ta`,
  last7: (from, to) => `7 kun: ${day(from)} — ${day(to)}`,
  nothingLast7: 'Oxirgi 7 kunda hech narsa yozilmagan.',

  // ── Что он сделал, по шагам ──
  steps: {
    did: () => ({
      looked: 'Ko‘rib chiqdim', opened: 'Ochdim', took: 'Yechdim', put: 'Qo‘ydim', wrote: 'Yozib qo‘ydim', froze: 'Ajratib qo‘ydim', unfroze: 'Muzdan chiqardim', moved: 'O‘tkazdim',
      added: 'Qo‘shdim', changed: 'Tuzatdim', removed: 'O‘chirdim', marked: 'Belgiladim', shared: 'Ajratdim', counted: 'Hisobladim', ordered: 'Tartibladim',
      remembered: 'Eslab qoldim', forgot: 'Unutdim', set: 'O‘zgartirdim', now: 'Endi', failed: 'Bo‘lmadi', reads: 'O‘qiyapman',
    }),
    looked({ photos, accounts, payments, debts, goals, records }) {
      const counts = [[photos, 'surat'], [accounts, 'hisob'], [payments, 'to‘lov'], [debts, 'qarz'], [goals, 'maqsad'], [records, 'yozuv']].filter(([count]) => count).map(([count, name]) => `${count} ta ${name}`);
      return counts.join(', ') || 'hozircha bo‘sh';
    },
    closed: (site) => `${site} saytini ochish`,
    outside: (line) => `hisoblarga tegmasdan: ${line}`,
    nowhere: 'hisobsiz',
    share: (who, money) => `boshqaning ulushi: ${who}, ${money}`,
    goals: (titles) => `maqsadlar, muhimi birinchi: ${titles}`,
    all: (money) => `hisoblardagi hamma pul: ${money}`,
    empty: 'hech narsa yozilmagan',
    over: (title) => `${title}: boshqa to‘lash kerak emas`,
    credit: (money) => `OpenAI hisobida ${money}`,
    set: {
      language: (name) => `til: ${name}`,
      currency: (name) => `valyuta: ${name}`,
      country: (name) => `davlat: ${name || 'telefon bo‘yicha'}`,
      reminderTime: (time) => `kechki suhbat: soat ${time}`,
      remindersOn: (isOn) => `kechki suhbat: ${isOn ? 'yoqildi' : 'o‘chirildi'}`,
      assistantName: (name) => `ismim: ${name}`,
      assistantVoice: (isFemale) => `ovozim: ${isFemale ? 'ayol' : 'erkak'} ovozi`,
      freezePercent: (percent) => `daromaddan ajrataman: ${percent}%`,
    },
  },

  // ── Онлайн-школа ── слова те же, что в самой школе: «Sof foyda», «Hali olinmagan»
  school: {
    title: 'Onlayn maktab',
    connected: (money) => `Onlayn maktab ulandi. Hali olinmagan: ${money}. Endi hammasi o‘zi bo‘ladi: u yerda sof foydangiz oshsa, bu yerda daromad oshadi, pulni olsangiz, u hisobingizda paydo bo‘ladi.`,
    taken: 'Maktabdan olingan pul',
    returned: 'Pul maktabga qaytdi',
    corrected: 'Maktabda bu tuzatildi',
    refused: 'Onlayn maktab kalitni endi qabul qilmayapti, u yerdagi daromad bu yerga kelmayapti. U yerda yangisini yarating, «Moliya» → «API», va menga yuboring.',
  },

  // ── Запись дня ──
  askIncome: (when) => `${when} qancha topdingiz?`,
  askSpent: (when) => `${when} qancha sarfladingiz?`,
  already: (money) => `Yozib qo‘yilgan: ${money}`,
  incomeExample: 'Masalan: <code>oylik 3 mln</code>',
  spentExample: 'Ro‘yxat qilib yozsangiz ham bo‘ladi: <code>benzin 120 ming, onamga 500 ming, energetik 15 ming</code>',
  dayDone: (date) => `${day(date)}: kun yozildi`,

  // ── Бот пишет сам ──
  evening: 'Bugun qancha topdingiz va qancha sarfladingiz?',
  eveningAlready: (income, spent) => `Yozib qo‘yilgan: daromad ${income}, xarajat ${spent}`,
  reminder: 'Eslatma',
  unpaid: 'Hali belgilanmagan:',
  allPaid: 'Hammasi belgilandi.',
  weekTitle: (from, to) => `Hafta: ${day(from)} — ${day(to)}`,

  // ── Ошибки ──
  crashed: 'Nimadir xato ketdi. Nima yozilganini tekshiring: /today',
  errors: {
    failed: 'Bo‘lmadi, yana urinib ko‘ring',
    kind: 'Bu qanday pul ekanini tanlang',
    amount: 'Summani kiriting',
    date: 'Sanani tekshiring',
    future: 'Bu kun hali kelmagan',
    record: 'Yozuv topilmadi',
    category: 'Turkum topilmadi',
    account: 'Hisob topilmadi',
    accountTitle: 'Hisob nomini yozing',
    currency: 'Bu valyutaning kursi menda yo‘q',
    sameAccount: 'Ikki xil hisobni tanlang',
    transfer: 'O‘tkazma topilmadi',
    payment: 'To‘lov topilmadi',
    paid: 'Bu to‘lov allaqachon belgilangan',
    paymentTitle: 'Nima uchun to‘lashingizni yozing',
    period: 'Qanchalik tez-tez to‘lashingizni tanlang',
    paymentDate: 'To‘lov sanasini tanlang',
    autoPast: 'Bu sana o‘tib ketgan, keyingi yechilish kunini tanlang',
    tooOld: 'Bu sana juda eski',
    debt: 'Qarz topilmadi',
    debtTitle: 'Ism yoki nomini yozing',
    repaid: 'Bu qarz allaqachon yopilgan',
    goal: 'Maqsad topilmadi',
    fact: 'Buni shundoq ham eslamayman',
    goalTitle: 'Nimaga yig‘ayotganingizni yozing',
    time: 'Vaqtni SS:DD shaklida yozing',
    picture: 'Rasm to‘g‘ri kelmadi, boshqasini tanlang',
    keyFormat: 'Bu OpenAI kalitiga o‘xshamaydi, u sk- bilan boshlanadi',
    aiKey: 'OpenAI kalitni qabul qilmayapti: uni to‘liq nusxalang yoki yangisini yarating',
    aiMoney: 'OpenAI hisobida 0 $. To‘ldiring, keyin davom etamiz',
    aiDown: 'OpenAI hozir javob bermayapti',
    aiUnclear: 'Sun’iy intellekt buni tushuna olmadi',
    notHeard: 'So‘zlar eshitilmadi, yana bir marta ayting',
    school: 'Bu hisobni onlayn maktab yuritadi, undagi pul faqat maktab bilan birga o‘zgaradi',
    schoolKey: 'Maktab bu kalitni qabul qilmayapti. Uni to‘liq nusxalang yoki yangisini yarating: «Moliya» → «API»',
    schoolDown: 'Maktab hozir javob bermayapti, keyinroq urinib ko‘ring',
    schoolOther: 'Boshqa maktab ulangan, avval uni uzing',
  },
};
