# Backend-сервис рендеринга виджета «Граф взаимодействия компаний по ОСВ»
FROM node:20-alpine

WORKDIR /app

# сначала манифесты — кэшируем слой установки зависимостей
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev

# исходники: ядро расчёта и сам сервис (vis приезжает через npm в node_modules)
COPY src ./src
COPY server ./server

ENV PORT=8080
EXPOSE 8080

# health-check для оркестратора
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||8080)+'/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "server/index.js"]
