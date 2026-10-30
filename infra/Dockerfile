# syntax=docker/dockerfile:1
# M21: multi-stage build of the Wikihub web app (apps/web) for Container Apps.
# Stage 1 installs the workspace dependencies, stage 2 runs the Next.js build
# with standalone output, stage 3 runs the traced server as a non-root user.

FROM node:22-alpine AS deps
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml package.json pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY packages/markdown/package.json packages/markdown/
COPY packages/storage/package.json packages/storage/
COPY packages/cli/package.json packages/cli/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm --filter @wikihub/web build

FROM node:22-alpine AS run
# git is required at runtime: LocalFsStore shells out to git for
# every read and write (local wiki mode, and the container smoke test).
RUN apk add --no-cache git
# The wiki volume is mounted root-owned while the app runs as the node user;
# without a system-wide safe.directory git refuses the repo (dubious
# ownership) and every wiki read 404s.
RUN git config --system --add safe.directory /wiki
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
CMD ["node", "apps/web/server.js"]