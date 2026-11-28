FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY tools/loadgen/package.json tools/loadgen/

RUN npm ci --ignore-scripts

COPY packages/shared packages/shared
COPY apps/api apps/api

RUN npm run build -w @linzer-telemetry/shared \
    && npm run build -w @linzer-telemetry/api

FROM node:24-alpine AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV API_HOST=0.0.0.0
ENV API_PORT=8100

COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY tools/loadgen/package.json tools/loadgen/

RUN npm ci --omit=dev --ignore-scripts \
    && chown -R node:node /app

COPY --from=builder --chown=node:node /app/packages/shared/dist packages/shared/dist
COPY --from=builder --chown=node:node /app/apps/api/dist apps/api/dist

USER node

EXPOSE 8100

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8100/healthz >/dev/null || exit 1

CMD ["node", "apps/api/dist/index.js"]
