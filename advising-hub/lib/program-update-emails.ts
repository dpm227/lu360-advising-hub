// Pure helpers for program update emails: choosing what to send, describing
// each update in plain words, and rendering one email per student.
// Node runs this file directly (scripts and tests), so keep imports relative.

export const programUpdateTypes = [
  "DEADLINE_EXTENDED",
  "DEADLINE_CHANGED",
  "DEADLINE_APPROACHING",
  "DETAILS_CHANGED",
  "REOPENED",
] as const;

export type ProgramUpdateType = (typeof programUpdateTypes)[number];

export const MAX_SEND_ATTEMPTS = 3;
export const MAX_UPDATE_AGE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export type EmailStudent = {
  id: string;
  email: string;
  firstName: string | null;
  unsubscribeToken: string;
};

export type EmailProgram = {
  id: string;
  title: string;
  sourceUrl: string;
};

export type EmailProgramUpdate = {
  id: string;
  type: ProgramUpdateType;
  oldValue: string | null;
  newValue: string | null;
  createdAt: Date;
};

export type PendingUpdateItem = {
  student: EmailStudent;
  program: EmailProgram;
  update: EmailProgramUpdate;
};

export type ExistingDelivery = {
  status: "SENT" | "FAILED";
  attempts: number;
};

export type DeliveryCandidate = PendingUpdateItem & {
  emailUpdatesEnabled: boolean;
  subscriptionCreatedAt: Date;
  delivery: ExistingDelivery | null;
};

export type StudentUpdateGroup = {
  student: EmailStudent;
  items: PendingUpdateItem[];
};

export type RenderedEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
};

