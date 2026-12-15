import assert from "node:assert/strict";
import test from "node:test";
import {
  emailUpdateButtonLabel,
  emailUpdateOfferLine,
  emailUpdateOfferState,
  withEmailUpdateOffer,
} from "../lib/chat-email-offer.ts";

test("replies with recommendations end with one offer line", () => {
  const reply = withEmailUpdateOffer("Here are two programs.", 2);
  assert.equal(reply, `Here are two programs.\n\n${emailUpdateOfferLine(2)}`);
  assert.match(emailUpdateOfferLine(1), /this program's deadline/);
  assert.match(emailUpdateOfferLine(3), /these programs' deadlines/);
});

test("a model-written offer is replaced, not duplicated", () => {
  const reply = withEmailUpdateOffer(
    "Try Marcon Fellows.\n\nWould you like email updates for this program?",
    1,
  );
  assert.equal(reply, `Try Marcon Fellows.\n\n${emailUpdateOfferLine(1)}`);
  assert.doesNotMatch(reply, /Would you like/);
  assert.equal(withEmailUpdateOffer(reply, 1), reply);
});

test("replies without recommendations get no offer", () => {
  const factual = "The deadline is March 1.";
  assert.equal(withEmailUpdateOffer(factual, 0), factual);
  assert.equal(
    withEmailUpdateOffer("Details here.\n\nWant email updates? Tap below.", 0),
    "Details here.",
  );
  // A one-paragraph reply that mentions email updates is left alone.
  const single = "You can manage email updates on your profile.";
  assert.equal(withEmailUpdateOffer(single, 0), single);
});

test("offer state follows the current followed slugs", () => {
  const followed = new Set(["a"]);
  const isFollowing = (slug) => followed.has(slug);
  assert.equal(emailUpdateOfferState([], isFollowing, false), "hidden");
  assert.equal(emailUpdateOfferState(["a", "b"], isFollowing, false), "offer");
  assert.equal(emailUpdateOfferState(["a"], isFollowing, false), "hidden");
  assert.equal(emailUpdateOfferState(["a"], isFollowing, true), "done");
  assert.equal(emailUpdateOfferState(["a", "b"], isFollowing, true), "offer");
});

test("button labels use singular wording for one program", () => {
  assert.equal(emailUpdateButtonLabel(1, "offer"), "Get email updates for this program");
  assert.equal(emailUpdateButtonLabel(2, "offer"), "Get email updates for these programs");
  assert.equal(emailUpdateButtonLabel(2, "done"), "You'll get email updates for these programs");
});
