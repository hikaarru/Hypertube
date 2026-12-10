# ---- dependencies (Linux native builds of argon2 / sharp) ----
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps --no-audit --no-fund

# ---- build ----
FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---- tests (unit + API, run against the live stack) ----
FROM deps AS test
COPY . .
CMD ["npx", "vitest", "run", "tests/unit", "tests/api"]

# ---- runtime ----
FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 UPLOADS_DIR=/uploads
RUN useradd -r -u 10001 web && mkdir -p /uploads && chown web /uploads
COPY --from=build --chown=web /app/.next/standalone ./
COPY --from=build --chown=web /app/.next/static ./.next/static
USER web
EXPOSE 3000
CMD ["node", "server.js"]

# ---- browser tests (Chromium + Firefox), run against the live stack ----
FROM mcr.microsoft.com/playwright:v1.65.2-noble AS e2e
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json playwright.config.ts tsconfig.json ./
COPY tests ./tests
CMD ["bash", "-c", "node tests/e2e/forward.mjs & sleep 0.5; npx playwright test --output=/tmp/pw-results"]
