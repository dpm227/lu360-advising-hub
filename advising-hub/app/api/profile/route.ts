import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { classYears, colleges, opportunityTypes } from "@/lib/program-data";
import { parseProgramParticipationInput } from "@/lib/program-participation";
import {
  deleteProgramParticipation,
  serializeProgramParticipation,
  upsertProgramParticipation,
} from "@/lib/program-participation-service";
import { prisma } from "@/lib/prisma-client";
import { parseEmailUpdatesPreference } from "@/lib/program-subscriptions";

type ProfileRequest = {
  firstName?: string;
  lastName?: string;
  classYear?: string;
  college?: string;
  major?: string;
  needsFunding?: boolean;
  interests?: string[];
  keywords?: string | string[];
  statuses?: string | string[];
};

type ExperienceRequest = {
  experience?: {
    action?: "upsert" | "delete";
    programSlug?: string;
    status?: unknown;
    term?: unknown;
    reflection?: unknown;
    liked?: unknown;
  };
};

const statusSuggestions = [
  "F1RST+ Student",
  "Transfer Student",
  "International Student",
  "Graduate Student",
  "Student Athlete",
  "Commuter Student",
  "Veteran",
];

function cleanText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function optionalText(value: unknown) {
  const text = cleanText(value);
  return text.length > 0 ? text : null;
}

function cleanList(value: unknown) {
  const list =
    typeof value === "string"
      ? value.split(",")
      : Array.isArray(value)
        ? value
        : [];

  return Array.from(
    new Set(
      list
        .map((entry) => cleanText(entry))
        .filter((entry) => entry.length > 0)
        .slice(0, 12),
    ),
  );
}

function profileNeedsSetup(student: {
  classYear: string | null;
  college: string | null;
  major: string | null;
  opportunityInterests: unknown[];
  keywords: unknown[];
}) {
  return (
    !student.classYear ||
    !student.college ||
    !student.major ||
    (student.opportunityInterests.length === 0 && student.keywords.length === 0)
  );
}

function profileResponse(student: NonNullable<Awaited<ReturnType<typeof getStudent>>>) {
  return {
    profile: {
      firstName: student.firstName ?? "",
      lastName: student.lastName ?? "",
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
    },
    experiences: student.programParticipations.map(
      serializeProgramParticipation,
    ),
    options: {
      classYears,
      colleges,
      opportunityTypes,
      statusSuggestions,
    },
    requiresOnboarding: profileNeedsSetup(student),
  };
}

async function getSessionStudent() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id || !session.user.email) {
    return null;
  }

  return getStudent(session.user.id);
}

async function getStudent(userId: string) {
  return prisma.student.findUnique({
    where: { userId },
    include: {
      opportunityInterests: { include: { opportunityType: true } },
      keywords: true,
      statuses: true,
      programParticipations: {
        include: { program: { select: { slug: true, title: true } } },
        orderBy: { updatedAt: "desc" },
      },
    },
  });
}

export async function GET() {
  const student = await getSessionStudent();

  if (!student) {
    return Response.json(
      { error: "Sign in again to load your student profile." },
      { status: 401 },
    );
  }

  return Response.json(profileResponse(student));
}

