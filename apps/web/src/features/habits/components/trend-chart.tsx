"use client";

import { Card, CardTitle } from "@my-day/ui";
import dynamic from "next/dynamic";
import { useI18n } from "@/lib/i18n";
import type { HabitMonth } from "../month";

const TrendPlot = dynamic(() => import("./trend-plot").then((m) => m.TrendPlot), { ssr: false });

/** The share of planned habits that was done, day by day. Days without a plan are passed over, days to come stay empty. */
export function TrendChart({ days }: { days: HabitMonth["days"] }) {
  const { t } = useI18n();
  return (
    <Card>
      <CardTitle>{t("habits.trendTitle")}</CardTitle>
      <div className="mt-3 h-[180px]">
        <TrendPlot days={days} />
      </div>
    </Card>
  );
}
