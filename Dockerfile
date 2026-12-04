FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .

ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG PUBLIC_SITE_URL
ENV VITE_SUPABASE_URL=${VITE_SUPABASE_URL} \
    VITE_SUPABASE_PUBLISHABLE_KEY=${VITE_SUPABASE_PUBLISHABLE_KEY} \
    PUBLIC_SITE_URL=${PUBLIC_SITE_URL}
RUN test -n "$VITE_SUPABASE_URL" \
    && test -n "$VITE_SUPABASE_PUBLISHABLE_KEY" \
    && pnpm build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=8080
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg tesseract-ocr tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable \
    && groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --home-dir /app app
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/package.json /app/pnpm-lock.yaml ./
COPY --from=build --chown=app:app /app/dist ./dist
COPY --from=build --chown=app:app /app/services ./services
COPY --from=build --chown=app:app /app/scripts ./scripts
COPY --from=build --chown=app:app /app/supabase/migrations ./supabase/migrations
COPY --from=build --chown=app:app /app/src/types ./src/types
COPY --from=build --chown=app:app /app/src/features/currency/model.ts ./src/features/currency/model.ts
ENV NODE_OPTIONS="--import=./services/telemetry/register.mjs"
USER app
EXPOSE 8080
CMD ["node", "services/runtime/server.mjs"]
