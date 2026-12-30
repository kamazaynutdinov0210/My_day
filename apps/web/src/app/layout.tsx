import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { DEFAULT_LOCALE, LOCALE_COOKIE, MESSAGES, htmlLangOf, isLocale, type Locale } from "@/lib/i18n/messages";
import { Providers } from "./providers";
import "./globals.css";

// Using locally bundled Inter to avoid network dependency on Google Fonts.
// Each script is its own file; unicode-range stops the Cyrillic one from claiming other text.
const sansCyrillic = localFont({
  src: [
    {
      path: "../../node_modules/@fontsource/inter/files/inter-cyrillic-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/inter/files/inter-cyrillic-500-normal.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/inter/files/inter-cyrillic-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
  ],
  variable: "--font-sans-cyrillic",
  declarations: [{ prop: "unicode-range", value: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" }],
  // Listed before the Latin files, so it must not bring its own fallback font.
  adjustFontFallback: false,
});

const sans = localFont({
  src: [
    {
      path: "../../node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/inter/files/inter-latin-500-normal.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/inter/files/inter-latin-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
  ],
  variable: "--font-sans",
  fallback: ["system-ui", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
});

async function resolveLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

// "cover" lets the scene reach behind a phone's rounded corners; the shell keeps controls inside the safe area.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0B0A08" },
    { media: "(prefers-color-scheme: light)", color: "#F5E9CF" },
  ],
};

export async function generateMetadata(): Promise<Metadata> {
  const messages = MESSAGES[await resolveLocale()];
  return { title: messages["app.title"], description: messages["app.description"] };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await resolveLocale();
  // Set by middleware.ts; without it the CSP blocks the inline script below.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Apply the persisted theme, accent and still background before first paint (no flash on reload).
  // Kept inline and dependency-free so the offline desktop bundle needs no request.
  const themeBoot = `(function(){try{var d=document.documentElement;var t=localStorage.getItem("my-day:theme");var ts=["cream","midnight","mist","porcelain","graphite"];if(ts.indexOf(t)<0){t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"midnight":"cream";}d.dataset.theme=t;var a=localStorage.getItem("my-day:accent");var as=["sage","lavender","ocean","terracotta","amber","rose"];if(a&&as.indexOf(a)>=0){d.dataset.accent=a;}else{d.removeAttribute("data-accent");}if(localStorage.getItem("my-day:scene")==="still"){d.dataset.scene="still";}}catch(e){}})();`;
  return (
    <html lang={htmlLangOf(locale)} data-theme="midnight" className={`${sansCyrillic.variable} ${sans.variable}`} suppressHydrationWarning>
      <head>
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>
        <Providers initialLocale={locale}>{children}</Providers>
      </body>
    </html>
  );
}
