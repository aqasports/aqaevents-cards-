import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const url = process.env.DATABASE_URL;
export const isSqlite = !url || url.startsWith("file:") || url.startsWith("sqlite:");

function createPrismaClient() {
  if (!url) {
    throw new Error("DATABASE_URL environment variable is not set");
  }
  const log: ("error" | "warn")[] = process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"];
  // Prisma's own engine makes 6 trips per query through the transaction pooler (port 6543), this driver makes 1.
  if (url.includes(":6543/")) {
    const adapter = new PrismaPg({
      connectionString: url.split("?")[0],
      ssl: { rejectUnauthorized: false }, // as before: encrypted, certificate not checked
      max: 5,
      connectionTimeoutMillis: 10_000,
    });
    return new PrismaClient({ adapter, log });
  }
  return new PrismaClient({ datasources: { db: { url } }, log });
}

// Reuse the client across warm invocations in all environments to prevent connection pool exhaustion in serverless.
export const prisma: PrismaClient =
  globalForPrisma.prisma ?? createPrismaClient();

globalForPrisma.prisma = prisma;

import "@/modules/subscribers";


