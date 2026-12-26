import { ApiError } from "@my-day/api-client";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPendingDeletes, useDeletedIds, useUndoableDelete } from "./undoable-delete";

const remove = vi.fn();
let n = 0;

function Probe({ id }: { id: string }) {
  const hidden = useDeletedIds().has(id);
  const undoableDelete = useUndoableDelete();
  return (
    <>
      <p>{hidden ? "hidden" : "visible"}</p>
      <button type="button" onClick={() => undoableDelete({ id, message: "Gone", failed: "Failed", remove, refresh: [["x"]] })}>
        delete
      </button>
    </>
  );
}

function setup() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider><Probe id={`item-${++n}`} /></ToastProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("delete"));
}

beforeEach(() => { vi.useFakeTimers(); remove.mockReset().mockResolvedValue(null); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("undoable delete", () => {
  it("hides at once and sends the request only after the undo time", async () => {
    setup();
    expect(screen.getByText("hidden")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(7000));
    expect(remove).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(remove).toHaveBeenCalledOnce();
    expect(screen.getByText("hidden")).toBeTruthy();
  });

  it("undo restores the item and never sends the request", async () => {
    setup();
    fireEvent.click(screen.getByText("Вернуть"));
    expect(screen.getByText("visible")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(remove).not.toHaveBeenCalled();
  });

  it("brings the item back when the request fails, but not when it is already gone", async () => {
    remove.mockRejectedValueOnce(new Error("offline"));
    setup();
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(screen.getByText("visible")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
    cleanup();

    remove.mockRejectedValueOnce(new ApiError(404, "NOT_FOUND", "gone"));
    setup();
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(screen.getByText("hidden")).toBeTruthy();
  });

  it("flush sends pending deletes exactly once", async () => {
    setup();
    await act(() => flushPendingDeletes());
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(remove).toHaveBeenCalledOnce();
  });
});
