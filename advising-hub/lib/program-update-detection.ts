// Pure helpers for detecting program changes during the catalog sync and for
// creating deadline reminders. Kept dependency-free so node scripts can import
// this file directly.

export type ProgramUpdateTypeName =
  | "DEADLINE_EXTENDED"
  | "DEADLINE_CHANGED"
  | "DEADLINE_APPROACHING"
  | "DETAILS_CHANGED"
  | "REOPENED";

export type ProgramSnapshot = {
  deadlineDate: Date | null;
  applicationUrl: string | null;
  isActive: boolean;
};

export type DetectedProgramUpdate = {
  type: ProgramUpdateTypeName;
  oldValue: string | null;
  newValue: string | null;
};

export type DeadlineReminder = {
  type: "DEADLINE_APPROACHING";
  oldValue: null;
  newValue: string;
  dedupeKey: string;
};

export type ReminderProgram = {
  id: string;
  deadlineDate: Date | null;
  isActive: boolean;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days since the Unix epoch for the date's UTC calendar day. */
function utcDayNumber(date: Date): number {
  return Math.floor(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) /
      DAY_MS,
  );
}

/** Formats a date as its UTC calendar day, `YYYY-MM-DD`. */
export function formatDeadline(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

function normalizeUrl(url: string | null): string {
  return (url ?? "").trim();
}

export function detectProgramUpdates(
  previous: ProgramSnapshot | null,
  next: ProgramSnapshot,
): DetectedProgramUpdate[] {
  if (!previous) {
    return [];
  }

  const updates: DetectedProgramUpdate[] = [];
  const reopened = !previous.isActive && next.isActive;

  if (reopened) {
    updates.push({ type: "REOPENED", oldValue: "inactive", newValue: "active" });
  } else {
    const oldDay = previous.deadlineDate
      ? utcDayNumber(previous.deadlineDate)
      : null;
    const newDay = next.deadlineDate ? utcDayNumber(next.deadlineDate) : null;

    if (oldDay !== newDay) {
      const type =
        oldDay !== null && newDay !== null && newDay > oldDay
          ? "DEADLINE_EXTENDED"
          : "DEADLINE_CHANGED";
      updates.push({
        type,
        oldValue: formatDeadline(previous.deadlineDate),
        newValue: formatDeadline(next.deadlineDate),
      });
    }
  }

  const oldUrl = normalizeUrl(previous.applicationUrl);
  const newUrl = normalizeUrl(next.applicationUrl);

  if (oldUrl !== newUrl) {
    updates.push({
      type: "DETAILS_CHANGED",
      oldValue: oldUrl || null,
      newValue: newUrl || null,
    });
  }

  return updates;
}

/**
 * Returns the nearest reminder window for an active program's upcoming
 * deadline: 0–3 days left → 3-day reminder, 4–14 days → 14-day reminder.
 */
export function deadlineReminderFor(
  program: ReminderProgram,
  today: Date,
): DeadlineReminder | null {
  if (!program.isActive || !program.deadlineDate) {
    return null;
  }

  const daysLeft = utcDayNumber(program.deadlineDate) - utcDayNumber(today);
  let window: 3 | 14;

  if (daysLeft < 0) {
    return null;
  } else if (daysLeft <= 3) {
    window = 3;
  } else if (daysLeft <= 14) {
    window = 14;
  } else {
    return null;
  }

  const deadline = formatDeadline(program.deadlineDate) as string;

  return {
    type: "DEADLINE_APPROACHING",
    oldValue: null,
    newValue: deadline,
    dedupeKey: `${program.id}:DEADLINE_APPROACHING:${window}:${deadline}`,
  };
}
