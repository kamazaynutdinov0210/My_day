"use client";

import { ApiError } from "@my-day/api-client";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Scene } from "@/components/scene";
import { I18nProvider, useI18n, type Locale } from "@/lib/i18n";
import { useUi } from "@/stores/ui";

function LocalizedToastProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return <ToastProvider dismissLabel={t("shell.dismiss")}>{children}</ToastProvider>;
}

function PreferenceHydrator() {
  const hydratePreferences = useUi((state) => state.hydratePreferences);
  useEffect(() => {
    hydratePreferences();
  }, [hydratePreferences]);
  return null;
}

export function Providers({ children, initialLocale }: { children: ReactNode; initialLocale: Locale }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            gcTime: 5 * 60_000,
            // A 401/403/404 will not fix itself on retry.
            retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <PreferenceHydrator />
      <Scene />
      <I18nProvider initialLocale={initialLocale}>
        <LocalizedToastProvider>{children}</LocalizedToastProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
