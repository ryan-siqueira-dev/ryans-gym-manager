FROM node:26-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/
COPY public/ ./public/
RUN npm run build && npm prune --omit=dev

FROM node:26-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=3000 DB_PATH=/app/data/gym-manager.sqlite
WORKDIR /app

COPY server.mjs ./
COPY db/ ./db/
COPY --from=build /app/node_modules/ ./node_modules/
COPY --from=build /app/public/ ./public/
RUN mkdir data && chown node:node data

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/session').then(response => { if (!response.ok) process.exitCode = 1 }).catch(() => { process.exitCode = 1 })"]
CMD ["node", "server.mjs"]
