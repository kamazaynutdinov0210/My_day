import type { IntegrationAccount, IntegrationCatalogEntry } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ api: { auth: { me: vi.fn() }, integrations: { catalog: vi.fn(), accounts: vi.fn(), disconnect: vi.fn() } } }));
import { api } from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";
import { IntegrationsPage } from "./integrations-page";

const m = api.integrations as unknown as Record<"catalog" | "accounts" | "disconnect", ReturnType<typeof vi.fn>>;
const service = (provider: IntegrationCatalogEntry["provider"], displayName: string, enabled: boolean): IntegrationCatalogEntry => ({ id: provider, provider, displayName, enabled });
const account = (o: Partial<IntegrationAccount>): IntegrationAccount => ({
  id: "a1", userId: "u1", provider: "SLACK", status: "CONNECTED", externalAccountId: null, scope: null, expiresAt: null, lastSyncedAt: null, lastError: null, ...o,
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(["me"], { id: "u1", name: "Alex", timezone: "Asia/Tashkent" });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <ToastProvider>
          <IntegrationsPage />
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}
const user = userEvent.setup();
const lines = () => within(screen.getByRole("list")).getAllByRole("listitem").map((li) => li.textContent?.replace(/\s/g, " "));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T07:20:00Z") });
  Object.values(m).forEach((f) => f.mockReset());
  m.catalog.mockResolvedValue([service("GOOGLE", "Google Calendar", false), service("GITHUB", "GitHub", true), service("SLACK", "Slack", true)]);
  m.accounts.mockResolvedValue([]);
  m.disconnect.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Integrations page", () => {
  it("says for every service what the server knows", async () => {
    m.accounts.mockResolvedValue([
      account({ lastSyncedAt: "2026-12-26T07:00:00Z", expiresAt: "2027-01-04T07:00:00Z" }),
      account({ id: "a2", provider: "GITHUB", status: "DISCONNECTED", lastError: "old" }),
    ]);
    show();
    await screen.findByText("Slack");
    expect(lines()).toEqual([
      "SlackLast synced: Today, 12:00 PMAccess until: Monday, January 4, 2027, 12:00 PMConnectedDisconnect",
      "Google CalendarTurned off on this serverNot connected",
      "GitHubCannot be connected in this version yetNot connected",
    ]);
    expect(screen.getByText(/^1 of 3 connected\./)).toBeTruthy();
  });

  it("shows what went wrong, and disconnects only after a question", async () => {
    m.accounts.mockResolvedValueOnce([account({ status: "ERROR", lastError: "Token was revoked" })]).mockResolvedValue([account({ status: "DISCONNECTED" })]);
    show();
    expect(await screen.findByText("Last error: Token was revoked")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Disconnect Slack?" }));
    expect(m.disconnect).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(m.disconnect).toHaveBeenCalledWith("SLACK"));
    expect(await screen.findByText("Integration disconnected")).toBeTruthy();
    await waitFor(() => expect(lines()[2]).toBe("SlackCannot be connected in this version yetNot connected"));
  });

  it("offers to try again after an error, and says when there is nothing", async () => {
    m.accounts.mockRejectedValueOnce(new Error("Offline"));
    m.catalog.mockResolvedValue([]);
    show();
    expect(await screen.findByText("Failed to load integrations")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No integrations available")).toBeTruthy();
  });
});
