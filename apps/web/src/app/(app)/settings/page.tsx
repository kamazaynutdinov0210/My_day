import { Suspense } from "react";
import { SettingsPage } from "@/features/settings/settings-page";

// The opened part is a query parameter (?part=security), so the page needs a boundary while it is read.
export default function SettingsRoute() {
  return (
    <Suspense>
      <SettingsPage />
    </Suspense>
  );
}
