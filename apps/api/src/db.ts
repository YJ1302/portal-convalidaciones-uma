import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

/** Phase 1 connectivity check: runs SELECT 1. */
export async function dbPing(): Promise<boolean> {
  const rows = await prisma.$queryRaw<Array<{ result: number }>>`SELECT 1 as result`;
  return rows.length > 0 && rows[0].result === 1;
}
