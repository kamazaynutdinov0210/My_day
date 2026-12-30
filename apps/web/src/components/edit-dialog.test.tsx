import { Dialog, ToastProvider, useToast } from "@my-day/ui";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { EditDialog, type EditDialogForm } from "./edit-dialog";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  // Like the browser: closing also tells the page.
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
    fireEvent(this, new Event("close"));
  };
});
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const dialog = () => document.querySelector("dialog")!;
/** On the second Esc in a row Chrome closes a modal without asking the page. */
const closedByBrowser = () => act(() => dialog().close());

function Form({ onDirtyChange }: { onDirtyChange: EditDialogForm["onDirtyChange"] }) {
  const [text, setText] = useState("");
  useEffect(() => onDirtyChange(text !== ""), [text, onDirtyChange]);
  return <input aria-label="Key" value={text} onChange={(e) => setText(e.target.value)} />;
}

function Page() {
  const [target, setTarget] = useState<object | null>(null);
  return (
    <I18nProvider initialLocale="en">
      <button onClick={() => setTarget({})}>Open</button>
      <EditDialog target={target} onClose={() => setTarget(null)} title="Key">
        {(_, form) => <Form onDirtyChange={form.onDirtyChange} />}
      </EditDialog>
    </I18nProvider>
  );
}

describe("dialogs", () => {
  it("come back when the browser closes them although their owner keeps them open", () => {
    render(
      <Dialog open onClose={() => {}} hideClose title="Codes">
        1111-aaaa
      </Dialog>,
    );
    closedByBrowser();
    expect(dialog().open).toBe(true);
  });

  it("ask before unsaved text is dropped, and leave nothing of it in the page after closing", () => {
    render(<Page />);
    fireEvent.click(screen.getByText("Open"));
    fireEvent.change(screen.getByLabelText("Key", { selector: "input" }), { target: { value: "secret" } });
    closedByBrowser();
    expect(dialog().open).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    act(() => vi.advanceTimersByTime(1000));
    expect(dialog().open).toBe(false);
    expect(document.querySelector("input")).toBeNull();

    fireEvent.click(screen.getByText("Open"));
    expect(screen.getByLabelText<HTMLInputElement>("Key", { selector: "input" }).value).toBe("");
  });

  it("tell the app as long as something typed is not saved, so that nothing takes the page away", () => {
    const page = render(<Page />);
    const unsaved = () => useUi.getState().unsaved;
    const type = (value: string) => fireEvent.change(screen.getByLabelText("Key", { selector: "input" }), { target: { value } });
    fireEvent.click(screen.getByText("Open"));
    expect(unsaved()).toBe(false);
    type("secret");
    expect(unsaved()).toBe(true);
    closedByBrowser();
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(unsaved()).toBe(false);

    act(() => vi.advanceTimersByTime(1000));
    fireEvent.click(screen.getByText("Open"));
    type("secret");
    expect(unsaved()).toBe(true);
    page.unmount();
    expect(unsaved()).toBe(false);
  });

  it("carry the notes while they are open, because everything outside a dialog is blocked", () => {
    function Project({ closable }: { closable: boolean }) {
      const { toast } = useToast();
      const [open, setOpen] = useState(true);
      return closable ? (
        <Dialog open={open} onClose={() => setOpen(false)} title="Project">
          <button onClick={() => toast("Not saved", { tone: "error" })}>Save</button>
        </Dialog>
      ) : null;
    }
    const page = (withDialog: boolean) => (
      <ToastProvider>
        <Project closable={withDialog} />
      </ToastProvider>
    );
    const { rerender } = render(page(true));
    fireEvent.click(screen.getByText("Save"));
    expect(dialog().contains(screen.getByRole("alert"))).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(dialog().contains(screen.getByRole("alert"))).toBe(false);

    // Another page may take the dialog away without closing it.
    rerender(page(false));
    rerender(page(true));
    fireEvent.click(screen.getByText("Save"));
    rerender(page(false));
    expect(document.querySelector("dialog")).toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(2);
  });
});
