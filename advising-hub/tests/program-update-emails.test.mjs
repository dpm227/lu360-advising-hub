import assert from "node:assert/strict";
import test from "node:test";
import { getEmailConfigError, maskEmailAddress, redactTokens, sendEmail } from "../lib/email-sender.ts";
import {
  buildUnsubscribeHeaders,
  describeProgramUpdate,
  escapeHtml,
  formatDeadline,
  groupPendingItemsByStudent,
  renderProgramUpdateEmail,
  selectPendingItems,
  shouldSendUpdate,
} from "../lib/program-update-emails.ts";

const now = new Date("2027-01-12T15:00:00Z");
const daysAgo = (days) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

const alice = { id: "s1", email: "alice@lehigh.edu", firstName: "Alice", unsubscribeToken: "tok-alice" };
const bob = { id: "s2", email: "bob@lehigh.edu", firstName: null, unsubscribeToken: "tok-bob" };
const iceland = { id: "p1", title: "Iceland Field Study", sourceUrl: "https://lehigh360.lehigh.edu/programs/iceland" };
const kenya = { id: "p2", title: "Kenya <Health> & Design", sourceUrl: "https://lehigh360.lehigh.edu/programs/kenya" };

function update(overrides = {}) {
  return { id: "u1", type: "DEADLINE_EXTENDED", oldValue: "2027-01-15", newValue: "2027-02-01", createdAt: daysAgo(1), ...overrides };
}

function candidate(overrides = {}) {
  return {
    student: alice,
    program: iceland,
    update: update(),
    emailUpdatesEnabled: true,
    subscriptionCreatedAt: daysAgo(10),
    delivery: null,
    ...overrides,
  };
}

test("formats deadlines in plain words", () => {
  assert.equal(formatDeadline("2027-01-15"), "Jan 15, 2027");
  assert.equal(formatDeadline(null), "");
});

test("describes each update type", () => {
  assert.equal(describeProgramUpdate(update(), now), "Deadline extended: Jan 15, 2027 → Feb 1, 2027");
  assert.equal(
    describeProgramUpdate(update({ type: "DEADLINE_CHANGED", oldValue: "2027-02-01", newValue: "2027-01-20" }), now),
    "Deadline changed: Feb 1, 2027 → Jan 20, 2027",
  );
  assert.equal(
    describeProgramUpdate(update({ type: "DEADLINE_CHANGED", oldValue: "2027-02-01", newValue: null }), now),
    "Deadline removed (was Feb 1, 2027)",
  );
  assert.equal(
    describeProgramUpdate(update({ type: "DEADLINE_APPROACHING", oldValue: null, newValue: "2027-01-15" }), now),
    "Deadline in 3 days: Jan 15, 2027",
  );
  assert.equal(
    describeProgramUpdate(update({ type: "DEADLINE_APPROACHING", oldValue: null, newValue: "2027-01-13" }), now),
    "Deadline tomorrow: Jan 13, 2027",
  );
  assert.equal(describeProgramUpdate(update({ type: "REOPENED", oldValue: "inactive", newValue: "active" }), now), "Applications reopened");
  assert.equal(
    describeProgramUpdate(update({ type: "DETAILS_CHANGED", oldValue: "https://a.example", newValue: "https://b.example" }), now),
    "Application link changed",
  );
});

test("applies recipient and retry rules", () => {
  assert.equal(shouldSendUpdate(candidate(), now), true);
  assert.equal(shouldSendUpdate(candidate({ emailUpdatesEnabled: false }), now), false);
  // Followed after the update was created.
  assert.equal(shouldSendUpdate(candidate({ subscriptionCreatedAt: daysAgo(0.5) }), now), false);
  // Followed at the same instant counts as before.
  assert.equal(shouldSendUpdate(candidate({ subscriptionCreatedAt: daysAgo(1) }), now), true);
  assert.equal(shouldSendUpdate(candidate({ delivery: { status: "SENT", attempts: 1 } }), now), false);
  assert.equal(shouldSendUpdate(candidate({ delivery: { status: "FAILED", attempts: 2 } }), now), true);
  assert.equal(shouldSendUpdate(candidate({ delivery: { status: "FAILED", attempts: 3 } }), now), false);
});

test("skips stale updates and passed reminders", () => {
  assert.equal(shouldSendUpdate(candidate({ update: update({ createdAt: daysAgo(31), id: "old" }) }), now), false);
  assert.equal(shouldSendUpdate(candidate({ subscriptionCreatedAt: daysAgo(40), update: update({ createdAt: daysAgo(29) }) }), now), true);
  const reminder = (deadline) => update({ type: "DEADLINE_APPROACHING", oldValue: null, newValue: deadline });
  assert.equal(shouldSendUpdate(candidate({ update: reminder("2027-01-11") }), now), false);
  assert.equal(shouldSendUpdate(candidate({ update: reminder("2027-01-12") }), now), true);
  assert.equal(shouldSendUpdate(candidate({ update: reminder(null) }), now), false);
});

