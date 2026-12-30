import type { Project } from "@my-day/types";
import { cn } from "@my-day/ui";
import { useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/time";

const FAR = 270 * 86_400_000;

/** "12 of 19 tasks, due 15 Jan". The year only appears when the month alone would not say which one. */
export function ProjectLine({ project, tz, className }: { project: Project; tz: string; className?: string }) {
  const { t, dateLocale } = useI18n();
  const { deadline, status, taskStats } = project;
  const late = deadline !== null && Date.parse(deadline) < Date.now() && status !== "COMPLETED" && status !== "ARCHIVED";
  const far = deadline !== null && Math.abs(Date.parse(deadline) - Date.now()) > FAR;
  const date = deadline && formatDate(deadline, dateLocale, { timeZone: tz, day: "numeric", month: "short", ...(far ? { year: "numeric" } : {}) });
  const due = deadline && (
    <time dateTime={deadline} className={cn(late && "font-medium text-bad")}>
      {taskStats.total ? t("projects.dueOn", { date: date! }) : `${t("projects.due")} ${date}`}
    </time>
  );
  return (
    <p className={cn("text-[13px] text-fg-2", className)}>
      {taskStats.total > 0 && t("projects.count", { done: taskStats.completed, total: taskStats.total })}
      {taskStats.total > 0 && due && ", "}
      {due}
    </p>
  );
}
