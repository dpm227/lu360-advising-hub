import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getSafeNextDestination } from "@/lib/auth-redirect";

type AuthLandingPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export default async function AuthLandingPage({
  searchParams,
}: AuthLandingPageProps) {
  const { next: requestedNextPath } = await searchParams;
  const destination = getSafeNextDestination(requestedNextPath);
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    redirect("/signin");
  }

  if (session.user.role === "ADVISOR" || session.user.role === "ADMIN") {
    redirect(
      destination &&
        (destination.pathname === "/advisor" ||
          destination.pathname.startsWith("/advisor/"))
        ? destination.path
        : "/advisor",
    );
  }

  redirect(destination?.path ?? "/profile");
}
