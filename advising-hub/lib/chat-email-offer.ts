// Wording for the chatbot's "Want email updates?" offer after it recommends
// programs, shared by the chat API (reply text) and AdvisorChat (button).

const OFFER_PATTERN = /\bemail updates?\b/i;

export function emailUpdateOfferLine(programCount: number) {
  return programCount === 1
    ? "Want email updates when this program's deadline changes? Tap **Get email updates** below."
    : "Want email updates when these programs' deadlines change? Tap **Get email updates** below.";
}

function stripTrailingOffer(reply: string) {
  const paragraphs = reply.trimEnd().split(/\n\s*\n/);
  const last = paragraphs.at(-1) ?? "";
  if (paragraphs.length > 1 && OFFER_PATTERN.test(last) && last.length <= 240) {
    paragraphs.pop();
  }
  return paragraphs.join("\n\n").trimEnd();
}

/**
 * Ends a reply with exactly one email-updates offer when it recommends
 * programs, and removes a model-written offer when no recommendation survived
 * validation. Replies without recommendations are otherwise unchanged.
 */
export function withEmailUpdateOffer(reply: string, recommendationCount: number) {
  const base = stripTrailingOffer(reply);
  if (recommendationCount <= 0) {
    return base === reply.trimEnd() ? reply : base;
  }
  return [base, emailUpdateOfferLine(recommendationCount)]
    .filter(Boolean)
    .join("\n\n");
}

export type EmailUpdateOfferState = "hidden" | "offer" | "done";

/**
 * Button state for one assistant message's program cards, derived from the
 * student's current follows so restored messages never show stale state.
 */
export function emailUpdateOfferState(
  programSlugs: string[],
  isFollowing: (slug: string) => boolean,
  completed: boolean,
): EmailUpdateOfferState {
  if (programSlugs.length === 0) return "hidden";
  const allFollowed = programSlugs.every(isFollowing);
  if (!allFollowed) return "offer";
  return completed ? "done" : "hidden";
}

export function emailUpdateButtonLabel(
  programCount: number,
  state: "offer" | "busy" | "done",
) {
  const target = programCount === 1 ? "this program" : "these programs";
  if (state === "busy") return "Turning on email updates...";
  if (state === "done") return `You'll get email updates for ${target}`;
  return `Get email updates for ${target}`;
}
