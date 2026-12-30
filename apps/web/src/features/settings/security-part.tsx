"use client";

import { ApiError } from "@my-day/api-client";
import { Button, StateMessage, cardLinkClass, useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { Field } from "@/components/field";
import { FormActions } from "@/components/form-actions";
import { PASSWORD_MIN, PasswordInput, PasswordStrength } from "@/components/password-input";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/time";
import { Panel, Row, RowButton } from "./row";
import { TwoStepDialog } from "./two-step-dialog";

export function SecurityPart() {
  const { t } = useI18n();
  const [password, setPassword] = useState<object | null>(null);
  const [twoStep, setTwoStep] = useState<{ turn: "on" | "off"; open: boolean } | null>(null);
  const totp = useQuery({ queryKey: ["totp-status"], queryFn: api.auth.totpStatus });
  const on = totp.data?.enabled === true;

  return (
    <>
      <Panel title={t("settings.securityTitle")} isPart>
        <Row title={t("settings.passwordTitle")} note={t("settings.passwordHint")}>
          <RowButton of={t("settings.passwordTitle")} onClick={() => setPassword({})}>
            {t("settings.change")}
          </RowButton>
        </Row>
        <Row title={t("settings.totpTitle")} note={totp.isError ? totp.error.message : totp.data ? t(on ? "settings.totpEnabledNote" : "settings.totpOptionalNote") : t("settings.loading")}>
          {/* No button before it is known whether to offer "on" or "off". */}
          {totp.data && (
            <RowButton of={t("settings.totpTitle")} onClick={() => setTwoStep({ turn: on ? "off" : "on", open: true })}>
              {t(on ? "settings.turnOff" : "settings.turnOn")}
            </RowButton>
          )}
        </Row>
      </Panel>
      <Sessions />
      <EditDialog target={password} onClose={() => setPassword(null)} title={t("settings.changePasswordTitle")}>
        {(_, form) => <PasswordForm onSaved={form.close} onCancel={form.cancel} onDirtyChange={form.onDirtyChange} />}
      </EditDialog>
      {twoStep && <TwoStepDialog {...twoStep} onClose={() => setTwoStep({ ...twoStep, open: false })} onClosed={() => setTwoStep(null)} />}
    </>
  );
}

function PasswordForm({ onSaved, onCancel, onDirtyChange }: { onSaved: () => void; onCancel: () => void; onDirtyChange: (dirty: boolean) => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const dirty = Boolean(current || next);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const save = useMutation({
    mutationFn: () => api.users.changePassword({ currentPassword: current, newPassword: next }),
    onSuccess: () => {
      toast(t("settings.passwordChanged"));
      // The server has signed out every other device.
      void qc.invalidateQueries({ queryKey: ["sessions"] });
      onSaved();
    },
  });
  const wrong = save.error instanceof ApiError && save.error.isUnauthorized;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 md:gap-3.5">
      <Field label={t("settings.currentPassword")} error={wrong ? t("settings.passwordWrong") : undefined}>
        <PasswordInput
          required
          autoComplete="current-password"
          value={current}
          onChange={(e) => {
            setCurrent(e.target.value);
            save.reset();
          }}
        />
      </Field>
      <div>
        <Field label={t("settings.newPassword")}>
          <PasswordInput required minLength={PASSWORD_MIN} maxLength={128} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <PasswordStrength password={next} />
      </div>
      <p className="text-[13px] text-muted">{t("settings.passwordHint")}</p>
      {save.isError && !wrong && (
        <p role="alert" className="text-[13px] text-bad">
          {save.error.message}
        </p>
      )}
      <FormActions submit={t("common.save")} busy={save.isPending} disabled={!current || next.length < PASSWORD_MIN} onCancel={onCancel} />
    </form>
  );
}

/** How many devices are listed before "Load more". */
const SHORT = 6;

function Sessions() {
  const { t, dateLocale } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [all, setAll] = useState(false);
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: api.users.sessions });
  const refresh = () => qc.invalidateQueries({ queryKey: ["sessions"] });
  const failed = (e: Error) => toast(t("settings.saveFailed"), { tone: "error", description: e.message });
  const signOut = useMutation({
    mutationFn: (id: string) => api.users.revokeSession(id),
    onSuccess: () => toast(t("settings.signedOut")),
    onError: failed,
    onSettled: refresh,
  });
  const signOutOthers = useMutation({
    mutationFn: () => api.users.revokeOtherSessions(),
    onSuccess: () => toast(t("settings.signedOut")),
    onError: failed,
    onSettled: refresh,
  });

  // The server also returns sessions that have ended.
  const active = (sessions.data ?? [])
    .filter((s) => !s.revokedAt && Date.parse(s.expiresAt) > Date.now())
    .sort((a, b) => Number(b.current) - Number(a.current));

  return (
    <Panel
      title={t("settings.sessionsTitle")}
      action={
        active.length > 1 && (
          <button type="button" className={cardLinkClass} disabled={signOutOthers.isPending} onClick={() => signOutOthers.mutate()}>
            {t("settings.signOutOtherSessions")}
          </button>
        )
      }
    >
      {sessions.isPending && (
        <li>
          <RowsSkeleton />
        </li>
      )}
      {sessions.isError && (
        <li>
          <StateMessage
            tone="error"
            title={t("settings.sessionsFailed")}
            hint={sessions.error.message}
            action={
              <Button variant="outline" size="sm" onClick={() => sessions.refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        </li>
      )}
      {active.slice(0, all ? undefined : SHORT).map((s) => {
        // Sign-ins from before the server saved names have none: only the date tells them apart.
        const known = s.userAgent;
        const name = known ?? t(s.current ? "settings.currentDevice" : "settings.unknownDevice");
        const date = formatDate(s.createdAt, dateLocale, { dateStyle: "medium", timeStyle: "short" });
        return (
          <Row key={s.id} title={name} note={t(known && s.current ? "settings.thisDevice" : "settings.signedIn", { date })}>
            {!s.current && (
              <RowButton of={known ?? `${name}, ${date}`} disabled={signOut.isPending && signOut.variables === s.id} onClick={() => signOut.mutate(s.id)}>
                {t("settings.signOutDevice")}
              </RowButton>
            )}
          </Row>
        );
      })}
      {!all && active.length > SHORT && (
        <li className="border-t border-line pt-3">
          <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
            {t("common.loadMore")}
          </Button>
        </li>
      )}
    </Panel>
  );
}
