"use client";

import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppShell } from "@/components/AppShell";
import { MarkdownMessage } from "@/components/MarkdownMessage";
import { ProgramCard } from "@/components/ProgramCard";
import { programs, type ProgramRecord } from "@/lib/program-data";
import { MOBILE_QUERY, useMobileViewport } from "@/lib/use-mobile-viewport";
import type { ChatProfileUpdateCard } from "@/lib/chat-profile-updates";
import { programParticipationStatusLabels } from "@/lib/program-participation";

type ChatProfileUpdateState = Omit<ChatProfileUpdateCard, "state"> & {
  state: "pending" | "saving" | "saved" | "dismissed" | "error";
  error?: string;
};

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  programs?: ProgramRecord[];
  profileUpdates?: ChatProfileUpdateState[];
};

export type ChatPageContext = {
  isSignedIn: boolean;
  profileName: string;
  summary: string;
  savedSlugs: string[];
};

type AdvisorChatProps = {
  context: ChatPageContext;
  initialPrompt?: string;
  autoSendInitialPrompt?: boolean;
  initialThreadId?: string;
};

type ChatThreadResponse = {
  threadId: string;
  messages: Message[];
};

function createStarterMessages(context: ChatPageContext): Message[] {
  return [
    {
      id: "welcome",
      role: "assistant",
      content: context.isSignedIn
        ? `## Hi ${context.profileName}, I'm the Lehigh360 AI assistant.

I have your saved profile context loaded. Ask me about eligibility, funding, deadlines, credit, or whether a specific Lehigh360 program fits your goals.`
        : `## Hi, I'm the Lehigh360 AI assistant.

Tell me a little about yourself: your class year, college, major, interests, goals, funding needs, and what kind of experience you want. I can help you find Lehigh360 high-impact programs that may fit.`,
    },
  ];
}

function fallbackReply(input: string) {
  const lowered = input.toLowerCase();
  const target =
    programs.find((program) =>
      lowered.includes(program.slug.replaceAll("-", " ")),
    ) ??
    (lowered.includes("marcon")
      ? programs.find((program) => program.slug === "marcon-fellows")
      : undefined) ??
    programs[0];

  return `${target.title} is a strong place to start. It is open to ${target.eligibleClassYears.join(
    ", ",
  )}, runs during ${target.periods.join(
    ", ",
  )}, and ${target.fundingTypes.length > 0 ? `offers ${target.fundingTypes.join(" and ").toLowerCase()}` : "does not currently list funding"}. ${
    target.deadline ? `The listed deadline is ${target.deadline}. ` : ""
  }Based on your profile, I would check fit around ${target.opportunityTypes
    .slice(0, 3)
    .join(", ")
    .toLowerCase()} first.`;
}

