"use client";

import { ApiError } from "@my-day/api-client";
import { Button, Input } from "@my-day/ui";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { Field } from "@/components/field";
import { PasswordInput } from "@/components/password-input";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useForgetPerson } from "@/lib/use-session";
import { GoogleConfirm } from "./google-confirm";
import { Panel, Row } from "./row";

const WORD = "DELETE";

export function DeletePart() {
  const { t } = useI18n();
  const [asking, setAsking] = useState<object | null>(null);
  return (
    <>
      <Panel title={t("settings.deleteTitle")} isPart>
        <Row title={t("settings.deleteTitle")} note={t("settings.deleteHint")}>
          <Button variant="destructive" size="sm" onClick={() => setAsking({})}>
            {t("common.delete")}
          </Button>
        </Row>
      </Panel>
      <EditDialog target={asking} onClose={() => setAsking(null)} title={t("settings.deleteTitle")}>
        {(_, form) => <DeleteForm onCancel={form.close} />}
      </EditDialog>
    </>
  );
}

function DeleteForm({ onCancel }: { onCancel: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const forget = useForgetPerson();
  const [password, setPassword] = useState("");
  const [word, setWord] = useState("");
  const remove = useMutation({
    mutationFn: async () => {
      if (password) await api.auth.sudo({ password });
      return api.users.deleteMe(password ? { password } : { confirm: WORD });
    },
    onSuccess: () => {
      forget();
      router.replace("/login");
    },
  });
  const code = remove.error instanceof ApiError ? remove.error.status : 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    remove.mutate();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 md:gap-3.5">
      <p className="text-sm text-muted">
        {t("settings.deleteHint")} {t("settings.deleteAsk")}
      </p>
      <Field label={t("settings.passwordOptional")} error={code === 401 ? t("settings.passwordWrong") : undefined}>
        <PasswordInput
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            remove.reset();
          }}
        />
      </Field>
      <Field label={t("settings.deleteWord")}>
        <Input autoComplete="off" autoCapitalize="characters" value={word} onChange={(e) => setWord(e.target.value)} />
      </Field>
      {/* 400: the account has a password, so the word alone is not enough. */}
      {remove.isError && code !== 401 && (
        <p role="alert" className="text-[13px] text-bad">
          {code === 400 ? t("settings.passwordNeeded") : remove.error.message}
        </p>
      )}
      <div className="sheet-foot flex gap-2.5">
        <Button variant="outline" className="max-md:h-[52px]" disabled={remove.isPending} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="destructive" className="flex-1 max-md:h-[52px]" disabled={remove.isPending || (!password && word.trim() !== WORD)}>
          {t(remove.isPending ? "settings.deleting" : "settings.deleteAccount")}
        </Button>
      </div>
      <GoogleConfirm onDone={() => undefined} />
    </form>
  );
}
