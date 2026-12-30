"use client";

import { Button } from "@my-day/ui";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";

/** Copies `text` and says so on the button itself. */
export function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (result !== "copied") return;
    const timer = window.setTimeout(() => setResult(null), 2500);
    return () => window.clearTimeout(timer);
  }, [result]);

  const copy = () => {
    // The clipboard is missing on pages that are not served over a secure address.
    const done = navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error("No clipboard"));
    done.then(
      () => setResult("copied"),
      () => setResult("failed"),
    );
  };
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button variant="outline" size="sm" onClick={copy}>
        {result === "copied" ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        {t(result === "copied" ? "common.copied" : "common.copy")}
      </Button>
      {result === "failed" && <span className="text-[13px] text-bad">{t("common.copyFailed")}</span>}
    </div>
  );
}
