"use client";

import { Button } from "@my-day/ui";
import { useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";

/** Last line of a form in a dialog: Cancel and the bright main button. */
export function FormActions({
  submit,
  busy = false,
  disabled = false,
  onCancel,
}: {
  submit: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="sheet-foot flex gap-2.5">
      {onCancel && (
        <Button variant="outline" className="max-md:h-[52px]" disabled={busy} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      )}
      <Button type="submit" className="flex-1 max-md:h-[52px]" disabled={busy || disabled}>
        {submit}
      </Button>
    </div>
  );
}

/** "Delete" under a form. It asks once more in the same place; the note that follows can still bring the item back. */
export function ConfirmDelete({ label, ask, onDelete, busy = false }: { label?: string; ask: string; onDelete: () => void; busy?: boolean }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <Button variant="ghost" size="sm" className="self-center text-bad hover:text-bad" disabled={busy} onClick={() => setAsking(true)}>
        {label ?? t("common.delete")}
      </Button>
    );
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
      <span className="text-bad">{ask}</span>
      <Button variant="destructive" size="sm" disabled={busy} onClick={onDelete}>
        {t("tasks.deleteYes")}
      </Button>
      <Button variant="ghost" size="sm" autoFocus disabled={busy} onClick={() => setAsking(false)}>
        {t("tasks.no")}
      </Button>
    </div>
  );
}
