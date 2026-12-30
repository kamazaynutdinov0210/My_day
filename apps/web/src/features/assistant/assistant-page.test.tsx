import type { AIChatResponse } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { AssistantPage } from "./assistant-page";
import { clearConversation, useConversation } from "./conversation";

const push = vi.hoisted(() => vi.fn());
const chat = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/api", () => ({
  api: {
    ai: { chat, confirm },
    auth: { me: () => Promise.resolve({ id: "u-1", timezone: "Asia/Tashkent" }) },
  },
}));

const EVENT: AIChatResponse = {
  conversationId: "c-1",
  reply: "I prepared a proposed action. Please confirm to apply it.",
  notice: "local",
  proposedAction: {
    type: "create_calendar_event",
    input: { title: "Project review", description: "Bring the numbers", startAt: "2026-12-27T05:00:00.000Z", endAt: "2026-12-27T06:00:00.000Z" },
  },
};
const answer = (over: Partial<AIChatResponse> = {}): AIChatResponse => ({ conversationId: "c-1", reply: "Hello there, Alex", proposedAction: null, ...over });

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const refreshed = vi.spyOn(client, "invalidateQueries");
  const page = render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <ToastProvider>
          <AssistantPage />
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { ...page, refreshed };
}
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Message");
async function say(text: string) {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
}

