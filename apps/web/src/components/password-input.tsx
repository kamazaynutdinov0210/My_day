"use client";

import { Input, cn } from "@my-day/ui";
import { Eye, EyeOff } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { useI18n, type MessageKey } from "@/lib/i18n";

/** The server refuses new passwords that are shorter. */
export const PASSWORD_MIN = 10;

/** A password field that can show what was typed, so a slip is easy to find. */
export function PasswordInput({ className, ...props }: ComponentProps<"input">) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <span className="relative block">
      <Input {...props} type={shown ? "text" : "password"} className={cn("pr-12 md:pr-10", className)} />
      <button
        type="button"
        aria-label={t(shown ? "auth.hidePassword" : "auth.showPassword")}
        onClick={() => setShown(!shown)}
        className="absolute inset-y-0 right-0 grid w-12 cursor-pointer place-items-center rounded-md text-muted transition-colors hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-strong md:w-10"
      >
        <Icon className="h-5 w-5 md:h-4 md:w-4" aria-hidden />
      </button>
    </span>
  );
}

/** For one to five bars. */
const STRENGTH: [MessageKey, string][] = [
  ["auth.strengthVeryWeak", "bg-bad"],
  ["auth.strengthWeak", "bg-bad"],
  ["auth.strengthFair", "bg-warn"],
  ["auth.strengthStrong", "bg-good"],
  ["auth.strengthVeryStrong", "bg-good"],
];

/** Five bars and a word under a new password. */
export function PasswordStrength({ password }: { password: string }) {
  const { t } = useI18n();
  if (!password) return null;
  const signs = [true, password.length >= 14, /\p{Lu}/u.test(password), /\d/.test(password), /[^\p{L}\d]/u.test(password)].filter(Boolean).length;
  // Whatever it is made of, the server does not take it.
  const score = password.length < PASSWORD_MIN ? 1 : signs;
  const [label, color] = STRENGTH[score - 1]!;
  return (
    <div aria-live="polite" className="mt-2">
      <div aria-hidden className="flex gap-1">
        {[1, 2, 3, 4, 5].map((step) => (
          <span key={step} className={cn("h-1 flex-1 rounded-full transition-colors duration-300", step <= score ? color : "bg-track")} />
        ))}
      </div>
      <p className="mt-1.5 text-[13px] text-muted">{t(label)}</p>
    </div>
  );
}
