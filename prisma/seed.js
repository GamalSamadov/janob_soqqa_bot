const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

// Группы (kind) описаны в src/core/kinds.js. По ключевым словам бот сам находит категорию: «бензин 120к»
const categories = [
  // ── Важное ──
  {
    name: 'Семья', emoji: '👪', type: 'EXPENSE', kind: 'vital', color: '#FFEDD5',
    description: 'Маме, жене, мужу, детям',
    keywords: 'мам, пап, жен, муж, семь, родител, дочер, дочк, сын, ребен, детск, oila, onam, xotin, otam, ayol, erim, bola, farzand, qizim, o‘g‘lim, ukam, opam, akam',
  },
  {
    name: 'Бензин', emoji: '⛽', type: 'EXPENSE', kind: 'vital', color: '#E0F2FE',
    description: 'Заправка машины',
    keywords: 'бензин, заправ, метан, пропан, азс, benzin, metan, propan, zapravka, yoqilg‘i',
  },
  {
    name: 'Продукты', emoji: '🛒', type: 'EXPENSE', kind: 'vital', color: '#ECFDF5', monthlyLimit: 2500000,
    description: 'Супермаркет, базар, всё для дома и кухни',
    keywords: 'продукт, магазин, еда, хлеб, мясо, овощ, фрукт, молок, базар, рынок, супермаркет, корзинк, макро, havas, ovqat, oziq, bozor, do‘kon, go‘sht, sabzavot, meva, sut, supermarket, korzinka, makro',
  },
  {
    name: 'Для себя', emoji: '🙂', type: 'EXPENSE', kind: 'vital', color: '#DCFCE7',
    description: 'Нужные вещи для себя',
    keywords: 'себе, себя, стриж, парикмахер, барбер, гигиен, o‘zim, sartarosh, soch',
  },
  {
    name: 'Транспорт', emoji: '🚕', type: 'EXPENSE', kind: 'vital', color: '#E0F2FE', monthlyLimit: 600000,
    description: 'Такси, метро, парковка, ремонт машины',
    keywords: 'такси, яндекс, метро, автобус, парковк, проезд, машин, авто, yandex, taksi, metro, avtobus, mashina, parkovka',
  },
  {
    name: 'Здоровье и спорт', emoji: '💊', type: 'EXPENSE', kind: 'vital', color: '#DCFCE7',
    description: 'Аптека, врачи, спортзал',
    keywords: 'аптек, лекарств, врач, клиник, анализ, стоматолог, зуб, спорт, зал, фитнес, dori, shifokor, doktor, klinika, tish, sport, zal',
  },
  {
    name: 'Образование', emoji: '📚', type: 'EXPENSE', kind: 'vital', color: '#DBEAFE',
    description: 'Курсы, книги, обучение',
    keywords: 'курс, книг, учеб, обучен, урок, репетитор, школ, универ, kurs, kitob, maktab, o‘qish, repetitor, universitet, bog‘cha',
  },
  // ── Платежи (сами платежи пользователь заводит в приложении, здесь — разовые счета) ──
  {
    name: 'Дом и счета', emoji: '🏠', type: 'EXPENSE', kind: 'fixed', color: '#EDE9FE',
    description: 'Коммуналка, связь, интернет',
    keywords: 'аренд, квартир, коммунал, свет, электр, вода, газ, интернет, связь, телефон, мобил, ремонт, ijara, kvartira, kommunal, svet, gaz, suv, internet, telefon, aloqa',
  },
  // ── Необязательное ──
  {
    name: 'Кафе и рестораны', emoji: '☕', type: 'EXPENSE', kind: 'extra', color: '#FEF3C7', monthlyLimit: 800000,
    description: 'Кафе, кофе с собой, доставка еды',
    keywords: 'кафе, ресторан, кофе, чай, обед, ужин, завтрак, фастфуд, бургер, пицц, лаваш, шаурм, плов, самс, evos, kfc, доставк, kofe, choy, kafe, restoran, tushlik, nonushta, lavash, osh, somsa, burger, pitsa',
  },
  {
    name: 'Мелочи', emoji: '🥤', type: 'EXPENSE', kind: 'extra', color: '#FEF3C7',
    description: 'Энергетики, напитки, сладкое',
    keywords: 'энергетик, напит, снек, сладк, шоколад, морожен, сигарет, energetik, shirinlik, shokolad, muzqaymoq, sigaret',
  },
  {
    name: 'Покупки', emoji: '🛍', type: 'EXPENSE', kind: 'extra', color: '#FCE7F3', monthlyLimit: 700000,
    description: 'Одежда, техника, маркетплейсы',
    keywords: 'одежд, обув, покупк, купил, uzum, wildberr, техник, гаджет, косметик, kiyim, oyoq, xarid, texnika',
  },
  {
    name: 'Развлечения', emoji: '🎮', type: 'EXPENSE', kind: 'extra', color: '#FFE4E6', monthlyLimit: 400000,
    description: 'Кино, игры, отдых',
    keywords: 'кино, игр, подписк, netflix, spotify, youtube, развлеч, клуб, концерт, боулинг, отдых, kino, o‘yin, konsert, obuna',
  },
  {
    name: 'Подарки и помощь', emoji: '🎁', type: 'EXPENSE', kind: 'extra', color: '#FFEDD5',
    description: 'Подарки, праздники, помощь близким',
    keywords: 'подар, помощь, праздник, свадьб, туй, sovg, to‘y, yordam, bayram',
  },
  {
    name: 'Другое', emoji: '📦', type: 'EXPENSE', kind: 'extra', color: '#F3F4F6',
    description: 'Всё, что не подошло в другие категории',
    keywords: 'другое, прочее, разное, boshqa',
  },
  // ── Доход ──
  {
    name: 'Зарплата', emoji: '💼', type: 'INCOME', kind: 'income', color: '#DCFCE7',
    description: 'Основная работа, аванс, премии',
    keywords: 'зарплат, зп, аванс, оклад, получк, преми, maosh, oylik, avans, premiya',
  },
  {
    name: 'Фриланс и проекты', emoji: '💻', type: 'INCOME', kind: 'income', color: '#E0E7FF',
    description: 'Разовые заказы и подработки',
    keywords: 'фриланс, заказ, проект, клиент, подработ, freelance, frilans, buyurtma, loyiha, mijoz',
  },
  {
    name: 'Бизнес и продажи', emoji: '📈', type: 'INCOME', kind: 'income', color: '#FEF9C3',
    description: 'Продажи, бизнес, кэшбэк, проценты',
    keywords: 'бизнес, продаж, продал, выручк, прибыл, кэшбэк, кешбэк, процент, дивиденд, biznes, savdo, sotdim, foyda, keshbek, foiz',
  },
  {
    name: 'Другие доходы', emoji: '💵', type: 'INCOME', kind: 'income', color: '#F3F4F6',
    description: 'Подарки, возвраты долгов и прочее',
    keywords: 'другое, подарили, вернули, долг, boshqa, qaytardi, qarz',
  },
  // ── Накопления ──
  {
    name: 'Копилка', emoji: '🐷', type: 'SAVING', kind: 'goal', color: '#FCE7F3',
    description: 'Деньги, которые ты отложил на цель',
    keywords: 'копилк, отложил, отложить, сбереж, накоплен, депозит, вклад, jamg‘arma, yig‘dim, omonat, depozit',
  },
  {
    name: 'Инвестиции', emoji: '📈', type: 'SAVING', kind: 'invest', color: '#E0E7FF',
    description: 'Деньги, которые работают',
    keywords: 'инвест, акци, облигац, крипт, биткоин, золот, недвижим, investitsiya, aksiya, kripto, bitkoin, oltin',
  },
];

// Заполняем только пустую базу: иначе вернулись бы категории, которые удалили или переименовали в админке
async function main() {
  if (await prisma.category.count()) return;
  await prisma.category.createMany({ data: categories.map((data, index) => ({ ...data, sortOrder: index + 1 })) });
  console.log(`✅ Категории добавлены: ${categories.length}`);
}

main()
  .catch((error) => {
    console.error('❌ Ошибка seed:', error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
