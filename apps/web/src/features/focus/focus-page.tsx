"use client";

import { Button, Card, CardTitle, Input, Ring, Segmented, Skeleton, buttonClass, cn, fieldClass, useToast } from "@my-day/ui";
import { Check, ChevronDown, Maximize2, Minimize2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Field } from "@/components/field";
import { useProjectOptions } from "@/features/tasks/queries";
import { useI18n } from "@/lib/i18n";
import { formatDuration } from "@/lib/time";
import { useRequest } from "@/lib/use-request";
import { useUi } from "@/stores/ui";
import { RunButton, useFocusTitle } from "./components/focus-card";
import { HoldButton } from "./components/hold-button";
import { SessionHistory } from "./components/session-history";
import { GOALS, formatClock } from "./session";
import { useFocus, type Focus } from "./use-focus";

/** One thing at a time: the clock, the task and two buttons. What comes next and what was done stand beside it. */
export function FocusPage() {
  const { t, locale } = useI18n();
  const { quiet, setQuiet } = useUi();
  const focus = useFocus();
  const title = useFocusTitle(focus);
  const projects = useProjectOptions();
  const { state, goal, reached } = focus;
  const projectId = focus.tasks.find((task) => task.id === focus.taskId)?.projectId;
  const project = projects.data?.items.find((p) => p.id === projectId)?.name;

  // "Start focus" on a task leads here. The session begins as soon as it is known that no other one is open.
  const { toast } = useToast();
  const [asked, setAsked] = useState<string | null>(null);
  useRequest("/focus", ({ open }) => setAsked(open));
  useEffect(() => {
    if (!asked || !focus.entries.data) return;
    setAsked(null);
    if (state === "idle") focus.start(asked);
    else if (focus.taskId !== asked) toast(t("focus.busy"), { tone: "info", description: t("focus.busyHint") });
    else if (state === "paused") focus.start();
  }, [asked, focus, state, toast, t]);

  // Escape brings everything back, and so does leaving the page.
  useEffect(() => {
    if (!quiet) return;
    const onKeyDown = (e: KeyboardEvent) => e.key === "Escape" && setQuiet(false);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [quiet, setQuiet]);
  useEffect(() => () => setQuiet(false), [setQuiet]);

  return (
    <div
      className={cn(
        "grid flex-1 content-start gap-3 md:gap-4 lg:content-stretch lg:[transition:grid-template-columns_0.5s_var(--ease),column-gap_0.5s_var(--ease)]",
        quiet ? "lg:grid-cols-[minmax(0,1fr)_0px] lg:gap-x-0" : "lg:grid-cols-[minmax(0,1fr)_320px]",
      )}
    >
      <h1 className="sr-only">{t("nav.focus")}</h1>
      <Link href="/" aria-label={t("common.back")} className={cn(buttonClass({ variant: "ghost", size: "icon" }), "-ml-2.5 md:hidden")}>
        <ChevronDown className="h-6 w-6" aria-hidden />
      </Link>

      {/* On a phone this lies on the scene itself, without a panel. */}
      <Card
        className={cn(
          "halo max-md:contents max-md:before:hidden md:grid md:place-items-center md:py-6 md:max-lg:min-h-[70dvh]",
          // Fills the window and stays there while the history scrolls. 92px = top bar and page edges.
          "lg:sticky lg:self-start lg:[transition:height_0.42s_var(--ease)]",
          quiet ? "lg:top-2 lg:h-[calc(100dvh-36px)]" : "lg:top-16 lg:h-[calc(100dvh-92px)] lg:min-h-[560px]",
        )}
      >
        <div
          className={cn(
            "flex flex-col items-center justify-center text-center max-md:pb-6",
            // While it runs, nothing else is in sight on a phone; before that the choices below should be.
            state !== "idle" && "max-md:min-h-[calc(100dvh-7.5rem)]",
          )}
        >
          <Ring
            value={focus.part}
            size={400}
            width={14}
            tip={state !== "idle"}
            sun={state === "running" ? "on" : "dim"}
            className="w-[min(304px,78vw)] [container-type:inline-size] md:w-[clamp(240px,46dvh,400px)]"
          >
            {focus.entries.data ? (
              <span role="timer" className="block text-[22cqw] font-semibold tabular-nums leading-none tracking-[-0.045em]">
                {formatClock(focus.ms)}
              </span>
            ) : (
              <Skeleton className="h-16 w-44" />
            )}
            <span className="mt-2.5 block text-sm text-fg-2 md:text-base">
              {state === "paused" ? t("focus.paused") : goal === null ? t("focus.openEnded") : t(reached ? "focus.reached" : "focus.ofMinutes", { count: goal })}
            </span>
          </Ring>
          <p className="mt-7 line-clamp-2 max-w-[32ch] text-[19px] font-semibold leading-snug tracking-[-0.014em]">{title}</p>
          <p className="mt-0.5 min-h-5 text-sm text-fg-2">{project}</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <RunButton focus={focus} size="lg" />
            {state !== "idle" && (
              <HoldButton onHold={focus.finish} disabled={focus.busy}>
                <Check className="h-4 w-4" aria-hidden /> {t("focus.hold")}
              </HoldButton>
            )}
          </div>
          <p className="on-scene mt-5 text-[13px] md:hidden">{t("focus.focusedToday", { duration: formatDuration(focus.todayMinutes, locale) })}</p>
          <Button variant="ghost" size="sm" aria-pressed={quiet} className="mt-4 max-md:hidden" onClick={() => setQuiet(!quiet)}>
            {quiet ? <Minimize2 className="h-3.5 w-3.5" aria-hidden /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden />}
            {t(quiet ? "focus.unquiet" : "focus.quiet")}
          </Button>
        </div>
      </Card>

      <div inert={quiet} className={cn("min-w-0 lg:overflow-x-clip lg:[transition:opacity_0.3s]", quiet && "opacity-0 max-lg:hidden lg:max-h-[calc(100dvh-36px)] lg:overflow-hidden")}>
        <div className="grid gap-3 md:gap-4 lg:w-[320px]">
          <SessionSetup focus={focus} title={title} />
          <SessionHistory focus={focus} />
        </div>
      </div>
    </div>
  );
}

/** Task and note belong to the time that is already being counted, so they are fixed until the session ends. The length is not. */
function SessionSetup({ focus, title }: { focus: Focus; title: string }) {
  const { t } = useI18n();
  const idle = focus.state === "idle";
  return (
    <Card>
      <CardTitle>{t(idle ? "focus.next" : "focus.current")}</CardTitle>
      {idle ? (
        <>
          <Field label={t("add.task")} className="mt-3.5">
            <select className={cn(fieldClass, "cursor-pointer")} value={focus.taskId} onChange={(e) => focus.choose({ taskId: e.target.value })}>
              <option value="">{t("dashboard.timeNoTask")}</option>
              {focus.tasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("add.note")} className="mt-3.5">
            <Input value={focus.note} maxLength={500} placeholder={t("common.optional")} onChange={(e) => focus.choose({ note: e.target.value })} />
          </Field>
        </>
      ) : (
        <p className="mt-2 text-[15px] md:text-[13.5px]">
          {title}
          {focus.taskId && focus.note && <span className="mt-0.5 block text-fg-2">{focus.note}</span>}
        </p>
      )}
      <p className="mb-1.5 mt-3.5 text-[13px] text-fg-2 md:text-[12.5px]">{t("focus.length")}</p>
      <Segmented
        label={t("focus.length")}
        className="md:flex md:w-full [&>button]:md:flex-auto"
        value={String(focus.goal)}
        onChange={(value) => focus.choose({ goal: value === "null" ? null : Number(value) })}
        options={GOALS.map((goal) => ({ value: String(goal), label: goal ?? t("focus.open") }))}
      />
    </Card>
  );
}
