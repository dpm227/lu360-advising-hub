import assert from "node:assert/strict";
import test from "node:test";
import {
  isProgramInteractionAction,
  parseEmailUpdatesPreference,
  parseUnsubscribeToken,
  programInteractionActions,
  subscriptionEffectForAction,
} from "../lib/program-subscriptions.ts";

test("accepts follow and unfollow alongside existing interaction actions", () => {
  for (const action of programInteractionActions) {
    assert.equal(isProgramInteractionAction(action), true);
  }

  assert.equal(isProgramInteractionAction("follow"), true);
  assert.equal(isProgramInteractionAction("unfollow"), true);
  assert.equal(isProgramInteractionAction("subscribe"), false);
  assert.equal(isProgramInteractionAction(undefined), false);
});

test("saving follows, hiding unfollows, unsaving leaves the subscription", () => {
  assert.equal(subscriptionEffectForAction("save"), "follow");
  assert.equal(subscriptionEffectForAction("follow"), "follow");
  assert.equal(subscriptionEffectForAction("hide"), "unfollow");
  assert.equal(subscriptionEffectForAction("unfollow"), "unfollow");
  assert.equal(subscriptionEffectForAction("unsave"), null);
  assert.equal(subscriptionEffectForAction("unhide"), null);
  assert.equal(subscriptionEffectForAction("participate"), null);
});

test("recognizes email preference PATCH bodies without catching experience updates", () => {
  assert.deepEqual(parseEmailUpdatesPreference({ emailUpdatesEnabled: false }), {
    value: false,
  });
  assert.deepEqual(parseEmailUpdatesPreference({ emailUpdatesEnabled: true }), {
    value: true,
  });
  assert.ok("error" in parseEmailUpdatesPreference({ emailUpdatesEnabled: "no" }));
  assert.equal(
    parseEmailUpdatesPreference({ experience: { action: "delete", programSlug: "x" } }),
    null,
  );
  assert.equal(parseEmailUpdatesPreference(null), null);
});

test("normalizes unsubscribe tokens", () => {
  assert.equal(parseUnsubscribeToken("  abc-123 "), "abc-123");
  assert.equal(parseUnsubscribeToken(""), null);
  assert.equal(parseUnsubscribeToken(null), null);
  assert.equal(parseUnsubscribeToken("x".repeat(201)), null);
});
