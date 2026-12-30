import { ApiError } from "@my-day/api-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";

const answer = (status: number, body?: object) => vi.stubGlobal("fetch", () => Promise.resolve({ status, json: () => (body ? Promise.resolve(body) : Promise.reject(new Error("not JSON"))) }));
const problem = () => api.tags.list().then(() => null, (e: ApiError) => e);

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.lang = "";
});

it("tells the server the page's language, for the mails it sends", async () => {
  const fetched = vi.fn<typeof fetch>(() => Promise.resolve(new Response('{"success":true,"data":null}')));
  vi.stubGlobal("fetch", fetched);
  document.documentElement.lang = "uz";
  await api.auth.resendVerification();
  expect(new Headers(fetched.mock.calls[0]![1]!.headers).get("Accept-Language")).toBe("uz");
});

describe("errors of the server", () => {
  it.each([
    ["en", "Could not reach the server. Check the connection and try again."],
    ["ru", "Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз."],
    ["uz", "Server bilan bog'lanib bo'lmadi. Aloqani tekshirib, qayta urinib ko'ring."],
  ])("say in the page's language (%s) that there is no connection", async (lang, text) => {
    document.documentElement.lang = lang;
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    expect(await problem()).toMatchObject({ status: 0, message: text });
  });

  it("explain what can happen to any request, and keep the server's own words for the rest", async () => {
    document.documentElement.lang = "en";
    answer(429, { success: false, error: { code: "RATE_LIMITED", message: "ThrottlerException: Too Many Requests" } });
    expect((await problem())?.message).toBe("Too many attempts. Wait a minute and try again.");
    answer(502);
    expect((await problem())?.message).toBe("Something went wrong on the server. Try again a little later.");
    answer(400, { success: false, error: { code: "VALIDATION_ERROR", message: "Name is taken", details: [{ field: "name", message: "taken" }] } });
    const error = await problem();
    expect(error?.message).toBe("Name is taken");
    expect(error?.fieldError("name")).toBe("taken");
  });
});
