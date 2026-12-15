// Thin wrapper around the email provider (Resend's HTTP API via fetch).
// Switching provider means changing only this file.
// Node runs this file directly (scripts and tests), so keep imports relative.

export type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
};

export type SendEmailResult = {
  ok: boolean;
  /** True when nothing was sent (no RESEND_API_KEY, or dry run requested). Never record these as SENT. */
  dryRun?: boolean;
  providerMessageId?: string;
  error?: string;
};

export type SendEmailOptions = {
  /** Force a dry run even when RESEND_API_KEY is set. */
  dryRun?: boolean;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
  timeoutMs?: number;
};

const RESEND_ENDPOINT = "https://api.resend.com/emails";

/** "jane.doe@lehigh.edu" → "j***@lehigh.edu", so logs do not carry full addresses. */
export function maskEmailAddress(address: string): string {
  const at = address.indexOf("@");
  return at > 0 ? `${address[0]}***${address.slice(at)}` : "***";
}

/** Hides unsubscribe tokens so dry-run logs cannot be used to unsubscribe someone. */
export function redactTokens(value: string): string {
  return value.replace(/([?&]token=)[^&\s<>"]+/g, "$1REDACTED");
}

/**
 * Checks sender configuration before any email is selected or sent, so a
 * misconfiguration fails the run instead of using up delivery retries.
 * Returns null when the configuration is usable (including dry runs).
 */
export function getEmailConfigError(
  env: Record<string, string | undefined> = process.env,
  { dryRun = false }: { dryRun?: boolean } = {},
): string | null {
  if (dryRun || !env.RESEND_API_KEY?.trim()) {
    return null;
  }

  if (!env.EMAIL_FROM?.trim()) {
    return "EMAIL_FROM is required when RESEND_API_KEY is set (a sender on a domain verified in Resend).";
  }

  return null;
}

export async function sendEmail(
  input: SendEmailInput,
  options: SendEmailOptions = {},
): Promise<SendEmailResult> {
  const env = options.env ?? process.env;
  const log = options.log ?? ((message: string) => console.info(message));
  const apiKey = env.RESEND_API_KEY?.trim();

  if (options.dryRun || !apiKey) {
    log(
      [
        `[LU360_EMAIL] Dry run${apiKey ? "" : " (RESEND_API_KEY is not set)"}: email not sent.`,
        `To: ${maskEmailAddress(input.to)}`,
        `Subject: ${input.subject}`,
        redactTokens(input.text),
      ].join("\n"),
    );
    return { ok: true, dryRun: true };
  }

  const from = env.EMAIL_FROM?.trim();

  if (!from) {
    return { ok: false, error: "EMAIL_FROM is required when RESEND_API_KEY is set." };
  }

  const fetchImpl = options.fetchImpl ?? fetch;

  try {
    const response = await fetchImpl(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        headers: input.headers ?? {},
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
    });
    const body = (await response.json().catch(() => null)) as
      | { id?: string; message?: string; name?: string }
      | null;

    if (!response.ok) {
      const detail = body?.message ?? body?.name ?? response.statusText;
      return { ok: false, error: `Resend responded ${response.status}: ${detail}`.slice(0, 1000) };
    }

    return { ok: true, providerMessageId: body?.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `Email request failed: ${message}`.slice(0, 1000) };
  }
}
