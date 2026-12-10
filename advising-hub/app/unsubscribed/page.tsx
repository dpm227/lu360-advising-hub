import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Email updates turned off | Lehigh360",
  description: "Program update emails from Lehigh360 are turned off.",
};

type UnsubscribedPageProps = {
  searchParams?: Promise<{ status?: string }>;
};

export default async function UnsubscribedPage({
  searchParams,
}: UnsubscribedPageProps) {
  const params = await searchParams;
  const failed = params?.status === "error";

  return (
    <AppShell title="Email updates">
      <section className="signin-panel unsubscribed-panel">
        <p className="eyebrow">Program updates</p>
        {failed ? (
          <>
            <h2>We couldn&apos;t update your email settings</h2>
            <p>
              Something went wrong on our side. Try the link in the email again
              in a few minutes, or sign in and turn off &ldquo;Email me program
              updates&rdquo; on your Profile.
            </p>
          </>
        ) : (
          <>
            <h2>Program update emails are off</h2>
            <p>
              You won&apos;t get any more emails about deadline changes,
              reopened programs, or upcoming deadlines. The programs you follow
              stay on your Profile.
            </p>
            <p>
              Changed your mind? Turn &ldquo;Email me program updates&rdquo;
              back on from your Profile at any time.
            </p>
          </>
        )}
        <Link className="profile-link-button" href="/profile#program-updates">
          Go to Profile
        </Link>
      </section>
    </AppShell>
  );
}
