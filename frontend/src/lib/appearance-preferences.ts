export type ThemePreference = "system" | "light" | "dark";
export type MotionPreference = "system" | "reduced";
export type TextSizePreference = "default" | "larger";
export type DensityPreference = "comfortable" | "compact";
export type ContrastPreference = "standard" | "high";

export type AppearancePreferences = {
  theme: ThemePreference;
  motion: MotionPreference;
  textSize: TextSizePreference;
  density: DensityPreference;
  contrast: ContrastPreference;
};

const changedEvent = "therapist-dashboard-appearance-changed";
const storageKeys: Record<keyof AppearancePreferences, string> = {
  theme: "therapist-dashboard-theme",
  motion: "therapist-dashboard-motion",
  textSize: "therapist-dashboard-text-size",
  density: "therapist-dashboard-density",
  contrast: "therapist-dashboard-contrast",
};

function storedOption<T extends string>(key: string, options: readonly T[], fallback: T): T {
  const value = window.localStorage.getItem(key);
  return options.includes(value as T) ? value as T : fallback;
}

export function readThemePreference(): ThemePreference {
  return storedOption(storageKeys.theme, ["system", "light", "dark"], "system");
}

export function readMotionPreference(): MotionPreference {
  return storedOption(storageKeys.motion, ["system", "reduced"], "system");
}

export function readTextSizePreference(): TextSizePreference {
  return storedOption(storageKeys.textSize, ["default", "larger"], "default");
}

export function readDensityPreference(): DensityPreference {
  return storedOption(storageKeys.density, ["comfortable", "compact"], "comfortable");
}

export function readContrastPreference(): ContrastPreference {
  return storedOption(storageKeys.contrast, ["standard", "high"], "standard");
}

export function setAppearancePreference<K extends keyof AppearancePreferences>(key: K, value: AppearancePreferences[K]) {
  window.localStorage.setItem(storageKeys[key], value);
  window.dispatchEvent(new Event(changedEvent));
}

export function subscribeToAppearancePreferences(onStoreChange: () => void) {
  window.addEventListener(changedEvent, onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    window.removeEventListener(changedEvent, onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

export function shouldReduceMotion() {
  return document.documentElement.dataset.motion === "reduced"
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function applyAppearancePreferences() {
  const root = document.documentElement;
  const theme = readThemePreference();
  const resolvedTheme = theme === "system"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
    : theme;

  root.dataset.theme = resolvedTheme;
  root.dataset.motion = readMotionPreference();
  root.dataset.textSize = readTextSizePreference();
  root.dataset.density = readDensityPreference();
  root.dataset.contrast = readContrastPreference();
  root.style.colorScheme = resolvedTheme;
}
