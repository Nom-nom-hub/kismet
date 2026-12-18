# syntax=docker/dockerfile:1
# Kismet member web app: Vite production build served by Caddy with SPA fallback
# and same-origin proxying of /api, /healthz, /readyz and /socket.io to the api service.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm ci --no-audit --no-fund
ARG VITE_API_URL=""
ARG VITE_WS_URL="/socket.io"
ARG VITE_APP_VERSION="0.1.0"
ENV VITE_API_URL=$VITE_API_URL \
    VITE_WS_URL=$VITE_WS_URL \
    VITE_APP_VERSION=$VITE_APP_VERSION
RUN npm run build -w @kismet/web

FROM caddy:2-alpine AS runtime
COPY --from=build /app/apps/web/dist /srv
COPY infra/docker/web.Caddyfile /etc/caddy/Caddyfile
EXPOSE 3000
