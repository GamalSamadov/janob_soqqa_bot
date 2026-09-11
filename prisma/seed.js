const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const categories = [
  // ── Расходы ──
  {
    name: 'Продукты', emoji: '🛒', type: 'EXPENSE', kind: 'need', color: '#ECFDF5', monthlyLimit: 2500000,
    description: 'Супермаркет, базар, всё для дома и кухни',
    keywords: 'продукт, магазин, еда, хлеб, мясо, овощ, фрукт, молок, базар, рынок, супермаркет, корзинк, макро, havas, ovqat, oziq',
  },
  {
    name: 'Кафе и рестораны', emoji: '☕', type: 'EXPENSE', kind: 'want', color: '#FEF3C7', monthlyLimit: 800000,
    description: 'Кафе, кофе с собой, доставка еды',
    keywords: 'кафе, ресторан, кофе, чай, обед, ужин, завтрак, фастфуд, бургер, пицц, лаваш, шаурм, плов, самс, evos, kfc, доставк, kofe, choy',
  },
  {
    name: 'Транспорт', emoji: '🚕', type: 'EXPENSE', kind: 'need', color: '#E0F2FE', monthlyLimit: 600000,
    description: 'Такси, бензин, метро, парковка',
    keywords: 'такси, яндекс, метро, автобус, бензин, заправк, метан, пропан, парковк, проезд, машин, авто, yandex, taksi, benzin',
  },
  {
    name: 'Дом и счета', emoji: '🏠', type: 'EXPENSE', kind: 'need', color: '#EDE9FE', monthlyLimit: 0,
    description: 'Аренда, коммуналка, связь, интернет',
    keywords: 'аренд, квартир, коммунал, свет, электр, вода, газ, интернет, связь, телефон, мобил, ремонт, ijara, kvartira',
  },
  {
    name: 'Покупки', emoji: '🛍', type: 'EXPENSE', kind: 'want', color: '#FCE7F3', monthlyLimit: 700000,
    description: 'Одежда, техника, маркетплейсы',
    keywords: 'одежд, обув, покупк, купил, uzum, wildberr, техник, гаджет, косметик, kiyim',
  },
  {
    name: 'Развлечения', emoji: '🎮', type: 'EXPENSE', kind: 'want', color: '#FFE4E6', monthlyLimit: 400000,
    description: 'Кино, игры, подписки, отдых',
    keywords: 'кино, игр, подписк, netflix, spotify, youtube, развлеч, клуб, концерт, боулинг, отдых',
  },
  {
    name: 'Здоровье и спорт', emoji: '💊', type: 'EXPENSE', kind: 'need', color: '#DCFCE7', monthlyLimit: 0,
    description: 'Аптека, врачи, спортзал',
    keywords: 'аптек, лекарств, врач, клиник, анализ, стоматолог, зуб, спорт, зал, фитнес, dori',
  },
  {
    name: 'Образование', emoji: '📚', type: 'EXPENSE', kind: 'need', color: '#DBEAFE', monthlyLimit: 0,
    description: 'Курсы, книги, обучение',
    keywords: 'курс, книг, учеб, обучен, урок, репетитор, школ, универ',
  },
  {
    name: 'Подарки и помощь', emoji: '🎁', type: 'EXPENSE', kind: 'want', color: '#FFEDD5', monthlyLimit: 0,
    description: 'Подарки, праздники, помощь близким',
    keywords: 'подар, помощь, праздник, свадьб, туй, sovg',
  },
  {
    name: 'Другое', emoji: '📦', type: 'EXPENSE', kind: 'want', color: '#F3F4F6', monthlyLimit: 0,
    description: 'Всё, что не подошло в другие категории',
    keywords: 'другое, прочее, разное',
  },
  // ── Доходы ──
  {
    name: 'Зарплата', emoji: '💼', type: 'INCOME', color: '#DCFCE7',
    description: 'Основная работа, аванс, премии',
    keywords: 'зарплат, зп, аванс, оклад, получк, преми, maosh, oylik',
  },
  {
    name: 'Фриланс и проекты', emoji: '💻', type: 'INCOME', color: '#E0E7FF',
    description: 'Разовые заказы и подработки',
    keywords: 'фриланс, заказ, проект, клиент, подработ, freelance',
  },
  {
    name: 'Бизнес и продажи', emoji: '📈', type: 'INCOME', color: '#FEF9C3',
    description: 'Продажи, бизнес, кэшбэк, проценты',
    keywords: 'бизнес, продаж, продал, выручк, прибыл, кэшбэк, кешбэк, процент, дивиденд',
  },
  {
    name: 'Другие доходы', emoji: '💵', type: 'INCOME', color: '#F3F4F6',
    description: 'Подарки, возвраты долгов и прочее',
    keywords: 'другое, подарили, вернули, долг',
  },
  // ── Копилка ──
  {
    name: 'Копилка', emoji: '🐷', type: 'SAVING', color: '#FCE7F3',
    description: 'Деньги, которые ты отложил на цель',
    keywords: 'копилк, отложил, отложить, сбереж, накоплен, депозит, вклад',
  },
];

async function main() {
  for (const [index, data] of categories.entries()) {
    const existing = await prisma.category.findFirst({ where: { name: data.name } });
    if (existing) continue;
    await prisma.category.create({ data: { ...data, sortOrder: index + 1 } });
  }
  const total = await prisma.category.count();
  console.log(`✅ Seed готов: в базе ${total} категорий`);
}

main()
  .catch((error) => {
    console.error('❌ Ошибка seed:', error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
