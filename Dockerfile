FROM node:22-alpine AS base

# --- dependencies ---
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# --- builder ---
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Next imports route modules while collecting page data, and lib/db creates
# its pool at import time (pg connects lazily, so nothing dials home here).
# Real values come from compose.yaml at runtime and override these.
ENV DATABASE_URL=postgres://postgres@localhost:5432/viflow
ENV AUTH_SECRET=build-time-placeholder
ENV AUTH_URL=http://localhost:3000

RUN npm run build

# --- runner ---
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# static assets
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# standalone server + outputs
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Migrations run with the same image: node scripts/migrate.ts
# (The server bundle has only the parts of drizzle-orm that it uses itself.)
COPY --from=deps /app/node_modules/drizzle-orm ./node_modules/drizzle-orm
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/scripts/migrate.ts ./scripts/migrate.ts
COPY --from=builder /app/lib/db/url.ts ./lib/db/url.ts

# Writable dirs: ID-document uploads, and the tesseract language-data cache
# (tesseract.js writes eng.traineddata into the process cwd on first OCR).
RUN mkdir -p uploads && chown -R nextjs:nodejs uploads \
  && chown nextjs:nodejs /app

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]
