FROM node:24-bookworm-slim AS deps
WORKDIR /repo
COPY package*.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS web-build
ENV NEXT_TELEMETRY_DISABLED=1 CORE_API_URL=http://api:4100 STANDALONE=1
COPY apps/web apps/web
RUN npm run build

FROM node:24-bookworm-slim AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=web-build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node","apps/web/server.js"]

FROM node:24-bookworm-slim AS api-deps
WORKDIR /repo
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim AS api
ENV NODE_ENV=production PORT=4100 BIND_HOST=0.0.0.0
WORKDIR /app
COPY --from=api-deps --chown=node:node /repo/node_modules node_modules
COPY --chown=node:node apps/api apps/api
COPY --chown=node:node db db
COPY --chown=node:node docs/openapi.json docs/openapi.json
USER node
EXPOSE 4100
CMD ["node","apps/api/server.mjs"]
