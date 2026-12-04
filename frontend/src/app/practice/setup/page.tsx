import type { Metadata } from "next";
import { PracticeSetup } from "@/components/practice-setup";

export const metadata: Metadata = { title: "Connect your practice | Therapist Sidekick" };

export default function PracticeSetupPage() {
  return <PracticeSetup />;
}
