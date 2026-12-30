import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatBytes } from "./desktop-data";
import { ALEX, emulateBrowser, fakeDesktop, showSettings } from "./testing";

const nav = vi.hoisted(() => ({ part: "data" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams({ part: nav.part }) }));
vi.mock("@/lib/api", () => ({ api: { auth: { me: () => Promise.resolve(ALEX) }, users: {} } }));

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const ready = (name: string | RegExp) => waitFor(() => expect(button(name).disabled).toBe(false));
const press = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));
// A dialog is often called like its only field.
const field = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label, { selector: "input, select" });
const type = (label: string | RegExp, value: string) => fireEvent.change(field(label), { target: { value } });

let bridge: ReturnType<typeof fakeDesktop>;
beforeEach(() => {
  emulateBrowser();
  bridge = fakeDesktop();
});
afterEach(() => {
  cleanup();
  delete window.myDayDesktop;
  vi.unstubAllGlobals();
});

describe("notifications in the desktop app", () => {
  it("come from Windows, so there is nothing to switch on here", async () => {
    // Chromium inside the program knows web push, but the program refuses it.
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", class {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { serviceWorker: { getRegistration: () => Promise.resolve(undefined) } }));
    nav.part = "notifications";
    showSettings();
    expect(await screen.findByText(/^Reminders and habits appear as a Windows pop-up while My Day is open/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Notifications on this device/ })).toBeNull();
  });

  it("are said to be held back by Windows, with the way to its switch", async () => {
    let answer: (allowed: boolean) => void = () => {};
    bridge.reminders.allowed.mockReturnValueOnce(new Promise((done) => (answer = done)));
    nav.part = "notifications";
    showSettings();
    expect(await screen.findByText("Notifications on this device")).toBeTruthy();
    expect(screen.queryByText(/pop-up/)).toBeNull();
    answer(false);
    expect(await screen.findByText(/^Switched off in the Windows settings, so no pop-ups appear\./)).toBeTruthy();
    expect(screen.queryByText(/^Reminders and habits appear as a Windows pop-up/)).toBeNull();
    await press("Open Windows settings: Notifications on this device");
    expect(bridge.reminders.openSettings).toHaveBeenCalledOnce();

    // Back from there, with the switch on.
    bridge.reminders.allowed.mockResolvedValue(true);
    fireEvent.focus(window);
    expect(await screen.findByText(/^Reminders and habits appear as a Windows pop-up while My Day is open/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Notifications on this device/ })).toBeNull();
  });
});

