import { contextBridge, ipcRenderer } from 'electron';
import type { AiConfig } from './ai-config';
import type { BackupConfig } from './backup-config';
import type { PopupTarget, ReminderNote } from './reminder-popups';
import type { BackupInfo, StorageInfo } from './storage';

export interface DesktopInfo {
  isDesktop: true;
  platform: string;
  version: string;
  dataDir: string;
  proxyOrigin: string;
}

export interface AiConfigStatus {
  config: AiConfig;
  hasApiKey: boolean;
  maskedApiKey: string;
}

export interface ImportCandidate {
  path: string;
  createdAt?: string;
  appVersion?: string;
  schemaVersion?: string;
  sizeBytes: number;
  hasDatabase: boolean;
}

type Payload = Record<string, unknown>;

const api = {
  isDesktop: true as const,
  platform: process.platform,
  getInfo: (): Promise<DesktopInfo> => ipcRenderer.invoke('desktop:get-info') as Promise<DesktopInfo>,
  storage: {
    getInfo: (): Promise<StorageInfo & { backupConfig: BackupConfig }> =>
      ipcRenderer.invoke('storage:get-info') as Promise<StorageInfo & { backupConfig: BackupConfig }>,
    saveBackupConfig: (config: BackupConfig): Promise<BackupConfig> =>
      ipcRenderer.invoke('storage:save-backup-config', config) as Promise<BackupConfig>,
    openFolder: (kind: string): Promise<{ opened: boolean }> =>
      ipcRenderer.invoke('storage:open-folder', { kind }) as Promise<{ opened: boolean }>,
    chooseDataDir: (): Promise<{ changed: boolean; dataDir?: string }> =>
      ipcRenderer.invoke('storage:choose-data-dir') as Promise<{ changed: boolean; dataDir?: string }>,
    createBackup: (): Promise<{ backupDir: string }> =>
      ipcRenderer.invoke('storage:create-backup') as Promise<{ backupDir: string }>,
    listBackups: (): Promise<BackupInfo[]> => ipcRenderer.invoke('storage:list-backups') as Promise<BackupInfo[]>,
    restoreBackup: (id: string): Promise<{ restored: boolean }> =>
      ipcRenderer.invoke('storage:restore-backup', { id }) as Promise<{ restored: boolean }>,
    selectImport: (): Promise<ImportCandidate | null> =>
      ipcRenderer.invoke('storage:select-import') as Promise<ImportCandidate | null>,
    restoreImport: (candidatePath: string): Promise<{ restored: boolean }> =>
      ipcRenderer.invoke('storage:restore-import', { path: candidatePath }) as Promise<{ restored: boolean }>,
    verifyDatabase: (): Promise<{ ok: boolean; checkedAt: string }> =>
      ipcRenderer.invoke('storage:verify-database') as Promise<{ ok: boolean; checkedAt: string }>,
    clearCache: (): Promise<{ freedBytes: number }> =>
      ipcRenderer.invoke('storage:clear-cache') as Promise<{ freedBytes: number }>,
    exportAll: (): Promise<{ path: string }> =>
      ipcRenderer.invoke('storage:export-all') as Promise<{ path: string }>,
  },
  ai: {
    getConfig: (): Promise<AiConfigStatus> => ipcRenderer.invoke('ai:get-config') as Promise<AiConfigStatus>,
    saveConfig: (config: AiConfig, apiKey?: string): Promise<AiConfigStatus> =>
      ipcRenderer.invoke('ai:save-config', { config, apiKey }) as Promise<AiConfigStatus>,
    setApiKey: (apiKey: string): Promise<AiConfigStatus> =>
      ipcRenderer.invoke('ai:set-api-key', { apiKey }) as Promise<AiConfigStatus>,
    clearApiKey: (): Promise<AiConfigStatus> => ipcRenderer.invoke('ai:clear-api-key') as Promise<AiConfigStatus>,
    testConnection: (): Promise<{ ok: boolean; message: string }> =>
      ipcRenderer.invoke('ai:test-connection') as Promise<{ ok: boolean; message: string }>,
  },
  reminders: {
    show: (unread: { heading: string; close: string; notes: ReminderNote[] }): Promise<void> => ipcRenderer.invoke('reminders:show', unread) as Promise<void>,
    onOpen: (listener: (target: PopupTarget) => void): (() => void) => {
      const forward = (_event: unknown, target: PopupTarget) => listener(target);
      ipcRenderer.on('reminders:open', forward);
      return () => void ipcRenderer.off('reminders:open', forward);
    },
    allowed: (): Promise<boolean> => ipcRenderer.invoke('reminders:allowed') as Promise<boolean>,
    openSettings: (): Promise<void> => ipcRenderer.invoke('reminders:open-settings') as Promise<void>,
  },
};

export type MyDayDesktopApi = typeof api;

declare global {
  interface Window {
    myDayDesktop?: MyDayDesktopApi;
  }
}

contextBridge.exposeInMainWorld('myDayDesktop', api);

export type { Payload };
