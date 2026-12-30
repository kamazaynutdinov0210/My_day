"use client";

import { Button, Card, CardHeader, CardTitle, type ButtonProps } from "@my-day/ui";
import type { ReactNode } from "react";

/** A panel with settings in it. When it carries the name of the whole part, phones leave the name out: there it is the page title. */
export function Panel({ title, isPart = false, note, action, children }: { title: string; isPart?: boolean; note?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className={isPart && !action ? "max-md:hidden" : undefined}>
        <CardTitle className={isPart ? "max-md:hidden" : undefined}>{title}</CardTitle>
        {action}
      </CardHeader>
      {note && <p className="text-[13px] leading-normal text-muted">{note}</p>}
      <ul data-flow className="md:mt-1">
        {children}
      </ul>
    </Card>
  );
}

/** One setting: its name, how it stands now, and what can be done about it. */
export function Row({ title, note, children }: { title: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <li data-row className="flex min-h-[58px] flex-wrap items-center gap-x-4 gap-y-2.5 border-line py-3 md:py-2.5 [&+&]:border-t">
      <div className="min-w-0 flex-1 basis-40">
        <p className="text-[15px] font-medium leading-snug [overflow-wrap:anywhere] md:text-sm">{title}</p>
        {note && <p className="mt-0.5 text-[13px] leading-normal text-muted [overflow-wrap:anywhere]">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </li>
  );
}

/** The button of a row. Several rows say "Change", so screen readers also hear which setting is meant. */
export function RowButton({ of, children, ...props }: Omit<ButtonProps, "children"> & { of: string; children: string }) {
  return (
    <Button variant="outline" size="sm" aria-label={`${children}: ${of}`} {...props}>
      {children}
    </Button>
  );
}
