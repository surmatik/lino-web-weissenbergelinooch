FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 TZ=UTC
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY app.js ./
COPY database/db.js ./database/
COPY lib/ ./lib/
COPY public/ ./public/
COPY views/ ./views/
USER node
EXPOSE 3000
CMD ["node", "app.js"]
