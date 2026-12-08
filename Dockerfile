# Stage 1: Build frontend assets
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json ./
RUN npm install

COPY index.html tsconfig.json vite.config.ts server.ts ./
COPY src ./src

RUN npm run build

# Stage 2: Minimal production runtime (uses Node 22 built-in node:sqlite)
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV ATLAS_DB_PATH=/app/data/market-atlas.db

COPY package.json ./
RUN npm install --omit=dev && mkdir -p /app/data && chown -R node:node /app

COPY --chown=node:node server.ts ./
COPY --chown=node:node src/server ./src/server
COPY --chown=node:node src/shared ./src/shared
COPY --from=builder --chown=node:node /app/dist ./dist

USER node

EXPOSE 3000
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/config').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.ts"]