test("groups pending items by student", () => {
  const items = selectPendingItems(
    [
      candidate({ program: kenya, update: update({ id: "u2", type: "REOPENED" }) }),
      candidate({ student: bob }),
      candidate(),
      candidate({ student: bob, emailUpdatesEnabled: false, update: update({ id: "u3" }) }),
    ],
    now,
  );
  const groups = groupPendingItemsByStudent(items);

  assert.equal(groups.length, 2);
  assert.equal(groups[0].student.id, "s1");
  assert.deepEqual(groups[0].items.map((item) => item.update.id), ["u1", "u2"]);
  assert.deepEqual(groups[1].items.map((item) => item.update.id), ["u1"]);
});

test("renders one escaped email per student with links and unsubscribe headers", () => {
  const [group] = groupPendingItemsByStudent(
    selectPendingItems(
      [
        candidate(),
        candidate({ program: kenya, update: update({ id: "u2", type: "DETAILS_CHANGED", oldValue: "https://old.example", newValue: "https://new.example/apply?a=1&b=2" }) }),
      ],
      now,
    ),
  );
  const email = renderProgramUpdateEmail(group, { appUrl: "https://lu360.example.edu/", now });
  const unsubscribeUrl = "https://lu360.example.edu/api/email/unsubscribe?token=tok-alice";

  assert.equal(email.to, "alice@lehigh.edu");
  assert.equal(email.subject, "Updates for 2 programs you follow");
  assert.deepEqual(email.headers, buildUnsubscribeHeaders(unsubscribeUrl));
  assert.equal(email.headers["List-Unsubscribe"], `<${unsubscribeUrl}>`);
  assert.equal(email.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");

  assert.match(email.text, /Iceland Field Study\n- Deadline extended: Jan 15, 2027 → Feb 1, 2027/);
  assert.match(email.text, /Program page: https:\/\/lehigh360\.lehigh\.edu\/programs\/iceland/);
  assert.match(email.text, /Ask the advisor about this: https:\/\/lu360\.example\.edu\/chat\?prompt=[^&\s]+&autoSend=1/);
  assert.ok(email.text.includes(unsubscribeUrl));

  const advisorLink = email.text.match(/https:\/\/lu360\.example\.edu\/chat\?prompt=([^&\s]+)&autoSend=1/);
  assert.match(decodeURIComponent(advisorLink[1]), /Iceland Field Study has an update \(Deadline extended: Jan 15, 2027 to Feb 1, 2027\)/);

  assert.ok(email.html.includes("Kenya &lt;Health&gt; &amp; Design"));
  assert.ok(!email.html.includes("Kenya <Health>"));
  assert.ok(email.html.includes('href="https://new.example/apply?a=1&amp;b=2"'));
  assert.ok(email.html.includes(`href="${unsubscribeUrl}"`));
  assert.ok(email.html.includes("View program on Lehigh360"));
  assert.equal((email.html.match(/Ask the advisor about this/g) ?? []).length, 2);
});

test("single-update subject names the program and change", () => {
  const [group] = groupPendingItemsByStudent(selectPendingItems([candidate({ student: bob })], now));
  const email = renderProgramUpdateEmail(group, { appUrl: "https://lu360.example.edu", now });

  assert.equal(email.subject, "Iceland Field Study: Deadline extended: Jan 15, 2027 → Feb 1, 2027");
  assert.match(email.text, /^Hi,\n/);
});

test("shows duplicate deadline reminders once but keeps every item for recording", () => {
  const reminder = (id, createdAt) =>
    update({ id, type: "DEADLINE_APPROACHING", oldValue: null, newValue: "2027-01-15", createdAt });
  const [group] = groupPendingItemsByStudent(
    selectPendingItems(
      [
        candidate({ update: reminder("r14", daysAgo(11)), subscriptionCreatedAt: daysAgo(20), delivery: { status: "FAILED", attempts: 1 } }),
        candidate({ update: reminder("r3", daysAgo(0.1)), subscriptionCreatedAt: daysAgo(20) }),
        candidate({ program: kenya, update: reminder("k3", daysAgo(0.1)), subscriptionCreatedAt: daysAgo(20) }),
      ],
      now,
    ),
  );
  const email = renderProgramUpdateEmail(group, { appUrl: "https://lu360.example.edu", now });

  assert.deepEqual(group.items.map((item) => item.update.id).sort(), ["k3", "r14", "r3"]);
  assert.equal((email.text.match(/Deadline in 3 days: Jan 15, 2027/g) ?? []).length, 2);
  assert.equal((email.text.match(/Iceland Field Study\n- Deadline in 3 days/g) ?? []).length, 1);
  assert.equal((email.html.match(/Ask the advisor about this/g) ?? []).length, 2);

  const [single] = groupPendingItemsByStudent(
    selectPendingItems(
      [
        candidate({ update: reminder("r14", daysAgo(11)), subscriptionCreatedAt: daysAgo(20) }),
        candidate({ update: reminder("r3", daysAgo(0.1)), subscriptionCreatedAt: daysAgo(20) }),
      ],
      now,
    ),
  );
  assert.equal(
    renderProgramUpdateEmail(single, { appUrl: "https://lu360.example.edu", now }).subject,
    "Iceland Field Study: Deadline in 3 days: Jan 15, 2027",
  );
});

test("drops non-http links instead of putting them in href", () => {
  const [group] = groupPendingItemsByStudent(
    selectPendingItems(
      [candidate({ program: { ...iceland, sourceUrl: "javascript:alert(1)" }, update: update({ type: "DETAILS_CHANGED", newValue: "javascript:alert(2)" }) })],
      now,
    ),
  );
  const email = renderProgramUpdateEmail(group, { appUrl: "https://lu360.example.edu", now });

  assert.ok(!email.html.includes("javascript:"));
  assert.ok(!email.text.includes("javascript:"));
});

test("escapes HTML special characters", () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
});

