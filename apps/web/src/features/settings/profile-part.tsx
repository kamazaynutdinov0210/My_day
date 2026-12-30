"use client";

import { ApiError } from "@my-day/api-client";
import { isValidIanaTimezone, type User } from "@my-day/types";
import { Input, useToast } from "@my-day/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState, type FormEvent } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { Field } from "@/components/field";
import { FormActions } from "@/components/form-actions";
import { LanguageSwitcher } from "@/components/language-switcher";
import { api } from "@/lib/api";
import { getDesktopBridge } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { useMe } from "@/lib/use-session";
import { Panel, Row, RowButton } from "./row";

type Editable = "name" | "timezone";
const LABEL = { name: "settings.nameLabel", timezone: "settings.timezoneLabel" } as const;

export function ProfilePart() {
  const { t } = useI18n();
  const me = useMe().data;
  const [editing, setEditing] = useState<{ field: Editable; user: User } | null>(null);
  if (!me) return null;

  const change = (field: Editable) => (
    <RowButton of={t(LABEL[field])} onClick={() => setEditing({ field, user: me })}>
      {t("settings.change")}
    </RowButton>
  );
  return (
    <>
      <Panel title={t("settings.profileTitle")} isPart>
        <Row title={t("settings.nameLabel")} note={me.name}>
          {change("name")}
        </Row>
        {/* Only a clear "no" counts: an older server does not say it. The desktop app cannot send email. */}
        {me.emailVerified === false && !getDesktopBridge() ? <UnconfirmedEmail email={me.email} /> : <Row title={t("auth.email")} note={me.email} />}
        <Row title={t("settings.timezoneLabel")} note={me.timezone}>
          {change("timezone")}
        </Row>
        <Row title={t("shell.language")}>
          <LanguageSwitcher />
        </Row>
      </Panel>
      <EditDialog target={editing} onClose={() => setEditing(null)} title={({ field }) => t(LABEL[field])}>
        {({ field, user }, form) => <ProfileForm field={field} user={user} onSaved={form.close} onCancel={form.cancel} onDirtyChange={form.onDirtyChange} />}
      </EditDialog>
    </>
  );
}

function UnconfirmedEmail({ email }: { email: string }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const send = useMutation({
    mutationFn: api.auth.resendVerification,
    onError: (e) => {
      // Confirmed on another device meanwhile: with fresh data this row goes back to normal.
      if (e instanceof ApiError && e.status === 409) void qc.invalidateQueries({ queryKey: ["me"] });
      else toast(t("settings.operationFailed"), { tone: "error", description: e.message });
    },
  });
  return (
    <Row
      title={t("auth.email")}
      note={
        <>
          {!send.isSuccess && email}
          <span role="status" className="block">
            {t(send.isSuccess ? "auth.verifySent" : "settings.emailUnconfirmed", { email })}
          </span>
        </>
      }
    >
      {!send.isSuccess && (
        <RowButton of={t("auth.email")} disabled={send.isPending} onClick={() => send.mutate()}>
          {t("auth.verifySendNew")}
        </RowButton>
      )}
    </Row>
  );
}

function ProfileForm({ field, user, onSaved, onCancel, onDirtyChange }: { field: Editable; user: User; onSaved: () => void; onCancel: () => void; onDirtyChange: (dirty: boolean) => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [value, setValue] = useState(user[field]);
  const [wrong, setWrong] = useState(false);
  const list = useId();
  const next = value.trim();
  const dirty = next !== user[field];
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const save = useMutation({
    mutationFn: () => api.users.updateMe({ [field]: next }),
    onSuccess: (saved) => {
      qc.setQueryData(["me"], saved);
      // Another time zone moves the edges of every day: whatever was loaded for "today" is out of date.
      if (field === "timezone") void qc.invalidateQueries();
      toast(t("settings.pageSaved"));
      onSaved();
    },
    onError: (e) => toast(t("settings.saveFailed"), { tone: "error", description: e.message }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!next) return;
    if (field === "timezone" && !isValidIanaTimezone(next)) return setWrong(true);
    if (dirty) save.mutate();
    else onSaved();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 md:gap-3.5">
      {field === "name" ? (
        <Field label={t("settings.nameLabel")}>
          <Input required maxLength={120} autoComplete="name" value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
      ) : (
        <>
          <Field label={t("settings.timezoneLabel")} error={wrong ? t("settings.timezoneWrong") : undefined}>
            <Input
              required
              maxLength={100}
              list={list}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setWrong(false);
              }}
            />
          </Field>
          <datalist id={list}>
            {Intl.supportedValuesOf("timeZone").map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          <p className="text-[13px] text-muted">{t("settings.timezoneHint")}</p>
        </>
      )}
      <FormActions submit={t("common.save")} busy={save.isPending} disabled={!next} onCancel={onCancel} />
    </form>
  );
}
