const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

// Группы (kind) описаны в src/core/kinds.js. По ключевым словам бот сам находит категорию: «бензин 120к»
const categories = [
  // ── Важное ──
  {
    name: 'Семья', emoji: '👪', type: 'EXPENSE', kind: 'vital', color: '#FFEDD5',
    description: 'Маме, жене, мужу, детям',
    keywords: 'мам, пап, жен, муж, семь, родител, дочер, дочк, сын, ребен, детск, oila, onam, xotin',
  },
  {
    name: 'Бензин', emoji: '⛽', type: 'EXPENSE', kind: 'vital', color: '#E0F2FE',
    description: 'Заправка машины',
    keywords: 'бензин, заправ, метан, пропан, азс, benzin',
  },
  {
    name: 'Продукты', emoji: '🛒', type: 'EXPENSE', kind: 'vital', color: '#ECFDF5', monthlyLimit: 2500000,
    description: 'Супермаркет, базар, всё для дома и кухни',
    keywords: 'продукт, магазин, еда, хлеб, мясо, овощ, фрукт, молок, базар, рынок, супермаркет, корзинк, макро, havas, ovqat, oziq',
  },
  {
    name: 'Для себя', emoji: '🙂', type: 'EXPENSE', kind: 'vital', color: '#DCFCE7',
    description: 'Нужные вещи для себя',
    keywords: 'себе, себя, стриж, парикмахер, барбер, гигиен',
  },
  {
    name: 'Транспорт', emoji: '🚕', type: 'EXPENSE', kind: 'vital', color: '#E0F2FE', monthlyLimit: 600000,
    description: 'Такси, метро, парковка, ремонт машины',
    keywords: 'такси, яндекс, метро, автобус, парковк, проезд, машин, авто, yandex, taksi',
  },
  {
    name: 'Здоровье и спорт', emoji: '💊', type: 'EXPENSE', kind: 'vital', color: '#DCFCE7',
    description: 'Аптека, врачи, спортзал',
    keywords: 'аптек, лекарств, врач, клиник, анализ, стоматолог, зуб, спорт, зал, фитнес, dori',
  },
  {
    name: 'Образование', emoji: '📚', type: 'EXPENSE', kind: 'vital', color: '#DBEAFE',
    description: 'Курсы, книги, обучение',
    keywords: 'курс, книг, учеб, обучен, урок, репетитор, школ, универ',
  },
  // ── Платежи (сами платежи пользователь заводит в приложении, здесь — разовые счета) ──
  {
    name: 'Дом и счета', emoji: '🏠', type: 'EXPENSE', kind: 'fixed', color: '#EDE9FE',
    description: 'Коммуналка, связь, интернет',
    keywords: 'аренд, квартир, коммунал, свет, электр, вода, газ, интернет, связь, телефон, мобил, ремонт, ijara, kvartira',
  },
  // ── Необязательное ──
  {
    name: 'Кафе и рестораны', emoji: '☕', type: 'EXPENSE', kind: 'extra', color: '#FEF3C7', monthlyLimit: 800000,
    description: 'Кафе, кофе с собой, доставка еды',
    keywords: 'кафе, ресторан, кофе, чай, обед, ужин, завтрак, фастфуд, бургер, пицц, лаваш, шаурм, плов, самс, evos, kfc, доставк, kofe, choy',
  },
  {
    name: 'Мелочи', emoji: '🥤', type: 'EXPENSE', kind: 'extra', color: '#FEF3C7',
    description: 'Энергетики, напитки, сладкое',
    keywords: 'энергетик, напит, снек, сладк, шоколад, морожен, сигарет',
  },
  {
    name: 'Покупки', emoji: '🛍', type: 'EXPENSE', kind: 'extra', color: '#FCE7F3', monthlyLimit: 700000,
    description: 'Одежда, техника, маркетплейсы',
    keywords: 'одежд, обув, покупк, купил, uzum, wildberr, техник, гаджет, косметик, kiyim',
  },
  {
    name: 'Развлечения', emoji: '🎮', type: 'EXPENSE', kind: 'extra', color: '#FFE4E6', monthlyLimit: 400000,
    description: 'Кино, игры, отдых',
    keywords: 'кино, игр, подписк, netflix, spotify, youtube, развлеч, клуб, концерт, боулинг, отдых',
  },
  {
    name: 'Подарки и помощь', emoji: '🎁', type: 'EXPENSE', kind: 'extra', color: '#FFEDD5',
    description: 'Подарки, праздники, помощь близким',
    keywords: 'подар, помощь, праздник, свадьб, туй, sovg',
  },
  {
    name: 'Другое', emoji: '📦', type: 'EXPENSE', kind: 'extra', color: '#F3F4F6',
    description: 'Всё, что не подошло в другие категории',
    keywords: 'другое, прочее, разное',
  },
  // ── Доход ──
  {
    name: 'Зарплата', emoji: '💼', type: 'INCOME', kind: 'income', color: '#DCFCE7',
    description: 'Основная работа, аванс, премии',
    keywords: 'зарплат, зп, аванс, оклад, получк, преми, maosh, oylik',
  },
  {
    name: 'Фриланс и проекты', emoji: '💻', type: 'INCOME', kind: 'income', color: '#E0E7FF',
    description: 'Разовые заказы и подработки',
    keywords: 'фриланс, заказ, проект, клиент, подработ, freelance',
  },
  {
    name: 'Бизнес и продажи', emoji: '📈', type: 'INCOME', kind: 'income', color: '#FEF9C3',
    description: 'Продажи, бизнес, кэшбэк, проценты',
    keywords: 'бизнес, продаж, продал, выручк, прибыл, кэшбэк, кешбэк, процент, дивиденд',
  },
  {
    name: 'Другие доходы', emoji: '💵', type: 'INCOME', kind: 'income', color: '#F3F4F6',
    description: 'Подарки, возвраты долгов и прочее',
    keywords: 'другое, подарили, вернули, долг',
  },
  // ── Накопления ──
  {
    name: 'Копилка', emoji: '🐷', type: 'SAVING', kind: 'goal', color: '#FCE7F3',
    description: 'Деньги, которые ты отложил на цель',
    keywords: 'копилк, отложил, отложить, сбереж, накоплен, депозит, вклад',
  },
  {
    name: 'Инвестиции', emoji: '📈', type: 'SAVING', kind: 'invest', color: '#E0E7FF',
    description: 'Деньги, которые работают',
    keywords: 'инвест, акци, облигац, крипт, биткоин, золот, недвижим',
  },
];

async function main() {
  for (const [index, data] of categories.entries()) {
    const existing = await prisma.category.findFirst({ where: { name: data.name, userId: null } });
    if (existing) continue;
    await prisma.category.create({ data: { ...data, sortOrder: index + 1 } });
  }
  const total = await prisma.category.count({ where: { userId: null } });
  console.log(`✅ Seed готов: в базе ${total} категорий`);
}

main()
  .catch((error) => {
    console.error('❌ Ошибка seed:', error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
