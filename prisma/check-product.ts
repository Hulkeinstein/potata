/**
 * 단건 상품 DB 조회 검증 헬퍼 (product-detail 스킬의 검증 단계용)
 *
 * 실행: node --env-file=.env --import tsx prisma/check-product.ts <id>
 *
 * 왜 이렇게 실행하나:
 *  - `.env`를 직접 로드(`--env-file`) — Prisma CLI 밖이라 자동 로드 안 됨
 *  - 일회성 진단은 DIRECT_URL(비-pooled)을 우선 사용한다.
 *  - Prisma 7 pg adapter를 사용하고 세션 timezone은 UTC로 고정한다.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
    options: "-c timezone=UTC",
    connectionTimeoutMillis: 5000,
  }),
});

const id = process.argv[2];
if (!id) {
  console.error("usage: node --env-file=.env --import tsx prisma/check-product.ts <id>");
  process.exit(2);
}

prisma.product
  .findUnique({ where: { id } })
  .then((p) => {
    console.log(p ? JSON.stringify(p, null, 2) : `NOT FOUND: id=${id}`);
    return prisma.$disconnect().then(() => process.exit(p ? 0 : 1));
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
