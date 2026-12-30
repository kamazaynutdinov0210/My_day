import type { Page } from "@my-day/api-client";
import type { Note } from "@my-day/types";
import { keepPreviousData, useInfiniteQuery, useQuery, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface NoteFilters {
  /** Notes with any of these tags. */
  tagIds: string[];
  search: string;
}

export const useNotes = ({ tagIds, search }: NoteFilters) =>
  useInfiniteQuery({
    queryKey: ["notes", "list", { tagIds, search }],
    queryFn: ({ pageParam }) =>
      api.notes.list({ page: pageParam, pageSize: 50, tagIds: tagIds.length ? tagIds : undefined, search: search || undefined }),
    initialPageParam: 1,
    getNextPageParam: ({ pagination }) => (pagination.page < pagination.totalPages ? pagination.page + 1 : undefined),
    placeholderData: keepPreviousData,
  });

/** One note, for when it is not in the list. */
export const useNote = (id: string | null, enabled: boolean) =>
  useQuery({ queryKey: ["notes", "detail", id], queryFn: () => api.notes.get(id!), enabled: enabled && id !== null, retry: false });

/** Whether a list with these filters has a place for the note. */
const belongs = ({ title, content, ...note }: Note, { tagIds, search }: NoteFilters) =>
  (tagIds.length === 0 || tagIds.some((id) => note.tagIds.includes(id))) && `${title}\n${content}`.toLowerCase().includes(search.toLowerCase());

/** Shows a saved note at the top of the lists, as the server sorts them. They load again later, not after every pause in typing. */
export function keepNote(qc: QueryClient, note: Note) {
  // An answer that is on its way may still hold the old text.
  void qc.cancelQueries({ queryKey: ["notes"], predicate: (query) => query.state.data !== undefined });
  qc.setQueryData(["notes", "detail", note.id], note);
  for (const [key, data] of qc.getQueriesData<InfiniteData<Page<Note>>>({ queryKey: ["notes", "list"] })) {
    // One that no longer fits stays until the list loads again: it must not vanish while the person writes in it.
    const listed = data?.pages.some((page) => page.items.some((item) => item.id === note.id));
    if (!data || !(listed || belongs(note, key[2] as NoteFilters))) continue;
    qc.setQueryData(key, {
      ...data,
      pages: data.pages.map((page, i) => ({ ...page, items: [...(i === 0 ? [note] : []), ...page.items.filter((item) => item.id !== note.id)] })),
    });
  }
  void qc.invalidateQueries({ queryKey: ["notes"], refetchType: "none" });
}
