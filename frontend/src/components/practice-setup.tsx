"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { settingsFieldClass } from "@/components/settings-layout";

const primaryAction = "cursor-grab rounded-lg bg-[var(--accent-strong)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-strong-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-strong)] active:cursor-grabbing";

const subscribeToHydration = () => () => {};

export function PracticeSetup() {
  const isInteractive = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [practiceType, setPracticeType] = useState("solo");
  const [review, setReview] = useState<[string, string][] | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const isSolo = practiceType === "solo";
  const fields = [
    { name: "legalName", label: isSolo ? "Clinician’s legal name" : "Registered legal name", autoComplete: isSolo ? "name" : "organization" },
    { name: "tradeName", label: "Doing-business-as name", optional: true },
    { name: "jurisdiction", label: "Issuing state or jurisdiction" },
    { name: "authority", label: isSolo ? "Licensing board" : "Registration authority" },
    { name: "recordNumber", label: isSolo ? "License number" : "Entity registration number" },
    { name: "recordUrl", label: "Official registry link", type: "url", optional: true },
    ...(!isSolo ? [
      { name: "applicantName", label: "Your full name", autoComplete: "name" },
      { name: "applicantRole", label: "Your role or authority to represent the practice" },
    ] : []),
    { name: "email", label: "Contact email", type: "email", autoComplete: "email" },
  ];

  function reviewDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const details = fields.flatMap(({ name, label }): [string, string][] => {
      const value = String(form.get(name) ?? "").trim();
      return value ? [[label, value]] : [];
    });
    setReview([["Practice type", isSolo ? "Solo clinician without a separate entity" : "Registered practice entity"], ...details]);
    heading.current?.focus();
  }

  return <main className="mx-auto w-[min(94vw,760px)] py-8 sm:py-12">
    <Link href="/" className="cursor-grab text-sm font-medium text-[var(--accent-text)] underline underline-offset-4 active:cursor-grabbing">Back to home</Link>
    <h1 ref={heading} tabIndex={-1} className="mt-4 text-3xl font-semibold tracking-tight text-stone-900">
      {review ? "Review practice details" : "Connect your practice"}
    </h1>
    <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">Use the legal details of your existing practice. This preview keeps entries on this page for review only.</p>

    <form hidden={Boolean(review)} onSubmit={reviewDetails} className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6">
      <fieldset disabled={!isInteractive}>
        <label className="block text-sm font-medium text-stone-900">
          Practice type
          <select value={practiceType} onChange={event => setPracticeType(event.target.value)} className={settingsFieldClass + " cursor-grab active:cursor-grabbing"}>
            <option value="solo">Solo clinician without a separate entity</option>
            <option value="entity">Registered practice entity</option>
          </select>
        </label>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {fields.map(field => <label key={field.name + (["legalName", "authority", "recordNumber"].includes(field.name) ? practiceType : "")} className="min-w-0 text-sm font-medium text-stone-900">
            {field.label}{field.optional && <span className="ml-1 font-normal text-[var(--text-muted)]">(optional)</span>}
            <input name={field.name} type={field.type ?? "text"} autoComplete={field.autoComplete} required={!field.optional} pattern={!field.optional && !field.type ? ".*\\S.*" : undefined} className={settingsFieldClass} />
          </label>)}
        </div>
        <label className="mt-6 flex cursor-grab items-start gap-2 text-sm text-stone-700 active:cursor-grabbing">
          <input type="checkbox" required key={practiceType} className="mt-1 size-4 shrink-0 cursor-grab accent-[var(--accent-strong)] active:cursor-grabbing" />
          {isSolo ? "I am the clinician named above and am authorized to connect this practice." : "I am authorized to act on behalf of this practice."}
        </label>
        <button type="submit" className={primaryAction + " mt-6"}>Review details</button>
      </fieldset>
    </form>

    {review && <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6">
      <dl className="divide-y divide-[var(--border)]">
        {review.map(([label, value]) => <div key={label} className="grid gap-1 py-3 text-sm sm:grid-cols-2 sm:gap-4">
          <dt className="text-[var(--text-muted)]">{label}</dt>
          <dd className="break-words font-medium text-stone-900">{value}</dd>
        </div>)}
      </dl>
      <button type="button" className={primaryAction + " mt-5"} onClick={() => { setReview(null); heading.current?.focus(); }}>Edit details</button>
    </section>}
  </main>;
}
