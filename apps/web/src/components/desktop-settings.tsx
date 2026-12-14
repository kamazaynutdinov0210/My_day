"use client";

import { Button, StateMessage } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  getDesktopBridge,
  type AiConfig,
  type BackupInfo,
  type ImportCandidate,
} from "@/lib/desktop";

type PendingAction =
  | { type: "restore"; backup: BackupInfo }
  | { type: "change-folder" }
  | { type: "clear-cache" }
  | { type: "import"; candidate: ImportCandidate }
  | { type: "remove-key" };

const inputClass = "mt-1 h-10 w-full rounded-md border border-line bg-bg px-3 text-sm";
const sectionClass = "rounded-xl border border-line/50 bg-surface p-4 space-y-3";

function formatBytes(bytes: number, locale: string): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value);
  return `${formatted} ${units[unit]}`;
}

export function DesktopSettings() {
  const bridge = useMemo(() => getDesktopBridge(), []);
  const { t, dateLocale } = useI18n();
  const qc = useQueryClient();

  const storageInfo = useQuery({
    queryKey: ["desktop-storage"],
    queryFn: () => bridge!.storage.getInfo(),
    enabled: Boolean(bridge),
  });
  const backups = useQuery({
    queryKey: ["desktop-backups"],
    queryFn: () => bridge!.storage.listBackups(),
    enabled: Boolean(bridge),
  });
  const aiStatus = useQuery({
    queryKey: ["desktop-ai"],
    queryFn: () => bridge!.ai.getConfig(),
    enabled: Boolean(bridge),
  });

  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);

  // Backup configuration form state.
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [autoInterval, setAutoInterval] = useState<"daily" | "weekly">("daily");
  const [retention, setRetention] = useState("14");
  useEffect(() => {
    const cfg = storageInfo.data?.backupConfig;
    if (!cfg) return;
    setAutoEnabled(cfg.automaticEnabled);
    setAutoInterval(cfg.interval);
    setRetention(String(cfg.retentionCount));
  }, [storageInfo.data?.backupConfig]);

  // AI configuration form state.
  const [provider, setProvider] = useState<AiConfig["provider"]>("openai-compatible");
  const [model, setModel] = useState("gpt-4o-mini");
  const [baseUrl, setBaseUrl] = useState("");
  const [temperature, setTemperature] = useState("0.3");
  const [maxTokens, setMaxTokens] = useState("1024");
  const [apiKeyInput, setApiKeyInput] = useState("");
  useEffect(() => {
    const cfg = aiStatus.data?.config;
    if (!cfg) return;
    setProvider(cfg.provider);
    setModel(cfg.model);
    setBaseUrl(cfg.baseUrl);
    setTemperature(String(cfg.temperature));
    setMaxTokens(String(cfg.maxTokens));
  }, [aiStatus.data?.config]);

  function refreshDesktopQueries() {
    void qc.invalidateQueries({ queryKey: ["desktop-storage"] });
    void qc.invalidateQueries({ queryKey: ["desktop-backups"] });
    void qc.invalidateQueries({ queryKey: ["desktop-ai"] });
  }

  async function runGuarded(label: string, action: () => Promise<unknown>, success?: string) {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      setNotice(success ?? t("settings.operationDone"));
      refreshDesktopQueries();
      return result;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t("settings.operationFailed"));
      return undefined;
    } finally {
      setBusy(null);
      setPending(null);
    }
  }

  const saveBackupConfig = useMutation({
    mutationFn: () =>
      bridge!.storage.saveBackupConfig({
        automaticEnabled: autoEnabled,
        interval: autoInterval,
        retentionCount: Number(retention) || 14,
      }),
    onSuccess: () => {
      setNotice(t("settings.operationDone"));
      refreshDesktopQueries();
    },
    onError: (e: Error) => setError(e.message || t("settings.operationFailed")),
  });

  if (!bridge) return null;

  const info = storageInfo.data;
  const dateFmt = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso))
      : t("settings.never");

  function currentAiConfig(): AiConfig {
    return {
      provider,
      model: model.trim(),
      baseUrl: baseUrl.trim(),
      temperature: Number(temperature),
      maxTokens: Math.floor(Number(maxTokens)),
    };
  }

  async function executePending() {
    if (!pending) return;
    switch (pending.type) {
      case "restore":
        await runGuarded("restore", () => bridge!.storage.restoreBackup(pending.backup.id));
        break;
      case "change-folder":
        await runGuarded("change-folder", () => bridge!.storage.chooseDataDir());
        break;
      case "clear-cache":
        await runGuarded("clear-cache", () => bridge!.storage.clearCache());
        break;
      case "import":
        await runGuarded("import", () => bridge!.storage.restoreImport(pending.candidate.path));
        break;
      case "remove-key":
        await runGuarded("remove-key", () => bridge!.ai.clearApiKey());
        break;
    }
  }

  const pendingBody =
    pending?.type === "restore"
      ? t("settings.confirmRestoreBody")
      : pending?.type === "change-folder"
        ? t("settings.confirmChangeBody")
        : pending?.type === "clear-cache"
          ? t("settings.confirmClearCacheBody")
          : pending?.type === "import"
            ? t("settings.confirmImportBody")
            : pending?.type === "remove-key"
              ? t("settings.confirmRemoveKeyBody")
              : "";

  const pendingDetail =
    pending?.type === "restore"
      ? `${dateFmt(pending.backup.createdAt)} · ${formatBytes(pending.backup.sizeBytes, dateLocale)}`
      : pending?.type === "import"
        ? `${pending.candidate.path} · ${formatBytes(pending.candidate.sizeBytes, dateLocale)}`
        : null;

  return (
    <>
      <section className={sectionClass}>
        <h2 className="font-medium">{t("settings.dataStorageTitle")}</h2>
        <p className="text-sm text-muted">{t("settings.dataStorageIntro")}</p>

        {error && <StateMessage tone="error" title={t("settings.operationFailed")} hint={error} />}
        {notice && <p className="text-sm text-good">{notice}</p>}

        {storageInfo.isPending ? (
          <p className="text-sm text-muted">{t("settings.aiTesting")}</p>
        ) : info ? (
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div className="sm:col-span-2">
              <dt className="text-muted">{t("settings.dataDir")}</dt>
              <dd className="break-all">{info.dataDir}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.databaseSize")}</dt>
              <dd>{formatBytes(info.databaseSizeBytes, dateLocale)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.attachmentsSize")}</dt>
              <dd>{formatBytes(info.attachmentsSizeBytes, dateLocale)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.backupsSize")}</dt>
              <dd>{formatBytes(info.backupsSizeBytes, dateLocale)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.analyticsSize")}</dt>
              <dd>{formatBytes(info.analyticsSizeBytes, dateLocale)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.exportsSize")}</dt>
              <dd>{formatBytes(info.exportsSizeBytes, dateLocale)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.cacheSize")}</dt>
              <dd>{formatBytes(info.cacheSizeBytes, dateLocale)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.totalSize")}</dt>
              <dd>{formatBytes(info.totalSizeBytes, dateLocale)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.diskFree")}</dt>
              <dd>{info.diskFreeBytes === null ? "—" : formatBytes(info.diskFreeBytes, dateLocale)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.lastBackup")}</dt>
              <dd>{dateFmt(info.lastBackupAt)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.lastIntegrityCheck")}</dt>
              <dd>{dateFmt(info.lastIntegrityCheckAt)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.appVersion")}</dt>
              <dd>{info.appVersion}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("settings.schemaVersion")}</dt>
              <dd>{info.schemaVersion}</dd>
            </div>
          </dl>
        ) : null}

        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="outline" onClick={() => void bridge.storage.openFolder("data")}>
            {t("settings.openDataFolder")}
          </Button>
          <Button variant="outline" disabled={busy !== null} onClick={() => setPending({ type: "change-folder" })}>
            {t("settings.changeDataFolder")}
          </Button>
          <Button
            variant="outline"
            disabled={busy !== null}
            onClick={() => void runGuarded("backup", () => bridge.storage.createBackup())}
          >
            {t("settings.createBackup")}
          </Button>
          <Button
            variant="outline"
            disabled={busy !== null}
            onClick={() => void runGuarded("export", () => bridge.storage.exportAll())}
          >
            {t("settings.exportAll")}
          </Button>
          <Button
            variant="outline"
            disabled={busy !== null}
            onClick={() =>
              void runGuarded("select-import", async () => {
                const candidate = await bridge.storage.selectImport();
                if (candidate) setPending({ type: "import", candidate });
              })
            }
          >
            {t("settings.importBackup")}
          </Button>
          <Button
            variant="outline"
            disabled={busy !== null}
            onClick={() =>
              void runGuarded("verify", async () => {
                const result = await bridge.storage.verifyDatabase();
                if (!result.ok) throw new Error(t("settings.operationFailed"));
                setNotice(`${t("settings.operationDone")} ${dateFmt(result.checkedAt)}`);
              })
            }
          >
            {t("settings.verifyDatabase")}
          </Button>
          <Button variant="outline" disabled={busy !== null} onClick={() => setPending({ type: "clear-cache" })}>
            {t("settings.clearCache")}
          </Button>
          <Button variant="outline" onClick={() => void bridge.storage.openFolder("analytics")}>
            {t("settings.viewStorageUsage")}
          </Button>
        </div>

        <div className="space-y-2 border-t border-line/50 pt-3">
          <h3 className="text-sm font-medium">{t("settings.backupConfigTitle")}</h3>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={autoEnabled} onChange={(e) => setAutoEnabled(e.target.checked)} />
            {t("settings.automaticBackups")}
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-muted">{t("settings.backupInterval")}</span>
              <select
                className={inputClass}
                value={autoInterval}
                onChange={(e) => setAutoInterval(e.target.value as "daily" | "weekly")}
              >
                <option value="daily">{t("settings.daily")}</option>
                <option value="weekly">{t("settings.weekly")}</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-muted">{t("settings.retentionCount")}</span>
              <input
                className={inputClass}
                type="number"
                min={1}
                max={100}
                value={retention}
                onChange={(e) => setRetention(e.target.value)}
              />
            </label>
          </div>
          <Button variant="outline" disabled={saveBackupConfig.isPending} onClick={() => saveBackupConfig.mutate()}>
            {t("settings.saveBackupSettings")}
          </Button>
        </div>

        <div className="space-y-2 border-t border-line/50 pt-3">
          <h3 className="text-sm font-medium">{t("settings.backupsTitle")}</h3>
          {(backups.data ?? []).length === 0 ? (
            <p className="text-sm text-muted">{t("settings.noBackups")}</p>
          ) : (
            <ul className="space-y-2">
              {(backups.data ?? []).map((backup) => (
                <li
                  key={backup.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line/50 px-3 py-2 text-sm"
                >
                  <span>
                    {dateFmt(backup.createdAt)} · {formatBytes(backup.sizeBytes, dateLocale)}
                    {backup.appVersion ? ` · v${backup.appVersion}` : ""}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy !== null || !backup.hasDatabase}
                    onClick={() => setPending({ type: "restore", backup })}
                  >
                    {t("settings.restoreBackup")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className={sectionClass}>
        <h2 className="font-medium">{t("settings.aiConfigTitle")}</h2>
        <p className="text-sm text-muted">{t("settings.aiConfigIntro")}</p>
        <p className="text-sm text-muted">{t("settings.aiPrivacyNote")}</p>

        <label className="block text-sm">
          <span className="text-muted">{t("settings.aiProvider")}</span>
          <select
            className={inputClass}
            value={provider}
            onChange={(e) => setProvider(e.target.value as AiConfig["provider"])}
          >
            <option value="openai">{t("settings.aiProviderOpenAi")}</option>
            <option value="openai-compatible">{t("settings.aiProviderCompatible")}</option>
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-muted">{t("settings.aiModel")}</span>
          <input className={inputClass} value={model} onChange={(e) => setModel(e.target.value)} />
        </label>
        {provider === "openai-compatible" && (
          <label className="block text-sm">
            <span className="text-muted">{t("settings.aiBaseUrl")}</span>
            <input
              className={inputClass}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.example.com/v1"
              inputMode="url"
            />
            <span className="mt-1 block text-xs text-muted">{t("settings.aiBaseUrlHint")}</span>
          </label>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-muted">{t("settings.aiTemperature")}</span>
            <input
              className={inputClass}
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            <span className="text-muted">{t("settings.aiMaxTokens")}</span>
            <input
              className={inputClass}
              type="number"
              min={1}
              max={32000}
              value={maxTokens}
              onChange={(e) => setMaxTokens(e.target.value)}
            />
          </label>
        </div>
        <label className="block text-sm">
          <span className="text-muted">
            {t("settings.aiApiKey")}
            {aiStatus.data ? ` — ${aiStatus.data.hasApiKey ? `${t("settings.aiKeyStored")} (${aiStatus.data.maskedApiKey})` : t("settings.aiNoKey")}` : ""}
          </span>
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder={t("settings.aiApiKeyPlaceholder")}
          />
        </label>

        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            disabled={busy !== null}
            onClick={() =>
              void runGuarded("ai-save", async () => {
                const status = await bridge.ai.saveConfig(
                  currentAiConfig(),
                  apiKeyInput.trim() ? apiKeyInput.trim() : undefined,
                );
                setApiKeyInput("");
                return status;
              })
            }
          >
            {busy === "ai-save" ? t("settings.aiSaving") : t("settings.aiSaveConfig")}
          </Button>
          <Button
            variant="outline"
            disabled={busy !== null || !apiKeyInput.trim()}
            onClick={() =>
              void runGuarded("ai-key", async () => {
                await bridge.ai.setApiKey(apiKeyInput.trim());
                setApiKeyInput("");
              })
            }
          >
            {t("settings.aiReplaceKey")}
          </Button>
          <Button
            variant="outline"
            disabled={busy !== null || !aiStatus.data?.hasApiKey}
            onClick={() => setPending({ type: "remove-key" })}
          >
            {t("settings.aiRemoveKey")}
          </Button>
          <Button
            variant="outline"
            disabled={busy !== null}
            onClick={() =>
              void runGuarded("ai-test", async () => {
                const result = await bridge.ai.testConnection();
                if (!result.ok) throw new Error(result.message);
                setNotice(result.message);
              })
            }
          >
            {busy === "ai-test" ? t("settings.aiTesting") : t("settings.aiTestConnection")}
          </Button>
        </div>
      </section>

      {pending && (
        <section className="rounded-xl border border-line/50 bg-surface p-4 space-y-3" role="alertdialog" aria-label={t("settings.confirmTitle")}>
          <h2 className="font-medium">{t("settings.confirmTitle")}</h2>
          <p className="text-sm text-muted">{pendingBody}</p>
          {pendingDetail && <p className="break-all text-sm">{pendingDetail}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" disabled={busy !== null} onClick={() => void executePending()}>
              {t("settings.confirmAction")}
            </Button>
            <Button variant="outline" disabled={busy !== null} onClick={() => setPending(null)}>
              {t("common.cancel")}
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
