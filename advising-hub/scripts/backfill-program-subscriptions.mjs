import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

// One-time, idempotent: every saved program becomes a followed program.
if (!process.env.DATABASE_URL) {
  console.error("[LU360_SUBSCRIPTION_BACKFILL] DATABASE_URL is required.");
  process.exit(1);
}

const adapter = new PrismaPg(process.env.DATABASE_URL);
const prisma = new PrismaClient({ adapter });

async function backfillProgramSubscriptions() {
  const savedPrograms = await prisma.studentSavedProgram.findMany({
    select: { studentId: true, programId: true },
  });

  const result = await prisma.programSubscription.createMany({
    data: savedPrograms,
    skipDuplicates: true,
  });

  console.info(
    `[LU360_SUBSCRIPTION_BACKFILL] Created ${result.count} program subscriptions from ${savedPrograms.length} saved programs.`,
  );
}

backfillProgramSubscriptions()
  .catch((error) => {
    console.error("[LU360_SUBSCRIPTION_BACKFILL] Backfill failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
