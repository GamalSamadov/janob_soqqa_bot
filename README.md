# 💰 Janob Soqqa — личный финансовый бот

Telegram-бот + Mini App + Админ-панель. Каждый вечер бот спрашивает, сколько ты заработал и потратил, считает итоги и даёт совет.

## Что внутри

```
janobSoqqa/
├── src/                 ← бэкенд (Node.js): бот + API
│   ├── config/          ← настройки из .env
│   ├── core/            ← бот, советы, напоминания, ngrok
│   ├── database/        ← подключение к PostgreSQL (Prisma)
│   ├── models/          ← User, Category, Transaction
│   ├── controllers/     ← логика бота, Mini App и админки
│   ├── routes/          ← маршруты бота и API
│   ├── middlewares/     ← проверка Telegram и пароля админки
│   └── index.js         ← запуск
├── prisma/              ← схема базы и seed (категории)
├── mini-app/            ← React Mini App (для тебя в Telegram)
├── admin-panel/         ← React админ-панель (в браузере)
└── .env                 ← токены и пароли (никому не показывай)
```

## Первый запуск

1. Установить пакеты:
   ```bash
   npm run setup
   ```
2. Создать таблицы и заполнить категории:
   ```bash
   npx prisma migrate dev --name init
   npx prisma db seed
   ```

## Каждый день

**Окно терминала №1** — бот, API, Mini App и админка сразу:
```bash
npm run dev
```

**Окно терминала №2** — ngrok (нужен для Mini App в Telegram):
```bash
npm run tunnel
```

- Админ-панель: http://localhost:5174 (пароль — `ADMIN_PASSWORD` в `.env`)
- Бот: открой в Telegram и нажми /start → кнопка «💰 Открыть» слева от поля ввода

Сервер сам находит адрес ngrok и подключает его к боту (кнопка появится в течение 10 секунд).

## ngrok (один раз)

1. Зарегистрируйся: https://dashboard.ngrok.com/signup
2. Скопируй токен: https://dashboard.ngrok.com/get-started/your-authtoken
3. Выполни (вставь свой токен):
   ```bash
   ngrok config add-authtoken ТВОЙ_ТОКЕН
   ```

При первом открытии Mini App ngrok покажет страницу-предупреждение — нажми **Visit Site** один раз.

## Быстрые записи в боте

| Сообщение | Что будет |
|---|---|
| `такси 15к` | 🚕 Транспорт −15 000 |
| `обед 45000` | ☕ Кафе −45 000 |
| `+3 млн зарплата` | 💼 Зарплата +3 000 000 |
| `отложил 200к` | 🐷 Копилка 200 000 |
| `обед 40к, такси 20к` | две записи сразу |

Ключевые слова для категорий меняются в админ-панели → «Категории».
