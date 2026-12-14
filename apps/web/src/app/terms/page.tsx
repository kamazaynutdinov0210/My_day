import type { Metadata } from "next";
import { LegalPage } from "@/features/legal/legal-page";

export const metadata: Metadata = { title: "Terms of Use — My Day" };

export default function TermsPage() {
  return <LegalPage kind="terms" />;
}