export async function PUT(request: Request) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id || !session.user.email) {
    return Response.json({ error: "Sign in is required." }, { status: 401 });
  }

  const student = await prisma.student.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });

  if (!student) {
    return Response.json(
      { error: "Sign in again to set up your student profile." },
      { status: 409 },
    );
  }
  const body = (await request.json()) as ProfileRequest;
  const interests = cleanList(body.interests).filter((interest) =>
    opportunityTypes.includes(interest),
  );
  const keywords = cleanList(body.keywords);
  const statuses = cleanList(body.statuses);

  const updatedStudent = await prisma.$transaction(async (tx) => {
    const interestRecords = await Promise.all(
      interests.map((name) =>
        tx.opportunityType.upsert({
          where: { name },
          update: {},
          create: { name },
          select: { id: true },
        }),
      ),
    );

    await tx.student.update({
      where: { id: student.id },
      data: {
        firstName: optionalText(body.firstName),
        lastName: optionalText(body.lastName),
        classYear: classYears.includes(cleanText(body.classYear))
          ? cleanText(body.classYear)
          : null,
        college: colleges.includes(cleanText(body.college))
          ? cleanText(body.college)
          : null,
        major: optionalText(body.major),
        needsFunding: Boolean(body.needsFunding),
      },
    });

    await Promise.all([
      tx.studentOpportunityInterest.deleteMany({
        where: { studentId: student.id },
      }),
      tx.studentKeyword.deleteMany({ where: { studentId: student.id } }),
      tx.studentStatus.deleteMany({ where: { studentId: student.id } }),
    ]);

    if (interestRecords.length > 0) {
      await tx.studentOpportunityInterest.createMany({
        data: interestRecords.map((interest) => ({
          studentId: student.id,
          opportunityTypeId: interest.id,
        })),
        skipDuplicates: true,
      });
    }

    if (keywords.length > 0) {
      await tx.studentKeyword.createMany({
        data: keywords.map((keyword) => ({
          studentId: student.id,
          keyword,
        })),
        skipDuplicates: true,
      });
    }

    if (statuses.length > 0) {
      await tx.studentStatus.createMany({
        data: statuses.map((statusName) => ({
          studentId: student.id,
          statusName,
        })),
        skipDuplicates: true,
      });
    }

    return tx.student.findUniqueOrThrow({
      where: { id: student.id },
      include: {
        opportunityInterests: { include: { opportunityType: true } },
        keywords: true,
        statuses: true,
        programParticipations: {
          include: { program: { select: { slug: true, title: true } } },
          orderBy: { updatedAt: "desc" },
        },
      },
    });
  });

  return Response.json(profileResponse(updatedStudent));
}

export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id || !session.user.email) {
    return Response.json({ error: "Sign in is required." }, { status: 401 });
  }

  const student = await prisma.student.findUnique({
    where: { userId: session.user.id },
    select: { id: true, organizationId: true },
  });

  if (!student) {
    return Response.json(
      { error: "Sign in again to update your experiences." },
      { status: 409 },
    );
  }

  const rawBody: unknown = await request.json().catch(() => null);
  const emailPreference = parseEmailUpdatesPreference(rawBody);

  if (emailPreference) {
    if ("error" in emailPreference) {
      return Response.json({ error: emailPreference.error }, { status: 400 });
    }

    const updated = await prisma.student.update({
      where: { id: student.id },
      data: { emailUpdatesEnabled: emailPreference.value },
      select: { emailUpdatesEnabled: true },
    });

    return Response.json({ emailUpdatesEnabled: updated.emailUpdatesEnabled });
  }

  const body = (rawBody ?? {}) as ExperienceRequest;
  const experience = body.experience;
  const programSlug = cleanText(experience?.programSlug);

  if (!experience?.action || !programSlug) {
    return Response.json(
      { error: "Experience action and program are required." },
      { status: 400 },
    );
  }

  if (experience.action === "delete") {
    await deleteProgramParticipation({
      studentId: student.id,
      organizationId: student.organizationId,
      programSlug,
    });

    return Response.json({ deleted: true, programSlug });
  }

  if (experience.action !== "upsert") {
    return Response.json(
      { error: "Experience action is not supported." },
      { status: 400 },
    );
  }

  const parsed = parseProgramParticipationInput(experience);

  if ("error" in parsed) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const participation = await upsertProgramParticipation({
    studentId: student.id,
    organizationId: student.organizationId,
    programSlug,
    input: parsed.data,
  });

  if (!participation) {
    return Response.json({ error: "Program was not found." }, { status: 404 });
  }

  return Response.json({
    experience: serializeProgramParticipation(participation),
  });
}
