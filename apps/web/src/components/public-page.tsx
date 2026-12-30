"use client";

import { cn } from "@my-day/ui";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";

/**
 * The sign of the app: a rising sun, as on the icon of the desktop program. The browser tab (app/icon.svg)
 * and the start screen of the desktop program (apps/desktop/src/main.ts) repeat this drawing.
 */
export function BrandMark({ className, ...props }: ComponentProps<"span">) {
  return (
    <span className={cn("block h-[26px] w-[26px] shrink-0 rounded-[9px] bg-btn text-btn-fg", className)} {...props}>
      <svg viewBox="0 0 48 48" className="h-full w-full" fill="currentColor" stroke="currentColor" strokeWidth={5} strokeLinecap="round" aria-hidden>
        <path d="M12 30a12 12 0 0 1 24 0z" stroke="none" />
        <path d="M24 9v3M9.2 15.2l2 2M38.8 15.2l-2 2M10.5 36.5h27" />
      </svg>
    </span>
  );
}

/** Frame of every page that needs no account: the app's name and the language above, the page itself below. */
export function PublicPage({ home, children }: { home?: boolean; children: ReactNode }) {
  const brand = (
    <>
      <BrandMark data-bell="" />
      <span className="text-[15px] font-semibold">My Day</span>
    </>
  );
  const box = "flex min-h-11 items-center gap-2.5";
  return (
    <div className="flex min-h-dvh flex-col pb-[env(safe-area-inset-bottom)]">
      <header className="flex items-center justify-between gap-4 px-4 pb-2 pt-[max(12px,env(safe-area-inset-top))] md:px-8 md:pt-5">
        {home ? (
          <Link href="/" className={cn(box, "-mx-2 rounded-full px-2")}>
            {brand}
          </Link>
        ) : (
          <div className={box}>{brand}</div>
        )}
        <LanguageSwitcher />
      </header>
      <main id="main-content" className="flex flex-1 flex-col">
        {children}
      </main>
    </div>
  );
}
