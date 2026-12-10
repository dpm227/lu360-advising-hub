// Pure helpers for program follow (email update) subscriptions.
// Kept free of Prisma imports so they can be unit tested with `node --test`.

export const programInteractionActions = [
  "save",
  "unsave",
  "hide",
  "unhide",
  "follow",
  "unfollow",
  "participate",
] as const;

export type ProgramInteractionAction =
  (typeof programInteractionActions)[number];

export function isProgramInteractionAction(
  value: unknown,
): value is ProgramInteractionAction {
  return (
    typeof value === "string" &&
    (programInteractionActions as readonly string[]).includes(value)
  );
}

/**
 * How an interaction changes the student's follow subscription:
 * saving auto-follows, hiding unfollows, unsaving leaves it alone.
 */
export function subscriptionEffectForAction(
  action: ProgramInteractionAction,
): "follow" | "unfollow" | null {
  if (action === "save" || action === "follow") {
    return "follow";
  }

  if (action === "hide" || action === "unfollow") {
    return "unfollow";
  }

  return null;
}

/**
 * Reads an email preference update from a PATCH body.
 * null: the body is not an email preference update (e.g. an experience update).
 */
export function parseEmailUpdatesPreference(
  body: unknown,
): { value: boolean } | { error: string } | null {
  if (!body || typeof body !== "object" || !("emailUpdatesEnabled" in body)) {
    return null;
  }

  const value = (body as { emailUpdatesEnabled?: unknown }).emailUpdatesEnabled;
  return typeof value === "boolean"
    ? { value }
    : { error: "emailUpdatesEnabled must be true or false." };
}

/** Normalizes an unsubscribe token from a query string; null when unusable. */
export function parseUnsubscribeToken(value: string | null | undefined) {
  const token = value?.trim() ?? "";
  return token.length > 0 && token.length <= 200 ? token : null;
}
