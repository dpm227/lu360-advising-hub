import assert from "node:assert/strict";
import test from "node:test";
import {
  deadlineReminderFor,
  detectProgramUpdates,
} from "../lib/program-update-detection.ts";

const day = (value) => new Date(`${value}T00:00:00Z`);

function snapshot(overrides = {}) {
  return {
    deadlineDate: day("2027-01-15"),
    applicationUrl: "https://example.edu/apply",
    isActive: true,
    ...overrides,
  };
}

test("reports nothing for a new program", () => {
  assert.deepEqual(detectProgramUpdates(null, snapshot()), []);
});

test("reports nothing when nothing changed", () => {
  assert.deepEqual(detectProgramUpdates(snapshot(), snapshot()), []);
});

test("later deadline is DEADLINE_EXTENDED", () => {
  assert.deepEqual(
    detectProgramUpdates(
      snapshot(),
      snapshot({ deadlineDate: day("2027-02-01") }),
    ),
    [
      {
        type: "DEADLINE_EXTENDED",
        oldValue: "2027-01-15",
        newValue: "2027-02-01",
      },
    ],
  );
});

test("earlier deadline is DEADLINE_CHANGED", () => {
  assert.deepEqual(
    detectProgramUpdates(
      snapshot(),
      snapshot({ deadlineDate: day("2027-01-10") }),
    ),
    [
      {
        type: "DEADLINE_CHANGED",
        oldValue: "2027-01-15",
        newValue: "2027-01-10",
      },
    ],
  );
});

test("null to date and date to null are DEADLINE_CHANGED", () => {
  assert.deepEqual(
    detectProgramUpdates(
      snapshot({ deadlineDate: null }),
      snapshot({ deadlineDate: day("2027-01-15") }),
    ),
    [{ type: "DEADLINE_CHANGED", oldValue: null, newValue: "2027-01-15" }],
  );
  assert.deepEqual(
    detectProgramUpdates(snapshot(), snapshot({ deadlineDate: null })),
    [{ type: "DEADLINE_CHANGED", oldValue: "2027-01-15", newValue: null }],
  );
});

test("both deadlines null reports nothing", () => {
  assert.deepEqual(
    detectProgramUpdates(
      snapshot({ deadlineDate: null }),
      snapshot({ deadlineDate: null }),
    ),
    [],
  );
});

test("compares deadlines by UTC calendar day", () => {
  // Same UTC day, different times: no change.
  assert.deepEqual(
    detectProgramUpdates(
      snapshot({ deadlineDate: new Date("2027-01-15T00:00:00Z") }),
      snapshot({ deadlineDate: new Date("2027-01-15T23:59:59.999Z") }),
    ),
    [],
  );
  // One millisecond across the UTC day boundary: a one-day extension.
  assert.deepEqual(
    detectProgramUpdates(
      snapshot({ deadlineDate: new Date("2027-01-15T23:59:59.999Z") }),
      snapshot({ deadlineDate: new Date("2027-01-16T00:00:00Z") }),
    ),
    [
      {
        type: "DEADLINE_EXTENDED",
        oldValue: "2027-01-15",
        newValue: "2027-01-16",
      },
    ],
  );
  // A non-UTC offset is formatted by its UTC day.
  assert.deepEqual(
    detectProgramUpdates(
      snapshot({ deadlineDate: day("2027-01-15") }),
      snapshot({ deadlineDate: new Date("2027-01-15T20:00:00-05:00") }),
    ),
    [
      {
        type: "DEADLINE_EXTENDED",
        oldValue: "2027-01-15",
        newValue: "2027-01-16",
      },
    ],
  );
});

test("changed applicationUrl is DETAILS_CHANGED", () => {
  assert.deepEqual(
    detectProgramUpdates(
      snapshot(),
      snapshot({ applicationUrl: "https://example.edu/apply-2027" }),
    ),
    [
      {
        type: "DETAILS_CHANGED",
        oldValue: "https://example.edu/apply",
        newValue: "https://example.edu/apply-2027",
      },
    ],
  );
  assert.deepEqual(
    detectProgramUpdates(
      snapshot({ applicationUrl: null }),
      snapshot({ applicationUrl: "https://example.edu/apply" }),
    ),
    [
      {
        type: "DETAILS_CHANGED",
        oldValue: null,
        newValue: "https://example.edu/apply",
      },
    ],
  );
  assert.deepEqual(
    detectProgramUpdates(snapshot(), snapshot({ applicationUrl: "  " })),
    [
      {
        type: "DETAILS_CHANGED",
        oldValue: "https://example.edu/apply",
        newValue: null,
      },
    ],
  );
});

