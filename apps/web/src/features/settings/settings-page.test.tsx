import { ApiError } from "@my-day/api-client";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUi } from "@/stores/ui";
import { qrCode } from "./qr";
import { ALEX, emulateBrowser, fakeDesktop, showSettings } from "./testing";

const nav = vi.hoisted(() => ({ part: null as string | null, replace: vi.fn() }));
const api = vi.hoisted(() => ({
  users: { updateMe: vi.fn(), sessions: vi.fn(), revokeSession: vi.fn(), revokeOtherSessions: vi.fn(), changePassword: vi.fn(), exportData: vi.fn(), deleteMe: vi.fn() },
  auth: { me: vi.fn(), resendVerification: vi.fn(), totpStatus: vi.fn(), sudo: vi.fn(), setupTotp: vi.fn(), confirmTotp: vi.fn(), disableTotp: vi.fn() },
  push: { subscriptions: vi.fn(), vapidPublicKey: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn() },
  ai: { config: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: nav.replace }), useSearchParams: () => new URLSearchParams(nav.part ? { part: nav.part } : {}) }));
vi.mock("@/lib/api", () => ({ api }));

const open = (part: string | null, me = ALEX) => {
  nav.part = part;
  return showSettings(me);
};
const press = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
// A dialog is often called like its only field.
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label, { selector: "input" }), { target: { value } });
const refused = (status: number, message = "Server text") => new ApiError(status, "X", message);
const session = (over: object) => ({ id: "s", userAgent: null, ipAddress: null, createdAt: "2026-12-20T10:00:00.000Z", expiresAt: "2099-01-01T00:00:00.000Z", revokedAt: null, current: false, ...over });

