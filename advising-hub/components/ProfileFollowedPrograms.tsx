"use client";

import { useState } from "react";

export type FollowedProgram = {
  slug: string;
  title: string;
  deadline?: string;
};

type ProfileFollowedProgramsProps = {
  initialPrograms: FollowedProgram[];
  initialEmailUpdatesEnabled: boolean;
};

function formatDeadline(deadline: string) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${deadline}T00:00:00Z`));
}

export function ProfileFollowedPrograms({
  initialPrograms,
  initialEmailUpdatesEnabled,
}: ProfileFollowedProgramsProps) {
  const [programs, setPrograms] = useState(initialPrograms);
  const [emailUpdatesEnabled, setEmailUpdatesEnabled] = useState(
    initialEmailUpdatesEnabled,
  );
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [isSavingPreference, setIsSavingPreference] = useState(false);
  const [error, setError] = useState("");

  async function unfollow(slug: string) {
    setBusySlug(slug);
    setError("");

    try {
      const response = await fetch(
        `/api/programs/${encodeURIComponent(slug)}/interaction`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "unfollow" }),
        },
      );

      if (!response.ok) {
        setError("Could not unfollow that program. Try again.");
        return;
      }

      const payload = (await response.json()) as { following?: boolean };

      if (!payload.following) {
        setPrograms((current) =>
          current.filter((program) => program.slug !== slug),
        );
      }
    } catch {
      setError("Could not unfollow that program. Try again.");
    } finally {
      setBusySlug(null);
    }
  }

  async function updateEmailPreference(nextValue: boolean) {
    setIsSavingPreference(true);
    setError("");

    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emailUpdatesEnabled: nextValue }),
      });

      if (!response.ok) {
        setError("Could not update your email preference. Try again.");
        return;
      }

      const payload = (await response.json()) as {
        emailUpdatesEnabled?: boolean;
      };

      setEmailUpdatesEnabled(payload.emailUpdatesEnabled ?? nextValue);
    } catch {
      setError("Could not update your email preference. Try again.");
    } finally {
      setIsSavingPreference(false);
    }
  }

  return (
    <section className="profile-followed" id="program-updates">
      <div className="profile-experiences-heading">
        <div>
          <h3>Programs I follow</h3>
          <p>
            We email you when a followed program&apos;s deadline changes, it
            reopens, or its deadline is getting close.
          </p>
        </div>
        <button
          aria-pressed={emailUpdatesEnabled}
          className={
            emailUpdatesEnabled ? "program-action active" : "program-action"
          }
          disabled={isSavingPreference}
          onClick={() => updateEmailPreference(!emailUpdatesEnabled)}
          type="button"
        >
          Email me program updates: {emailUpdatesEnabled ? "On" : "Off"}
        </button>
      </div>

      {!emailUpdatesEnabled ? (
        <p className="profile-followed-note">
          Program update emails are off. You will not get emails until you turn
          them back on.
        </p>
      ) : null}

      {error ? (
        <p className="profile-followed-error" role="alert">
          {error}
        </p>
      ) : null}

      {programs.length > 0 ? (
        <ul className="profile-followed-list">
          {programs.map((program) => (
            <li className="profile-followed-item" key={program.slug}>
              <span>
                <strong>{program.title}</strong>
                <small>
                  {program.deadline
                    ? `Deadline ${formatDeadline(program.deadline)}`
                    : "No deadline listed"}
                </small>
              </span>
              <button
                className="program-action"
                disabled={busySlug === program.slug}
                onClick={() => unfollow(program.slug)}
                type="button"
              >
                Unfollow
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="profile-empty">
          You are not following any programs yet. Saving a program or choosing
          &ldquo;Follow updates&rdquo; on a program adds it here.
        </p>
      )}
    </section>
  );
}
