# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*

# ==========================================
# Stage 1: Install Workspace Dependencies
# ==========================================
FROM base AS deps
RUN corepack enable
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY apps/browser-worker/package.json ./apps/browser-worker/
COPY packages/ai/package.json ./packages/ai/
COPY packages/database/package.json ./packages/database/
COPY packages/shared/package.json ./packages/shared/
COPY packages/types/package.json ./packages/types/
COPY packages/validation/package.json ./packages/validation/

RUN pnpm install --frozen-lockfile

# ==========================================
# Stage 2: Generate Prisma & Compile Worker
# ==========================================
FROM deps AS builder
WORKDIR /app

COPY packages ./packages
COPY apps/browser-worker ./apps/browser-worker

RUN pnpm --filter @scholaris/database db:generate && \
    pnpm --filter @scholaris/browser-worker build

# Copy only the two locked Playwright packages for the browser runtime.
# Resolve through pnpm links rather than hardcoding a store path or image version.
FROM builder AS browser-files
WORKDIR /app/apps/browser-worker
RUN mkdir -p /runtime/node_modules && \
    pw="$(realpath node_modules/playwright)" && \
    cp -R "$pw" /runtime/node_modules/playwright && \
    cp -R "$(realpath "$pw/../playwright-core")" /runtime/node_modules/playwright-core && \
    cp dist/browser/control.js dist/browser/server.js /runtime/ && \
    printf '{"type":"module"}\n' > /runtime/package.json

# Credential-free proxy. Only Node built-ins and the compiled destination policy.
FROM base AS egress
WORKDIR /proxy
COPY --from=builder /app/apps/browser-worker/dist/security/egress-proxy.js ./security/
COPY --from=builder /app/apps/browser-worker/dist/security/network-firewall.js ./security/
COPY --from=builder /app/apps/browser-worker/dist/browser/control.js ./browser/
RUN printf '{"type":"module"}\n' > package.json
USER node
CMD ["node", "security/egress-proxy.js"]

# Chromium receives no application code beyond the server entry point and control settings.
FROM base AS chromium
WORKDIR /browser
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY --from=browser-files /runtime/ ./
RUN node node_modules/playwright/cli.js install --with-deps --only-shell chromium && \
    rm -rf /var/lib/apt/lists/*
USER node
CMD ["node", "server.js"]

# The controller has the Playwright client but no browser installation.
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder --chown=node:node /app/package.json ./
COPY --from=builder --chown=node:node /app/pnpm-workspace.yaml ./
COPY --from=builder --chown=node:node /app/tsconfig.base.json ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages ./packages
COPY --from=builder --chown=node:node /app/apps/browser-worker/package.json ./apps/browser-worker/
COPY --from=builder --chown=node:node /app/apps/browser-worker/node_modules ./apps/browser-worker/node_modules
COPY --from=builder --chown=node:node /app/apps/browser-worker/dist ./apps/browser-worker/dist

WORKDIR /app/apps/browser-worker
RUN mkdir -p screenshots && chown node:node screenshots
USER node
CMD ["node", "--import", "tsx", "dist/index.js"]