beforeEach(() => {
  clearConversation();
  useUi.setState({ request: null });
  // Less motion: answers appear whole.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("AssistantPage", () => {
  it("fills the box with an example, but does not send it", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Add a task: weekly report" }));
    expect(box().value).toBe("Add a task: weekly report");
    expect(chat).not.toHaveBeenCalled();
  });

  it("sends with Enter and keeps Shift+Enter and unfinished input for the text", async () => {
    chat.mockResolvedValue(answer());
    show();
    fireEvent.change(box(), { target: { value: "  hello  " } });
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    expect(chat).not.toHaveBeenCalled();

    await say("  hello  ");
    expect(chat).toHaveBeenCalledWith({ message: "hello", conversationId: undefined });
    expect(box().value).toBe("");
    expect(await screen.findByText("Hello there, Alex")).toBeTruthy();

    await say("and then?");
    expect(chat).toHaveBeenLastCalledWith({ message: "and then?", conversationId: "c-1" });
  });

  it("says what it is doing while the answer is on its way", async () => {
    let done!: (value: AIChatResponse) => void;
    chat.mockReturnValue(new Promise((resolve) => (done = resolve)));
    show();
    await say("hello");
    expect(screen.getByRole("status").textContent).toContain("Thinking");
    fireEvent.change(box(), { target: { value: "one more" } });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled).toBe(true);
    await act(async () => done(answer()));
    expect(screen.queryByText("Thinking…")).toBeNull();
  });

  it("shows what would be added and saves only after the click", async () => {
    chat.mockResolvedValue(EVENT);
    confirm.mockResolvedValue({ id: "e-1" });
    const { refreshed } = show();
    await say("Meeting tomorrow at 10: project review");

    const card = await screen.findByRole("region", { name: "Create event: Project review" });
    // The server's fixed English sentence is replaced by the text of the app.
    expect(screen.getByText("Here is what I would add. Nothing is saved until you confirm.")).toBeTruthy();
    expect(within(card).getByText("Project review")).toBeTruthy();
    expect(within(card).getByText("Bring the numbers")).toBeTruthy();
    expect(card.textContent).toMatch(/Sunday, December 27, 10:00.*11:00/);
    expect(confirm).not.toHaveBeenCalled();

    fireEvent.click(within(card).getByRole("button", { name: "Add to calendar" }));
    expect(await within(card).findByText("Added")).toBeTruthy();
    expect(confirm).toHaveBeenCalledWith({ action: EVENT.proposedAction, confirmed: true });
    expect(refreshed).toHaveBeenCalledWith({ queryKey: ["calendar-events"] });
    expect(within(card).queryByRole("button", { name: "Add to calendar" })).toBeNull();

    fireEvent.click(within(card).getByRole("button", { name: "Open" }));
    expect(useUi.getState().request).toEqual({ href: "/calendar", open: "e-1", at: "2026-12-27T05:00:00.000Z" });
    expect(push).toHaveBeenCalledWith("/calendar");
  });

  it("adds nothing when the person says no", async () => {
    chat.mockResolvedValue(EVENT);
    show();
    await say("Meeting tomorrow at 10");
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.getByText("Not added")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("keeps the offer when saving fails", async () => {
    chat.mockResolvedValue(EVENT);
    confirm.mockRejectedValue(new Error("No connection"));
    show();
    await say("Meeting tomorrow at 10");
    fireEvent.click(await screen.findByRole("button", { name: "Add to calendar" }));
    expect(await screen.findByText("Could not add it")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add to calendar" }).disabled).toBe(false));
  });

  it.each([
    [{ type: "create_task", input: { title: "Report", priority: "HIGH", dueDate: "2026-12-27T18:59:00.000Z" } }, /Due: Sunday, December 27, Priority: High/],
    [{ type: "create_reminder", input: { title: "Call", remindAt: "2026-12-27T04:00:00.000Z" } }, /Sunday, December 27, 9:00 AM/],
    [{ type: "create_habit", input: { name: "Read", scheduleDays: [1, 3], reminderTime: "21:00" } }, /Mon, Wed, 21:00/],
    [{ type: "create_habit", input: { name: "Read", scheduleDays: [] } }, /Every day/],
  ] as const)("describes a proposal %#", async (proposedAction, details) => {
    chat.mockResolvedValue(answer({ proposedAction: proposedAction as never }));
    show();
    await say("something");
    expect((await screen.findByRole("region")).textContent).toMatch(details);
  });

  it("offers to send a message again that did not get through", async () => {
    chat.mockRejectedValueOnce(new Error("No connection")).mockResolvedValue(answer());
    show();
    await say("hello");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("No connection");
    await act(async () => void fireEvent.click(within(alert).getByRole("button", { name: "Retry" })));
    expect(screen.queryByRole("alert")).toBeNull();
    // Once, not twice.
    expect(screen.getAllByText("hello")).toHaveLength(1);
    expect(await screen.findByText("Hello there, Alex")).toBeTruthy();
  });

  it("keeps the conversation and the typed text while another page is open", async () => {
    chat.mockResolvedValue(answer());
    const { unmount } = show();
    await say("hello");
    await screen.findByText("Hello there, Alex");
    fireEvent.change(box(), { target: { value: "half a sen" } });
    unmount();
    show();
    expect(screen.getByText("hello")).toBeTruthy();
    expect(screen.getByText("Hello there, Alex")).toBeTruthy();
    expect(box().value).toBe("half a sen");
  });

  it("starts again without the old conversation, and drops an answer that is still on its way", async () => {
    let late!: (value: AIChatResponse) => void;
    chat.mockResolvedValueOnce(answer()).mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    show();
    await say("hello");
    await screen.findByText("Hello there, Alex");
    await say("second");
    fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
    await act(async () => late(answer({ reply: "Too late" })));
    expect(useConversation.getState()).toMatchObject({ entries: [], waiting: false, serverId: undefined });
    expect(screen.queryByText("Too late")).toBeNull();
    expect(screen.getByText("What should I add?")).toBeTruthy();
  });

  it("reveals a new answer word by word, and reads it out once and whole", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    chat.mockResolvedValue(answer({ reply: "One two three four five six" }));
    const { container } = show();
    await say("hello");
    await waitFor(() => expect(container.querySelector(".ai-caret")).toBeTruthy());
    expect(container.querySelector(".sr-only")?.textContent).toBe("One two three four five six");
    await waitFor(() => expect(container.querySelector(".ai-caret")).toBeNull());
    expect(screen.getAllByText("One two three four five six")).toHaveLength(1);
  });
});
