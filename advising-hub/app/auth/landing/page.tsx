import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getSafeNextPath } from "@/lib/auth-redirect";

type AuthLandingPageProps = {
  searchParams: Promise<{ next?: string }>;
};

export default async function AuthLandingPage({
  searchParams,
}: AuthLandingPageProps) {
  const { next: requestedNextPath } = await searchParams;
  const nextPath = getSafeNextPath(requestedNextPath);
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    redirect("/signin");
  }

  if (session.user.role === "ADVISOR" || session.user.role === "ADMIN") {
    redirect(
      nextPath === "/advisor" || nextPath?.startsWith("/advisor/")
        ? nextPath
        : "/advisor",
    );
  }

  redirect(nextPath ?? "/profile");
}
