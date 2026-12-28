# ==============================================================================
# PKM TCG Builder — Multi-Stage Production Dockerfile (Port 1515, Non-Root)
# Supports both the Next.js Standalone PWA (`app`) and Weekly Sync (`sync-worker`)
# ==============================================================================

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Bundle Tesseract English traineddata locally from Debian Bookworm (zero external URL flakiness or runtime CDN fetches!)
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr-eng \
  && mkdir -p /app/assets/tessdata \
  && TESS_FILE="$(find /usr/share/tesseract-ocr -name 'eng.traineddata' | head -n 1)" \
  && test -s "$TESS_FILE" \
  && gzip -c "$TESS_FILE" > /app/assets/tessdata/eng.traineddata.gz \
  && rm -rf /var/lib/apt/lists/*

ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=1515
ENV HOSTNAME=0.0.0.0
ENV MEDIA_CACHE_DIR=/data/media-cache

# Install minimal runtime tools (curl for healthcheck, ca-certificates for weekly sync HTTPS)
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 pkm \
  && useradd --system --uid 1001 --gid pkm pkm \
  && mkdir -p /data/media-cache \
  && chown -R pkm:pkm /data /app

# Copy Next.js standalone build + static/public assets
COPY --from=builder --chown=pkm:pkm /app/.next/standalone ./
COPY --from=builder --chown=pkm:pkm /app/.next/static ./.next/static
COPY --from=builder --chown=pkm:pkm /app/public ./public

# Copy locally bundled Tesseract OCR model + source/node_modules needed by sync-worker & migrations
COPY --from=builder --chown=pkm:pkm /app/assets ./assets
COPY --from=builder --chown=pkm:pkm /app/src ./src
COPY --from=builder --chown=pkm:pkm /app/tsconfig.json ./tsconfig.json
COPY --from=deps --chown=pkm:pkm /app/node_modules ./node_modules

USER pkm
EXPOSE 1515

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:1515/api/health || exit 1

# Run automatic idempotent schema migration on boot, then launch standalone Next.js server on :1515
CMD ["sh", "-c", "npx tsx src/db/migrate.ts && exec node server.js"]
