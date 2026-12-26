import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions/db-connections";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaPool: Pool | undefined;
};

function createPool(): Pool {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    // Keep SQL CURRENT_TIMESTAMP and Prisma's UTC timestamp values aligned,
    // even when the database server's default timezone is not UTC.
    options: "-c timezone=UTC",
    // DB 연결 수는 "인스턴스 수 × 이 값"이다. DB 한도 안에 들도록 작게 두되, 한 화면의 병렬 조회가 오래 줄 서지 않게 2로 한다.
    max: 2,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 5000,
  });
  // 인스턴스가 멈추면 유휴 timer도 멈추므로, 유휴 연결이 닫힐 때까지 인스턴스를 깨워 둔다.
  attachDatabasePool(pool);
  return pool;
}

// build가 이 module을 여러 묶음에 따로 넣으므로, production에서도 프로세스당 하나만 두려면 globalThis에 보관해야 한다.
const pool = (globalForPrisma.prismaPool ??= createPool());

export const prisma = (globalForPrisma.prisma ??= new PrismaClient({
  adapter: new PrismaPg(pool),
  // 연결이 적어 다른 요청이 끝나기를 기다릴 수 있어 transaction 시작 대기를 연결 대기와 맞춘다.
  transactionOptions: { maxWait: 5000 },
}));
