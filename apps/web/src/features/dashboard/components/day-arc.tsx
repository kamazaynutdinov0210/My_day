import type { CalendarEvent } from "@my-day/types";
import { cn, toneVar } from "@my-day/ui";
import { EVENT_TONE, eventKey } from "@/features/calendar/labels";
import { useI18n } from "@/lib/i18n";
import { formatTimeRange } from "@/lib/time";

/** The arc runs from 06:00 to 24:00. The night before it is gathered at its start. */
const FIRST = 6;
const LAST = 24;
const SWEEP = 144;
/** Shorter events would be too thin to see. */
const SHORTEST = 1 / 3;

const degrees = (hour: number) => ((Math.min(LAST, Math.max(FIRST, hour)) - FIRST) / (LAST - FIRST)) * SWEEP;

/** The day as the path of the sun: events lie on it, the sun stands at the present time. */
export function DayArc({ events, tz, now, dayStart, thin = false, className }: { events: CalendarEvent[]; tz: string; now: Date; dayStart: string; thin?: boolean; className?: string }) {
  const { t, dateLocale } = useI18n();
  const width = thin ? 342 : 660;
  const radius = thin ? 146 : 316;
  const stroke = thin ? 12 : 16;
  const cx = width / 2;
  const cy = radius + 34;
  const height = Math.round(cy - radius * Math.sin(Math.PI / 10) + 30);

  const hourOf = (time: number) => (time - Date.parse(dayStart)) / 3_600_000;
  const point = (hour: number, r = radius) => {
    const angle = ((degrees(hour) - 162) * Math.PI) / 180;
    return [(cx + r * Math.cos(angle)).toFixed(1), (cy + r * Math.sin(angle)).toFixed(1)] as const;
  };
  const line = (from: number, to: number) => `M${point(from).join(" ")}A${radius} ${radius} 0 0 1 ${point(to).join(" ")}`;

  const present = hourOf(now.getTime());
  const [sunX, sunY] = point(present);
  const shown = events
    .map((e) => ({ e, from: hourOf(Date.parse(e.startAt)), to: hourOf(Date.parse(e.endAt)) }))
    .filter(({ from, to }) => to > FIRST && from < LAST);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t("dashboard.ribbonLabel", { count: events.length })} className={cn("block w-full overflow-visible", className)} fill="none">
      <path d={line(FIRST, LAST)} stroke="rgb(var(--track))" strokeWidth={stroke} strokeLinecap="round" />
      {present > FIRST && (
        <path data-draw pathLength={1} strokeDasharray="1 1" strokeDashoffset={0} d={line(FIRST, present)} stroke="rgb(var(--accent-2))" strokeWidth={stroke} strokeLinecap="round" opacity={0.5} />
      )}
      {shown.map(({ e, from, to }) => {
        const start = Math.max(FIRST, Math.min(from, LAST - SHORTEST));
        const end = Math.min(LAST, Math.max(to, start + SHORTEST));
        return (
          <g key={eventKey(e)} data-pop>
            <path d={line(start, end)} stroke="rgb(var(--bg))" strokeWidth={stroke + 6} />
            <path d={line(start + 0.06, end - 0.06)} stroke={`rgb(${toneVar[EVENT_TONE[e.category]]})`} strokeWidth={stroke}>
              <title>{`${e.title}, ${formatTimeRange(e.startAt, e.endAt, tz, dateLocale)}`}</title>
            </path>
          </g>
        );
      })}
      <g data-orbit={degrees(present).toFixed(1)} style={{ transformOrigin: `${cx}px ${cy}px` }}>
        <circle data-sun="arc" cx={sunX} cy={sunY} r={stroke * 0.95} fill="rgb(var(--accent))" stroke="rgb(var(--bg))" strokeWidth={4} />
      </g>
      {[6, 9, 12, 15, 18, 21, 24].map((hour) => {
        const [x, y] = point(hour, radius + (thin ? 18 : 22));
        return (
          <text key={hour} x={x} y={Number(y) + 4} textAnchor="middle" className="text-xs" style={{ fill: "color-mix(in srgb, rgb(var(--fg)) 55%, rgb(var(--fg-2)))" }}>
            {String(hour).padStart(2, "0")}
          </text>
        );
      })}
    </svg>
  );
}
