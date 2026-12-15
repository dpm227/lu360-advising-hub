import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { deadlineReminderFor } from "../lib/program-update-detection.ts";

const LOG_PREFIX = "[LU360_DEADLINE_REMINDERS]";

function parseToday(argv) {
  const arg = argv.find((value) => value.startsWith("--today="));

  if (!arg) {
    return new Date();
  }

  const value = arg.slice("--today=".length);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`Expected --today=YYYY-MM-DD, got "${value}".`);
  }

  const today = new Date(`${value}T00:00:00Z`);

  if (Number.isNaN(today.getTime()) || today.toISOString().slice(0, 10) !== value) {
    throw new Error(`Invalid --today date "${value}".`);
  }

  return today;
}

let today;

try {
  today = parseToday(process.argv.slice(2));
} catch (error) {
  console.error(`${LOG_PREFIX} ${error.message}`);
  process.exit(1);
}

if (!process.env.DATABASE_URL) {
  console.error(`${LOG_PREFIX} DATABASE_URL is required.`);
  process.exit(1);
}

const adapter = new PrismaPg(process.env.DATABASE_URL);
const prisma = new PrismaClient({ adapter });

async function createDeadlineReminders() {
  const todayLabel = today.toISOString().slice(0, 10);
  const programs = await prisma.program.findMany({
    where: { isActive: true, deadlineDate: { not: null } },
    select: { id: true, deadlineDate: true, isActive: true },
  });

  const reminders = programs
    .map((program) => {
      const reminder = deadlineReminderFor(program, today);
      return reminder ? { programId: program.id, ...reminder } : null;
    })
    .filter(Boolean);

  console.info(
    `${LOG_PREFIX} Checked ${programs.length} active programs with deadlines for ${todayLabel} (UTC); ${reminders.length} are within a reminder window.`,
  );

  if (reminders.length === 0) {
    console.info(`${LOG_PREFIX} Created 0 reminders, skipped 0 already recorded.`);
    return;
  }

  const result = await prisma.programUpdate.createMany({
    data: reminders,
    skipDuplicates: true,
  });

  console.info(
    `${LOG_PREFIX} Created ${result.count} reminders, skipped ${reminders.length - result.count} already recorded.`,
  );
}

createDeadlineReminders()
  .catch((error) => {
    console.error(`${LOG_PREFIX} Creating deadline reminders failed.`, error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
