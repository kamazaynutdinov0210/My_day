"use client";

import { useEffect, useRef } from "react";
import { useUi, type PageRequest } from "@/stores/ui";

/**
 * Lets the palette and the "+" sheet open something on another page: they call `ask({ href, open })` and go there,
 * the page answers with this hook. A request is answered once, so a reload or a later visit opens nothing.
 */
export function useRequest(href: string, answer: (request: PageRequest) => void) {
  const request = useUi((s) => s.request);
  const latest = useRef(answer);
  latest.current = answer;

  useEffect(() => {
    if (request?.href !== href) return;
    useUi.setState({ request: null });
    latest.current(request);
  }, [request, href]);
}
