"use client";

import { isTotpChallenge, type AuthLoginResult, type TotpChallengeResult } from "@my-day/types";
import { useState } from "react";
import { getDesktopBridge } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { useEnter } from "@/lib/use-session";
import { AuthFrame, quietLinkClass } from "./auth-frame";
import { CodeForm } from "./code-form";
import { GoogleSignIn } from "./google-sign-in";
import { RegisterForm } from "./register-form";
import { SignInForm, type Credentials } from "./sign-in-form";

export function LoginPage() {
  const { t } = useI18n();
  const enter = useEnter();
  const [registering, setRegistering] = useState(false);
  /** An account with two-step sign-in gets no session before the code is right. */
  const [challenge, setChallenge] = useState<TotpChallengeResult | null>(null);
  /** A new account that can be used at once. */
  const [made, setMade] = useState<Credentials | null>(null);
  const [sent, setSent] = useState(false);

  const onResult = (result: AuthLoginResult) => (isTotpChallenge(result) ? setChallenge(result) : enter(result.user));

  const turn = (register: boolean) => {
    setRegistering(register);
    setMade(null);
    setSent(false);
  };

  // The desktop app has no way to send an email, so it does not promise one.
  const onRegistered = (account: Credentials) => {
    if (!getDesktopBridge()) return setSent(true);
    setMade(account);
    setRegistering(false);
  };

  if (challenge)
    return (
      <AuthFrame
        welcome
        title={t("auth.totpTitle")}
        note={t("auth.totpSubtitle")}
        below={
          <button type="button" onClick={() => setChallenge(null)} className={quietLinkClass}>
            {t("auth.totpBack")}
          </button>
        }
      >
        <CodeForm challenge={challenge} onDone={enter} />
      </AuthFrame>
    );

  return (
    <AuthFrame
      welcome
      title={t(registering ? "auth.createAccountTitle" : "auth.welcomeBack")}
      note={sent ? undefined : t(registering ? "auth.registerSubtitle" : "auth.signInSubtitle")}
      below={
        <>
          {t(registering ? "auth.haveAccount" : "auth.noAccount")}
          <button type="button" onClick={() => turn(!registering)} className={quietLinkClass}>
            {t(registering ? "auth.signIn" : "auth.signUp")}
          </button>
        </>
      }
    >
      {!sent && <GoogleSignIn onResult={onResult} />}
      {registering ? <RegisterForm onDone={onRegistered} onAgain={() => setSent(false)} /> : <SignInForm made={made} onResult={onResult} />}
    </AuthFrame>
  );
}
