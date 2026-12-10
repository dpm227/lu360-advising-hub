import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { getEmailConfigError, sendEmail } from "../lib/email-sender.ts";
import {
  MAX_UPDATE_AGE_DAYS,
  groupPendingItemsByStudent,
  renderProgramUpdateEmail,
  selectPendingItems,
} from "../lib/program-update-emails.ts";

const LOG_PREFIX = "[LU360_PROGRAM_EMAILS]";
const forceDryRun = process.argv.includes("--dry-run");
// Resend's default rate limit is 2 requests per second.
const SEND_INTERVAL_MS = 600;

if (!process.env.DATABASE_URL) {
  console.error(`${LOG_PREFIX} DATABASE_URL is required.`);
  process.exit(1);
}

if (!process.env.APP_URL) {
  console.error(`${LOG_PREFIX} APP_URL is required (e.g. https://lu360.example.edu).`);
  process.exit(1);
}

// Config errors fail the run before anything is selected, so they never
// record FAILED deliveries or use up the retry attempts.
const configError = getEmailConfigError(process.env, { dryRun: forceDryRun });

if (configError) {
  console.error(`${LOG_PREFIX} ${configError} No emails were sent or recorded.`);
  process.exit(1);
}

const appUrl = process.env.APP_URL;
const adapter = new PrismaPg(process.env.DATABASE_URL);
const prisma = new PrismaClient({ adapter });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadCandidates(now) {
  const since = new Date(now.getTime() - MAX_UPDATE_AGE_DAYS * 24 * 60 * 60 * 1000);
  const updates = await prisma.programUpdate.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      type: true,
      oldValue: true,
      newValue: true,
      createdAt: true,
      deliveries: { select: { studentId: true, status: true, attempts: true } },
      program: {
        select: {
          id: true,
          title: true,
          sourceUrl: true,
          subscriptions: {
            where: { createdAt: { lte: now } },
            select: {
              createdAt: true,
              student: {
                select: {
                  id: true,
                  email: true,
                  firstName: true,
                  unsubscribeToken: true,
                  emailUpdatesEnabled: true,
                },
              },
            },
          },
        },
      },
    },
  });

  const candidates = [];

  for (const update of updates) {
    const deliveries = new Map(update.deliveries.map((delivery) => [delivery.studentId, delivery]));
    const { subscriptions, ...program } = update.program;

    for (const subscription of subscriptions) {
      const { emailUpdatesEnabled, ...student } = subscription.student;
      candidates.push({
        student,
        program,
        update: {
          id: update.id,
          type: update.type,
          oldValue: update.oldValue,
          newValue: update.newValue,
          createdAt: update.createdAt,
        },
        emailUpdatesEnabled,
        subscriptionCreatedAt: subscription.createdAt,
        delivery: deliveries.get(student.id) ?? null,
      });
    }
  }

  return candidates;
}

async function recordDeliveries(studentId, updateIds, result) {
  const sentAt = new Date();
  const data = result.ok
    ? { status: "SENT", sentAt, providerMessageId: result.providerMessageId ?? null, error: null }
    : { status: "FAILED", error: result.error ?? "Unknown error" };

  for (const programUpdateId of updateIds) {
    await prisma.emailDelivery.upsert({
      where: { studentId_programUpdateId: { studentId, programUpdateId } },
      create: { studentId, programUpdateId, ...data, attempts: 1 },
      update: { ...data, attempts: { increment: 1 } },
    });
  }
}

async function main() {
  const now = new Date();
  const candidates = await loadCandidates(now);
  const groups = groupPendingItemsByStudent(selectPendingItems(candidates, now));
  const totals = { students: groups.length, updates: 0, sent: 0, failed: 0, dryRun: 0, errors: 0 };

  console.info(
    `${LOG_PREFIX} ${groups.length} student(s) with pending updates${forceDryRun ? " (--dry-run)" : ""}.`,
  );

  for (const [index, group] of groups.entries()) {
    const updateIds = group.items.map((item) => item.update.id);
    totals.updates += updateIds.length;

    try {
      const email = renderProgramUpdateEmail(group, { appUrl, now });
      const result = await sendEmail(email, { dryRun: forceDryRun });

      if (result.dryRun) {
        // Nothing was sent, so nothing is recorded: a real run later still sends these.
        totals.dryRun += 1;
        continue;
      }

      await recordDeliveries(group.student.id, updateIds, result);

      if (result.ok) {
        totals.sent += 1;
      } else {
        totals.failed += 1;
        console.warn(`${LOG_PREFIX} Send failed for student ${group.student.id}: ${result.error}`);
      }

      if (index < groups.length - 1) {
        await sleep(SEND_INTERVAL_MS);
      }
    } catch (error) {
      // One student's failure must not stop the run.
      totals.errors += 1;
      console.error(`${LOG_PREFIX} Could not process student ${group.student.id}.`, error);
    }
  }

  console.info(
    `${LOG_PREFIX} Done. Students: ${totals.students}, updates: ${totals.updates}, emails sent: ${totals.sent}, failed: ${totals.failed}, dry run (not recorded): ${totals.dryRun}, errors: ${totals.errors}.`,
  );

  if (totals.errors > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(`${LOG_PREFIX} Program update emails failed.`, error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
