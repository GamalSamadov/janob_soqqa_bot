#!/bin/sh
# Запуск в контейнере: проверить настройки, обновить базу, пустую заполнить категориями, включить сервер
set -e
node src/config/default.js
# У Neon для изменений в базе есть отдельный прямой адрес, у обычного PostgreSQL он тот же
export DIRECT_URL="${DIRECT_URL:-$DATABASE_URL}"
npx prisma migrate deploy
node prisma/seed.js
exec node src/index.js
