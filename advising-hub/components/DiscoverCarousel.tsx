"use client";

import { useRef, useState } from "react";
import type { ProgramRecord } from "@/lib/program-data";
import { ProgramActions } from "@/components/ProgramActions";
import Link from "next/link";
import type { ChatRecommendedPrograms } from "@/lib/chat-recommendations";
import { MOBILE_QUERY } from "@/lib/use-mobile-viewport";
import {
  type StudentProgramExperiences,
  programParticipationStatusLabels,
} from "@/lib/program-participation";

export type FeaturedProgramMatch = {
  program: ProgramRecord;
  score: number;
};

type DiscoverCarouselProps = {
  programs: FeaturedProgramMatch[];
  savedSlugs: string[];
  followedSlugs: string[];
  chatRecommended: ChatRecommendedPrograms;
  experiences: StudentProgramExperiences;
};

function formatDate(date?: string) {
  if (!date) {
    return "Not listed";
  }

  return new Intl.DateTimeFormat("en", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function DiscoverCarousel({
  programs,
  savedSlugs,
  followedSlugs,
  chatRecommended,
  experiences,
}: DiscoverCarouselProps) {
  const [selectedSlug, setSelectedSlug] = useState(programs[0]?.program.slug);
  const [savedBySlug, setSavedBySlug] = useState<Record<string, boolean>>({});
  const [followingBySlug, setFollowingBySlug] = useState<Record<string, boolean>>({});
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const selectedIndex = Math.max(
    0,
    programs.findIndex(({ program }) => program.slug === selectedSlug),
  );
  const selectedMatch = programs[selectedIndex];
  const selectedProgram = selectedMatch?.program;
  const selectedChatRecommendation = selectedProgram
    ? chatRecommended[selectedProgram.slug]
    : undefined;
  const selectedExperience = selectedProgram
    ? experiences[selectedProgram.slug]
    : undefined;

  function selectProgram(index: number) {
    const nextIndex = (index + programs.length) % programs.length;
    setSelectedSlug(programs[nextIndex].program.slug);
    // Mobile controls live in the detail tile; never scroll the page to a hidden thumbnail.
    if (window.matchMedia(MOBILE_QUERY).matches) return;
    itemRefs.current[nextIndex]?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "center",
    });
  }

  if (!selectedProgram) {
    return null;
  }

  return (
    <section className="carousel-section" aria-label="Top programs">
      <div className="carousel-header">
        <div>
          <p className="eyebrow">Top programs</p>
          <h2>Browse featured opportunities</h2>
        </div>
        <a className="text-action" href="#all-programs">
          Show all
        </a>
      </div>

      <div className="carousel-shell">
        <button
          className="carousel-arrow left"
          type="button"
          aria-label="Previous program"
          onClick={() => selectProgram(selectedIndex - 1)}
        >
          <span aria-hidden="true" />
        </button>

        <div className="program-carousel">
          {programs.map(({ program, score }, index) => (
            <button
              className={`hero-program ${index === selectedIndex ? "selected" : ""} ${
                program.imageUrl ? "" : "no-image"
              }`}
              key={program.id}
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              style={
                program.imageUrl
                  ? { backgroundImage: `url("${program.imageUrl}")` }
                  : undefined
              }
              type="button"
              onClick={() => selectProgram(index)}
            >
              <span>{program.title}</span>
              {experiences[program.slug] ? (
                <strong className="hero-program-match-label participation-badge">
                  {programParticipationStatusLabels[experiences[program.slug].status]}
                </strong>
              ) : chatRecommended[program.slug] ? (
                <strong className="hero-program-match-label chat-recommendation-badge">
                  Recommended by Chatbot
                </strong>
              ) : score > 0 ? (
                <strong className="hero-program-match-label">{score}% Match</strong>
              ) : null}
            </button>
          ))}
        </div>

        <button
          className="carousel-arrow right"
          type="button"
          aria-label="Next program"
          onClick={() => selectProgram(selectedIndex + 1)}
        >
          <span aria-hidden="true" />
        </button>
      </div>

      <article className="selected-program-panel">
        <div
          className={`selected-program-image ${selectedProgram.imageUrl ? "" : "no-image"}`}
          style={
            selectedProgram.imageUrl
              ? { backgroundImage: `url("${selectedProgram.imageUrl}")` }
              : undefined
          }
          aria-label={selectedProgram.imageAlt || selectedProgram.title}
          onTouchStart={(event) => {
            const touch = event.touches[0];
            swipeStart.current =
              window.matchMedia(MOBILE_QUERY).matches &&
              event.touches.length === 1
                ? { x: touch.clientX, y: touch.clientY }
                : null;
          }}
          onTouchCancel={() => {
            swipeStart.current = null;
          }}
          onTouchEnd={(event) => {
            const start = swipeStart.current;
            swipeStart.current = null;
            const touch = event.changedTouches[0];
            if (!start || !touch) return;
            const dx = touch.clientX - start.x;
            const dy = touch.clientY - start.y;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
              selectProgram(selectedIndex + (dx < 0 ? 1 : -1));
            }
          }}
        >
          <div className="mobile-carousel-controls">
            {selectedExperience ? (
              <strong className="hero-program-match-label participation-badge">
                {programParticipationStatusLabels[selectedExperience.status]}
              </strong>
            ) : selectedChatRecommendation ? (
              <strong className="hero-program-match-label chat-recommendation-badge">
                Recommended by Chatbot
              </strong>
            ) : selectedMatch.score > 0 ? (
              <strong className="hero-program-match-label">{selectedMatch.score}% Match</strong>
            ) : null}
            <button
              className="carousel-arrow left"
              type="button"
              aria-label="Previous program"
              aria-controls="selected-program-details"
              disabled={programs.length < 2}
              onClick={() => selectProgram(selectedIndex - 1)}
            >
              <span aria-hidden="true" />
            </button>
            <span
              className="mobile-carousel-position"
              aria-live="polite"
              aria-atomic="true"
            >
              {selectedIndex + 1} / {programs.length}
              <span className="sr-only">: {selectedProgram.title}</span>
            </span>
            <button
              className="carousel-arrow right"
              type="button"
              aria-label="Next program"
              aria-controls="selected-program-details"
              disabled={programs.length < 2}
              onClick={() => selectProgram(selectedIndex + 1)}
            >
              <span aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="selected-program-content" id="selected-program-details">
          <div className="selected-program-heading">
            <div>
              <p className="eyebrow">Selected program</p>
              <h2>{selectedProgram.title}</h2>
            </div>
            <div className="selected-program-links">
              <ProgramActions
                key={selectedProgram.slug}
                applicationUrl={selectedProgram.applicationUrl}
                initialExperience={selectedExperience}
                saved={
                  savedBySlug[selectedProgram.slug] ??
                  savedSlugs.includes(selectedProgram.slug)
                }
                onSavedChange={(saved) =>
                  setSavedBySlug((current) => ({ ...current, [selectedProgram.slug]: saved }))
                }
                following={
                  followingBySlug[selectedProgram.slug] ??
                  followedSlugs.includes(selectedProgram.slug)
                }
                onFollowingChange={(following) =>
                  setFollowingBySlug((current) => ({
                    ...current,
                    [selectedProgram.slug]: following,
                  }))
                }
                programName={selectedProgram.title}
                programSlug={selectedProgram.slug}
                sourceUrl={selectedProgram.sourceUrl}
              />
            </div>
          </div>
          {selectedChatRecommendation ? (
            <div className="chat-recommendation-detail">
              <span className="chat-recommendation-badge">Recommended by Chatbot</span>
              {selectedChatRecommendation.explanation ? (
                <p>{selectedChatRecommendation.explanation}</p>
              ) : null}
              {selectedChatRecommendation.threadId ? (
                <Link
                  href={`/chat?thread=${encodeURIComponent(selectedChatRecommendation.threadId)}`}
                >
                  Continue chat
                </Link>
              ) : null}
            </div>
          ) : null}
          <p>{selectedProgram.description}</p>
          <dl className="program-facts">
            <div>
              <dt>Deadline</dt>
              <dd>{formatDate(selectedProgram.deadline)}</dd>
            </div>
            <div>
              <dt>Period</dt>
              <dd>{selectedProgram.periods.join(", ") || "Not listed"}</dd>
            </div>
            <div>
              <dt>Eligibility</dt>
              <dd>
                {selectedProgram.eligibleClassYears.join(", ") || "Not listed"}
              </dd>
            </div>
            <div>
              <dt>Funding</dt>
              <dd>{selectedProgram.fundingTypes.join(", ") || "Not listed"}</dd>
            </div>
            <div>
              <dt>Credit</dt>
              <dd>{selectedProgram.creditAvailable ? "Yes" : "No"}</dd>
            </div>
            <div>
              <dt>GPA Requirement</dt>
              <dd>
                {selectedProgram.gpaMinimumRequired
                  ? selectedProgram.gpaRequirement || "Required, not listed"
                  : "No minimum listed"}
              </dd>
            </div>
          </dl>
          <div className="chip-row">
            {selectedProgram.opportunityTypes.slice(0, 5).map((type) => (
              <span className="chip" key={type}>
                {type}
              </span>
            ))}
          </div>
        </div>
      </article>
    </section>
  );
}