beforeEach(() => {
  emulateBrowser();
  api.auth.me.mockResolvedValue(ALEX);
  api.auth.totpStatus.mockResolvedValue({ enabled: false });
  api.auth.sudo.mockResolvedValue({});
  api.users.sessions.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  delete window.myDayDesktop;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("Settings", () => {
  it("shows the parts beside the first one on a computer", () => {
    open(null);
    const parts = within(screen.getByRole("navigation", { name: "Settings" })).getAllByRole("link");
    expect(parts.map((p) => p.textContent)).toEqual(["Profile", "Appearance", "Notifications", "Security", "Data and backup", "Assistant provider", "Legal", "Delete account"]);
    expect(parts[0]!.getAttribute("aria-current")).toBe("page");
    expect(screen.getByText("alex@example.com")).toBeTruthy();
  });

  it("shows only the list of parts on a phone, and a way back from each", () => {
    emulateBrowser(false);
    open(null);
    expect(screen.getByRole("link", { name: "Security" }).getAttribute("href")).toBe("/settings?part=security");
    expect(screen.queryByText("alex@example.com")).toBeNull();
    cleanup();

    open("profile");
    expect(screen.getByRole("heading", { level: 1, name: "Profile" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "All settings" }).getAttribute("href")).toBe("/settings");
    expect(screen.queryByRole("link", { name: "Security" })).toBeNull();
  });

  describe("profile", () => {
    it("saves a new name and shows it at once", async () => {
      api.users.updateMe.mockResolvedValue({ ...ALEX, name: "Alex B" });
      open("profile");
      await press("Change: Name");
      type("Name", "  Alex B ");
      await press("Save");
      expect(api.users.updateMe).toHaveBeenCalledWith({ name: "Alex B" });
      expect(await screen.findByText("Alex B")).toBeTruthy();
    });

    it("refuses a time zone that does not exist, and reloads the days after a real one", async () => {
      api.users.updateMe.mockResolvedValue({ ...ALEX, timezone: "Europe/London" });
      const { client } = open("profile");
      const refreshed = vi.spyOn(client, "invalidateQueries");
      await press("Change: Time zone");
      type("Time zone", "Tashkent time");
      await press("Save");
      expect(screen.getByRole("alert").textContent).toContain("Choose a time zone from the list");
      expect(api.users.updateMe).not.toHaveBeenCalled();

      type("Time zone", "Europe/London");
      await press("Save");
      expect(api.users.updateMe).toHaveBeenCalledWith({ timezone: "Europe/London" });
      expect(refreshed).toHaveBeenCalledWith();
    });

    describe("while the email is not confirmed", () => {
      const NEW = { ...ALEX, emailVerified: false };
      const SEND = "Send a new link: Email address";
      beforeEach(() => void api.auth.me.mockResolvedValue(NEW));

      it("offers a new link and says where it went", async () => {
        api.auth.resendVerification.mockResolvedValue({ message: "ok" });
        open("profile", NEW);
        expect(screen.getByText(/^Not confirmed yet/)).toBeTruthy();
        await press(SEND);
        expect(api.auth.resendVerification).toHaveBeenCalledTimes(1);
        expect(await screen.findByText(/^We sent a new link to alex@example.com/)).toBeTruthy();
        expect(screen.getAllByText(/alex@example.com/)).toHaveLength(1);
      });

      it("says why it could not be sent", async () => {
        api.auth.resendVerification.mockRejectedValue(refused(429, "Too many attempts."));
        open("profile", NEW);
        await press(SEND);
        expect(await screen.findByText("Too many attempts.")).toBeTruthy();
        expect(screen.queryByText(/^We sent a new link/)).toBeNull();
      });

      it("notices that it was confirmed on another device", async () => {
        api.auth.resendVerification.mockRejectedValue(refused(409, "Email is already verified"));
        open("profile", NEW);
        api.auth.me.mockResolvedValue(ALEX);
        await press(SEND);
        await waitFor(() => expect(screen.queryByText(/^Not confirmed yet/)).toBeNull());
        expect(screen.queryByText("Email is already verified")).toBeNull();
      });

      it.each([
        ["once it is confirmed", ALEX, false],
        ["when an older server does not say it", { ...ALEX, emailVerified: undefined } as never, false],
        ["in the desktop app, which cannot send email", NEW, true],
      ])("offers nothing %s", (_, me, desktop) => {
        if (desktop) fakeDesktop();
        open("profile", me);
        expect(screen.getByText("alex@example.com")).toBeTruthy();
        expect(screen.queryByRole("button", { name: SEND })).toBeNull();
        expect(screen.queryByText(/^Not confirmed yet/)).toBeNull();
      });
    });
  });

  it("changes theme, accent and the moving background", async () => {
    useUi.setState({ theme: "midnight", accent: "none", sceneMoves: true });
    open("appearance");
    expect(screen.getByRole("button", { name: "Midnight" }).getAttribute("aria-pressed")).toBe("true");
    await press("Cream");
    await press("Ocean");
    fireEvent.click(screen.getByRole("switch", { name: "Moving background" }));
    expect(useUi.getState()).toMatchObject({ theme: "cream", accent: "ocean", sceneMoves: false });
    expect(document.documentElement.dataset).toMatchObject({ theme: "cream", accent: "ocean", scene: "still" });
  });

  describe("notifications", () => {
    const own = { endpoint: "https://push.example/this", unsubscribe: vi.fn(), toJSON: () => ({ keys: { p256dh: "p", auth: "a" } }) };
    function browser(subscription: object | null, permission = "granted") {
      const pushManager = { getSubscription: () => Promise.resolve(subscription), subscribe: () => Promise.resolve(own) };
      vi.stubGlobal("PushManager", class {});
      vi.stubGlobal("Notification", { requestPermission: () => Promise.resolve(permission) });
      vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { serviceWorker: { getRegistration: () => Promise.resolve({ pushManager }), register: () => Promise.resolve({ pushManager }) } }));
      api.push.vapidPublicKey.mockResolvedValue({ publicKey: "AAAA" });
    }

    it("says so when the browser cannot show any", () => {
      open("notifications");
      expect(screen.getByText("This browser cannot show notifications.")).toBeTruthy();
    });

    it("does not take another device for this one", async () => {
      browser(null);
      api.push.subscriptions.mockResolvedValue([{ id: "p-1", endpoint: "https://push.example/other" }]);
      open("notifications");
      expect(await screen.findByRole("button", { name: "Turn on: Notifications on this device" })).toBeTruthy();
      expect(screen.getByText(/^Off\./)).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Turn off/ })).toBeNull();
    });

    it("turns off the notifications of this device only", async () => {
      browser(own);
      api.push.subscriptions.mockResolvedValue([{ id: "p-1", endpoint: "https://push.example/other" }, { id: "p-2", endpoint: own.endpoint }]);
      open("notifications");
      fireEvent.click(await screen.findByRole("button", { name: "Turn off: Notifications on this device" }));
      await waitFor(() => expect(api.push.unsubscribe).toHaveBeenCalledWith("p-2"));
      expect(api.push.unsubscribe).toHaveBeenCalledTimes(1);
    });

    it("explains a blocked permission and a server without notifications in the person's language", async () => {
      browser(null, "denied");
      open("notifications");
      fireEvent.click(await screen.findByRole("button", { name: /^Turn on/ }));
      expect(await screen.findByText(/^Notifications are blocked for this site/)).toBeTruthy();

      api.push.vapidPublicKey.mockRejectedValue(refused(503));
      fireEvent.click(await screen.findByRole("button", { name: /^Turn on/ }));
      expect(await screen.findByText("Notifications are not set up on this server yet.")).toBeTruthy();
      expect(api.push.subscribe).not.toHaveBeenCalled();
    });
  });

  describe("security", () => {
    it("changes the password and says in the form when the current one is wrong", async () => {
      api.users.changePassword.mockRejectedValueOnce(refused(401, "Current password is incorrect"));
      open("security");
      await press("Change: Password");
      type("Current password", "old one");
      type("New password", "too short");
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
      type("New password", "long enough 1");
      await press("Save");
      expect((await screen.findByRole("alert")).textContent).toBe("This password is not right.");

      api.users.changePassword.mockResolvedValue(null);
      type("Current password", "right one");
      expect(screen.queryByRole("alert")).toBeNull();
      await press("Save");
      expect(api.users.changePassword).toHaveBeenLastCalledWith({ currentPassword: "right one", newPassword: "long enough 1" });
      expect(await screen.findByText("Password changed")).toBeTruthy();
    });

    it("lists only the devices that are signed in, this one first", async () => {
      api.users.sessions.mockResolvedValue([
        session({ id: "ended", userAgent: "Firefox, Linux", revokedAt: "2026-12-21T10:00:00.000Z" }),
        session({ id: "expired", userAgent: "Safari, macOS", expiresAt: "2026-01-01T00:00:00.000Z" }),
        session({ id: "phone", userAgent: "Chrome, Android" }),
        session({ id: "here", userAgent: "Chrome, Windows", current: true }),
      ]);
      open("security");
      await screen.findByText("Chrome, Windows");
      expect(screen.getAllByText(/Chrome|Firefox|Safari/).map((e) => e.textContent)).toEqual(["Chrome, Windows", "Chrome, Android"]);
      expect(screen.getByText(/^This device, signed in/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Sign out: Chrome, Windows" })).toBeNull();

      await press("Sign out: Chrome, Android");
      expect(api.users.revokeSession).toHaveBeenCalledWith("phone");
      await press("Sign out everywhere else");
      expect(api.users.revokeOtherSessions).toHaveBeenCalled();
    });

    it("tells sign-ins without a device name apart by their date", async () => {
      api.users.sessions.mockResolvedValue([session({ id: "here", current: true }), session({ id: "other", createdAt: "2026-12-21T10:00:00.000Z" })]);
      open("security");
      expect(await screen.findByText("This device")).toBeTruthy();
      expect(screen.getByText("Unknown device")).toBeTruthy();
      expect(screen.getByRole("button", { name: /^Sign out: Unknown device, Dec 21, 2026/ })).toBeTruthy();
    });

    it("turns two-step sign-in on and does not let go of the codes before they are saved", async () => {
      api.auth.setupTotp.mockResolvedValue({ secret: "ABCDEFGHIJ", otpauthUri: "otpauth://totp/x" });
      api.auth.confirmTotp.mockRejectedValueOnce(refused(401)).mockResolvedValue({ enabled: true, backupCodes: ["1111-aaaa", "2222-bbbb"] });
      open("security");
      fireEvent.click(await screen.findByRole("button", { name: "Turn on: Two-step sign-in" }));
      type("Password (if you have one)", "my password");
      await press("Continue");
      expect(api.auth.sudo).toHaveBeenCalledWith({ password: "my password" });
      expect(await screen.findByText("ABCD EFGH IJ")).toBeTruthy();
      // Drawn here, square by square: a picture from an address would show the key to whoever serves it.
      const code = screen.getByRole("img", { name: "QR code with the key" });
      expect(code.tagName).toBe("svg");
      expect(code.querySelector("path")!.getAttribute("d")!.match(/M/g)).toHaveLength(qrCode("otpauth://totp/x")!.flat().filter(Boolean).length);

      type("6-digit code", "000 000");
      await press("Turn on");
      expect(api.auth.confirmTotp).toHaveBeenCalledWith({ code: "000000" });
      expect((await screen.findByRole("alert")).textContent).toContain("This code is not right");
      type("6-digit code", "123456");
      await press("Turn on");
      expect(await screen.findByText("2222-bbbb")).toBeTruthy();

      const dialog = screen.getByText("2222-bbbb").closest("dialog")!;
      expect(within(dialog).queryByRole("button", { name: "Close" })).toBeNull();
      fireEvent(dialog, new Event("cancel", { cancelable: true }));
      fireEvent.mouseDown(dialog);
      expect(dialog.dataset.closing).toBeUndefined();
      await press("I have saved them");
      expect(dialog.dataset.closing).toBe("true");
    });

    it("starts at the top of the step, although the cursor waits in the field below the code", async () => {
      api.auth.setupTotp.mockResolvedValue({ secret: "ABCDEFGHIJ", otpauthUri: "otpauth://totp/x" });
      open("security");
      fireEvent.click(await screen.findByRole("button", { name: "Turn on: Two-step sign-in" }));
      const focus = vi.spyOn(HTMLElement.prototype, "focus");
      await press("Continue");
      expect(document.activeElement).toBe(await screen.findByLabelText("6-digit code"));
      // On a small phone the browser would scroll past the title and the hint otherwise.
      expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
      focus.mockRestore();
    });

    it("still shows the key when its address is too long for a QR code", async () => {
      api.auth.setupTotp.mockResolvedValue({ secret: "ABCDEFGHIJ", otpauthUri: `otpauth://totp/${"x".repeat(1000)}` });
      open("security");
      fireEvent.click(await screen.findByRole("button", { name: "Turn on: Two-step sign-in" }));
      await press("Continue");
      expect(await screen.findByText("ABCD EFGH IJ")).toBeTruthy();
      expect(screen.queryByRole("img")).toBeNull();
    });

    it("asks who it is when nothing was entered", async () => {
      api.auth.setupTotp.mockRejectedValue(refused(403, "Step-up verification required"));
      open("security");
      fireEvent.click(await screen.findByRole("button", { name: "Turn on: Two-step sign-in" }));
      await press("Continue");
      expect((await screen.findByRole("alert")).textContent).toContain("Confirm that it is you");
      expect(api.auth.sudo).not.toHaveBeenCalled();

      api.auth.setupTotp.mockRejectedValue(refused(503));
      await press("Continue");
      expect(await screen.findByText("Two-step sign-in is not set up on this server yet.")).toBeTruthy();
    });

    it("turns two-step sign-in off with the password and a code", async () => {
      api.auth.totpStatus.mockResolvedValue({ enabled: true });
      api.auth.sudo.mockRejectedValueOnce(refused(401)).mockResolvedValue({});
      api.auth.disableTotp.mockResolvedValue({ enabled: false });
      open("security");
      fireEvent.click(await screen.findByRole("button", { name: "Turn off: Two-step sign-in" }));
      type("Password (if you have one)", "wrong");
      type("Code from the app or a backup code", "123456");
      await press("Turn off");
      expect((await screen.findByRole("alert")).textContent).toBe("This password is not right.");
      expect(api.auth.disableTotp).not.toHaveBeenCalled();
      type("Password (if you have one)", "right");
      await press("Turn off");
      expect(api.auth.disableTotp).toHaveBeenCalledWith({ code: "123456", password: "right" });
      expect(await screen.findByText("Two-step sign-in is off")).toBeTruthy();
    });
  });

  it("saves everything of the account as one file", async () => {
    api.users.exportData.mockResolvedValue({ exportedAt: "2026-12-27", user: ALEX });
    const made = vi.fn<(blob: Blob) => string>(() => "blob:1");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: made, revokeObjectURL: vi.fn() }));
    const saved = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("my-day-export.json");
    });
    open("data");
    expect(screen.queryByText("Backups")).toBeNull();
    await press("Export: Export my data");
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect(JSON.parse(await made.mock.calls[0]![0].text())).toMatchObject({ user: { name: "Alex" } });
  });

  it.each([
    [{ configured: false, provider: "openai-compatible", model: "gpt-4o-mini", baseUrl: "" }, "Not set up"],
    [{ configured: true, provider: "openai-compatible", model: "gpt-4o-mini", baseUrl: "" }, "gpt-4o-mini"],
  ])("tells which provider the server uses", async (config, text) => {
    api.ai.config.mockResolvedValue(config);
    open("assistant");
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Change|Add/ })).toBeNull();
  });

  it("leads to both legal pages", () => {
    open("legal");
    expect(screen.getByRole("link", { name: "Open: Privacy Policy" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByRole("link", { name: "Open: Terms of Use" }).getAttribute("href")).toBe("/terms");
  });

  describe("deleting the account", () => {
    const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "Delete my account" });

    it("needs the password or the word", async () => {
      open("delete");
      await press("Delete");
      expect(button().disabled).toBe(true);
      type(/^Type DELETE/, "delete");
      expect(button().disabled).toBe(true);
      type(/^Type DELETE/, "DELETE");
      expect(button().disabled).toBe(false);

      api.users.deleteMe.mockRejectedValue(refused(400, "Password confirmation is required"));
      await press("Delete my account");
      expect(api.users.deleteMe).toHaveBeenCalledWith({ confirm: "DELETE" });
      expect((await screen.findByRole("alert")).textContent).toBe("Enter your password first.");
      expect(nav.replace).not.toHaveBeenCalled();
    });

    it("leaves nothing of the person behind", async () => {
      api.auth.sudo.mockRejectedValueOnce(refused(401)).mockResolvedValue({});
      api.users.deleteMe.mockResolvedValue(null);
      const { client } = open("delete");
      await press("Delete");
      type(/^Password/, "wrong");
      await press("Delete my account");
      expect((await screen.findByRole("alert")).textContent).toBe("This password is not right.");
      expect(api.users.deleteMe).not.toHaveBeenCalled();

      type(/^Password/, "right");
      await press("Delete my account");
      await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/login"));
      expect(api.users.deleteMe).toHaveBeenCalledWith({ password: "right" });
      expect(client.getQueryData(["me"])).toBeUndefined();
    });
  });
});
