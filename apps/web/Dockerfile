FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY tools/loadgen/package.json tools/loadgen/

RUN npm ci --ignore-scripts

COPY packages/shared packages/shared
COPY apps/web apps/web

RUN npm run build -w @linzer-telemetry/shared \
    && npm run build -w @linzer-telemetry/web

FROM nginx:1.27-alpine AS runtime

COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
