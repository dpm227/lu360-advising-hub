import assert from "node:assert/strict";
import test from "node:test";
import { splitAdvisorRequest } from "../lib/chat-profile-updates.ts";

function detectProgramParticipationUpdates(message, catalog) {
  return splitAdvisorRequest(message, catalog).updates;
}

const catalog = [
  {
    slug: "lussi-student-guides",
    title: "Lehigh University Student Scholars Institute (LUSSI) Student Guides",
  },
  { slug: "marcon-fellows", title: "Marcon Fellows" },
];

test("detects a completed program without saving it", () => {
  assert.deepEqual(
    detectProgramParticipationUpdates(
      "I did LUSSI last summer and loved the mentoring experience.",
      catalog,
    ),
    [
      {
        kind: "PROGRAM_PARTICIPATION",
        programSlug: "lussi-student-guides",
        programTitle:
          "Lehigh University Student Scholars Institute (LUSSI) Student Guides",
        status: "COMPLETED",
        term: "last summer",
        reflection:
          "I did LUSSI last summer and loved the mentoring experience.",
        liked: true,
      },
    ],
  );
});

test("detects applications but ignores hypothetical intent", () => {
  assert.equal(
    detectProgramParticipationUpdates(
      "I applied to Marcon Fellows for summer 2026.",
      catalog,
    )[0]?.status,
    "APPLIED",
  );
  assert.deepEqual(
    detectProgramParticipationUpdates(
      "I want to apply to Marcon Fellows.",
      catalog,
    ),
    [],
  );
  assert.deepEqual(
    detectProgramParticipationUpdates(
      "Did I complete Marcon Fellows?",
      catalog,
    ),
    [],
  );
  assert.deepEqual(
    detectProgramParticipationUpdates(
      "I didn't like LUSSI and want another option.",
      catalog,
    ),
    [],
  );
});

test("does not apply a status to a program mentioned only in a question", () => {
  for (const message of [
    "I applied to Marcon Fellows. Is LUSSI still open?",
    "I applied to Marcon Fellows, and is LUSSI still open?",
  ]) {
    const { request, updates } = splitAdvisorRequest(message, catalog);
    assert.equal(request.toLowerCase(), "is lussi still open?");
    assert.deepEqual(
      updates.map(({ programSlug, status }) => [programSlug, status]),
      [["marcon-fellows", "APPLIED"]],
    );
  }
});

test("keeps separate participation claims and their terms tied to each program", () => {
  const updates = detectProgramParticipationUpdates(
    "I applied to Marcon Fellows for summer 2026 and I finished LUSSI last spring.",
    catalog,
  );
  assert.deepEqual(
    updates.map(({ programSlug, status, term }) => [programSlug, status, term]),
    [
      ["marcon-fellows", "APPLIED", "summer 2026"],
      ["lussi-student-guides", "COMPLETED", "last spring"],
    ],
  );
});

test("handles coordinated program names without including incidental mentions", () => {
  const coordinated = detectProgramParticipationUpdates(
    "We did LUSSI and Marcon Fellows last summer.",
    catalog,
  );
  assert.deepEqual(
    coordinated.map(({ programSlug }) => programSlug),
    ["lussi-student-guides", "marcon-fellows"],
  );
  const incidental = detectProgramParticipationUpdates(
    "I applied to Marcon Fellows after reading about LUSSI.",
    catalog,
  );
  assert.deepEqual(
    incidental.map(({ programSlug }) => programSlug),
    ["marcon-fellows"],
  );
});
