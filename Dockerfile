# syntax=docker/dockerfile:1
FROM node:22-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS build
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY artifacts/api-server/package.json ./artifacts/api-server/
COPY artifacts/sparky/package.json ./artifacts/sparky/
COPY lib/api-client-react/package.json ./lib/api-client-react/
COPY lib/api-spec/package.json ./lib/api-spec/
COPY lib/api-zod/package.json ./lib/api-zod/
COPY lib/db/package.json ./lib/db/
COPY scripts/package.json ./scripts/

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store \
    --filter @workspace/api-server... --filter @workspace/sparky... \
    --config.dangerouslyAllowAllBuilds=true

COPY . .

ARG VITE_CLERK_PUBLISHABLE_KEY="pk_live_Y2xlcmsuc3Bhcmt5dHV0b3Iuc3BhY2Uk"
ENV VITE_CLERK_PUBLISHABLE_KEY=$VITE_CLERK_PUBLISHABLE_KEY
ENV PORT=8080
ENV BASE_PATH="/"
RUN pnpm --parallel --filter @workspace/api-server --filter @workspace/sparky run build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV PUBLIC_DIR=/app/public

COPY --from=build /app/artifacts/api-server/dist ./dist
COPY --from=build /app/artifacts/sparky/dist/public ./public

EXPOSE 8080
CMD ["node", "--enable-source-maps", "./dist/index.mjs"]
