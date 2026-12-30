"use client";

import { Button } from "@my-day/ui";
import { useI18n } from "@/lib/i18n";
import { EditDialog } from "./edit-dialog";

export interface Ask {
  title: string;
  body: string;
  /** What exactly it is about: a path, a date and a size. */
  detail?: string;
  action: string;
  onYes: () => void;
}

/** One more question before something that replaces, moves or removes data. */
export function AskDialog({ ask, onClose }: { ask: Ask | null; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <EditDialog target={ask} onClose={onClose} title={(item) => item.title}>
      {(item, { close }) => (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">{item.body}</p>
          {item.detail && <p className="rounded-2xl bg-elevated px-4 py-3 text-sm [overflow-wrap:anywhere]">{item.detail}</p>}
          <div className="sheet-foot flex gap-2.5">
            <Button variant="outline" className="max-md:h-[52px]" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button
              className="flex-1 max-md:h-[52px]"
              onClick={() => {
                close();
                item.onYes();
              }}
            >
              {item.action}
            </Button>
          </div>
        </div>
      )}
    </EditDialog>
  );
}
