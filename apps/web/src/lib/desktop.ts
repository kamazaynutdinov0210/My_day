/**
 * Renderer-side types for the Electron desktop bridge (`window.myDayDesktop`),
 * exposed by the preload script in desktop mode. In the browser build the
 * bridge is absent and desktop-only settings sections stay hidden.
 */

export interface AiConfig {
  provider: "openai" | "openai-compatible";
  model: string;
  baseUrl: string;
  temperature: number;
  maxTokens: number;
}

export interface AiConfigStatus {
  config: AiConfig;
  hasApiKey: boolean;
  maskedApiKey: string;
}

export interface BackupConfig {
  automaticEnabled: boolean;
  interval: "daily" | "weekly";
  retentionCount: number;
}

export interface StorageInfo {
  dataDir: string;
  databaseSizeBytes: number;
  attachmentsSizeBytes: number;
  backupsSizeBytes: number;
  analyticsSizeBytes: number;
  exportsSizeBytes: number;
  cacheSizeBytes: number;
  totalSizeBytes: number;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  lastBackupAt: string | null;
  lastIntegrityCheckAt: string | null;
  appVersion: string;
  schemaVersion: string;
  backupConfig: BackupConfig;
}

export interface BackupInfo {
  id: string;
  kind: "manual" | "automatic";
  createdAt: string;
  appVersion?: string;
  schemaVersion?: string;
  sizeBytes: number;
  hasDatabase: boolean;
  reason?: string;
}

export interface ImportCandidate {
  path: string;
  createdAt?: string;
  appVersion?: string;
  schemaVersion?: string;
  sizeBytes: number;
  hasDatabase: boolean;
}

/** Where a click on a Windows pop-up leads. No id when the pop-up stood for several notes. */
export interface PopupTarget {
  id: string | null;
  path: string;
}

export interface MyDayDesktop {
  isDesktop: true;
  platform: string;
  getInfo: () => Promise<{ isDesktop: true; platform: string; version: string; dataDir: string; proxyOrigin: string }>;
  storage: {
    getInfo: () => Promise<StorageInfo>;
    saveBackupConfig: (config: BackupConfig) => Promise<BackupConfig>;
    openFolder: (kind: string) => Promise<{ opened: boolean }>;
    chooseDataDir: () => Promise<{ changed: boolean; dataDir?: string }>;
    createBackup: () => Promise<{ backupDir: string }>;
    listBackups: () => Promise<BackupInfo[]>;
    restoreBackup: (id: string) => Promise<{ restored: boolean }>;
    selectImport: () => Promise<ImportCandidate | null>;
    restoreImport: (candidatePath: string) => Promise<{ restored: boolean }>;
    verifyDatabase: () => Promise<{ ok: boolean; checkedAt: string }>;
    clearCache: () => Promise<{ freedBytes: number }>;
    exportAll: () => Promise<{ path: string }>;
  };
  ai: {
    getConfig: () => Promise<AiConfigStatus>;
    saveConfig: (config: AiConfig, apiKey?: string) => Promise<AiConfigStatus>;
    setApiKey: (apiKey: string) => Promise<AiConfigStatus>;
    clearApiKey: () => Promise<AiConfigStatus>;
    testConnection: () => Promise<{ ok: boolean; message: string }>;
  };
  reminders: {
    /** Takes all unread reminders, the newest first, and shows those it has not shown yet as Windows pop-ups. */
    show: (unread: { heading: string; close: string; notes: { id: string; title: string; body: string; path: string; createdAt: string }[] }) => Promise<void>;
    /** Tells when a pop-up was clicked. The answer stops it. */
    onOpen: (listener: (target: PopupTarget) => void) => () => void;
    /** Whether Windows lets the pop-ups through. */
    allowed: () => Promise<boolean>;
    /** Opens the page of the Windows settings where that is switched. */
    openSettings: () => Promise<void>;
  };
}

declare global {
  interface Window {
    myDayDesktop?: MyDayDesktop;
  }
}

export function getDesktopBridge(): MyDayDesktop | null {
  if (typeof window === "undefined") return null;
  return window.myDayDesktop ?? null;
}
