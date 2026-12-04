"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { SettingsLayout, settingsFieldClass } from "@/components/settings-layout";

type Membership = { id: string; name: string; role: string; status: "active" | "invited" };
type Member = Membership & { hasPhoto: boolean; isPractitioner: boolean };
type Preferences = Record<string, string>;
type Settings = { name: string; canManage: boolean; members: Member[]; preferences: Preferences };

type PracticeSection = {
  id: string;
  title: string;
  adminOnly?: boolean;
  description?: string;
  fields?: { name: string; label: string; type?: "email" | "tel" | "url" | "textarea"; placeholder?: string }[];
};

const sections: PracticeSection[] = [
  { id: "identity", title: "Practice identity", fields: [
    { name: "contact_email", label: "Practice email", type: "email" },
    { name: "phone", label: "Practice phone", type: "tel" },
    { name: "website", label: "Website", type: "url" },
    { name: "time_zone", label: "Time zone", placeholder: "America/New_York" },
  ] },
  { id: "team", title: "Team & access" },
  { id: "services", title: "Services & locations", description: "Saved for the team to reference when setting up appointments.", fields: [
    { name: "services", label: "Services and session lengths", type: "textarea" },
    { name: "locations", label: "Office locations and accessibility", type: "textarea" },
    { name: "telehealth", label: "Telehealth availability", type: "textarea" },
  ] },
  { id: "scheduling", title: "Scheduling", description: "Record shared policies for staff. The calendar still uses each clinician’s configured availability.", fields: [
    { name: "booking_notice", label: "Booking notice" },
    { name: "cancellation_policy", label: "Cancellation and no-show policy", type: "textarea" },
    { name: "reminder_preferences", label: "Reminder timing and channels", type: "textarea" },
  ] },
  { id: "intake", title: "Intake & consent", description: "Keep your intake and consent requirements in one place for staff to reference.", fields: [
    { name: "intake_contact", label: "Intake contact email", type: "email" },
    { name: "intake_forms", label: "Required intake forms", type: "textarea" },
    { name: "consent_templates", label: "Consent requirements and templates", type: "textarea" },
  ] },
  { id: "verification", title: "Practice verification", adminOnly: true, description: "Record the practice’s legal identity and official source for future review.", fields: [
    { name: "legal_name", label: "Legal name" },
    { name: "jurisdiction", label: "Issuing jurisdiction" },
    { name: "registry_reference", label: "License or registration number" },
    { name: "registry_url", label: "Official registry link", type: "url" },
  ] },
  { id: "billing", title: "Billing & insurance", description: "Reference details for staff handling billing and insurance.", fields: [
    { name: "billing_contact", label: "Billing contact email", type: "email" },
    { name: "default_fees", label: "Default fees", type: "textarea" },
    { name: "insurance_plans", label: "Accepted insurance plans", type: "textarea" },
  ] },
  { id: "clinical", title: "Clinical workflow", description: "Record templates and guidance for clinicians to use in their own workflows.", fields: [
    { name: "documentation_templates", label: "Documentation templates", type: "textarea" },
    { name: "recording_consent", label: "Recording consent guidance", type: "textarea" },
  ] },
  { id: "security", title: "Data & security", adminOnly: true, description: "Document your policies for administrators. Retention and access are enforced by their existing workflows.", fields: [
    { name: "security_contact", label: "Security contact email", type: "email" },
    { name: "retention_policy", label: "Records retention policy", type: "textarea" },
  ] },
];
const roles: Record<string, string> = {
  owner: "Practice Admin",
  administrator: "Practice Admin",
  therapist: "Therapist",
  scheduler: "Scheduler",
  billing: "Billing",
};
const actionClass = "cursor-grab rounded-lg bg-[var(--accent-strong)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-strong-hover)] active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-60";

