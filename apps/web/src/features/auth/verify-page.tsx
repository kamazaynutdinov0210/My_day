"use client";

import { ApiError } from "@my-day/api-client";
import { Button, StateMessage, buttonClass } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, MailCheck, Unlink } from "lucide-react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useUrlToken } from "@/lib/url-token";
import { useMe } from "@/lib/use-session";
import { AuthFrame, BackToSignIn, LinkProblem, Problem, isRefusal, quietLinkClass } from "./auth-frame";

/** Opened from the email that follows a registration. A signed-in person gets a new link here when this one has expired. */
export function VerifyPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const token = useUrlToken();
  // A link works once, so nothing here may send it again by itself.
  const check = useQuery({
    queryKey: ["verify-email", token],
    queryFn: async () => {
      const done = await api.auth.verifyEmail(token!);
      // What the app knows about the person is out of date now.
      void qc.invalidateQueries({ queryKey: ["me"] });
      return done;
    },
    enabled: Boolean(token),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const refused = token === "" || isRefusal(check.error);

  const me = useMe(check.isSuccess || refused);
  const user = me.isSuccess ? me.data : null;
  const send = useMutation({
    mutationFn: api.auth.resendVerification,
    onError: (e) => {
      // Signed out meanwhile, or confirmed on another device: show what is true now.
      if (e instanceof ApiError && [401, 409].includes(e.status)) void me.refetch();
    },
  });

  const step =
    check.isError && !refused
      ? "failed"
      : (check.isPending && !refused) || me.isPending
        ? "checking"
        : check.isSuccess || user?.emailVerified
          ? "done"
          : !user
            ? "invalid"
            : send.isSuccess
              ? "sent"
              : "expired";
  return (
    <AuthFrame
      title={t("auth.verifyTitle")}
      step={step}
      below={
        !user ? (
          <BackToSignIn />
        ) : (
          step !== "done" && (
            <Link href="/" className={quietLinkClass}>
              {t("auth.openApp")}
            </Link>
          )
        )
      }
    >
      {step === "done" && (
        <StateMessage
          align="center"
          icon={<CircleCheck className="h-5 w-5" aria-hidden />}
          title={t("auth.verifySuccessTitle")}
          hint={t("auth.verifySuccessMsg")}
          action={
            <Link replace href={user ? "/" : "/login"} className={buttonClass()}>
              {t(user ? "auth.openApp" : "auth.resetContinue")}
            </Link>
          }
        />
      )}
      {step === "invalid" && (
        <StateMessage
          align="center"
          tone="error"
          icon={<Unlink className="h-5 w-5" aria-hidden />}
          title={t("auth.verifyFailedTitle")}
          hint={t("auth.verifyInvalid")}
          action={
            <Link replace href="/login?next=verify-email" className={buttonClass()}>
              {t("auth.resetContinue")}
            </Link>
          }
        />
      )}
      {step === "expired" && (
        <>
          <StateMessage
            align="center"
            tone="error"
            icon={<Unlink className="h-5 w-5" aria-hidden />}
            title={t("auth.verifyFailedTitle")}
            hint={t("auth.verifyExpired", { email: user!.email })}
            action={
              <Button disabled={send.isPending} onClick={() => send.mutate()}>
                {t(send.isPending ? "auth.pleaseWait" : "auth.verifySendNew")}
              </Button>
            }
          />
          {send.isError && (
            <div className="text-center">
              <Problem>{send.error.message}</Problem>
            </div>
          )}
        </>
      )}
      {step === "sent" && (
        <StateMessage align="center" icon={<MailCheck className="h-5 w-5" aria-hidden />} title={t("auth.forgotCheckEmail")} hint={t("auth.verifySent", { email: user!.email })} />
      )}
      {step === "failed" && <LinkProblem query={check} />}
      {step === "checking" && (
        <p role="status" className="py-10 text-center text-sm text-muted">
          {t("auth.verifyVerifying")}
        </p>
      )}
    </AuthFrame>
  );
}
