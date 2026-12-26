import type { Note } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { notes: { update: vi.fn().mockResolvedValue({}), create: vi.fn() }, tags: { list: vi.fn().mockResolvedValue([]) } },
}));
import { EditDialog } from "@/components/edit-dialog";
import { api } from "@/lib/api";
import { NoteForm } from "./note-form";

const note = { id: "n1", title: "Идеи", content: "первая\n", tagIds: [] } as unknown as Note;

function Harness() {
  const [target, setTarget] = useState<Note | null>(note);
  return (
    <EditDialog target={target} onClose={() => setTarget(null)} title="Edit">
      {(n, form) => <NoteForm note={n} onSaved={form.close} onCancel={form.cancel} onDirtyChange={form.onDirtyChange} />}
    </EditDialog>
  );
}
const open = () =>
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><Harness /></ToastProvider></QueryClientProvider>);

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(cleanup);

describe("editing a note", () => {
  it("saves the text exactly as typed and closes", async () => {
    open();
    fireEvent.change(screen.getByLabelText(/Содержимое/), { target: { value: "первая\nвторая\n" } });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(api.notes.update).toHaveBeenCalledWith("n1", { title: "Идеи", content: "первая\nвторая\n" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks before dropping unsaved text, and closes at once when nothing changed", async () => {
    open();
    fireEvent.change(screen.getByLabelText(/Содержимое/), { target: { value: "черновик" } });
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    fireEvent.click(await screen.findByRole("button", { name: "Продолжить" }));
    expect((screen.getByLabelText(/Содержимое/) as HTMLTextAreaElement).value).toBe("черновик");
    fireEvent.click(screen.getByRole("button", { name: "Отмена" }));
    fireEvent.click(await screen.findByRole("button", { name: "Не сохранять" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    cleanup();

    open();
    fireEvent.click(screen.getByRole("button", { name: "Отмена" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
