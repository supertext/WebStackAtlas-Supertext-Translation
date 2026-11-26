# Supertext Website System Scan (runs on Railway, service Website-System-Scan).
FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci && npm cache clean --force

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev && rm -rf src tsconfig.json tsconfig.build.json

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080
# Creates its database on the shared Postgres if needed, then serves /health, /auth and the page.
USER node
CMD ["node", "dist/server.js"]