/** Parses a `YYYY-MM-DD` deadline as midnight UTC, or returns null. */
export function parseDeadline(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfUtcDay(date: Date) {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Whole days from `now` (UTC calendar day) until the deadline; negative once passed. */
export function daysUntilDeadline(deadline: string | null, now: Date): number | null {
  const date = parseDeadline(deadline);
  return date ? Math.round((date.getTime() - startOfUtcDay(now)) / DAY_MS) : null;
}

/** "2027-01-15" → "Jan 15, 2027". Other values are returned unchanged. */
export function formatDeadline(value: string | null): string {
  const date = parseDeadline(value);

  if (!date) {
    return value ?? "";
  }

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Whether an update may still be emailed at all: not older than 30 days, and
 * for deadline reminders, the deadline has not passed yet.
 */
export function isUpdateStillRelevant(update: EmailProgramUpdate, now: Date): boolean {
  if (now.getTime() - update.createdAt.getTime() > MAX_UPDATE_AGE_DAYS * DAY_MS) {
    return false;
  }

  if (update.type === "DEADLINE_APPROACHING") {
    const days = daysUntilDeadline(update.newValue, now);
    return days !== null && days >= 0;
  }

  return true;
}

/**
 * Recipient and retry rules for one (subscriber, update) pair:
 * - the student still wants email updates;
 * - they followed the program before the update was created;
 * - nothing was sent for the pair yet, and earlier failures are below the attempt limit;
 * - the update is still relevant.
 */
export function shouldSendUpdate(candidate: DeliveryCandidate, now: Date): boolean {
  if (!candidate.emailUpdatesEnabled) {
    return false;
  }

  if (candidate.subscriptionCreatedAt.getTime() > candidate.update.createdAt.getTime()) {
    return false;
  }

  if (candidate.delivery?.status === "SENT") {
    return false;
  }

  if (candidate.delivery?.status === "FAILED" && candidate.delivery.attempts >= MAX_SEND_ATTEMPTS) {
    return false;
  }

  return isUpdateStillRelevant(candidate.update, now);
}

export function selectPendingItems(candidates: DeliveryCandidate[], now: Date): PendingUpdateItem[] {
  return candidates
    .filter((candidate) => shouldSendUpdate(candidate, now))
    .map(({ student, program, update }) => ({ student, program, update }));
}

/** One group per student, items ordered by program title then update time. */
export function groupPendingItemsByStudent(items: PendingUpdateItem[]): StudentUpdateGroup[] {
  const groups = new Map<string, StudentUpdateGroup>();

  for (const item of items) {
    const group = groups.get(item.student.id);

    if (group) {
      group.items.push(item);
    } else {
      groups.set(item.student.id, { student: item.student, items: [item] });
    }
  }

  for (const group of groups.values()) {
    group.items.sort(
      (a, b) =>
        a.program.title.localeCompare(b.program.title) ||
        a.update.createdAt.getTime() - b.update.createdAt.getTime(),
    );
  }

  return [...groups.values()];
}

/** A one-line, plain-words summary of what changed. */
export function describeProgramUpdate(update: EmailProgramUpdate, now: Date): string {
  const oldDeadline = formatDeadline(update.oldValue);
  const newDeadline = formatDeadline(update.newValue);

  switch (update.type) {
    case "DEADLINE_EXTENDED":
      return update.oldValue
        ? `Deadline extended: ${oldDeadline} → ${newDeadline}`
        : `Deadline extended to ${newDeadline}`;
    case "DEADLINE_CHANGED":
      if (!update.newValue) {
        return update.oldValue ? `Deadline removed (was ${oldDeadline})` : "Deadline removed";
      }
      return update.oldValue
        ? `Deadline changed: ${oldDeadline} → ${newDeadline}`
        : `Deadline set: ${newDeadline}`;
    case "DEADLINE_APPROACHING": {
      const days = daysUntilDeadline(update.newValue, now);
      if (days === 0) {
        return `Deadline today: ${newDeadline}`;
      }
      if (days === 1) {
        return `Deadline tomorrow: ${newDeadline}`;
      }
      return days !== null && days > 0
        ? `Deadline in ${days} days: ${newDeadline}`
        : `Deadline: ${newDeadline}`;
    }
    case "DETAILS_CHANGED":
      return "Application link changed";
    case "REOPENED":
      return "Applications reopened";
    default:
      return "Program details updated";
  }
}

/** The question pre-filled in the advisor chat for one update. */
export function buildAdvisorQuestion(program: EmailProgram, update: EmailProgramUpdate, now: Date): string {
  const change = describeProgramUpdate(update, now).replace(" → ", " to ");

  switch (update.type) {
    case "DEADLINE_APPROACHING":
      return `The deadline for ${program.title} is coming up (${change}). What do I still need to do to apply, and is it a good fit for me?`;
    case "REOPENED":
      return `${program.title} has reopened applications. Is it a good fit for me, and how should I apply?`;
    case "DETAILS_CHANGED":
      return `The application link for ${program.title} changed. Can you walk me through how to apply now?`;
    default:
      return `${program.title} has an update (${change}). What does this mean for me, and what should I do next?`;
  }
}

function trimTrailingSlash(url: string) {
  return url.replace(/\/+$/, "");
}

export function buildAdvisorChatUrl(appUrl: string, question: string): string {
  return `${trimTrailingSlash(appUrl)}/chat?prompt=${encodeURIComponent(question)}&autoSend=1`;
}

export function buildUnsubscribeUrl(appUrl: string, unsubscribeToken: string): string {
  return `${trimTrailingSlash(appUrl)}/api/email/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`;
}

/** RFC 2369 / RFC 8058 headers so mail clients can offer one-click unsubscribe. */
export function buildUnsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Only http(s) links go into href attributes; anything else is dropped. */
function safeHttpUrl(value: string | null): string | null {
  if (!value) {
    return null;
  }

  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

type RenderedUpdate = {
  programTitle: string;
  programUrl: string | null;
  change: string;
  newLink: string | null;
  advisorUrl: string;
};

function buildSubject(groups: Map<string, RenderedUpdate[]>) {
  const programCount = groups.size;

  if (programCount === 1) {
    const [updates] = [...groups.values()];
    const title = updates[0].programTitle;
    return updates.length === 1 ? `${title}: ${updates[0].change}` : `Updates for ${title}`;
  }

  return `Updates for ${programCount} programs you follow`;
}

export type RenderEmailOptions = {
  appUrl: string;
  now: Date;
};

/** Renders one email (subject, HTML, plain text, headers) for one student. */
export function renderProgramUpdateEmail(
  group: StudentUpdateGroup,
  { appUrl, now }: RenderEmailOptions,
): RenderedEmail {
  const byProgram = new Map<string, RenderedUpdate[]>();
  const shownReminders = new Set<string>();

  for (const { program, update } of group.items) {
    // Several reminders for the same deadline (e.g. a retried 14-day one and
    // a new 3-day one) read identically, so show it once. The caller still
    // records a delivery for every item in the group.
    if (update.type === "DEADLINE_APPROACHING") {
      const reminderKey = `${program.id}:${update.newValue ?? ""}`;
      if (shownReminders.has(reminderKey)) {
        continue;
      }
      shownReminders.add(reminderKey);
    }

    const rendered: RenderedUpdate = {
      programTitle: program.title,
      programUrl: safeHttpUrl(program.sourceUrl),
      change: describeProgramUpdate(update, now),
      newLink: update.type === "DETAILS_CHANGED" ? safeHttpUrl(update.newValue) : null,
      advisorUrl: buildAdvisorChatUrl(appUrl, buildAdvisorQuestion(program, update, now)),
    };
    const list = byProgram.get(program.id);

    if (list) {
      list.push(rendered);
    } else {
      byProgram.set(program.id, [rendered]);
    }
  }

  const unsubscribeUrl = buildUnsubscribeUrl(appUrl, group.student.unsubscribeToken);
  const greeting = group.student.firstName?.trim() ? `Hi ${group.student.firstName.trim()},` : "Hi,";
  const intro =
    byProgram.size === 1
      ? "A program you follow on LU360 has an update:"
      : `${byProgram.size} programs you follow on LU360 have updates:`;
  const footer =
    "You get these emails because you follow these programs on LU360.";

  const textLines = [greeting, "", intro, ""];
  const htmlSections: string[] = [];

  for (const updates of byProgram.values()) {
    const title = updates[0].programTitle;
    textLines.push(title);

    const htmlItems = updates.map((update) => {
      textLines.push(`- ${update.change}`);
      if (update.newLink) {
        textLines.push(`  New application link: ${update.newLink}`);
      }
      textLines.push(`  Ask the advisor about this: ${update.advisorUrl}`);

      const newLinkHtml = update.newLink
        ? `<br><span style="color:#555555;">New application link: <a href="${escapeHtml(update.newLink)}" style="color:#502d0e;">${escapeHtml(update.newLink)}</a></span>`
        : "";

      return `<li style="margin:0 0 10px 0;"><strong>${escapeHtml(update.change)}</strong>${newLinkHtml}<br><a href="${escapeHtml(update.advisorUrl)}" style="color:#502d0e;">Ask the advisor about this</a></li>`;
    });

    const programUrl = updates[0].programUrl;
    if (programUrl) {
      textLines.push(`  Program page: ${programUrl}`);
    }
    textLines.push("");

    const programLinkHtml = programUrl
      ? `<p style="margin:0;"><a href="${escapeHtml(programUrl)}" style="color:#502d0e;">View program on Lehigh360</a></p>`
      : "";

    htmlSections.push(
      `<div style="border:1px solid #e5e0d8;border-radius:8px;padding:16px;margin:0 0 16px 0;"><h2 style="font-size:17px;margin:0 0 10px 0;color:#1f1f1f;">${escapeHtml(title)}</h2><ul style="padding-left:20px;margin:0 0 10px 0;">${htmlItems.join("")}</ul>${programLinkHtml}</div>`,
    );
  }

  textLines.push("--", footer, `Unsubscribe from program update emails: ${unsubscribeUrl}`);

  const subject = buildSubject(byProgram);
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f7f5f2;font-family:Arial,Helvetica,sans-serif;color:#1f1f1f;line-height:1.5;">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;">
<p style="margin:0 0 12px 0;">${escapeHtml(greeting)}</p>
<p style="margin:0 0 16px 0;">${escapeHtml(intro)}</p>
${htmlSections.join("\n")}
<p style="margin:24px 0 0 0;font-size:12px;color:#666666;">${escapeHtml(footer)} <a href="${escapeHtml(unsubscribeUrl)}" style="color:#666666;">Unsubscribe</a></p>
</div>
</body>
</html>`;

  return {
    to: group.student.email,
    subject,
    html,
    text: textLines.join("\n"),
    headers: buildUnsubscribeHeaders(unsubscribeUrl),
  };
}