async function request<T>(path: string, signal?: AbortSignal, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/practice${path}`, { cache: "no-store", signal, ...options });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = Array.isArray(body?.detail) ? body.detail[0]?.msg : body?.detail;
    throw new Error(response.status === 401 ? "Sign in to open Practice Settings." :
      typeof detail === "string" ? detail : "Practice settings could not be updated or loaded. Please try again.");
  }
  return response.json();
}

function MemberRow({ member, organizationId }: { member: Member; organizationId: string }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const initials = member.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("");
  const role = roles[member.role] ?? member.role;
  return <li className="flex items-center gap-3 px-4 py-2.5">
    <span aria-hidden="true" className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--accent-surface)] text-xs font-semibold text-[var(--accent-text)]">
      {member.hasPhoto && !photoFailed
        ? <Image src={`/api/practice/${organizationId}/members/${member.id}/photo`} alt="" fill sizes="40px" unoptimized className="object-cover" onError={() => setPhotoFailed(true)} />
        : initials}
    </span>
    <span className="min-w-0">
      <span className="block break-words text-sm font-semibold text-stone-900">{member.name}</span>
      <span className="block text-xs text-[var(--text-muted)]">{member.isPractitioner && member.role !== "therapist" ? `${role} · Therapist` : role}</span>
    </span>
  </li>;
}

export function PracticeSettingsOutline() {
  const [memberships, setMemberships] = useState<Membership[] | null>(null);
  const [organizationId, setOrganizationId] = useState("");
  const [activeSection, setActiveSection] = useState("team");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<Preferences>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    request<{ memberships: Membership[] }>("/memberships", controller.signal)
      .then(result => {
        setMemberships(result.memberships);
        setOrganizationId(result.memberships.find(item => item.status === "active")?.id ?? "");
      })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    request<Settings>(`/${organizationId}/settings`, controller.signal)
      .then(result => { setSettings(result); setName(result.name); setDraft(result.preferences ?? {}); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [organizationId]);

  function selectOrganization(id: string) {
    if (id === organizationId) return;
    setSettings(null);
    setActiveSection("team");
    setError("");
    setNotice("");
    setOrganizationId(id);
  }

  async function acceptInvitation(invitation: Membership) {
    setBusy(true);
    setError("");
    try {
      await request(`/${invitation.id}/accept`, undefined, { method: "POST" });
      setMemberships(items => items?.map(item => item.id === invitation.id ? { ...item, status: "active" } : item) ?? null);
      selectOrganization(invitation.id);
      setNotice(`You joined ${invitation.name}.`);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await request<{ name: string }>(`/${organizationId}/settings`, undefined, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      setName(result.name);
      setSettings(current => current ? { ...current, name: result.name } : current);
      setMemberships(items => items?.map(item => item.id === organizationId ? { ...item, name: result.name } : item) ?? null);
      setNotice("Practice name saved.");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const preferences = Object.fromEntries(
        [...new FormData(event.currentTarget)].filter(([key, value]) => value !== (settings?.preferences?.[key] ?? "")),
      );
      const result = await request<{ preferences: Preferences }>(`/${organizationId}/preferences`, undefined, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preferences),
      });
      setSettings(current => current ? { ...current, preferences: { ...current.preferences, ...result.preferences } } : current);
      setDraft(current => ({ ...current, ...result.preferences }));
      setNotice("Settings saved.");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function inviteTherapist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`/${organizationId}/invitations`, undefined, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      form.reset();
      setNotice("Invitation added to the therapist’s Inbox.");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const activeMemberships = memberships?.filter(item => item.status === "active") ?? [];
  const invitations = memberships?.filter(item => item.status === "invited") ?? [];
  const members = settings?.members.filter(member => member.status === "active") ?? [];
  const visibleSections = sections.filter(section => !section.adminOnly || settings?.canManage);
  const section = visibleSections.find(section => section.id === activeSection);
  const fields = section?.fields ?? [];
  const preferencesChanged = fields.some(field => (draft[field.name] ?? "") !== (settings?.preferences?.[field.name] ?? ""));

  return <main className="mx-auto w-[min(94vw,1120px)] py-8 sm:py-10">
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <h1 className="text-3xl font-semibold tracking-tight text-stone-900">{settings?.name ?? "Practice Settings"}</h1>
      {activeMemberships.length > 1 && <label className="text-sm text-stone-700">
        Practice
        <select value={organizationId} disabled={busy} onChange={event => selectOrganization(event.target.value)} className={`${settingsFieldClass} cursor-grab active:cursor-grabbing`}>
          {activeMemberships.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>}
    </div>

    {error && <p role="alert" className="mb-4 text-sm text-red-700">{error} {!memberships && <Link href="/auth/login?returnTo=/practice" className="cursor-grab underline active:cursor-grabbing">Sign in</Link>}</p>}
    {notice && <p role="status" className="mb-4 text-sm text-[var(--accent-text)]">{notice}</p>}
    {!error && (!memberships || (organizationId && !settings)) && <p role="status" className="text-sm text-[var(--text-muted)]">Loading practice settings…</p>}
    {memberships?.length === 0 && <p className="text-sm text-[var(--text-muted)]">You don’t have a practice membership yet.</p>}

    {invitations.length > 0 && <section className="mb-5 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <h2 className="px-4 py-3 text-sm font-semibold">Practice invitations</h2>
      {invitations.map(invitation => <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div><p className="text-sm font-medium">{invitation.name}</p><p className="text-xs text-[var(--text-muted)]">{roles[invitation.role]}</p></div>
        <button type="button" disabled={busy} className={actionClass} onClick={() => void acceptInvitation(invitation)}>Accept invitation</button>
      </div>)}
    </section>}

    {settings && <SettingsLayout sections={visibleSections} activeSection={activeSection} onSelect={setActiveSection} navigationLabel="Practice setting sections">
      {activeSection === "identity" && <form onSubmit={saveName} className="mt-4 max-w-md">
        <label className="text-sm font-medium text-stone-900">
          Practice name
          {settings.canManage
            ? <input value={name} onChange={event => setName(event.target.value)} required maxLength={160} className={settingsFieldClass} />
            : <span className="mt-1 block font-normal">{settings.name}</span>}
        </label>
        {settings.canManage && <button type="submit" disabled={busy || !name.trim() || name.trim() === settings.name} className={`${actionClass} mt-4`}>Save practice name</button>}
      </form>}
      {fields.length > 0 && <form onSubmit={savePreferences} className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4">
        {section?.description && <p className="mb-4 text-sm text-[var(--text-muted)]">{section.description}</p>}
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          {fields.map(field => {
            const input = {
              name: field.name, value: draft[field.name] ?? "", placeholder: field.placeholder,
              maxLength: 1600, readOnly: !settings.canManage, className: settingsFieldClass,
              onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                setDraft(current => ({ ...current, [field.name]: event.target.value }));
                setNotice("");
              },
            };
            return <label key={field.name} className={`min-w-0 text-sm font-medium text-stone-900 ${field.type === "textarea" ? "sm:col-span-2" : ""}`}>
              {field.label}
              {!settings.canManage ? <span className="mt-1 block whitespace-pre-wrap break-words font-normal text-[var(--text-muted)]">{input.value || "—"}</span>
                : field.type === "textarea" ? <textarea {...input} rows={2} /> : <input {...input} type={field.type ?? "text"} />}
            </label>;
          })}
        </fieldset>
        {settings.canManage && <button type="submit" disabled={busy || !preferencesChanged} className={`${actionClass} mt-4`}>Save settings</button>}
      </form>}
      {activeSection === "team" && <div className="mt-4 space-y-4">
        <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]">
          <h3 className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold">Practice members</h3>
          <ul className="divide-y divide-[var(--border)]">
            {members.map(member => <MemberRow key={member.id} member={member} organizationId={organizationId} />)}
          </ul>
        </section>
        {settings.canManage && <form onSubmit={inviteTherapist} className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4">
          <h3 className="text-sm font-semibold">Invite a therapist</h3>
          <p className="mt-1 text-sm text-[var(--text-muted)]">The invitation appears in the Inbox for the account with this verified sign-in email.</p>
          <fieldset disabled={busy} className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">Full name<input name="name" required maxLength={160} className={settingsFieldClass} /></label>
            <label className="text-sm font-medium">Sign-in email<input name="email" type="email" required maxLength={254} className={settingsFieldClass} /></label>
          </fieldset>
          <button type="submit" disabled={busy} className={`${actionClass} mt-4`}>Invite therapist</button>
        </form>}
      </div>}
    </SettingsLayout>}
  </main>;
}