const sampleEmail = {
  to: "alice@lehigh.edu",
  subject: "Hello",
  html: "<p>Hi</p>",
  text: "Unsubscribe: https://x.example/api/email/unsubscribe?token=secret-token",
  headers: { "List-Unsubscribe": "<https://x.example/api/email/unsubscribe?token=secret-token>" },
};

test("sender dry-runs without an API key and redacts the log", async () => {
  const logs = [];
  let called = false;
  const result = await sendEmail(sampleEmail, {
    env: {},
    log: (message) => logs.push(message),
    fetchImpl: async () => {
      called = true;
      throw new Error("should not be called");
    },
  });

  assert.deepEqual(result, { ok: true, dryRun: true });
  assert.equal(called, false);
  assert.ok(!logs.join("\n").includes("secret-token"));
  assert.ok(!logs.join("\n").includes("alice@lehigh.edu"));
  assert.equal(maskEmailAddress("alice@lehigh.edu"), "a***@lehigh.edu");
  assert.equal(redactTokens("?token=abc&x=1"), "?token=REDACTED&x=1");
});

test("sender honors a forced dry run even with an API key", async () => {
  const result = await sendEmail(sampleEmail, {
    dryRun: true,
    env: { RESEND_API_KEY: "re_test", EMAIL_FROM: "LU360 <updates@example.edu>" },
    log: () => {},
    fetchImpl: async () => {
      throw new Error("should not be called");
    },
  });

  assert.equal(result.dryRun, true);
});

test("sender posts to Resend and returns the message id", async () => {
  let request;
  const result = await sendEmail(sampleEmail, {
    env: { RESEND_API_KEY: "re_test", EMAIL_FROM: "LU360 <updates@example.edu>" },
    fetchImpl: async (url, init) => {
      request = { url, init };
      return new Response(JSON.stringify({ id: "msg_123" }), { status: 200 });
    },
  });

  assert.deepEqual(result, { ok: true, providerMessageId: "msg_123" });
  assert.equal(request.url, "https://api.resend.com/emails");
  assert.equal(request.init.headers.Authorization, "Bearer re_test");
  const body = JSON.parse(request.init.body);
  assert.deepEqual(body.to, ["alice@lehigh.edu"]);
  assert.equal(body.from, "LU360 <updates@example.edu>");
  assert.deepEqual(body.headers, sampleEmail.headers);
});

test("sender reports provider and network errors without the API key", async () => {
  const env = { RESEND_API_KEY: "re_secret_key", EMAIL_FROM: "updates@example.edu" };
  const rejected = await sendEmail(sampleEmail, {
    env,
    fetchImpl: async () => new Response(JSON.stringify({ name: "validation_error", message: "Invalid from" }), { status: 422 }),
  });
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /422: Invalid from/);

  const offline = await sendEmail(sampleEmail, {
    env,
    fetchImpl: async () => {
      throw new Error("getaddrinfo ENOTFOUND");
    },
  });
  assert.equal(offline.ok, false);
  assert.match(offline.error, /ENOTFOUND/);
  assert.ok(!`${rejected.error}${offline.error}`.includes("re_secret_key"));

  const noFrom = await sendEmail(sampleEmail, { env: { RESEND_API_KEY: "re_secret_key" } });
  assert.equal(noFrom.ok, false);
  assert.match(noFrom.error, /EMAIL_FROM/);
});

test("config check fails fast only when a key is set without EMAIL_FROM", () => {
  assert.equal(getEmailConfigError({}), null);
  assert.equal(getEmailConfigError({ RESEND_API_KEY: "re_x", EMAIL_FROM: "updates@example.edu" }), null);
  assert.match(getEmailConfigError({ RESEND_API_KEY: "re_x", EMAIL_FROM: " " }), /EMAIL_FROM is required/);
  assert.equal(getEmailConfigError({ RESEND_API_KEY: "re_x" }, { dryRun: true }), null);
});
