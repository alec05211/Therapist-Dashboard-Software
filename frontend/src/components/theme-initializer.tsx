"use client";

import { useEffect } from "react";
import { applyAppearancePreferences, subscribeToAppearancePreferences } from "@/lib/appearance-preferences";

export function ThemeInitializer() {
  useEffect(() => {
    const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => applyAppearancePreferences();
    apply();
    const unsubscribe = subscribeToAppearancePreferences(apply);
    colorScheme.addEventListener("change", apply);
    reducedMotion.addEventListener("change", apply);
    return () => {
      unsubscribe();
      colorScheme.removeEventListener("change", apply);
      reducedMotion.removeEventListener("change", apply);
    };
  }, []);

  return null;
}
