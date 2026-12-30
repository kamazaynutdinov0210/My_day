"use client";

import type { Reminder, ReminderChannel } from "@my-day/types";
import { Input, fieldClass, useToast } from "@my-day/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { EditDialog, type EditDialogForm } from "@/components/edit-dialog";
import { Field } from "@/components/field";
import { ConfirmDelete, FormActions } from "@/components/form-actions";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { toZonedLocal, zonedLocalToUtc } from "@/lib/time";
import { useNow } from "@/lib/use-now";
import { REMINDER_REFRESH, arrives, useDeleteReminder } from "./queries";

const CHANNELS: ReminderChannel[] = ["BROWSER", "EMAIL", "TELEGRAM"];

export interface ReminderTarget {
  /** `null` writes a new one. */
  reminder: Reminder | null;
  /** What was typed or picked before the form opened. */
  start?: { title?: string; at?: string };
}

/** The next full hour, as the value of a datetime-local field. */
const nextHour = (tz: string) => `${toZonedLocal(new Date(Date.now() + 3_600_000).toISOString(), tz).slice(0, 14)}00`;

function ReminderForm({ reminder, start, tz, form }: ReminderTarget & { tz: string; form: EditDialogForm }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const now = useNow();
  const deleteReminder = useDeleteReminder();
  const [saved] = useState(() => {
    const at = reminder?.remindAt ?? start?.at;
    return { title: reminder?.title ?? "", at: at ? toZonedLocal(at, tz) : nextHour(tz), channel: reminder?.channel ?? ("BROWSER" as ReminderChannel) };
  });
  const [values, setValues] = useState({ ...saved, title: start?.title ?? saved.title });
  const set = (patch: Partial<typeof values>) => setValues((v) => ({ ...v, ...patch }));
  const changed = (key: keyof typeof values) => values[key] !== saved[key];
  const { onDirtyChange } = form;
  const dirty = changed("title") || changed("at") || changed("channel");
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const title = values.title.trim();
  const remindAt = values.at && zonedLocalToUtc(values.at, tz);
  const save = useMutation({
    mutationFn: () =>
      reminder
        ? api.reminders.update(reminder.id, {
            title,
            channel: values.channel,
            // It may have gone out while the form was open; with a new time it comes again.
            ...(changed("at") ? { remindAt, status: "SCHEDULED" } : {}),
          })
        : api.reminders.create({ title, remindAt, channel: values.channel }),
    onSuccess: () => {
      toast(t(reminder ? "reminders.updated" : "reminders.created"));
      for (const queryKey of REMINDER_REFRESH) void qc.invalidateQueries({ queryKey });
      form.close();
    },
    onError: (e) => toast(t(reminder ? "reminders.updateFailed" : "reminders.createFailed"), { tone: "error", description: e.message }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (title && remindAt) save.mutate();
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 md:gap-3.5">
      <Field label={t("reminders.titleLabel")}>
        <Input required maxLength={200} autoComplete="off" value={values.title} placeholder={t("reminders.titlePlaceholder")} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <div className="grid md:grid-cols-2 md:gap-x-2.5">
        <Field line label={t("reminders.remindAtLabel")} error={remindAt && remindAt <= now.toISOString() ? t("reminders.timePassed") : undefined}>
          <input type="datetime-local" required className={fieldClass} value={values.at} onChange={(e) => set({ at: e.target.value })} />
        </Field>
        <Field line label={t("reminders.channelLabel")} error={arrives(values.channel) ? undefined : t("reminders.channelOffHint")}>
          <select className={fieldClass} value={values.channel} onChange={(e) => set({ channel: e.target.value as ReminderChannel })}>
            {CHANNELS.map((channel) => {
              const name = t(`reminder.channel.${channel}`);
              return (
                <option key={channel} value={channel} disabled={!arrives(channel)}>
                  {arrives(channel) ? name : t("reminders.channelOff", { channel: name })}
                </option>
              );
            })}
          </select>
        </Field>
      </div>
      <FormActions submit={t(reminder ? "common.save" : save.isPending ? "reminders.creating" : "reminders.create")} busy={save.isPending} disabled={!title || !remindAt} onCancel={form.cancel} />
      {reminder && (
        <ConfirmDelete
          ask={t("reminders.deleteAsk")}
          busy={save.isPending}
          onDelete={() => {
            deleteReminder(reminder);
            form.close();
          }}
        />
      )}
    </form>
  );
}

export function ReminderDialog({ target, tz, onClose }: { target: ReminderTarget | null; tz: string; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <EditDialog target={target} onClose={onClose} title={({ reminder }) => t(reminder ? "reminders.edit" : "reminders.new")}>
      {(item, form) => <ReminderForm {...item} tz={tz} form={form} />}
    </EditDialog>
  );
}
