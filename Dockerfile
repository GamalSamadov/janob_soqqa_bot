# Всё в одном контейнере: бот, API, Mini App (/) и админка (/admin/)

FROM node:22-alpine AS web
WORKDIR /app
COPY mini-app/package*.json mini-app/
COPY admin-panel/package*.json admin-panel/
RUN npm ci --prefix mini-app && npm ci --prefix admin-panel
COPY mini-app mini-app
COPY admin-panel admin-panel
RUN npm run build --prefix mini-app && npm run build --prefix admin-panel

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
COPY prisma prisma
RUN npm ci --omit=dev && npx prisma generate
COPY src src
COPY start.sh ./
COPY --from=web /app/mini-app/dist mini-app/dist
COPY --from=web /app/admin-panel/dist admin-panel/dist
# Здесь лежат токен со страницы /token и ключ OpenAI из приложения: на сервере сюда подключают том
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 4000}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["sh", "start.sh"]
