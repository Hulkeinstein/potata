import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma = globalForPrisma.prisma ?? new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    // Keep SQL CURRENT_TIMESTAMP and Prisma's UTC timestamp values aligned,
    // even when the database server's default timezone is not UTC.
    options: "-c timezone=UTC",
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 300000,
  }),
});

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
