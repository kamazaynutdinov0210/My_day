"use client";

import { Button, Dialog } from "@my-day/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";

export interface EditDialogForm {
  /** Closes without asking; call it after a successful save or delete. */
  close: () => void;
  /** Closes, but asks first when there are unsaved changes. */
  cancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

/** Modal editor for one item. Esc, the backdrop and Cancel never drop unsaved text silently. */
export function EditDialog<T extends object>({
  target,
  onClose,
  title,
  children,
}: {
  target: T | null;
  onClose: () => void;
  title: string;
  children: (item: T, form: EditDialogForm) => ReactNode;
}) {
  const { t } = useI18n();
  const [previous, setPrevious] = useState(target);
  // The last item stays rendered during the close animation; the counter gives each opening fresh form state.
  const [shown, setShown] = useState({ item: target, opening: 0 });
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);

  if (target !== previous) {
    setPrevious(target);
    if (target) setShown((s) => ({ item: target, opening: s.opening + 1 }));
    setDirty(false);
    setAsking(false);
  }

  // A modal focuses its first button (Close); an editor should start in its first text field.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shown.opening > 0) body.current?.querySelector<HTMLElement>("input:not([type=radio]), textarea")?.focus();
  }, [shown.opening]);

  const cancel = () => {
    if (dirty) setAsking(true);
    else onClose();
  };

  return (
    <Dialog open={target !== null} onClose={cancel} title={title} closeLabel={t("common.close")}>
      {shown.item && (
        <div key={shown.opening} ref={body}>{children(shown.item, { close: onClose, cancel, onDirtyChange: setDirty })}</div>
      )}
      {asking && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-card p-3 text-sm">
          <span className="min-w-48 flex-1">{t("common.discardAsk")}</span>
          <Button variant="destructive" size="sm" onClick={onClose}>{t("common.discard")}</Button>
          <Button variant="outline" size="sm" autoFocus onClick={() => setAsking(false)}>{t("common.keepEditing")}</Button>
        </div>
      )}
    </Dialog>
  );
}
