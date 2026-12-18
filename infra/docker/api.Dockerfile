# syntax=docker/dockerfile:1
# Kismet API image. Also used by the `migrate` service (dist/migrate-cli.js).
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm ci --no-audit --no-fund
RUN npm run build -w @kismet/api

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV MIGRATIONS_FOLDER=/app/migrations
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/packages/database/drizzle ./migrations
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/server.js"]
