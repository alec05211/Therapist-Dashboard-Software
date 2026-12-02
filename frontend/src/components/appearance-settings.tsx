"use client";

import { useSyncExternalStore } from "react";
import {
  readContrastPreference,
  readDensityPreference,
  readMotionPreference,
  readTextSizePreference,
  readThemePreference,
  setAppearancePreference,
  subscribeToAppearancePreferences,
  type AppearancePreferences,
  type ContrastPreference,
  type DensityPreference,
  type MotionPreference,
  type TextSizePreference,
  type ThemePreference,
} from "@/lib/appearance-preferences";

type Option<T extends string> = { value: T; label: string };

function SegmentedSetting<T extends string>({ label, description, value, options, onChange }: {
  label: string;
  description: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
}) {
  const labelId = `appearance-${label.toLowerCase().replaceAll(" ", "-")}`;
  return <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:flex-nowrap">
    <div className="min-w-0">
      <p id={labelId} className="text-sm font-semibold text-stone-900">{label}</p>
      <p className="mt-0.5 text-xs leading-5 text-stone-600">{description}</p>
    </div>
    <div role="radiogroup" aria-labelledby={labelId} className="inline-flex shrink-0 overflow-hidden rounded-lg border border-stone-300 bg-stone-50 p-0.5">
      {options.map(option => <button key={option.value} type="button" role="radio" aria-checked={value === option.value} onClick={() => onChange(option.value)} className={`cursor-grab rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors duration-200 ease-out active:cursor-grabbing focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-700 motion-reduce:transition-none ${value === option.value ? "bg-emerald-50 text-emerald-800 shadow-sm" : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"}`}>{option.label}</button>)}
    </div>
  </div>;
}

export function AppearanceSettings() {
  const theme = useSyncExternalStore<ThemePreference>(subscribeToAppearancePreferences, readThemePreference, () => "system");
  const motion = useSyncExternalStore<MotionPreference>(subscribeToAppearancePreferences, readMotionPreference, () => "system");
  const textSize = useSyncExternalStore<TextSizePreference>(subscribeToAppearancePreferences, readTextSizePreference, () => "default");
  const density = useSyncExternalStore<DensityPreference>(subscribeToAppearancePreferences, readDensityPreference, () => "comfortable");
  const contrast = useSyncExternalStore<ContrastPreference>(subscribeToAppearancePreferences, readContrastPreference, () => "standard");
  const choose = <K extends keyof AppearancePreferences>(key: K, value: AppearancePreferences[K]) => setAppearancePreference(key, value);

  return <div className="mt-6 divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-300 bg-stone-50">
    <SegmentedSetting<ThemePreference> label="Color scheme" description="Choose a theme or follow this device." value={theme} options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} onChange={value => choose("theme", value)} />
    <SegmentedSetting<MotionPreference> label="Motion" description="Follow the device or minimize interface movement." value={motion} options={[{ value: "system", label: "System" }, { value: "reduced", label: "Reduced" }]} onChange={value => choose("motion", value)} />
    <SegmentedSetting<TextSizePreference> label="Text size" description="Increase text throughout the workspace." value={textSize} options={[{ value: "default", label: "Default" }, { value: "larger", label: "Larger" }]} onChange={value => choose("textSize", value)} />
    <SegmentedSetting<DensityPreference> label="Spacing" description="Show comfortable or more compact layouts." value={density} options={[{ value: "comfortable", label: "Comfortable" }, { value: "compact", label: "Compact" }]} onChange={value => choose("density", value)} />
    <SegmentedSetting<ContrastPreference> label="Contrast" description="Strengthen text and interface boundaries." value={contrast} options={[{ value: "standard", label: "Standard" }, { value: "high", label: "High" }]} onChange={value => choose("contrast", value)} />
  </div>;
}
