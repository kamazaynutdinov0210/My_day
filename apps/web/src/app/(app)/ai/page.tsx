"use client";

import type { AIProposedAction } from "@my-day/types";
import { Badge, Button, Card, CardContent, Textarea, cn } from "@my-day/ui";
import { useMutation } from "@tanstack/react-query";
import { Bot, CircleCheck, LoaderCircle, Send, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";

interface Entry {
  id: number;
  role: "user" | "assistant" | "error";
  text: string;
  proposed?: AIProposedAction | null;
  proposedStatus?: "pending" | "applied" | "dismissed";
}

const ACTION_LABEL_KEY: Record<AIProposedAction["type"], MessageKey> = {
  create_task: "ai.action.create_task",
  create_calendar_event: "ai.action.create_calendar_event",
  create_reminder: "ai.action.create_reminder",
  create_habit: "ai.action.create_habit",
};

const SUGGESTION_KEYS: MessageKey[] = ["ai.suggestion1", "ai.suggestion2", "ai.suggestion3"];

function formatWhen(iso: string, dateLocale: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short" }).format(d);
}

function ProposedActionCard({
  action,
  status,
  confirming,
  onConfirm,
  onDismiss,
}: {
  action: AIProposedAction;
  status: NonNullable<Entry["proposedStatus"]>;
  confirming: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  const { t, dateLocale } = useI18n();
  const input = action.input as unknown as Record<string, unknown>;
  const title = (input.title as string | undefined) ?? (input.name as string | undefined) ?? t("ai.untitled");
  const details: [string, string][] = [];
  if (typeof input.priority === "string")
    details.push([t("ai.detailPriority"), t(`task.priority.${input.priority.toUpperCase()}` as MessageKey)]);
  if (typeof input.dueDate === "string") details.push([t("ai.detailDue"), formatWhen(input.dueDate, dateLocale)]);
  if (typeof input.startAt === "string") details.push([t("ai.detailStarts"), formatWhen(input.startAt, dateLocale)]);
  if (typeof input.endAt === "string") details.push([t("ai.detailEnds"), formatWhen(input.endAt, dateLocale)]);
  if (typeof input.remindAt === "string") details.push([t("ai.detailRemindAt"), formatWhen(input.remindAt, dateLocale)]);
  if (typeof input.description === "string" && input.description) details.push([t("ai.detailDescription"), input.description]);

  return (
    <div className="mt-3 rounded-md border border-line bg-bg/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="h-3.5 w-3.5 text-accent-strong" aria-hidden />
        <span className="text-xs font-semibold tracking-wide text-muted uppercase">{t(ACTION_LABEL_KEY[action.type])}</span>
        {status === "applied" && (
          <Badge tone="good">
            <CircleCheck className="h-3 w-3" aria-hidden /> {t("ai.applied")}
          </Badge>
        )}
        {status === "dismissed" && <Badge tone="muted">{t("ai.dismissed")}</Badge>}
      </div>
      <p className="mt-1.5 font-medium break-words">{title}</p>
      {details.length > 0 && (
        <dl className="mt-1.5 space-y-0.5 text-xs text-muted">
          {details.map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="w-20 shrink-0">{k}</dt>
              <dd className="min-w-0 flex-1 text-fg/80">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {status === "pending" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={onConfirm} disabled={confirming}>
            {confirming ? t("ai.applying") : t("ai.confirmAction")}
          </Button>
          <Button variant="outline" size="sm" onClick={onDismiss} disabled={confirming}>
            {t("ai.dismiss")}
          </Button>
        </div>
      ) : (
        status === "applied" && <p className="mt-2 text-xs text-good">{t("ai.appliedNote")}</p>
      )}
      <details className="mt-2">
        <summary className="cursor-pointer text-[11px] text-muted">{t("ai.rawData")}</summary>
        <pre className="mt-1 max-h-40 overflow-auto text-[11px] text-muted">{JSON.stringify(action, null, 2)}</pre>
      </details>
    </div>
  );
}

export default function AiPage() {
  const { t } = useI18n();
  const [message, setMessage] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const nextId = useRef(1);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries]);

  const push = (entry: Omit<Entry, "id">) => {
    const id = nextId.current++;
    setEntries((prev) => [...prev, { ...entry, id }]);
    return id;
  };

  const chatMut = useMutation({
    mutationFn: (text: string) => api.ai.chat({ message: text, conversationId }),
    onSuccess: (data) => {
      setConversationId(data.conversationId);
      push({
        role: "assistant",
        text: data.reply,
        proposed: data.proposedAction,
        proposedStatus: data.proposedAction ? "pending" : undefined,
      });
    },
    onError: (e) => push({ role: "error", text: e.message }),
  });

  const confirmMut = useMutation({
    mutationFn: (action: AIProposedAction) => api.ai.confirm({ action, confirmed: true }),
  });

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || chatMut.isPending) return;
    push({ role: "user", text: trimmed });
    setMessage("");
    chatMut.mutate(trimmed);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(message);
  };

  const confirmEntry = (entry: Entry) => {
    if (!entry.proposed) return;
    setConfirmingId(entry.id);
    confirmMut.mutate(entry.proposed, {
      onSuccess: () => {
        setEntries((prev) => prev.map((en) => (en.id === entry.id ? { ...en, proposedStatus: "applied" as const } : en)));
        setConfirmingId(null);
      },
      onError: (e) => {
        setConfirmingId(null);
        push({ role: "error", text: e.message });
      },
    });
  };

  const dismissEntry = (id: number) => {
    setEntries((prev) => prev.map((en) => (en.id === id ? { ...en, proposedStatus: "dismissed" as const } : en)));
  };

  const clearConversation = () => {
    setEntries([]);
    setConversationId(undefined);
  };

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 md:px-8 md:py-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("nav.ai")}</h1>
          <p className="mt-1 max-w-xl text-sm text-muted">{t("ai.subtitle")}</p>
        </div>
        {entries.length > 0 && (
          <Button variant="ghost" size="sm" onClick={clearConversation} className="text-muted hover:text-bad">
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> {t("ai.clear")}
          </Button>
        )}
      </header>

      <Card>
        <CardContent className="pt-5">
          <div ref={scrollRef} className="flex max-h-[52dvh] min-h-40 flex-col gap-3 overflow-y-auto pr-1" aria-live="polite">
            {entries.length === 0 && (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-md bg-accent/15 text-accent-strong">
                  <Bot className="h-5 w-5" aria-hidden />
                </span>
                <p className="max-w-sm text-sm text-muted">{t("ai.emptyHint")}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {SUGGESTION_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setMessage(t(key))}
                      className="cursor-pointer rounded-full border border-line px-3 py-1.5 text-xs text-muted transition-colors hover:border-accent-strong hover:text-accent-strong"
                    >
                      {t(key)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {entries.map((entry) =>
              entry.role === "user" ? (
                <div key={entry.id} className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-btn px-3.5 py-2.5 text-sm text-btn-fg">
                  {entry.text}
                </div>
              ) : (
                <div
                  key={entry.id}
                  role={entry.role === "error" ? "alert" : undefined}
                  className={cn(
                    "max-w-[92%] rounded-2xl rounded-bl-md border px-3.5 py-2.5 text-sm",
                    entry.role === "error" ? "border-bad/40 bg-bad/10 text-bad" : "border-line bg-elevated/60 text-fg",
                  )}
                >
                  <p className="whitespace-pre-wrap break-words">{entry.text}</p>
                  {entry.proposed && entry.proposedStatus && (
                    <ProposedActionCard
                      action={entry.proposed}
                      status={entry.proposedStatus}
                      confirming={confirmingId === entry.id && confirmMut.isPending}
                      onConfirm={() => confirmEntry(entry)}
                      onDismiss={() => dismissEntry(entry.id)}
                    />
                  )}
                </div>
              ),
            )}

            {chatMut.isPending && (
              <div className="flex items-center gap-2 text-sm text-muted" role="status">
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                {t("ai.thinking")}
              </div>
            )}
          </div>

          <form onSubmit={onSubmit} className="mt-4 border-t border-line pt-4">
            <label htmlFor="ai-message" className="mb-1.5 block text-sm font-medium text-muted">
              {t("ai.messageLabel")}
            </label>
            <div className="flex items-end gap-2">
              <Textarea
                id="ai-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(message);
                  }
                }}
                rows={2}
                placeholder={t("ai.placeholder")}
                className="flex-1 resize-none"
              />
              <Button type="submit" disabled={!message.trim() || chatMut.isPending} className="h-10 shrink-0">
                <Send className="h-4 w-4" aria-hidden />
                {chatMut.isPending ? t("ai.sending") : t("ai.send")}
              </Button>
            </div>
            <p className="mt-1.5 text-[11px] text-muted">{t("ai.enterHint")}</p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
