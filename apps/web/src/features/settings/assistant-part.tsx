"use client";

import { Input, fieldClass } from "@my-day/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { AskDialog, type Ask } from "@/components/ask-dialog";
import { EditDialog } from "@/components/edit-dialog";
import { Field } from "@/components/field";
import { FormActions } from "@/components/form-actions";
import { PasswordInput } from "@/components/password-input";
import { api } from "@/lib/api";
import { getDesktopBridge, type AiConfig, type MyDayDesktop } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { Panel, Row, RowButton } from "./row";
import { useDesktopJob } from "./use-desktop-job";

export function AssistantPart() {
  const [bridge] = useState(getDesktopBridge);
  return bridge ? <OwnProvider bridge={bridge} /> : <ServerProvider />;
}

/** In the browser the provider belongs to the server; this only tells which one it is. */
function ServerProvider() {
  const { t } = useI18n();
  const config = useQuery({ queryKey: ["ai-config"], queryFn: api.ai.config });
  return (
    <Panel title={t("settings.assistantPart")} isPart note={t("settings.aiServerNote")}>
      <Row title={t("settings.aiProvider")} note={config.isError ? config.error.message : config.data ? (config.data.configured ? config.data.model : t("settings.aiNotSet")) : t("settings.loading")} />
    </Panel>
  );
}

/** The desktop app talks to the provider itself, with a key that stays on this computer. */
function OwnProvider({ bridge }: { bridge: MyDayDesktop }) {
  const { t } = useI18n();
  const { busy, running, start } = useDesktopJob();
  const ai = useQuery({ queryKey: ["desktop-ai"], queryFn: () => bridge.ai.getConfig() });
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [key, setKey] = useState<object | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const now = ai.data;
  const provider = now && t(now.config.provider === "openai" ? "settings.aiProviderOpenAi" : "settings.aiProviderCompatible");

  return (
    <>
      <Panel title={t("settings.assistantPart")} isPart note={`${t("settings.aiConfigIntro")} ${t("settings.aiPrivacyNote")}`}>
        <Row title={t("settings.aiProvider")} note={ai.isError ? ai.error.message : now ? [provider, now.config.model].filter(Boolean).join(", ") : t("settings.loading")}>
          <RowButton of={t("settings.aiProvider")} disabled={busy || !now} onClick={() => setConfig(now!.config)}>
            {t("settings.change")}
          </RowButton>
        </Row>
        <Row title={t("settings.aiApiKey")} note={now && (now.hasApiKey ? t("settings.aiKeyKept", { key: now.maskedApiKey }) : t("settings.aiNoKey"))}>
          <RowButton of={t("settings.aiApiKey")} disabled={busy || !now} onClick={() => setKey({})}>
            {t(now?.hasApiKey ? "settings.aiReplaceKey" : "settings.aiAddKey")}
          </RowButton>
          {now?.hasApiKey && (
            <RowButton
              of={t("settings.aiApiKey")}
              disabled={busy}
              onClick={() =>
                setAsk({
                  title: t("settings.aiRemoveKey"),
                  body: t("settings.confirmRemoveKeyBody"),
                  action: t("settings.aiRemoveKey"),
                  onYes: () =>
                    start("key", async () => {
                      await bridge.ai.clearApiKey();
                      return t("settings.aiKeyRemoved");
                    }),
                })
              }
            >
              {t("settings.aiRemoveKey")}
            </RowButton>
          )}
        </Row>
        <Row title={t("settings.aiTestConnection")} note={t("settings.aiTestHint")}>
          <RowButton
            of={t("settings.aiTestConnection")}
            disabled={busy || !now?.hasApiKey}
            onClick={() =>
              start("test", async () => {
                const { ok, message } = await bridge.ai.testConnection();
                if (!ok) throw new Error(`${t("settings.aiNotConnected")}. ${message}`);
                return t("settings.aiConnected");
              })
            }
          >
            {t(running === "test" ? "settings.aiTesting" : "settings.aiTest")}
          </RowButton>
        </Row>
      </Panel>

      <EditDialog target={config} onClose={() => setConfig(null)} title={t("settings.aiProvider")}>
        {(before, form) => (
          <ProviderForm
            config={before}
            onSave={(next) => {
              form.close();
              start("config", async () => {
                await bridge.ai.saveConfig(next);
                return t("settings.pageSaved");
              });
            }}
            onCancel={form.cancel}
            onDirtyChange={form.onDirtyChange}
          />
        )}
      </EditDialog>
      <EditDialog target={key} onClose={() => setKey(null)} title={t("settings.aiApiKey")}>
        {(_, form) => (
          <KeyForm
            onSave={(next) => {
              form.close();
              start("key", async () => {
                await bridge.ai.setApiKey(next);
                return t("settings.aiKeyAdded");
              });
            }}
            onCancel={form.cancel}
            onDirtyChange={form.onDirtyChange}
          />
        )}
      </EditDialog>
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </>
  );
}