export function AdvisorChat({
  context,
  initialPrompt = "",
  autoSendInitialPrompt = false,
  initialThreadId,
}: AdvisorChatProps) {
  const [messages, setMessages] = useState<Message[]>(() =>
    createStarterMessages(context),
  );
  const [threadId, setThreadId] = useState<string | null>(null);
  const [input, setInput] = useState(initialPrompt);
  const [isLoadingThread, setIsLoadingThread] = useState(Boolean(initialThreadId));
  const [isSending, setIsSending] = useState(false);
  const [savedBySlug, setSavedBySlug] = useState<Record<string, boolean>>({});
  const didAutoSendRef = useRef(false);
  const contextRef = useRef(context);
  const shellRef = useRef<HTMLElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const followMessagesRef = useRef(true);
  useMobileViewport(shellRef, true, true);

  useEffect(() => {
    const pane = messagesRef.current;
    if (
      pane &&
      window.matchMedia(MOBILE_QUERY).matches &&
      followMessagesRef.current
    ) {
      // Scroll only the conversation, never its ancestors or the page.
      pane.scrollTop = pane.scrollHeight;
    }
  }, [messages, isSending]);

  useEffect(() => {
    const pane = messagesRef.current;
    if (!pane) return;
    const observer = new ResizeObserver(() => {
      if (window.matchMedia(MOBILE_QUERY).matches && followMessagesRef.current) {
        pane.scrollTop = pane.scrollHeight;
      }
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);

  const quickPrompts = useMemo(
    () => [
      "Am I eligible for Marcon Fellows?",
      "Show funded research programs.",
      "Compare LUSSI and Eco-Rep.",
    ],
    [],
  );

  const sendMessage = useCallback(
    async (message: string) => {
      const trimmed = message.trim();
      if (!trimmed || isLoadingThread || isSending) {
        return;
      }

      const userMessage: Message = {
        id: crypto.randomUUID(),
        role: "user",
        content: trimmed,
      };

      setMessages((current) => [...current, userMessage]);
      setInput("");
      setIsSending(true);

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: trimmed, threadId }),
        });
        const payload = (await response.json()) as {
          response?: string;
          threadId?: string;
          messageId?: string;
          recommendations?: Array<{ program: ProgramRecord; reason: string }>;
          profileUpdates?: ChatProfileUpdateCard[];
        };

        if (!response.ok) {
          throw new Error("Unable to send message");
        }

        const recommendedPrograms = payload.recommendations
          ?.map((recommendation) => recommendation.program)
          .filter((program): program is ProgramRecord => Boolean(program?.slug));

        setThreadId(payload.threadId ?? threadId);
        setMessages((current) => [
          ...current,
          {
            id: payload.messageId ?? crypto.randomUUID(),
            role: "assistant",
            content: payload.response ?? fallbackReply(trimmed),
            programs: recommendedPrograms,
            profileUpdates: payload.profileUpdates,
          },
        ]);
      } catch {
        setMessages((current) => [
          ...current,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: fallbackReply(trimmed),
          },
        ]);
      } finally {
        setIsSending(false);
      }
    },
    [isLoadingThread, isSending, threadId],
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(input);
  }

  function updateProfileUpdateState(
    messageId: string,
    programSlug: string,
    state: ChatProfileUpdateState["state"],
    error?: string,
  ) {
    setMessages((current) =>
      current.map((message) =>
        message.id !== messageId
          ? message
          : {
              ...message,
              profileUpdates: message.profileUpdates?.map((update) =>
                update.programSlug === programSlug
                  ? { ...update, state, error }
                  : update,
              ),
            },
      ),
    );
  }

  async function resolveProfileUpdate(
    messageId: string,
    update: ChatProfileUpdateState,
    action: "confirm" | "dismiss",
  ) {
    updateProfileUpdateState(messageId, update.programSlug, "saving");

    try {
      const response = await fetch("/api/chat", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          messageId,
          programSlug: update.programSlug,
        }),
      });
      const payload = (await response.json()) as {
        error?: string;
        profileUpdate?: ChatProfileUpdateCard;
      };

      if (!response.ok || !payload.profileUpdate) {
        updateProfileUpdateState(
          messageId,
          update.programSlug,
          "error",
          payload.error ?? "Could not update this experience.",
        );
        return;
      }

      updateProfileUpdateState(
        messageId,
        update.programSlug,
        payload.profileUpdate.state,
      );
    } catch {
      updateProfileUpdateState(
        messageId,
        update.programSlug,
        "error",
        "Could not update this experience. Please try again.",
      );
    }
  }

  useEffect(() => {
    contextRef.current = context;
  }, [context]);

  useEffect(() => {
    if (!initialThreadId) {
      return;
    }

    const requestedThreadId = initialThreadId;
    const controller = new AbortController();

    async function loadThread() {
      setIsLoadingThread(true);

      try {
        const response = await fetch(
          `/api/chat?threadId=${encodeURIComponent(requestedThreadId)}`,
          { signal: controller.signal },
        );

        if (!response.ok) {
          throw new Error("Conversation unavailable");
        }

        const payload = (await response.json()) as ChatThreadResponse;

        if (
          payload.threadId !== requestedThreadId ||
          !Array.isArray(payload.messages)
        ) {
          throw new Error("Invalid conversation response");
        }

        setThreadId(payload.threadId);
        setMessages(payload.messages);
      } catch {
        if (!controller.signal.aborted) {
          setThreadId(null);
          setMessages([
            ...createStarterMessages(contextRef.current),
            {
              id: "thread-load-error",
              role: "assistant",
              content: "I couldn't load that conversation. You can start a new chat here.",
            },
          ]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingThread(false);
        }
      }
    }

    void loadThread();
    return () => controller.abort();
  }, [initialThreadId]);

  useEffect(() => {
    if (
      !autoSendInitialPrompt ||
      didAutoSendRef.current ||
      isLoadingThread ||
      !initialPrompt.trim()
    ) {
      return;
    }

    didAutoSendRef.current = true;
    void sendMessage(initialPrompt);
  }, [autoSendInitialPrompt, initialPrompt, isLoadingThread, sendMessage]);

  return (
    <AppShell active="chat" title="Advisor Chat" hidePageHeader shellRef={shellRef}>
      <section className="chat-layout">
        <div className="chat-summary">
          <div className="chat-title-block">
            <p className="eyebrow">LU360 AI Chat Assistant</p>
            <h1>Advisor Chat</h1>
          </div>
          <p className="eyebrow">
            {context.isSignedIn
              ? "Profile context loaded"
              : "Program context loaded"}
          </p>
          <h2>Programs, profile, requirements</h2>
          <p>{context.summary}</p>
        </div>

        <div className="chat-panel">
          <div
            className="messages"
            aria-live="polite"
            aria-label="Conversation"
            role="log"
            tabIndex={0}
            ref={messagesRef}
            onScroll={(event) => {
              const pane = event.currentTarget;
              followMessagesRef.current =
                pane.scrollHeight - pane.scrollTop - pane.clientHeight < 48;
            }}
          >
            {messages.map((message) => (
              <div className={`message-group ${message.role}`} key={message.id}>
                <div className={`message ${message.role}`}>
                  <MarkdownMessage content={message.content} />
                </div>
                {message.programs?.length ? (
                  <div className="chat-program-cards">
                    {message.programs.map((program) => (
                      <ProgramCard
                        compact
                        hideChatAction
                        key={program.slug}
                        program={program}
                        saved={
                          savedBySlug[program.slug] ??
                          context.savedSlugs.includes(program.slug)
                        }
                        onSavedChange={(saved) =>
                          setSavedBySlug((current) => ({
                            ...current,
                            [program.slug]: saved,
                          }))
                        }
                      />
                    ))}
                  </div>
                ) : null}
                {message.profileUpdates?.length ? (
                  <div className="chat-profile-updates">
                    {message.profileUpdates.map((update) => (
                      <div
                        className="chat-profile-update"
                        key={`${message.id}-${update.programSlug}`}
                      >
                        <div>
                          <span className="eyebrow">Profile update</span>
                          <strong>{update.programTitle}</strong>
                          <p>
                            {programParticipationStatusLabels[update.status]}
                            {update.term ? ` · ${update.term}` : ""}
                          </p>
                        </div>
                        {update.state === "saved" ? (
                          <span className="profile-update-result saved">
                            Saved to profile
                          </span>
                        ) : update.state === "dismissed" ? (
                          <span className="profile-update-result">Not saved</span>
                        ) : (
                          <div className="chat-profile-update-actions">
                            <button
                              disabled={update.state === "saving"}
                              onClick={() =>
                                void resolveProfileUpdate(
                                  message.id,
                                  update,
                                  "dismiss",
                                )
                              }
                              type="button"
                            >
                              Dismiss
                            </button>
                            <button
                              disabled={update.state === "saving"}
                              onClick={() =>
                                void resolveProfileUpdate(
                                  message.id,
                                  update,
                                  "confirm",
                                )
                              }
                              type="button"
                            >
                              {update.state === "saving"
                                ? "Saving..."
                                : update.state === "error"
                                  ? "Try again"
                                  : "Confirm"}
                            </button>
                          </div>
                        )}
                        {update.error && update.state === "error" ? (
                          <p className="chat-profile-update-error">
                            {update.error}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
            {isLoadingThread ? (
              <div className="message assistant pending">
                <MarkdownMessage content="Loading conversation..." />
              </div>
            ) : null}
            {isSending ? (
              <div className="message assistant pending">
                <MarkdownMessage content="Checking program requirements..." />
              </div>
            ) : null}
          </div>

          <div className="quick-prompts">
            {quickPrompts.map((prompt) => (
              <button
                disabled={isLoadingThread || isSending}
                type="button"
                key={prompt}
                onClick={() => void sendMessage(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>

          <form className="composer" onSubmit={handleSubmit}>
            <input
              aria-label="Message"
              disabled={isLoadingThread}
              enterKeyHint="send"
              placeholder="Ask about fit, deadlines, funding, credit..."
              value={input}
              onChange={(event) => setInput(event.target.value)}
            />
            <button
              type="submit"
              disabled={isLoadingThread || isSending || input.trim() === ""}
            >
              Send
            </button>
          </form>
        </div>
      </section>
    </AppShell>
  );
}