test("ignores trimmed-equal or both-empty applicationUrl", () => {
  assert.deepEqual(
    detectProgramUpdates(
      snapshot(),
      snapshot({ applicationUrl: "  https://example.edu/apply\n" }),
    ),
    [],
  );
  assert.deepEqual(
    detectProgramUpdates(
      snapshot({ applicationUrl: null }),
      snapshot({ applicationUrl: "" }),
    ),
    [],
  );
});

test("inactive to active is REOPENED without a deadline change", () => {
  assert.deepEqual(
    detectProgramUpdates(
      snapshot({ isActive: false }),
      snapshot({ deadlineDate: day("2027-06-01") }),
    ),
    [{ type: "REOPENED", oldValue: "inactive", newValue: "active" }],
  );
});

test("reopened program can also report DETAILS_CHANGED", () => {
  assert.deepEqual(
    detectProgramUpdates(
      snapshot({ isActive: false }),
      snapshot({
        deadlineDate: day("2027-06-01"),
        applicationUrl: "https://example.edu/new",
      }),
    ),
    [
      { type: "REOPENED", oldValue: "inactive", newValue: "active" },
      {
        type: "DETAILS_CHANGED",
        oldValue: "https://example.edu/apply",
        newValue: "https://example.edu/new",
      },
    ],
  );
});

test("active to inactive reports nothing for the status", () => {
  assert.deepEqual(
    detectProgramUpdates(snapshot(), snapshot({ isActive: false })),
    [],
  );
});

const reminderProgram = (deadline, overrides = {}) => ({
  id: "prog_1",
  deadlineDate: deadline ? day(deadline) : null,
  isActive: true,
  ...overrides,
});

function reminder(window, deadline) {
  return {
    type: "DEADLINE_APPROACHING",
    oldValue: null,
    newValue: deadline,
    dedupeKey: `prog_1:DEADLINE_APPROACHING:${window}:${deadline}`,
  };
}

test("0-3 days left gives the 3-day reminder", () => {
  const today = day("2027-01-12");
  assert.deepEqual(
    deadlineReminderFor(reminderProgram("2027-01-15"), today),
    reminder(3, "2027-01-15"),
  );
  assert.deepEqual(
    deadlineReminderFor(reminderProgram("2027-01-12"), today),
    reminder(3, "2027-01-12"),
  );
});

test("4-14 days left gives the 14-day reminder", () => {
  assert.deepEqual(
    deadlineReminderFor(reminderProgram("2027-01-15"), day("2027-01-11")),
    reminder(14, "2027-01-15"),
  );
  assert.deepEqual(
    deadlineReminderFor(reminderProgram("2027-01-15"), day("2027-01-01")),
    reminder(14, "2027-01-15"),
  );
});

test("15 or more days left gives no reminder", () => {
  assert.equal(
    deadlineReminderFor(reminderProgram("2027-01-15"), day("2026-12-31")),
    null,
  );
});

test("past deadline gives no reminder", () => {
  assert.equal(
    deadlineReminderFor(reminderProgram("2027-01-15"), day("2027-01-16")),
    null,
  );
});

test("inactive program or missing deadline gives no reminder", () => {
  assert.equal(
    deadlineReminderFor(
      reminderProgram("2027-01-15", { isActive: false }),
      day("2027-01-14"),
    ),
    null,
  );
  assert.equal(
    deadlineReminderFor(reminderProgram(null), day("2027-01-14")),
    null,
  );
});

test("reminder counts days by UTC calendar day, not elapsed hours", () => {
  // Late on the 11th UTC is still 4 calendar days before the 15th.
  assert.deepEqual(
    deadlineReminderFor(
      reminderProgram("2027-01-15"),
      new Date("2027-01-11T23:59:00Z"),
    ),
    reminder(14, "2027-01-15"),
  );
  // Just after midnight UTC on the 12th is 3 days before.
  assert.deepEqual(
    deadlineReminderFor(
      reminderProgram("2027-01-15"),
      new Date("2027-01-12T00:01:00Z"),
    ),
    reminder(3, "2027-01-15"),
  );
});

test("a changed deadline gets a fresh dedupe key", () => {
  const today = day("2027-01-05");
  const before = deadlineReminderFor(reminderProgram("2027-01-15"), today);
  const after = deadlineReminderFor(reminderProgram("2027-01-18"), today);
  assert.notEqual(before.dedupeKey, after.dedupeKey);
});
