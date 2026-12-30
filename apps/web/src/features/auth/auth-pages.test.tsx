import { ApiError } from "@my-day/api-client";
import type { User } from "@my-day/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, type ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ForgotPasswordRoute from "@/app/forgot-password/page";
import LoginRoute from "@/app/login/page";
import ResetPasswordRoute from "@/app/reset-password/page";
import VerifyEmailRoute from "@/app/verify-email/page";
import { I18nProvider } from "@/lib/i18n";

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
const auth = vi.hoisted(() => ({
  login: vi.fn(),
  loginTotp: vi.fn(),
  register: vi.fn(),
  google: vi.fn(),
  forgotPassword: vi.fn(),
  verifyResetToken: vi.fn(),
  resetPassword: vi.fn(),
  verifyEmail: vi.fn(),
  resendVerification: vi.fn(),
  me: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("@/lib/api", () => ({ api: { auth } }));

const ALEX = { id: "u-1", name: "Alex", email: "alex@example.com", emailVerified: false, timezone: "Asia/Tashkent" } as User;
const refused = (status: number, message = "Server text") => new ApiError(status, "X", message);
const offline = new ApiError(0, "NETWORK_ERROR", "No connection.");

function show(Page: ComponentType, address = "/") {
  window.history.replaceState(null, "", address);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en">
          <Page />
        </I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
  return client;
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { selector: "input" }), { target: { value } });
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  // Nobody is signed in, unless a test says so.
  auth.me.mockRejectedValue(refused(401, "Authentication required"));
});
afterEach(() => {
  cleanup();
  delete window.myDayDesktop;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("Sign in", () => {
  it("opens the app", async () => {
    auth.login.mockResolvedValue({ user: ALEX });
    const client = show(LoginRoute);
    type("Email address", " alex@example.com ");
    type("Password", "correct horse");
    await press("Sign in");
    expect(auth.login).toHaveBeenCalledWith({ email: "alex@example.com", password: "correct horse" });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/"));
    expect(client.getQueryData(["me"])).toEqual(ALEX);
  });

  it("explains a wrong password in the language of the page", async () => {
    auth.login.mockRejectedValue(refused(401, "Invalid email or password"));
    show(LoginRoute);
    type("Email address", "alex@example.com");
    type("Password", "wrong");
    await press("Sign in");
    expect((await screen.findByRole("alert")).textContent).toBe("Email or password is not right.");
    type("Password", "wrong again");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the words of the app for a lost connection", async () => {
    auth.login.mockRejectedValue(offline);
    show(LoginRoute);
    type("Email address", "alex@example.com");
    type("Password", "correct horse");
    await press("Sign in");
    expect((await screen.findByRole("alert")).textContent).toBe("No connection.");
  });

  it("checks the address before anything is sent", async () => {
    show(LoginRoute);
    type("Email address", "alex");
    await press("Sign in");
    expect(screen.getByText("Check the email address.")).toBeTruthy();
    expect(screen.getByText("Enter your password first.")).toBeTruthy();
    expect(auth.login).not.toHaveBeenCalled();
  });

  it("asks an account with two steps for its code", async () => {
    auth.login.mockResolvedValue({ requiresTotp: true, challengeId: "c-1", challengeToken: "secret" });
    auth.loginTotp.mockRejectedValueOnce(refused(401, "Invalid verification code")).mockResolvedValue({ user: ALEX });
    show(LoginRoute);
    type("Email address", "alex@example.com");
    type("Password", "correct horse");
    await press("Sign in");
    expect(await screen.findByRole("heading", { name: "Confirm sign-in" })).toBeTruthy();
    expect(nav.replace).not.toHaveBeenCalled();

    type("Verification code", " 123456 ");
    await press("Verify");
    expect(auth.loginTotp).toHaveBeenCalledWith({ challengeId: "c-1", challengeToken: "secret", code: "123456" });
    expect((await screen.findByRole("alert")).textContent).toContain("This code is not right");
    type("Verification code", "654321");
    await press("Verify");
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/"));
  });

  it("leads back to the confirmation page while there is something to confirm, and to no other address", async () => {
    for (const [address, emailVerified, goal] of [
      ["/login?next=verify-email", false, "/verify-email"],
      ["/login?next=verify-email", true, "/"],
      ["/login?next=https://example.org/", false, "/"],
      ["/login?next=//example.org", false, "/"],
    ] as const) {
      auth.login.mockResolvedValue({ user: { ...ALEX, emailVerified } });
      show(LoginRoute, address);
      type("Email address", "alex@example.com");
      type("Password", "correct horse");
      await press("Sign in");
      await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith(goal));
      cleanup();
    }
  });

  it("goes back from the code to the form", async () => {
    auth.login.mockResolvedValue({ requiresTotp: true, challengeId: "c-1", challengeToken: "secret" });
    show(LoginRoute);
    type("Email address", "alex@example.com");
    type("Password", "correct horse");
    await press("Sign in");
    await screen.findByRole("heading", { name: "Confirm sign-in" });
    await press("Back to sign in");
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeTruthy();
  });
});

describe("Create an account", () => {
  const fill = () => {
    type("Full name", " Alex ");
    type("Email address", "alex@example.com");
    type("Password", "Str0ng!Passw0rd9");
    type("Confirm password", "Str0ng!Passw0rd9");
    fireEvent.click(screen.getByRole("checkbox"));
  };

  it("sends the time zone and gives the same answer for every address", async () => {
    auth.register.mockResolvedValue({ message: "ok" });
    show(LoginRoute);
    await press("Sign up");
    fill();
    await press("Create account");
    expect(auth.register).toHaveBeenCalledWith({
      name: "Alex",
      email: "alex@example.com",
      password: "Str0ng!Passw0rd9",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    expect((await screen.findByRole("status")).textContent).toContain("we sent a confirmation link");
    expect(nav.replace).not.toHaveBeenCalled();

    // A slip in the address can be corrected without typing everything again.
    await press("Try a different email");
    expect(screen.getByLabelText<HTMLInputElement>("Full name").value).toBe(" Alex ");
  });

  it("does not send what the server would refuse", async () => {
    show(LoginRoute);
    await press("Sign up");
    fill();
    type("Full name", " ");
    type("Password", "short");
    type("Confirm password", "short");
    await press("Create account");
    expect(screen.getByText("Enter your name.")).toBeTruthy();
    expect(screen.getAllByRole("alert").map((e) => e.textContent)).toContain("At least 10 characters. Letters, digits and symbols make it stronger.");
    expect(auth.register).not.toHaveBeenCalled();
  });

  it("needs equal passwords and the accepted terms", async () => {
    show(LoginRoute);
    await press("Sign up");
    fill();
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Create account" });
    expect(button.disabled).toBe(false);
    type("Confirm password", "Str0ng!Passw0rd8");
    expect(screen.getByText("Passwords do not match")).toBeTruthy();
    expect(button.disabled).toBe(true);
    type("Confirm password", "Str0ng!Passw0rd9");
    fireEvent.click(screen.getByRole("checkbox"));
    expect(button.disabled).toBe(true);
  });

  it("goes on with signing in where no email can be sent", async () => {
    window.myDayDesktop = { isDesktop: true } as typeof window.myDayDesktop;
    auth.register.mockResolvedValue({ message: "ok" });
    show(LoginRoute);
    await press("Sign up");
    fill();
    await press("Create account");
    expect((await screen.findByRole("status")).textContent).toContain("Account created in the local database");
    expect(screen.getByLabelText<HTMLInputElement>("Email address").value).toBe("alex@example.com");
    expect(screen.getByLabelText<HTMLInputElement>("Password", { selector: "input" }).value).toBe("Str0ng!Passw0rd9");
  });
});

describe("Forgotten password", () => {
  it("does not promise an email that nobody could send", async () => {
    auth.forgotPassword.mockRejectedValueOnce(offline).mockResolvedValue({ message: "ok" });
    show(ForgotPasswordRoute);
    type("Email address", "alex@example.com");
    await press("Send reset link");
    expect((await screen.findByRole("alert")).textContent).toBe("No connection.");
    expect(screen.queryByText("Check your email")).toBeNull();

    await press("Send reset link");
    expect((await screen.findByRole("status")).textContent).toContain("If an account exists for alex@example.com");
    await press("Try a different email");
    expect(screen.getByLabelText<HTMLInputElement>("Email address").value).toBe("");
  });
});

describe("New password", () => {
  it("accepts no password that the server would refuse", async () => {
    auth.verifyResetToken.mockResolvedValue({ valid: true });
    auth.resetPassword.mockResolvedValue({ message: "ok" });
    show(ResetPasswordRoute, "/reset-password#token=abc");
    await screen.findByLabelText("New password", { selector: "input" });
    expect(window.location.hash).toBe("");
    type("New password", "Str0ng!P9");
    type("Confirm new password", "Str0ng!P9");
    expect(screen.getByText("Very weak")).toBeTruthy();
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Set new password" });
    expect(button.disabled).toBe(true);

    type("New password", "simple words");
    type("Confirm new password", "simple words");
    expect(button.disabled).toBe(false);
    await press("Set new password");
    expect(auth.resetPassword).toHaveBeenCalledWith({ token: "abc", password: "simple words" });
    expect(await screen.findByText("Password updated")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Continue to sign in" }).getAttribute("href")).toBe("/login");
  });

  it("offers a new link when this one is used up", async () => {
    auth.verifyResetToken.mockResolvedValue({ valid: true });
    auth.resetPassword.mockRejectedValue(refused(400, "Password reset token is invalid, expired, or already used"));
    show(ResetPasswordRoute, "/reset-password#token=abc");
    await screen.findByLabelText("New password", { selector: "input" });
    type("New password", "simple words");
    type("Confirm new password", "simple words");
    await press("Set new password");
    expect(await screen.findByText("Link is invalid or expired")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Request a new link" }).getAttribute("href")).toBe("/forgot-password");
  });

  it("says that a link without a token is not valid", async () => {
    show(ResetPasswordRoute, "/reset-password");
    expect(await screen.findByText("Link is invalid or expired")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Set new password" })).toBeTruthy();
    expect(auth.verifyResetToken).not.toHaveBeenCalled();
  });

  it("does not blame the link for a lost connection", async () => {
    auth.verifyResetToken.mockRejectedValueOnce(offline).mockResolvedValue({ valid: true });
    show(ResetPasswordRoute, "/reset-password#token=abc");
    expect(await screen.findByText("No connection.")).toBeTruthy();
    expect(screen.queryByText("Link is invalid or expired")).toBeNull();
    await press("Retry");
    expect(await screen.findByLabelText("New password", { selector: "input" })).toBeTruthy();
  });
});

describe("Email confirmation", () => {
  it("confirms the address once", async () => {
    auth.verifyEmail.mockResolvedValue({ message: "ok" });
    show(VerifyEmailRoute, "/verify-email#token=abc");
    expect(await screen.findByText("Email verified")).toBeTruthy();
    expect(auth.verifyEmail.mock.calls).toEqual([["abc"]]);
    expect(screen.getByRole("link", { name: "Continue to sign in" }).getAttribute("href")).toBe("/login");
  });

  it("leads into the app when the person is signed in", async () => {
    auth.verifyEmail.mockResolvedValue({ message: "ok" });
    auth.me.mockResolvedValue({ ...ALEX, emailVerified: true });
    show(VerifyEmailRoute, "/verify-email#token=abc");
    expect((await screen.findByRole("link", { name: "Open My Day" })).getAttribute("href")).toBe("/");
    expect(screen.queryByRole("link", { name: /sign in/i })).toBeNull();
  });

  it("explains a used or broken link in the language of the page and asks to sign in for a new one", async () => {
    auth.verifyEmail.mockRejectedValue(refused(400, "Email verification token is invalid or expired"));
    for (const address of ["/verify-email?token=old", "/verify-email"]) {
      show(VerifyEmailRoute, address);
      expect((await screen.findByRole("alert")).textContent).toContain("This link was already used or has expired. Sign in");
      expect(screen.getByRole("link", { name: "Continue to sign in" }).getAttribute("href")).toBe("/login?next=verify-email");
      expect(screen.queryByRole("button", { name: "Send a new link" })).toBeNull();
      cleanup();
    }
  });

  describe("for a signed-in person whose link has expired", () => {
    beforeEach(() => {
      auth.verifyEmail.mockRejectedValue(refused(400, "Email verification token is invalid or expired"));
      auth.me.mockResolvedValue(ALEX);
    });

    it("sends a new one and says where", async () => {
      auth.resendVerification.mockResolvedValue({ message: "ok" });
      show(VerifyEmailRoute, "/verify-email#token=old");
      expect((await screen.findByRole("alert")).textContent).toContain("alex@example.com");
      expect(auth.resendVerification).not.toHaveBeenCalled();
      await press("Send a new link");
      expect((await screen.findByRole("status")).textContent).toContain("We sent a new link to alex@example.com");
      expect(auth.resendVerification).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("button", { name: "Send a new link" })).toBeNull();
    });

    it("says why it could not be sent and lets the person try again", async () => {
      auth.resendVerification.mockRejectedValueOnce(refused(429, "Too many attempts.")).mockResolvedValue({ message: "ok" });
      show(VerifyEmailRoute, "/verify-email#token=old");
      fireEvent.click(await screen.findByRole("button", { name: "Send a new link" }));
      expect(await screen.findByText("Too many attempts.")).toBeTruthy();
      await press("Send a new link");
      expect(await screen.findByText(/^We sent a new link/)).toBeTruthy();
    });

    it("asks to sign in again when the session has ended meanwhile", async () => {
      auth.resendVerification.mockRejectedValue(refused(401, "Invalid or expired session"));
      show(VerifyEmailRoute, "/verify-email#token=old");
      const send = await screen.findByRole("button", { name: "Send a new link" });
      auth.me.mockRejectedValue(refused(401, "Authentication required"));
      fireEvent.click(send);
      expect(await screen.findByRole("link", { name: "Continue to sign in" })).toBeTruthy();
    });

    it("takes the new link when it is opened in the same tab", async () => {
      const client = show(VerifyEmailRoute, "/verify-email#token=old");
      client.setQueryDefaults(["me"], { staleTime: 60_000 });
      await screen.findByRole("button", { name: "Send a new link" });
      auth.verifyEmail.mockResolvedValue({ message: "ok" });
      auth.me.mockResolvedValue({ ...ALEX, emailVerified: true });
      // Only the part after the # changes, so the browser does not load the page again.
      act(() => void (window.location.hash = "#token=new"));
      expect(await screen.findByText("Email verified")).toBeTruthy();
      expect(auth.verifyEmail).toHaveBeenLastCalledWith("new");
      expect(window.location.hash).toBe("");
      // The rest of the app must not go on believing that it is not confirmed.
      await waitFor(() => expect(client.getQueryData(["me"])).toMatchObject({ emailVerified: true }));
    });

    it("sends nothing when the address was confirmed before", async () => {
      auth.me.mockResolvedValue({ ...ALEX, emailVerified: true });
      show(VerifyEmailRoute, "/verify-email#token=old");
      expect(await screen.findByText("Email verified")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Open My Day" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Send a new link" })).toBeNull();
    });

    it("notices that it was confirmed on another device", async () => {
      auth.resendVerification.mockRejectedValue(refused(409, "Email is already verified"));
      show(VerifyEmailRoute, "/verify-email#token=old");
      const send = await screen.findByRole("button", { name: "Send a new link" });
      auth.me.mockResolvedValue({ ...ALEX, emailVerified: true });
      fireEvent.click(send);
      expect(await screen.findByText("Email verified")).toBeTruthy();
    });
  });

  it("can try again after a lost connection", async () => {
    auth.verifyEmail.mockRejectedValueOnce(offline).mockResolvedValue({ message: "ok" });
    show(VerifyEmailRoute, "/verify-email#token=abc");
    expect(await screen.findByText("No connection.")).toBeTruthy();
    await press("Retry");
    expect(await screen.findByText("Email verified")).toBeTruthy();
  });
});
