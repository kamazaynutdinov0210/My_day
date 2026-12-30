"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

const SCRIPT = "https://accounts.google.com/gsi/client";

interface GoogleWindow {
  google?: {
    accounts?: {
      id?: {
        initialize: (options: { client_id: string; callback: (answer: { credential: string }) => void }) => void;
        renderButton: (parent: HTMLElement, options: Record<string, string>) => void;
      };
    };
  };
}

export type GoogleStatus = "loading" | "ready" | "unavailable";

/**
 * Puts Google's own button into `box` and hands over the credential it brings back. Google's script is loaded when the
 * first button is needed. Without a client id there is no button and nothing is loaded.
 */
export function useGoogleButton(box: RefObject<HTMLElement | null>, text: "continue_with" | "signin_with", onCredential: (credential: string) => void): GoogleStatus {
  const [status, setStatus] = useState<GoogleStatus>(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ? "loading" : "unavailable");
  const latest = useRef(onCredential);
  latest.current = onCredential;

  useEffect(() => {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!clientId) return;

    let gone = false;
    const show = () => {
      if (gone) return;
      const id = (window as unknown as GoogleWindow).google?.accounts?.id;
      if (!id) return setStatus("unavailable");
      id.initialize({ client_id: clientId, callback: ({ credential }) => latest.current(credential) });
      if (box.current)
        id.renderButton(box.current, {
          type: "standard",
          theme: "filled_black",
          size: "large",
          shape: "pill",
          text,
          locale: document.documentElement.lang,
          // Google draws a fixed width and allows no more than 400 pixels.
          width: String(Math.min(400, box.current.offsetWidth || 320)),
        });
      setStatus("ready");
    };
    const fail = () => {
      // Without the broken tag the next button tries again.
      script?.remove();
      if (!gone) setStatus("unavailable");
    };

    let script = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`);
    if ((window as unknown as GoogleWindow).google) {
      show();
    } else {
      if (!script) {
        script = document.createElement("script");
        script.src = SCRIPT;
        script.async = true;
        document.head.append(script);
      }
      script.addEventListener("load", show);
      script.addEventListener("error", fail);
    }
    return () => {
      gone = true;
      script?.removeEventListener("load", show);
      script?.removeEventListener("error", fail);
    };
  }, [box, text]);

  return status;
}
