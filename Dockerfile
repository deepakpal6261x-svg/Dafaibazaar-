# DafaiBazaar — Production Multi-Stage Dockerfile for Google Cloud Run (asia-south1)
# Build: docker build -t dafaibazaar-server .
# Run:   docker run -p 8080:8080 -e SESSION_SECRET=... -e MASTER_ADMIN_SECRET=... dafaibazaar-server

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* bun.lock* ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080 \
    STATELESS_MODE=true \
    FIRESTORE_REGION=asia-south1

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src/types.ts ./src/types.ts
COPY --from=builder /app/src/data ./src/data
COPY --from=builder /app/src/utils/categoryCounts.ts ./src/utils/categoryCounts.ts
COPY --from=builder /app/public ./public

RUN mkdir -p /tmp/dafaibazaar-data && chown -R node:node /app /tmp/dafaibazaar-data
USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-8080}/healthz" >/dev/null 2>&1 || exit 1

CMD ["npx", "tsx", "server.ts"]
