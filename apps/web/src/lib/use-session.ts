"use client";

import type { User } from "@my-day/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { clearConversation } from "@/features/assistant/conversation";
import { clearFocus } from "@/features/focus/session";
import { clearNotes, flushNotes } from "@/features/notes/drafts";
import { setTaskDraft } from "@/features/tasks/draft";
import { api } from "@/lib/api";
import { flushPendingDeletes } from "@/lib/undoable-delete";

/** The signed-in person. The shell only shows pages once this is loaded; pages without the shell can wait with asking. */
export const useMe = (enabled = true) => useQuery({ queryKey: ["me"], queryFn: api.auth.me, retry: false, enabled });

/** Asked again every minute: a reminder that comes while the page is open has to show at the bell. */
export const useUnreadCount = () =>
  useQuery({ queryKey: ["notifications-unread"], queryFn: api.notifications.unreadCount, refetchInterval: 60_000 }).data?.count ?? 0;

/** Sends what is still waiting: typed notes and deletes that could still be undone. */
export async function flushChanges() {
  await flushNotes();
  await flushPendingDeletes();
}

/** Drops what was typed or started on this device and is not on the server. */
export function clearLocalWork() {
  clearFocus();
  setTaskDraft(null);
  clearNotes();
  clearConversation();
}

/** Leaves nothing of the person in this window. Loaded data and drafts must never reach whoever signs in next. */
export function useForgetPerson() {
  const qc = useQueryClient();
  return useCallback(() => {
    qc.clear();
    clearLocalWork();
  }, [qc]);
}

/** Where signing in leads: into the app, or back to the page of an expired confirmation link. Never to an address from outside. */
const afterSignIn = (user: User) => (!user.emailVerified && new URLSearchParams(window.location.search).get("next") === "verify-email" ? "/verify-email" : "/");

/** Opens the app for `user`. After an expired session the same person finds their work again, anyone else starts clean. */
export function useEnter() {
  const router = useRouter();
  const qc = useQueryClient();
  const forget = useForgetPerson();
  return useCallback(
    (user: User) => {
      if (qc.getQueryData<User>(["me"])?.id !== user.id) forget();
      qc.setQueryData(["me"], user);
      router.replace(afterSignIn(user));
    },
    [qc, router, forget],
  );
}

/** Signs out. Unsaved notes and deletes that could still be undone are sent first. */
export function useSignOut() {
  const router = useRouter();
  const forget = useForgetPerson();
  return useMutation({
    mutationFn: async () => {
      await flushChanges();
      return api.auth.logout();
    },
    onSuccess: () => {
      forget();
      router.replace("/login");
    },
  });
}
