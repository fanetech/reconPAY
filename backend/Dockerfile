# syntax=docker/dockerfile:1
# ---- Build stage ----
# Debian slim plutôt qu'Alpine : Prisma fonctionne sans bricolage musl/openssl
# (OpenSSL 3 + glibc présents). Recommandé par Prisma.
FROM node:20-slim AS build
WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm install
COPY prisma ./prisma
RUN npx prisma generate
COPY . .
RUN npm run build

# ---- Runtime stage ----
FROM node:20-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force
# Client Prisma généré + schéma & migrations (pour `migrate deploy` au boot).
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/dist ./dist
EXPOSE 3001
# Applique les migrations en attente puis démarre l'API (idempotent).
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
