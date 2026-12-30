import type { User } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import { vi, type Mock } from "vitest";
import type { MyDayDesktop } from "@/lib/desktop";
import { I18nProvider } from "@/lib/i18n";
import { SettingsPage } from "./settings-page";

/** Shared by the tests of this folder. */
export const ALEX = { id: "u-1", name: "Alex", email: "alex@example.com", emailVerified: true, timezone: "Asia/Tashkent" } as User;

export function showSettings(me: User = ALEX): RenderResult & { client: QueryClient } {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(["me"], me);
  const page = render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <ToastProvider>
          <SettingsPage />
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { ...page, client };
}

/** jsdom has neither modal dialogs nor media queries. */
export function emulateBrowser(wide = true) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: wide && query.includes("min-width"), addEventListener: () => {}, removeEventListener: () => {} }));
}

type Mocks<T> = { [K in keyof T]: T[K] extends (...args: infer A) => infer R ? Mock<(...args: A) => R> : T[K] extends object ? Mocks<T[K]> : T[K] };

const GB = 1024 ** 3;

/** The desktop app as the page sees it. Every method is a mock, so a test can change its answer and look at its calls. */
export function fakeDesktop(): Mocks<MyDayDesktop> {
  const config = { provider: "openai-compatible", model: "gpt-4o-mini", baseUrl: "", temperature: 0.3, maxTokens: 1024 } as const;
  const bridge = {
    isDesktop: true as const,
    platform: "win32",
    getInfo: vi.fn(),
    storage: {
      getInfo: vi.fn().mockResolvedValue({
        dataDir: "D:\\My Day",
        databaseSizeBytes: 5 * 1024 ** 2,
        attachmentsSizeBytes: 0,
        backupsSizeBytes: 1536,
        analyticsSizeBytes: 0,
        exportsSizeBytes: 0,
        cacheSizeBytes: 2048,
        totalSizeBytes: 5.5 * 1024 ** 2,
        diskFreeBytes: 120 * GB,
        diskTotalBytes: 500 * GB,
        lastBackupAt: null,
        lastIntegrityCheckAt: null,
        appVersion: "1.0.0",
        schemaVersion: "7",
        backupConfig: { automaticEnabled: true, interval: "daily", retentionCount: 14 },
      }),
      saveBackupConfig: vi.fn((next: unknown) => Promise.resolve(next)),
      openFolder: vi.fn().mockResolvedValue({ opened: true }),
      chooseDataDir: vi.fn().mockResolvedValue({ changed: false }),
      createBackup: vi.fn().mockResolvedValue({ backupDir: "D:\\My Day\\backups\\1" }),
      listBackups: vi.fn().mockResolvedValue([
        { id: "b-1", kind: "automatic", createdAt: "2026-12-26T15:00:00.000Z", appVersion: "1.0.0", sizeBytes: 5 * 1024 ** 2, hasDatabase: true },
        { id: "b-2", kind: "manual", createdAt: "2026-12-20T15:00:00.000Z", sizeBytes: 0, hasDatabase: false },
      ]),
      restoreBackup: vi.fn().mockResolvedValue({ restored: true }),
      selectImport: vi.fn().mockResolvedValue({ path: "E:\\old computer", sizeBytes: 3 * 1024 ** 2, hasDatabase: true }),
      restoreImport: vi.fn().mockResolvedValue({ restored: true }),
      verifyDatabase: vi.fn().mockResolvedValue({ ok: true, checkedAt: "2026-12-27T05:00:00.000Z" }),
      clearCache: vi.fn().mockResolvedValue({ freedBytes: 2048 }),
      exportAll: vi.fn().mockResolvedValue({ path: "D:\\My Day\\exports\\all" }),
    },
    ai: {
      getConfig: vi.fn().mockResolvedValue({ config, hasApiKey: false, maskedApiKey: "" }),
      saveConfig: vi.fn((next: unknown) => Promise.resolve({ config: next, hasApiKey: false, maskedApiKey: "" })),
      setApiKey: vi.fn().mockResolvedValue({ config, hasApiKey: true, maskedApiKey: "…1234" }),
      clearApiKey: vi.fn().mockResolvedValue({ config, hasApiKey: false, maskedApiKey: "" }),
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: "Connected to gpt-4o-mini." }),
    },
    reminders: { show: vi.fn(), onOpen: vi.fn(), allowed: vi.fn().mockResolvedValue(true), openSettings: vi.fn().mockResolvedValue(undefined) },
  };
  window.myDayDesktop = bridge as unknown as MyDayDesktop;
  return bridge as unknown as Mocks<MyDayDesktop>;
}
