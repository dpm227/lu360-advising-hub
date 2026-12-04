import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma-client";

type AdvisorAccess =
  | {
      userId: string;
      role: "ADMIN";
      advisor: null;
    }
  | {
      userId: string;
      role: "ADVISOR";
      advisor: NonNullable<Awaited<ReturnType<typeof findAdvisorForUser>>>;
    };

async function findAdvisorForUser(userId: string) {
  return prisma.advisor.findUnique({ where: { userId } });
}

type AdvisorAccessResult =
  | { status: "unauthenticated" }
  | { status: "forbidden" }
  | { status: "authorized"; access: AdvisorAccess };

export async function getAdvisorApiAccess(): Promise<AdvisorAccessResult> {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return { status: "unauthenticated" };
  }

  if (session.user.role === "ADMIN") {
    return {
      status: "authorized",
      access: { userId: session.user.id, role: "ADMIN", advisor: null },
    };
  }

  if (session.user.role !== "ADVISOR") {
    return { status: "forbidden" };
  }

  const advisor = await findAdvisorForUser(session.user.id);

  if (!advisor) {
    return { status: "forbidden" };
  }

  return {
    status: "authorized",
    access: { userId: session.user.id, role: "ADVISOR", advisor },
  };
}

export async function requireAdvisor(): Promise<AdvisorAccess> {
  const result = await getAdvisorApiAccess();

  if (result.status === "unauthenticated") {
    redirect("/signin");
  }

  if (result.status === "forbidden") {
    redirect("/");
  }

  return result.access;
}

export class AdvisorForbiddenError extends Error {
  readonly status = 403;

  constructor() {
    super("FORBIDDEN");
    this.name = "AdvisorForbiddenError";
  }
}

export async function assertAdvisorCanViewStudent(
  access: Awaited<ReturnType<typeof requireAdvisor>>,
  studentId: string,
) {
  const student = await prisma.student.findUnique({
    where: {
      id: studentId,
      user: { role: "STUDENT" },
    },
    select: {
      organizationId: true,
    },
  });

  if (
    !student ||
    (access.role === "ADVISOR" &&
      student.organizationId !== access.advisor.organizationId)
  ) {
    throw new AdvisorForbiddenError();
  }
}
