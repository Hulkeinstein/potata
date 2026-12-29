FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_BASE_URL
RUN : "${NEXT_PUBLIC_BASE_URL:?NEXT_PUBLIC_BASE_URL is required}"

# 설치 중에 Prisma가 클라이언트를 생성한다.
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma/schema.prisma ./prisma/
RUN npm ci
COPY prisma/migrations ./prisma/migrations
COPY app ./app
COPY components ./components
COPY data ./data
COPY emails ./emails
COPY lib ./lib
COPY public ./public
COPY store ./store
COPY types ./types
COPY auth.ts middleware.ts instrumentation.ts next.config.ts postcss.config.mjs tsconfig.json ./
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:9/build npm run build

FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
# 개발 의존성을 빼면 설치 스크립트에서 Prisma CLI를 쓸 수 없다.
RUN npm ci --omit=dev --ignore-scripts

FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /src/node_modules/.prisma ./node_modules/.prisma
# 실행 중에도 Next.js가 캐시를 쓴다.
COPY --from=build --chown=node:node /src/.next ./.next
COPY --from=build /src/public ./public
COPY --from=build /src/lib ./lib
COPY --from=build /src/next.config.ts /src/package.json ./
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
