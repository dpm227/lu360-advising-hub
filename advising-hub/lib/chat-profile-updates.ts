import type {
  ProgramParticipationStatus,
  StudentProgramExperience,
} from "./program-participation";

type ParticipationProgram = {
  slug: string;
  title: string;
};

export type ChatProfileUpdate = StudentProgramExperience & {
  kind: "PROGRAM_PARTICIPATION";
};

export type ChatProfileUpdateCard = ChatProfileUpdate & {
  state: "pending" | "saved" | "dismissed";
};

const STATUS_PATTERNS: Array<{
  status: ProgramParticipationStatus;
  pattern: RegExp;
}> = [
  {
    status: "ACCEPTED",
    pattern:
      /\b(?:i|we)\s+(?:was|were|have been|got)\s+accepted\s+(?:to|into|for)\b/i,
  },
  {
    status: "IN_PROGRESS",
    pattern:
      /\b(?:i(?:'m| am)|we(?:'re| are))\s+(?:currently\s+)?(?:doing|participating in|enrolled in|working on)\b/i,
  },
  {
    status: "APPLIED",
    pattern: /\b(?:i|we)\s+(?:have\s+)?applied\s+(?:to|for)\b/i,
  },
  {
    status: "DECLINED",
    pattern:
      /\b(?:i|we)\s+(?:was|were|have been|got)\s+(?:declined|rejected)\b/i,
  },
  {
    status: "COMPLETED",
    pattern:
      /\b(?:i|we)\s+(?:have\s+)?(?:completed|finished|did|participated in)\b/i,
  },
];

const clauseBoundary = new RegExp(
  [
    "(?<=[.!?;])\\s+",
    "\\n+",
    "(?:,?\\s+(?:and|but)\\s+|,\\s*)(?=(?:is|are|was|were|do|does|did|can|could|would|will|what|when|where|how|why|which)\\b)",
    `(?:,?\\s+(?:and|but)\\s+|,\\s*)(?=${STATUS_PATTERNS.map(({ pattern }) => pattern.source).join("|")})`,
  ].join("|"),
  "i",
);

function normalize(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function aliasesFor(program: ParticipationProgram) {
  const parentheticalAliases = Array.from(
    program.title.matchAll(/\(([A-Z][A-Z0-9+& -]{1,})\)/g),
    (match) => match[1],
  );

  return [
    program.title,
    program.slug.replaceAll("-", " "),
    ...parentheticalAliases,
  ].map(normalize);
}

export function findProgramMention<T extends ParticipationProgram>(
  message: string,
  catalog: T[],
) {
  const normalizedMessage = ` ${normalize(message)} `;

  return catalog.find((program) =>
    aliasesFor(program).some(
      (alias) => alias.length > 1 && normalizedMessage.includes(` ${alias} `),
    ),
  );
}

function participationTargets(
  phrase: string,
  catalog: ParticipationProgram[],
) {
  const aliases = catalog
    .flatMap((program) => aliasesFor(program).map((alias) => ({ alias, program })))
    .filter(({ alias }) => alias.length > 1)
    .sort((a, b) => b.alias.length - a.alias.length);
  const programs: ParticipationProgram[] = [];
  let remaining = normalize(phrase);

  while (remaining) {
    const startsWithAlias = ({ alias }: (typeof aliases)[number]) =>
      remaining === alias || remaining.startsWith(`${alias} `);
    let match = aliases.find(startsWithAlias);
    if (!match) {
      remaining = remaining.replace(/^(?:(?:from|by) )?(?:the )?/, "");
      match = aliases.find(startsWithAlias);
    }
    if (!match) break;

    programs.push(match.program);
    const rest = remaining.slice(match.alias.length);
    remaining = rest.startsWith(" and ") ? rest.slice(" and ".length) : "";
  }
  return programs;
}

function termFromMessage(message: string) {
  return (
    message.match(
      /\b(?:last\s+(?:summer|fall|spring|winter|semester|year)|(?:summer|fall|spring|winter)\s+\d{4})\b/i,
    )?.[0] ?? null
  );
}

function likedFromMessage(message: string) {
  if (/\b(?:didn't|did not)\s+like\b|\b(?:hated|disliked)\b/i.test(message)) {
    return false;
  }

  if (/\b(?:loved|enjoyed|liked)\b/i.test(message)) {
    return true;
  }

  return null;
}

function detectClauseUpdates(
  clause: string,
  catalog: ParticipationProgram[],
): ChatProfileUpdate[] {
  if (clause.endsWith("?")) return [];

  for (const { status, pattern } of STATUS_PATTERNS) {
    const match = pattern.exec(clause);
    if (!match) continue;

    const targets = participationTargets(
      clause.slice(match.index + match[0].length),
      catalog,
    );
    if (!targets.length) continue;

    const liked = likedFromMessage(clause);
    const reflection = liked === null ? null : clause.slice(0, 1000);
    const term = termFromMessage(clause);
    return targets.map((program) => ({
      kind: "PROGRAM_PARTICIPATION",
      programSlug: program.slug,
      programTitle: program.title,
      status,
      term,
      reflection,
      liked,
    }));
  }
  return [];
}

export function splitAdvisorRequest(
  message: string,
  catalog: ParticipationProgram[],
) {
  const requestClauses: string[] = [];
  const updates = new Map<string, ChatProfileUpdate>();

  for (const part of message.split(clauseBoundary)) {
    const clause = part.trim();
    if (!clause) continue;

    const detected = detectClauseUpdates(clause, catalog);
    if (!detected.length) requestClauses.push(clause);
    for (const update of detected) updates.set(update.programSlug, update);
  }

  return {
    request: updates.size ? requestClauses.join(" ") : message,
    updates: [...updates.values()],
  };
}
