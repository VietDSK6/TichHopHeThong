# One Dockerfile, one image per service: docker build --build-arg SERVICE_DIR=services/academic .
# The runtime stage holds a single bundled file, so its sha256 identifies the service code.
FROM node:24.22.2-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
ARG SERVICE_DIR
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages packages
COPY scripts scripts
COPY ${SERVICE_DIR} ${SERVICE_DIR}
RUN pnpm install --frozen-lockfile
RUN node scripts/bundle.ts ${SERVICE_DIR}

# Only built for the with-dashboard target.
FROM node:24.22.2-bookworm-slim AS dashboard
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/dashboard apps/dashboard
RUN pnpm install --frozen-lockfile --filter ./apps/dashboard
RUN pnpm --filter ./apps/dashboard build

FROM node:24.22.2-bookworm-slim AS service
ARG SERVICE_DIR
ENV NODE_ENV=production
WORKDIR /app
# A new named volume inherits this ownership, so the unprivileged user can write to it.
RUN mkdir /data && chown node:node /data
COPY --from=build /repo/${SERVICE_DIR}/dist/main.cjs /app/main.cjs
USER node
CMD ["node", "/app/main.cjs"]

FROM service AS with-dashboard
COPY --from=dashboard /repo/apps/dashboard/dist /app/public
