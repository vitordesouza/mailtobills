FROM node:24.22.2-slim@sha256:01d566e8d94d8c619591d78652babfccd3c6992a3dffa9ed5ab39e11cf6c70e9 AS base
WORKDIR /app

FROM node:24.22.2-trixie-slim@sha256:0820eaa85e07d0490446dd01d14707e17e6108a36988cf374899cd057eb3812d AS webtest
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libcurl4t64 libfontconfig1 ca-certificates zip unzip && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@12.30.1 --no-audit --no-fund
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm test

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install -g pnpm@12.30.1 --no-audit --no-fund \
    && pnpm install --prod --frozen-lockfile --ignore-scripts

FROM base
RUN apt-get update && apt-get install -y --no-install-recommends zip unzip ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json ./
COPY src/*.ts ./src/
COPY src/web/*.html ./src/web/
COPY poc/fields.ts poc/pdf.ts ./poc/
COPY scripts/snapshot.ts ./scripts/
COPY design/resources/ ./design/resources/
COPY --from=webtest --chown=1000:1000 /app/dist/ ./dist/
ARG GIT_SHA
LABEL org.opencontainers.image.revision=$GIT_SHA
ENV NODE_ENV=production HOME=/home/node MTB_HOME=/data PORT=4317
USER 1000:1000
CMD ["node", "src/server.ts"]
