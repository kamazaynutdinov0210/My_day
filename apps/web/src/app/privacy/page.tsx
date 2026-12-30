import type { Metadata } from "next";
import { LegalPage } from "@/features/legal/legal-page";

export const metadata: Metadata = { title: "Privacy Policy — My Day" };

export default function PrivacyPage() {
  return <LegalPage kind="privacy" />;
}
