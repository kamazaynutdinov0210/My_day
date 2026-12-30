"use client";

import { ApiError } from "@my-day/api-client";
import { Button, Dialog, Input, cardLinkClass, cn, useToast } from "@my-day/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Field } from "@/components/field";
import { FormActions } from "@/components/form-actions";
import { PasswordInput } from "@/components/password-input";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { CopyButton } from "./copy-button";
import { GoogleConfirm } from "./google-confirm";
import { QrCode } from "./qr-code";

type Step = { name: "confirm" } | { name: "key"; secret: string; uri: string } | { name: "codes"; codes: string[] };

const status = (error: Error | null) => (error instanceof ApiError ? error.status : 0);
const FORM = "flex flex-col gap-4 md:gap-3.5";

/**
 * Turns two-step sign-in on (confirm who you are, add the key to an app, keep the backup codes) or off.
 * Its owner takes it away after closing, so neither the password nor the codes stay in the page.
 */
export function TwoStepDialog({ open, turn, onClose, onClosed }: { open: boolean; turn: "on" | "off"; onClose: () => void; onClosed: () => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>({ name: "confirm" });
  const codes = step.name === "codes";

  const body = useRef<HTMLDivElement>(null);
  // Without scrolling: on a small phone the code field lies below the QR code, and a step is read from its top.
  useEffect(() => body.current?.querySelector("input")?.focus({ preventScroll: true }), [step.name]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["totp-status"] });
  return (
    <Dialog
      open={open}
      // The codes are shown only this once: neither Esc nor a click beside the dialog may take them away.
      onClose={codes ? () => undefined : onClose}
      onClosed={onClosed}
      hideClose={codes}
      title={t(codes ? "settings.backupCodesTitle" : "settings.totpTitle")}
      closeLabel={t("common.close")}
    >
      <div ref={body}>
        {turn === "off" ? (
          <TurnOff
            onCancel={onClose}
            onDone={() => {
              toast(t("settings.totpOff"));
              void refresh();
              onClose();
            }}
          />
        ) : step.name === "confirm" ? (
          <Confirm onCancel={onClose} onKey={({ secret, otpauthUri }) => setStep({ name: "key", secret, uri: otpauthUri })} />
        ) : step.name === "key" ? (
          <AddKey
            secret={step.secret}
            uri={step.uri}
            onCancel={onClose}
            onCodes={(list) => {
              setStep({ name: "codes", codes: list });
              void refresh();
            }}
          />
        ) : (
          <Codes
            codes={step.codes}
            onDone={() => {
              toast(t("settings.totpOn"));
              onClose();
            }}
          />
        )}
      </div>
    </Dialog>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-[13px] text-bad">
      {children}
    </p>
  );
}

function Confirm({ onKey, onCancel }: { onKey: (key: { secret: string; otpauthUri: string }) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const start = useMutation({
    mutationFn: async () => {
      if (password) await api.auth.sudo({ password });
      return api.auth.setupTotp();
    },
    onSuccess: onKey,
  });
  const wrong = status(start.error) === 401;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    start.mutate();
  };
  return (
    <form onSubmit={submit} className={FORM}>
      <p className="text-sm text-muted">{t("settings.totpStartHint")}</p>
      <Field label={t("settings.passwordOptional")} error={wrong ? t("settings.passwordWrong") : undefined}>
        <PasswordInput
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            start.reset();
          }}
        />
      </Field>
      {/* 403: nothing has proved yet that this is the owner of the account. */}
      {start.isError && !wrong && (
        <Problem>{status(start.error) === 403 ? t("settings.confirmFirst") : status(start.error) === 503 ? t("settings.totpNotSetUp") : start.error.message}</Problem>
      )}
      <FormActions submit={t("settings.continue")} busy={start.isPending} onCancel={onCancel} />
      <GoogleConfirm onDone={start.mutate} />
    </form>
  );
}

function AddKey({ secret, uri, onCodes, onCancel }: { secret: string; uri: string; onCodes: (codes: string[]) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const digits = code.replace(/\s/g, "");
  const confirm = useMutation({ mutationFn: () => api.auth.confirmTotp({ code: digits }), onSuccess: ({ backupCodes }) => onCodes(backupCodes) });
  const wrong = status(confirm.error) === 401;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    confirm.mutate();
  };
  return (
    <form onSubmit={submit} className={FORM}>
      <p className="text-sm text-muted">{t("settings.totpSetupHint")}</p>
      <div className="flex flex-col gap-3 rounded-2xl bg-elevated p-4">
        <QrCode text={uri} label={t("settings.totpQr")} />
        <div>
          <p className="text-[13px] text-muted">{t("settings.totpKey")}</p>
          {/* In groups of four it is easier to type over. */}
          <p className="mt-1 break-words font-mono text-[15px] leading-relaxed">{secret.replace(/(.{4})(?=.)/g, "$1 ")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <CopyButton text={secret} />
          <a href={uri} className={cn(cardLinkClass, "shrink max-md:-my-1.5")}>
            {t("settings.totpOpenApp")}
          </a>
        </div>
      </div>
      <Field label={t("settings.totpCode")} error={wrong ? t("settings.totpCodeWrong") : undefined}>
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={9}
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            confirm.reset();
          }}
        />
      </Field>
      {confirm.isError && !wrong && <Problem>{confirm.error.message}</Problem>}
      <FormActions submit={t("settings.turnOn")} busy={confirm.isPending} disabled={digits.length < 6} onCancel={onCancel} />
    </form>
  );
}

function Codes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { t } = useI18n();
  return (
    <div className={FORM}>
      <p className="text-sm text-muted">{t("settings.backupCodesHint")}</p>
      <div className="rounded-2xl bg-elevated p-4">
        <ul className="mb-3.5 grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-[15px]">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <CopyButton text={codes.join("\n")} />
      </div>
      <Button className="max-md:h-[52px]" onClick={onDone}>
        {t("settings.backupCodesDone")}
      </Button>
    </div>
  );
}

function TurnOff({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState<"password" | "code" | null>(null);
  const off = useMutation({
    mutationFn: async () => {
      if (password) {
        setWrong("password");
        await api.auth.sudo({ password });
      }
      setWrong("code");
      return api.auth.disableTotp({ code: code.trim(), ...(password ? { password } : {}) });
    },
    onSuccess: onDone,
  });
  // Both steps answer 401 when they refuse; `wrong` remembers which one was asked last.
  const refused = status(off.error) === 401 ? wrong : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    off.mutate();
  };
  return (
    <form onSubmit={submit} className={FORM}>
      <Field label={t("settings.passwordOptional")} error={refused === "password" ? t("settings.passwordWrong") : undefined}>
        <PasswordInput
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            off.reset();
          }}
        />
      </Field>
      <Field label={t("settings.totpAnyCode")} error={refused === "code" ? t("settings.totpCodeWrong") : undefined}>
        <Input
          required
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            off.reset();
          }}
        />
      </Field>
      {off.isError && !refused && <Problem>{status(off.error) === 403 ? t("settings.confirmFirst") : off.error.message}</Problem>}
      <FormActions submit={t("settings.turnOff")} busy={off.isPending} disabled={code.trim().length < 6} onCancel={onCancel} />
      <GoogleConfirm onDone={() => undefined} />
    </form>
  );
}
