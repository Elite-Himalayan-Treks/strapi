# syntax=docker/dockerfile:1.7
# Strapi backend for Elite Himalayan Treks (T-1.14): multi-stage build, non-root runtime.
#   docker build -t elite-himalayan-strapi .
# Configuration comes from the environment at run time (see .env.example); no env file is baked into the image.

# Pinned to a patch release for reproducible builds; bump deliberately (Phase 6 may pin by digest).
ARG NODE_VERSION=22.23.5
ARG PNPM_VERSION=10.34.9

FROM node:${NODE_VERSION}-alpine AS base
ARG PNPM_VERSION
WORKDIR /opt/app
RUN corepack enable && corepack prepare pnpm@${PNPM_VERSION} --activate

# Toolchain for any native module that has no prebuilt binary (build stages only).
FROM base AS toolchain
RUN apk add --no-cache build-base python3
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# All dependencies, for the admin panel and TypeScript build.
FROM toolchain AS build
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
COPY . .
ENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size=4096
RUN pnpm build

# Production dependencies only.
FROM toolchain AS prod-deps
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --prod

FROM node:${NODE_VERSION}-alpine AS runtime
WORKDIR /opt/app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=1337
# Code is owned by root and read-only for the runtime user; only the writable paths below belong to `node`.
COPY --from=prod-deps /opt/app/node_modules ./node_modules
COPY --from=build /opt/app/dist ./dist
COPY package.json favicon.png ./
# tsconfig.json tells `strapi start` this is a TypeScript project, so it loads config and code from dist/.
COPY tsconfig.json ./
COPY public ./public
# User migrations (database/migrations) and the seed (fixture + scripts, run with --experimental-strip-types).
COPY database ./database
COPY scripts/seed ./scripts/seed
# The documentation plugin (when DOCUMENTATION_ENABLED=true) writes its generated spec here at start.
COPY --chown=node:node src/extensions ./src/extensions
RUN mkdir -p public/uploads && chown node:node public/uploads
USER node
EXPOSE 1337
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD wget -qO- http://127.0.0.1:1337/_health >/dev/null 2>&1 || exit 1
CMD ["node", "node_modules/@strapi/strapi/bin/strapi.js", "start"]
