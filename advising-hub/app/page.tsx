import Link from "next/link";
import { RecommendationSource } from "@prisma/client";
import { AppShell } from "@/components/AppShell";
import { DiscoverCarousel } from "@/components/DiscoverCarousel";
import { ProgramCard } from "@/components/ProgramCard";
import {
  demoProfile,
  rankedPrograms,
  type StudentProfile,
} from "@/lib/recommendations";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma-client";
import { getProgramRecords } from "@/lib/program-records";
import type { ChatRecommendedPrograms } from "@/lib/chat-recommendations";
import {
  type StudentProgramExperiences,
  programParticipationStatusLabels,
} from "@/lib/program-participation";
import { getServerSession } from "next-auth";

const MAX_BEST_CURRENT_FITS = 5;

async function getStudentProgramLists() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id || !session.user.email) {
    return {
      savedSlugs: new Set<string>(),
      followedSlugs: new Set<string>(),
      hiddenSlugs: new Set<string>(),
      chatRecommended: {} as ChatRecommendedPrograms,
      experiences: {} as StudentProgramExperiences,
      profileName: demoProfile.name,
      profile: demoProfile,
    };
  }

  try {
    const student = await prisma.student.findUniqueOrThrow({
      where: { userId: session.user.id },
      include: {
        opportunityInterests: { include: { opportunityType: true } },
        keywords: true,
        statuses: true,
        programParticipations: {
          include: { program: { select: { slug: true, title: true } } },
        },
      },
    });

    const [savedPrograms, followedPrograms, hiddenPrograms, chatRecommendations] =
      await Promise.all([
        prisma.studentSavedProgram.findMany({
          where: { studentId: student.id },
          include: { program: { select: { slug: true } } },
        }),
        prisma.programSubscription.findMany({
          where: { studentId: student.id },
          select: { program: { select: { slug: true } } },
        }),
        prisma.studentHiddenProgram.findMany({
          where: { studentId: student.id },
          include: { program: { select: { slug: true } } },
        }),
        prisma.studentProgramRecommendation.findMany({
          where: {
            studentId: student.id,
            source: RecommendationSource.CHAT,
            isActive: true,
          },
          orderBy: [{ generatedAt: "desc" }, { id: "desc" }],
          select: {
            explanation: true,
            chatThreadId: true,
            program: { select: { slug: true } },
          },
        }),
      ]);

    const chatRecommended: ChatRecommendedPrograms = Object.fromEntries(
      chatRecommendations.map((recommendation) => [
        recommendation.program.slug,
        {
          explanation: recommendation.explanation ?? "",
          threadId: recommendation.chatThreadId,
        },
      ]),
    );
    const experiences: StudentProgramExperiences = Object.fromEntries(
      student.programParticipations.map((participation) => [
        participation.program.slug,
        {
          programSlug: participation.program.slug,
          programTitle: participation.program.title,
          status: participation.status,
          term: participation.term,
          reflection: participation.reflection,
          liked: participation.liked,
        },
      ]),
    );

    const name =
      [student.firstName, student.lastName].filter(Boolean).join(" ") ||
      session.user.name ||
      student.email;
    const profile: StudentProfile = {
      name,
      email: student.email,
      classYear: student.classYear ?? "",
      college: student.college ?? "",
      major: student.major ?? "",
      needsFunding: student.needsFunding,
      interests: student.opportunityInterests.map(
        (interest) => interest.opportunityType.name,
      ),
      keywords: student.keywords.map((keyword) => keyword.keyword),
      statuses: student.statuses.map((status) => status.statusName),
    };

    return {
      savedSlugs: new Set(savedPrograms.map((saved) => saved.program.slug)),
      followedSlugs: new Set(
        followedPrograms.map((followed) => followed.program.slug),
      ),
      hiddenSlugs: new Set(hiddenPrograms.map((hidden) => hidden.program.slug)),
      chatRecommended,
      experiences,
      profileName: name,
      profile,
    };
  } catch (error) {
    console.warn(
      "[LU360_DATABASE_UNAVAILABLE] discover page: unable to load student program state; using anonymous profile context.",
      error,
    );

    return {
      savedSlugs: new Set<string>(),
      followedSlugs: new Set<string>(),
      hiddenSlugs: new Set<string>(),
      chatRecommended: {} as ChatRecommendedPrograms,
      experiences: {} as StudentProgramExperiences,
      profileName: demoProfile.name,
      profile: demoProfile,
    };
  }
}

export default async function Home() {
  const [
    {
      savedSlugs,
      followedSlugs,
      hiddenSlugs,
      chatRecommended,
      experiences,
      profileName,
      profile,
    },
    { programs },
  ] = await Promise.all([
    getStudentProgramLists(),
    getProgramRecords("discover page"),
  ]);
  const visiblePrograms = programs.filter((program) => !hiddenSlugs.has(program.slug));
  const rankedVisiblePrograms = rankedPrograms(
    profile,
    visiblePrograms,
    Object.values(experiences),
  ).sort(
    (first, second) =>
      Number(Boolean(chatRecommended[second.program.slug])) -
      Number(Boolean(chatRecommended[first.program.slug])),
  );
  const featuredPrograms = rankedVisiblePrograms
    .filter(({ program }) => chatRecommended[program.slug] || program.featured || program.imageUrl)
    .map(({ program, score }) => ({ program, score }));
  const chatMatches = rankedVisiblePrograms.filter(
    ({ program }) => chatRecommended[program.slug],
  );
  const recommendations =
    chatMatches.length > 0
      ? chatMatches.slice(0, MAX_BEST_CURRENT_FITS)
      : rankedVisiblePrograms.slice(0, 3);

  return (
    <AppShell active="discover" title="Discover">
      <DiscoverCarousel
        programs={featuredPrograms}
        savedSlugs={[...savedSlugs]}
        followedSlugs={[...followedSlugs]}
        chatRecommended={chatRecommended}
        experiences={experiences}
      />

      <section className="content-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Recommended for {profileName}</p>
            <h2>Best current fits</h2>
          </div>
          <span className="score-pill">Chat recommendations and profile matches</span>
        </div>
        <div className="recommendation-list">
          {recommendations.map(({ program, score, reasons }) => {
            const chatRecommendation = chatRecommended[program.slug];

            return (
              <article className="recommendation-row" key={program.id}>
                <div>
                  <h3>{program.title}</h3>
                  <p>
                    {chatRecommendation?.explanation ||
                      reasons.slice(0, 2).join("; ")}
                  </p>
                  {chatRecommendation?.threadId ? (
                    <Link
                      href={`/chat?thread=${encodeURIComponent(chatRecommendation.threadId)}`}
                    >
                      Continue chat
                    </Link>
                  ) : null}
                </div>
                {experiences[program.slug] ? (
                  <span className="participation-badge">
                    {programParticipationStatusLabels[
                      experiences[program.slug].status
                    ]}
                  </span>
                ) : chatRecommendation ? (
                  <span className="chat-recommendation-badge">
                    Recommended by Chatbot
                  </span>
                ) : (
                  <strong>{score}%</strong>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className="content-section" id="all-programs">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Lehigh360 programs</p>
            <h2>Explore opportunities</h2>
          </div>
        </div>
        <div className="program-grid">
          {visiblePrograms.map((program) => (
            <ProgramCard
              initialSaved={savedSlugs.has(program.slug)}
              initialFollowing={followedSlugs.has(program.slug)}
              chatRecommendation={chatRecommended[program.slug]}
              experience={experiences[program.slug]}
              program={program}
              key={program.id}
            />
          ))}
        </div>
      </section>
    </AppShell>
  );
}
