"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { SettingsLayout, settingsFieldClass } from "@/components/settings-layout";

type Membership = { id: string; name: string; role: string; status: "active" | "invited" };
type Member = Membership & { hasPhoto: boolean; isPractitioner: boolean };
type Settings = { name: string; canManage: boolean; members: Member[] };

const sections = [
  { id: "identity", title: "Practice identity" },
  { id: "team", title: "Team & access" },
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
    throw new Error(response.status === 401 ? "Sign in to open Practice Settings." : "Practice settings could not be updated or loaded. Please try again.");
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
      .then(result => { setSettings(result); setName(result.name); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [organizationId]);

  function selectOrganization(id: string) {
    if (id === organizationId) return;
    setSettings(null);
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

  const activeMemberships = memberships?.filter(item => item.status === "active") ?? [];
  const invitations = memberships?.filter(item => item.status === "invited") ?? [];
  const members = settings?.members.filter(member => member.status === "active") ?? [];
  const pending = settings?.members.filter(member => member.status === "invited") ?? [];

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

    {settings && <SettingsLayout sections={sections} activeSection={activeSection} onSelect={setActiveSection} navigationLabel="Practice setting sections">
      {activeSection === "identity" ? <form onSubmit={saveName} className="mt-4 max-w-md">
        <label className="text-sm font-medium text-stone-900">
          Practice name
          {settings.canManage
            ? <input value={name} onChange={event => setName(event.target.value)} required maxLength={160} className={settingsFieldClass} />
            : <span className="mt-1 block font-normal">{settings.name}</span>}
        </label>
        {settings.canManage && <button type="submit" disabled={busy || !name.trim() || name.trim() === settings.name} className={`${actionClass} mt-4`}>Save practice name</button>}
      </form> : <div className="mt-4 space-y-4">
        <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]">
          <h3 className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold">Practice members</h3>
          <ul className="divide-y divide-[var(--border)]">
            {members.map(member => <MemberRow key={member.id} member={member} organizationId={organizationId} />)}
          </ul>
        </section>
        {settings.canManage && <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]">
          <h3 className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold">Pending invitations</h3>
          {pending.length ? <ul className="divide-y divide-[var(--border)]">
            {pending.map(member => <MemberRow key={member.id} member={member} organizationId={organizationId} />)}
          </ul> : <p className="px-4 py-3 text-sm text-[var(--text-muted)]">No pending invitations.</p>}
        </section>}
      </div>}
    </SettingsLayout>}
  </main>;
}
