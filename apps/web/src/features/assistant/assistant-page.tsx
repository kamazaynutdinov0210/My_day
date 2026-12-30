"use client";

import { Button, StateMessage, Textarea, Tooltip } from "@my-day/ui";
import { SendHorizontal, Sparkles } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import { PageHead } from "@/components/page-head";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useMedia } from "@/lib/use-media";
import { ActionCard } from "./action-card";
import { change, newConversation, say, sayAgain, setDraft, useConversation, type Entry } from "./conversation";

const SUGGESTIONS = ["ai.suggestion1", "ai.suggestion2", "ai.suggestion3"] as const satisfies readonly MessageKey[];
/** The server accepts no more. */
const MESSAGE_MAX = 2000;

export function AssistantPage() {
  const { t } = useI18n();
  const phone = useMedia("(max-width: 767px)");
  const { entries, waiting, draft } = useConversation();
  const log = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  useStayAtEnd(log, entries.length + (waiting ? 0.5 : 0));

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (!draft.trim() || waiting) return;
    void say(draft);
    setDraft("");
  };
  /** Only fills the box, so the person can change the example before it is sent. */
  const suggest = (text: string) => {
    setDraft(text);
    const box = field.current?.querySelector("textarea");
    box?.focus();
    requestAnimationFrame(() => box?.setSelectionRange(text.length, text.length));
  };

  return (
    <div className="mx-auto flex h-[calc(100dvh-var(--dock)-2.5rem-env(safe-area-inset-top,0px))] w-full max-w-[760px] flex-col md:h-[calc(100dvh-92px)]">
      <PageHead title={t("nav.ai")} className="shrink-0">
        {entries.length > 0 && (
          <Button variant="secondary" className="ml-auto" onClick={newConversation}>
            {t("ai.newConversation")}
          </Button>
        )}
      </PageHead>

      <div
        ref={log}
        role="log"
        aria-label={t("ai.logLabel")}
        tabIndex={0}
        className="-mx-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 [mask-image:linear-gradient(transparent,#000_12px,#000_calc(100%-12px),transparent)]"
      >
        <div className="flex min-h-full flex-col gap-[18px] py-3">
          {entries.length === 0 && (
            <div className="m-auto">
              <StateMessage align="center" icon={<Sparkles className="h-5 w-5" aria-hidden />} title={t("ai.emptyTitle")} hint={t("ai.subtitle")} />
            </div>
          )}
          {entries.map((entry) =>
            entry.role === "user" ? (
              <p key={entry.id} className="animate-content-in ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-[20px_20px_6px_20px] bg-elevated px-[17px] ring-1 ring-inset ring-line py-3 text-[15px] leading-snug md:max-w-[70%] md:text-sm md:leading-snug">
                {entry.text}
              </p>
            ) : entry.role === "error" ? (
              <div key={entry.id} role="alert" className="animate-content-in flex max-w-[84%] flex-wrap items-center gap-x-3 gap-y-2">
                <p className="text-[15px] text-bad">{entry.text}</p>
                <Button variant="outline" size="sm" onClick={() => sayAgain(entry.id)} disabled={waiting}>
                  {t("common.retry")}
                </Button>
              </div>
            ) : (
              <Reply key={entry.id} entry={entry} />
            ),
          )}
          {waiting && (
            <p role="status" className="flex items-center gap-2.5 text-[15px] text-fg-2">
              <span className="typing-dots" aria-hidden>
                <span />
                <span />
                <span />
              </span>
              {t("ai.thinking")}
            </p>
          )}
        </div>
      </div>

      <form onSubmit={send} className="mt-2 shrink-0">
        {/* A phone has no room for them once the conversation runs. */}
        {(!phone || entries.length === 0) && (
          <div role="group" aria-label={t("ai.suggestionsLabel")} className="mb-3 flex flex-wrap gap-2">
            {SUGGESTIONS.map((key) => (
              <Button key={key} variant="outline" size="sm" onClick={() => suggest(t(key))}>
                {t(key)}
              </Button>
            ))}
          </div>
        )}
        <div
          ref={field}
          className="flex items-end gap-2 rounded-[26px] border border-control bg-card py-[7px] pl-5 pr-[7px] shadow-card transition-colors duration-200 focus-within:border-accent-strong"
        >
          <Textarea
            grow
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send();
            }}
            maxLength={MESSAGE_MAX}
            aria-label={t("ai.messageLabel")}
            placeholder={t(phone ? "ai.placeholderShort" : "ai.placeholder")}
            className="max-h-40 min-h-10 min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 py-2 focus-visible:outline-0 md:px-0 md:py-[9px]"
          />
          <Tooltip label={t("ai.enterHint")} side="top-end">
            <Button type="submit" size="icon" className="h-10 w-10 md:h-10 md:w-10" aria-label={t("ai.send")} disabled={!draft.trim() || waiting}>
              <SendHorizontal className="h-[17px] w-[17px]" aria-hidden />
            </Button>
          </Tooltip>
        </div>
      </form>
    </div>
  );
}

/** The words of a new answer come one after the other, then the card with the proposal. */
function Reply({ entry }: { entry: Entry }) {
  const { t } = useI18n();
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const { notice, action } = entry;
  const text = !notice
    ? entry.text
    : action
      ? t(notice === "offline" ? "ai.offlineAction" : "ai.localAction")
      : t(notice === "offline" ? "ai.offlineNone" : "ai.localNone", { example: t("ai.suggestion1") });
  const words = useMemo(() => text.match(/\S+\s*/g) ?? [], [text]);
  const [shown, setShown] = useState(entry.fresh ? 0 : Infinity);
  const done = still || shown >= words.length;

  // Coming back to the page shows the whole answer at once.
  useEffect(() => change(entry.id, { fresh: false }), [entry.id]);
  useEffect(() => {
    if (done) return;
    const timer = window.setTimeout(() => setShown((n) => n + 2), 24);
    return () => window.clearTimeout(timer);
  }, [done, shown]);

  return (
    <div className="max-w-full md:max-w-[84%]">
      {done ? (
        <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{text}</p>
      ) : (
        <>
          {/* Screen readers get the answer once and whole. */}
          <p className="sr-only">{text}</p>
          <p aria-hidden className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">
            {words.slice(0, shown).map((word, i) => (
              <span key={i} className="ai-chunk">
                {word}
              </span>
            ))}
            <span className="ai-caret" />
          </p>
        </>
      )}
      {done && action && <ActionCard entry={entry} action={action} />}
    </div>
  );
}

/** Keeps the newest line in view while the text grows, unless the person has scrolled up to read. */
function useStayAtEnd(box: RefObject<HTMLDivElement | null>, step: number) {
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [box, step]);
  useEffect(() => {
    const el = box.current;
    if (!el?.firstElementChild || typeof ResizeObserver === "undefined") return;
    let atEnd = true;
    const onScroll = () => {
      atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    };
    const watcher = new ResizeObserver(() => {
      if (atEnd) el.scrollTop = el.scrollHeight;
    });
    watcher.observe(el.firstElementChild);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      watcher.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, [box]);
}