/** The desktop app decides again; this only explains the rule before anything is sent. */
function isAllowedAddress(value: string): boolean {
  if (!value) return true;
  try {
    const { protocol, hostname } = new URL(value);
    return protocol === "https:" || (protocol === "http:" && /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/.test(hostname));
  } catch {
    return false;
  }
}

interface FormProps<T> {
  onSave: (value: T) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

function ProviderForm({ config, onSave, onCancel, onDirtyChange }: FormProps<AiConfig> & { config: AiConfig }) {
  const { t } = useI18n();
  const initial = { ...config, temperature: String(config.temperature), maxTokens: String(config.maxTokens) };
  const [form, setForm] = useState(initial);
  const [wrong, setWrong] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...patch }));
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => form[k] !== initial[k]);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const own = form.provider === "openai-compatible";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const baseUrl = form.baseUrl.trim();
    if (own && !isAllowedAddress(baseUrl)) return setWrong(true);
    onSave({ provider: form.provider, model: form.model.trim(), baseUrl, temperature: Number(form.temperature), maxTokens: Number(form.maxTokens) });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 md:gap-3.5">
      <Field label={t("settings.aiProvider")}>
        <select className={fieldClass} value={form.provider} onChange={(e) => set({ provider: e.target.value as AiConfig["provider"] })}>
          <option value="openai">{t("settings.aiProviderOpenAi")}</option>
          <option value="openai-compatible">{t("settings.aiProviderCompatible")}</option>
        </select>
      </Field>
      <Field label={t("settings.aiModel")}>
        <Input required maxLength={100} value={form.model} onChange={(e) => set({ model: e.target.value })} />
      </Field>
      {own && (
        <div>
          <Field label={t("settings.aiBaseUrl")} error={wrong ? t("settings.aiAddressWrong") : undefined}>
            <Input
              inputMode="url"
              maxLength={500}
              placeholder="https://api.example.com/v1"
              value={form.baseUrl}
              onChange={(e) => {
                set({ baseUrl: e.target.value });
                setWrong(false);
              }}
            />
          </Field>
          <p className="mt-1.5 text-[13px] text-muted">{t("settings.aiBaseUrlHint")}</p>
        </div>
      )}
      <div className="grid md:grid-cols-2 md:gap-x-2.5 md:gap-y-3">
        <Field line label={t("settings.aiTemperature")}>
          <Input type="number" required min={0} max={2} step={0.1} value={form.temperature} onChange={(e) => set({ temperature: e.target.value })} />
        </Field>
        <Field line label={t("settings.aiMaxTokens")}>
          <Input type="number" required min={1} max={32000} value={form.maxTokens} onChange={(e) => set({ maxTokens: e.target.value })} />
        </Field>
      </div>
      <FormActions submit={t("common.save")} disabled={!form.model.trim()} onCancel={onCancel} />
    </form>
  );
}

function KeyForm({ onSave, onCancel, onDirtyChange }: FormProps<string>) {
  const { t } = useI18n();
  const [key, setKey] = useState("");
  const next = key.trim();
  useEffect(() => onDirtyChange(next !== ""), [next, onDirtyChange]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (next) onSave(next);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 md:gap-3.5">
      <Field label={t("settings.aiApiKey")}>
        <PasswordInput autoComplete="off" placeholder={t("settings.aiApiKeyPlaceholder")} value={key} onChange={(e) => setKey(e.target.value)} />
      </Field>
      <p className="text-[13px] text-muted">{t("settings.aiKeyHint")}</p>
      <FormActions submit={t("common.save")} disabled={!next} onCancel={onCancel} />
    </form>
  );
}
