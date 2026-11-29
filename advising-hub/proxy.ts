import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma-client";
import { getAuthLandingUrl } from "@/lib/auth-redirect";

export async function proxy(request: NextRequest) {
  // These are the default NextAuth v4 cookie names. Keep them aligned if the
  // NextAuth cookie configuration is customized.
  const sessionToken =
    request.cookies.get("__Secure-next-auth.session-token")?.value ??
    request.cookies.get("next-auth.session-token")?.value;

  if (!sessionToken) {
    return redirectToSignIn(request);
  }

  const session = await prisma.session.findUnique({
    where: { sessionToken },
    include: {
      user: {
        select: { role: true },
      },
    },
  });

  if (!session || session.expires <= new Date()) {
    return redirectToSignIn(request);
  }

  if (
    session.user.role !== "ADVISOR" &&
    session.user.role !== "ADMIN"
  ) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

function redirectToSignIn(request: NextRequest) {
  const signInUrl = new URL("/signin", request.url);
  const nextPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  signInUrl.searchParams.set("callbackUrl", getAuthLandingUrl(nextPath));
  return NextResponse.redirect(signInUrl);
}

export const config = {
  matcher: ["/advisor/:path*"],
};
