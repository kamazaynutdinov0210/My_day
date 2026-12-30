"use client";

import { Button, Input, StateMessage, Switch, fieldClass } from "@my-day/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AskDialog, type Ask } from "@/components/ask-dialog";
import { EditDialog } from "@/components/edit-dialog";
import { Field } from "@/components/field";
import { FormActions } from "@/components/form-actions";
import { RowsSkeleton } from "@/components/rows-skeleton";
import type { BackupConfig, MyDayDesktop, StorageInfo } from "@/lib/desktop";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { formatDate } from "@/lib/time";
import { clearLocalWork, flushChanges } from "@/lib/use-session";
import { Panel, Row, RowButton } from "./row";
import { useDesktopJob } from "./use-desktop-job";

const UNITS = ["B", "KB", "MB", "GB", "TB"];

export function formatBytes(bytes: number, locale: string): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const unit = bytes < 1 ? 0 : Math.min(UNITS.length - 1, Math.floor(Math.log2(bytes) / 10));
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(bytes / 1024 ** unit)} ${UNITS[unit]}`;
}

const SIZES: [MessageKey, (info: StorageInfo) => number | null][] = [
  ["settings.databaseSize", (i) => i.databaseSizeBytes],
  ["settings.attachmentsSize", (i) => i.attachmentsSizeBytes],
  ["settings.backupsSize", (i) => i.backupsSizeBytes],
  ["settings.analyticsSize", (i) => i.analyticsSizeBytes],
  ["settings.exportsSize", (i) => i.exportsSizeBytes],
  ["settings.cacheSize", (i) => i.cacheSizeBytes],
  ["settings.totalSize", (i) => i.totalSizeBytes],
  ["settings.diskFree", (i) => i.diskFreeBytes],
];

/** Where the desktop app keeps the data, its backups, and the disk. */
export function DesktopData({ bridge, exportRow }: { bridge: MyDayDesktop; exportRow: ReactNode }) {
  const { t, dateLocale } = useI18n();
  const qc = useQueryClient();
  const { busy, running, start } = useDesktopJob();
  const storage = useQuery({ queryKey: ["desktop-storage"], queryFn: () => bridge.storage.getInfo() });
  const backups = useQuery({ queryKey: ["desktop-backups"], queryFn: () => bridge.storage.listBackups() });
  const [ask, setAsk] = useState<Ask | null>(null);
  const [plan, setPlan] = useState<BackupConfig | null>(null);
  const [details, setDetails] = useState<StorageInfo | null>(null);

  const info = storage.data;
  const date = (iso: string) => formatDate(iso, dateLocale, { dateStyle: "medium", timeStyle: "short" });
  const size = (bytes: number) => formatBytes(bytes, dateLocale);

  /** The button of a row that starts a job; while that job runs, it says so. */
  const job = (name: string, of: MessageKey, label: MessageKey, onClick: () => void) => (
    <RowButton of={t(of)} disabled={busy || !info} onClick={onClick}>
      {t(running === name ? "auth.pleaseWait" : label)}
    </RowButton>
  );

  /** Puts a backup in the place of the current data. What is typed right now goes into the copy the desktop app makes first. */
  const restore = (run: () => Promise<unknown>) =>
    start("restore", async () => {
      await flushChanges();
      await run();
      clearLocalWork();
      await qc.invalidateQueries();
      return t("settings.restored");
    });

  const chooseImport = () =>
    start("import", async () => {
      const found = await bridge.storage.selectImport();
      if (!found) return null;
      if (!found.hasDatabase) throw new Error(t("settings.importWrong"));
      setAsk({
        title: t("settings.importBackup"),
        body: t("settings.confirmImportBody"),
        detail: [found.path, found.createdAt && date(found.createdAt), size(found.sizeBytes)].filter(Boolean).join(" · "),
        action: t("settings.restoreBackup"),
        onYes: () => restore(() => bridge.storage.restoreImport(found.path)),
      });
      return null;
    });

  if (storage.isError)
    return (
      <Panel title={t("settings.dataPart")} isPart>
        <li>
          <StateMessage
            tone="error"
            title={t("settings.operationFailed")}
            hint={storage.error.message}
            action={
              <Button variant="outline" size="sm" onClick={() => storage.refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        </li>
      </Panel>
    );

  const auto = info?.backupConfig;
  return (
    <>
      <Panel title={t("settings.dataPart")} isPart>
        <Row title={t("settings.dataDir")} note={info?.dataDir}>
          <RowButton of={t("settings.dataDir")} onClick={() => void bridge.storage.openFolder("data")}>
            {t("settings.openDataFolder")}
          </RowButton>
          {job("move", "settings.dataDir", "settings.change", () =>
            setAsk({
              title: t("settings.changeDataFolder"),
              body: t("settings.confirmChangeBody"),
              action: t("settings.choose"),
              onYes: () =>
                start("move", async () => {
                  await flushChanges();
                  const { changed, dataDir } = await bridge.storage.chooseDataDir();
                  return changed ? t("settings.folderChanged", { path: dataDir ?? "" }) : null;
                }),
            }),
          )}
        </Row>
        <Row
          title={t("settings.backupConfigTitle")}
          note={
            auto &&
            (auto.automaticEnabled
              ? `${t(auto.interval === "weekly" ? "settings.backupWeekly" : "settings.backupDaily")}, ${info.lastBackupAt ? t("settings.backupLast", { date: date(info.lastBackupAt) }) : t("settings.backupNone")}`
              : t("settings.off"))
          }
        >
          {job("plan", "settings.backupConfigTitle", "settings.change", () => setPlan(auto!))}
        </Row>
        <Row title={t("settings.createBackup")}>
          {job("backup", "settings.createBackup", "settings.start", () =>
            start("backup", async () => {
              await flushChanges();
              await bridge.storage.createBackup();
              return t("settings.backupMade");
            }),
          )}
        </Row>
        {exportRow}
        <Row title={t("settings.exportAll")} note={t("settings.exportAllHint")}>
          {job("export", "settings.exportAll", "settings.export", () =>
            start("export", async () => {
              await flushChanges();
              const { path } = await bridge.storage.exportAll();
              return t("settings.exportedTo", { path });
            }),
          )}
        </Row>
      </Panel>

      <Panel title={t("settings.backupsTitle")}>
        <Row title={t("settings.importBackup")} note={t("settings.importHint")}>
          {job("import", "settings.importBackup", "settings.choose", chooseImport)}
        </Row>
        {backups.isPending ? (
          <li>
            <RowsSkeleton />
          </li>
        ) : backups.isError ? (
          <Row title={backups.error.message} />
        ) : backups.data.length === 0 ? (
          <Row title={<span className="font-normal text-muted">{t("settings.noBackups")}</span>} />
        ) : (
          backups.data.map((b) => (
            <Row key={b.id} title={date(b.createdAt)} note={[size(b.sizeBytes), b.appVersion && `v${b.appVersion}`].filter(Boolean).join(" · ")}>
              <Button
                variant="outline"
                size="sm"
                aria-label={t("settings.restoreAria", { date: date(b.createdAt) })}
                disabled={busy || !b.hasDatabase}
                onClick={() =>
                  setAsk({
                    title: t("settings.restoreBackup"),
                    body: t("settings.confirmRestoreBody"),
                    detail: `${date(b.createdAt)} · ${size(b.sizeBytes)}`,
                    action: t("settings.restoreBackup"),
                    onYes: () => restore(() => bridge.storage.restoreBackup(b.id)),
                  })
                }
              >
                {t("settings.restoreBackup")}
              </Button>
            </Row>
          ))
        )}
      </Panel>

      <Panel title={t("settings.storageTitle")}>
        <Row
          title={t("settings.totalSize")}
          note={info && (info.diskFreeBytes === null ? t("settings.storageUsedOnly", { used: size(info.totalSizeBytes) }) : t("settings.storageUsed", { used: size(info.totalSizeBytes), free: size(info.diskFreeBytes) }))}
        >
          <RowButton of={t("settings.storageTitle")} disabled={!info} onClick={() => setDetails(info!)}>
            {t("settings.details")}
          </RowButton>
        </Row>
        <Row title={t("settings.verifyDatabase")} note={info && (info.lastIntegrityCheckAt ? t("settings.verifyLast", { date: date(info.lastIntegrityCheckAt) }) : t("settings.verifyNever"))}>
          {job("verify", "settings.verifyDatabase", "settings.check", () =>
            start("verify", async () => {
              const { ok } = await bridge.storage.verifyDatabase();
              if (!ok) throw new Error(t("settings.verifyBad"));
              return t("settings.verifyOk");
            }),
          )}
        </Row>
        <Row title={t("settings.cacheTitle")} note={info && size(info.cacheSizeBytes)}>
          {job("cache", "settings.cacheTitle", "settings.clearCache", () =>
            setAsk({
              title: t("settings.cacheTitle"),
              body: t("settings.confirmClearCacheBody"),
              action: t("settings.clearCache"),
              onYes: () => start("cache", async () => t("settings.cacheCleared", { size: size((await bridge.storage.clearCache()).freedBytes) })),
            }),
          )}
        </Row>
      </Panel>

      <AskDialog ask={ask} onClose={() => setAsk(null)} />

      <EditDialog target={plan} onClose={() => setPlan(null)} title={t("settings.backupConfigTitle")}>
        {(config, form) => (
          <BackupPlanForm
            config={config}
            onSave={(next) => {
              form.close();
              start("plan", async () => {
                await bridge.storage.saveBackupConfig(next);
                return t("settings.pageSaved");
              });
            }}
            onCancel={form.cancel}
            onDirtyChange={form.onDirtyChange}
          />
        )}
      </EditDialog>

      <EditDialog target={details} onClose={() => setDetails(null)} title={t("settings.storageTitle")}>
        {(shown) => (
          <div className="flex flex-col gap-4">
            <dl className="text-sm">
              {[
                ...SIZES.map(([label, read]) => [t(label), read(shown)] as const).map(([label, bytes]) => [label, bytes === null ? "—" : size(bytes)] as const),
                [t("settings.appVersion"), shown.appVersion] as const,
                [t("settings.schemaVersion"), shown.schemaVersion] as const,
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 border-line py-2.5 [&+&]:border-t">
                  <dt className="text-muted">{label}</dt>
                  <dd className="text-right tabular-nums [overflow-wrap:anywhere]">{value}</dd>
                </div>
              ))}
            </dl>
            <Button variant="outline" onClick={() => void bridge.storage.openFolder("analytics")}>
              {t("settings.viewStorageUsage")}
            </Button>
          </div>
        )}
      </EditDialog>
    </>
  );
}

function BackupPlanForm({
  config,
  onSave,
  onCancel,
  onDirtyChange,
}: {
  config: BackupConfig;
  onSave: (config: BackupConfig) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const [on, setOn] = useState(config.automaticEnabled);
  const [interval, setInterval] = useState(config.interval);
  const [keep, setKeep] = useState(String(config.retentionCount));
  const dirty = on !== config.automaticEnabled || interval !== config.interval || keep !== String(config.retentionCount);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({ automaticEnabled: on, interval, retentionCount: Number(keep) });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 md:gap-3.5">
      <div className="flex min-h-11 items-center justify-between gap-4 text-[15px] md:text-sm">
        {t("settings.automaticBackups")}
        <Switch label={t("settings.automaticBackups")} checked={on} onChange={setOn} />
      </div>
      <div className="grid md:grid-cols-2 md:gap-x-2.5 md:gap-y-3">
        <Field line label={t("settings.backupInterval")}>
          <select className={fieldClass} disabled={!on} value={interval} onChange={(e) => setInterval(e.target.value as BackupConfig["interval"])}>
            <option value="daily">{t("settings.backupDaily")}</option>
            <option value="weekly">{t("settings.backupWeekly")}</option>
          </select>
        </Field>
        <Field line label={t("settings.retentionCount")}>
          <Input type="number" required min={1} max={100} disabled={!on} value={keep} onChange={(e) => setKeep(e.target.value)} />
        </Field>
      </div>
      <FormActions submit={t("common.save")} onCancel={onCancel} />
    </form>
  );
}
