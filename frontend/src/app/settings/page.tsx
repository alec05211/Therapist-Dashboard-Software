"use client";

import { Suspense, useEffect, useState } from "react";
import { AccountProfileForm } from "@/components/account-profile-form";
import { AppearanceSettings } from "@/components/appearance-settings";
import { InsuranceCardSettings } from "@/components/insurance-card-settings";
import { SettingsLayout, type SettingsSection } from "@/components/settings-layout";
import { canUseFeature, type AccountRole } from "@/lib/role-capabilities";
import { useRouter, useSearchParams } from "next/navigation";

const baseSections: SettingsSection[] = [
  { id: "profile", title: "Profile" },
  { id: "security", title: "Security" },
  { id: "notifications", title: "Notifications" },
  { id: "appearance", title: "Appearance" },
];

function AccountSettingsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [role, setRole] = useState<AccountRole | null>(null);
  useEffect(() => { void fetch("/api/identity/me", { cache: "no-store" }).then(response => response.json()).then(body => { if (body.role === "client" || body.role === "therapist") setRole(body.role); }); }, []);
  const sections = role && canUseFeature(role, "insurance")
    ? [baseSections[0], { id: "insurance", title: "Insurance" }, ...baseSections.slice(1)]
    : baseSections;
  const active = sections.some((section) => section.id === searchParams.get("section")) ? searchParams.get("section")! : "profile";
  return (
    <main className="mx-auto w-[min(94vw,960px)] py-10">
      <SettingsLayout title="Account settings" sections={sections} activeSection={active} onSelect={(id) => router.push(`/settings?section=${id}`)} navigationLabel="Account setting sections">
          {active === "appearance" ? <AppearanceSettings /> : active === "profile" ? <AccountProfileForm /> : active === "insurance" ? <InsuranceCardSettings /> : <div className="mt-6 rounded-xl border border-stone-200 bg-stone-50 p-4 text-sm text-stone-600">This setting is coming soon.</div>}
      </SettingsLayout>
    </main>
  );
}

export default function AccountSettingsPage() {
  return <Suspense fallback={<main className="mx-auto w-[min(94vw,960px)] py-10" />}><AccountSettingsContent /></Suspense>;
}
