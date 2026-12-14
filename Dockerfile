# Artkeep 的服务端镜像：接口、数据库和打包好的网页都在里面，数据放在 /data 这一个卷上。
# 分两步：先构建网页，再装运行时要用的依赖。

# ---------- 第一步：构建网页 ----------
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install -g pnpm@10.33.2

# 先只拷依赖清单：源码变了不用重装依赖
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/contract/package.json packages/contract/
COPY packages/cli/package.json packages/cli/
RUN pnpm install --frozen-lockfile --filter @artkeep/web...

COPY apps/web apps/web
COPY packages/contract packages/contract
RUN pnpm --filter @artkeep/web build

# ---------- 第二步：运行 ----------
FROM node:24-bookworm-slim AS runtime
# HOST 默认是 127.0.0.1，在容器里这样端口映射出去访问不到
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    ARTKEEP_DATA_DIR=/data
WORKDIR /app
RUN npm install -g pnpm@10.33.2

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/contract/package.json packages/contract/
COPY packages/cli/package.json packages/cli/
# 只要服务端和它依赖的包，而且不要开发时才用的依赖
RUN pnpm install --frozen-lockfile --prod --filter @artkeep/server...

# 源码直接交给 Node 运行，不用编译。目录的相对位置要保持：服务端按 apps/web/dist 找网页
COPY apps/server apps/server
COPY packages/contract packages/contract
COPY --from=build /app/apps/web/dist apps/web/dist

# 用自带的普通用户跑；数据目录归它所有
RUN mkdir -p /data && chown node:node /data
USER node
WORKDIR /app/apps/server
EXPOSE 8787
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "src/main.ts"]