describe("data in the desktop app", () => {
  beforeEach(() => {
    nav.part = "data";
    showSettings();
  });

  it("shows where the data is and how much room it takes", async () => {
    expect(await screen.findByText("D:\\My Day")).toBeTruthy();
    expect(screen.getByText("Every day, none yet")).toBeTruthy();
    expect(screen.getByText("5.5 MB used, 120 GB free on this disk")).toBeTruthy();
    await press("Details: Storage");
    expect(screen.getByText("Database schema version")).toBeTruthy();
    await press("Open folder: Where your data is kept");
    expect(bridge.storage.openFolder).toHaveBeenCalledWith("data");
  });

  // In the old page the question was closed at once, so an import never happened.
  it("imports a backup after asking once", async () => {
    await ready("Choose: Import a backup");
    await press("Choose: Import a backup");
    expect(await screen.findByText("E:\\old computer · 3 MB")).toBeTruthy();
    expect(bridge.storage.restoreImport).not.toHaveBeenCalled();
    await ready("Restore");
    await press("Restore");
    expect(bridge.storage.restoreImport).toHaveBeenCalledWith("E:\\old computer");
    expect(await screen.findByText("Backup restored")).toBeTruthy();
  });

  it("does nothing when no folder was picked, and refuses a folder without a backup", async () => {
    bridge.storage.selectImport.mockResolvedValueOnce(null);
    await ready("Choose: Import a backup");
    await press("Choose: Import a backup");
    await ready("Choose: Import a backup");
    expect(document.querySelector("dialog[open]")).toBeNull();

    bridge.storage.selectImport.mockResolvedValueOnce({ path: "E:\\photos", sizeBytes: 1, hasDatabase: false });
    await press("Choose: Import a backup");
    expect(await screen.findByText("There is no My Day backup in this folder.")).toBeTruthy();
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("restores a backup from the list, but not one without a database", async () => {
    const [good, empty] = await screen.findAllByRole<HTMLButtonElement>("button", { name: /^Restore the backup of/ });
    await waitFor(() => expect(good!.disabled).toBe(false));
    expect(empty!.disabled).toBe(true);
    fireEvent.click(good!);
    await press("Cancel");
    expect(bridge.storage.restoreBackup).not.toHaveBeenCalled();
    fireEvent.click(good!);
    await press("Restore");
    expect(bridge.storage.restoreBackup).toHaveBeenCalledWith("b-1");
  });

  // The old page replaced every result with "Done".
  it("says what the check found", async () => {
    await ready("Check: Database check");
    await press("Check: Database check");
    expect(await screen.findByText("The database is in order")).toBeTruthy();
    bridge.storage.verifyDatabase.mockResolvedValue({ ok: false, checkedAt: "" });
    await ready("Check: Database check");
    await press("Check: Database check");
    expect(await screen.findByText("The check found a problem. Restore a backup.")).toBeTruthy();
  });

  it("does one thing at a time", async () => {
    let finish = () => {};
    bridge.storage.createBackup.mockReturnValue(new Promise((done) => (finish = () => done({ backupDir: "" }))));
    await ready("Start: Back up now");
    await press("Start: Back up now");
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Please wait…: Back up now" })).disabled).toBe(true);
    expect(button("Clear: Temporary files").disabled).toBe(true);
    await act(async () => finish());
    expect(await screen.findByText("Backup made")).toBeTruthy();
    await ready("Clear: Temporary files");
  });

  it("changes the automatic backup", async () => {
    await ready("Change: Automatic backup");
    await press("Change: Automatic backup");
    type("How often", "weekly");
    type("Backups to keep", "30");
    await press("Save");
    expect(bridge.storage.saveBackupConfig).toHaveBeenCalledWith({ automaticEnabled: true, interval: "weekly", retentionCount: 30 });
  });
});

describe("the assistant's provider in the desktop app", () => {
  beforeEach(() => {
    nav.part = "assistant";
    showSettings();
  });

  it("saves a provider and explains a refused address", async () => {
    await ready("Change: Provider");
    await press("Change: Provider");
    type("Model", "local-model");
    type(/^Compatible endpoint/, "http://192.168.0.5/v1");
    await press("Save");
    expect(screen.getByRole("alert").textContent).toContain("The address must start with https://");
    expect(bridge.ai.saveConfig).not.toHaveBeenCalled();
    type(/^Compatible endpoint/, "http://localhost:1234/v1");
    await press("Save");
    expect(bridge.ai.saveConfig).toHaveBeenCalledWith({ provider: "openai-compatible", model: "local-model", baseUrl: "http://localhost:1234/v1", temperature: 0.3, maxTokens: 1024 });
  });

  it("adds a key without ever showing it, tests it and removes it after a question", async () => {
    await ready("Add: API key");
    expect(button("Test: Connection").disabled).toBe(true);
    await press("Add: API key");
    expect(field("API key").type).toBe("password");
    type("API key", " a-test-key ");
    bridge.ai.getConfig.mockResolvedValue({ config: { provider: "openai", model: "m", baseUrl: "", temperature: 1, maxTokens: 1 }, hasApiKey: true, maskedApiKey: "…1234" });
    await press("Save");
    expect(bridge.ai.setApiKey).toHaveBeenCalledWith("a-test-key");
    expect(await screen.findByText("Kept encrypted on this computer, …1234")).toBeTruthy();

    bridge.ai.testConnection.mockResolvedValue({ ok: false, message: "Provider returned HTTP 500." });
    await ready("Test: Connection");
    await press("Test: Connection");
    expect(await screen.findByText("No connection to the provider. Provider returned HTTP 500.")).toBeTruthy();

    await ready("Remove: API key");
    await press("Remove: API key");
    expect(bridge.ai.clearApiKey).not.toHaveBeenCalled();
    await press("Remove");
    expect(bridge.ai.clearApiKey).toHaveBeenCalled();
  });
});

describe("formatBytes", () => {
  it.each([
    [0, "0 B"],
    [1023, "1,023 B"],
    [1536, "1.5 KB"],
    [5 * 1024 ** 2, "5 MB"],
    [2048 * 1024 ** 4, "2,048 TB"],
    [Number.NaN, "—"],
  ])("%s bytes", (bytes, text) => expect(formatBytes(bytes, "en-US")).toBe(text));
});
