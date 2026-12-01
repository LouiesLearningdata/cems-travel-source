# WonderTravel Agent Server（CloudBase 云托管容器镜像）
# 单阶段：保留 tsx（devDependency）以便直接运行 TS 源码，避免 outDir 路径问题
FROM node:22-alpine
WORKDIR /app

COPY package.json package-lock.json ./
# 注意：此处必须安装 devDependencies（tsx 为运行时入口），故不能在 npm ci 前设置 NODE_ENV=production
RUN npm ci --no-audit --no-fund

COPY tsconfig.json ./
COPY src ./src
COPY shared ./shared

ENV NODE_ENV=production
ENV PORT=8787
EXPOSE 8787

CMD ["./node_modules/.bin/tsx", "src/index.ts"]
