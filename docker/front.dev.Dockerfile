# Front-end development image for the all-in-one stack.
#
# Build context is the repository root:
#   docker build -f docker/front.dev.Dockerfile .
#
# It installs the monorepo once and builds the shared packages; each service in
# docker-compose-allinone.yml starts its own dev server from this image.
FROM node:22-alpine

RUN apk add --no-cache libc6-compat git

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV TURBO_TELEMETRY_DISABLED=1
ENV NEXT_TELEMETRY_DISABLED=1

RUN corepack enable pnpm

WORKDIR /app
COPY . .

RUN pnpm install --frozen-lockfile
RUN pnpm --filter "./packages/*" build

EXPOSE 3000 3001 3002 3100
