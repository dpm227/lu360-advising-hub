import { prisma } from "@/lib/prisma-client";
import { parseUnsubscribeToken } from "@/lib/program-subscriptions";

// Program update emails link here with `?token=<Student.unsubscribeToken>`.
// GET handles a click on the link; POST handles RFC 8058 one-click
// unsubscribe (`List-Unsubscribe-Post: List-Unsubscribe=One-Click`), where the
// token stays in the query string. Neither requires sign-in, and neither
// reveals whether the token matched a student.

type UnsubscribeResult = "ok" | "error";

async function turnOffProgramEmails(request: Request): Promise<UnsubscribeResult> {
  const token = parseUnsubscribeToken(
    new URL(request.url).searchParams.get("token"),
  );

  if (!token) {
    return "ok";
  }

  try {
    // updateMany does not throw when no student has this token.
    await prisma.student.updateMany({
      where: { unsubscribeToken: token },
      data: { emailUpdatesEnabled: false },
    });
    return "ok";
  } catch (error) {
    console.error("[LU360_UNSUBSCRIBE_FAILED] unable to turn off program emails.", error);
    return "error";
  }
}

function redirectTo(location: string) {
  return new Response(null, {
    status: 303,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  const result = await turnOffProgramEmails(request);
  return redirectTo(result === "ok" ? "/unsubscribed" : "/unsubscribed?status=error");
}

export async function POST(request: Request) {
  const result = await turnOffProgramEmails(request);

  if (result === "error") {
    // A 5xx lets the mail provider retry the one-click request later.
    return Response.json(
      { error: "Unable to update email preferences right now." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  return Response.json(
    { unsubscribed: true },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
