export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "voicee.theme.preference";

function systemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === "system") return systemTheme();
  return preference;
}

export function readStoredPreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    /* ignore */
  }
  return "light";
}

export function applyTheme(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    /* ignore */
  }
  return resolved;
}

export async function syncThemeWithMain(preference: ThemePreference): Promise<void> {
  const companion = window.companion;
  if (companion && typeof companion.setTheme === "function") {
    await companion.setTheme(preference);
  }
}

export function initTheme(): ThemePreference {
  const preference = readStoredPreference();
  applyTheme(preference);
  return preference;
}

export function cycleThemePreference(current: ThemePreference): ThemePreference {
  switch (current) {
    case "light":
      return "dark";
    case "dark":
      return "system";
    case "system":
      return "light";
    default: {
      const _exhaustive: never = current;
      return _exhaustive;
    }
  }
}

export function themePreferenceLabel(preference: ThemePreference): string {
  switch (preference) {
    case "light":
      return "Light theme";
    case "dark":
      return "Dark theme";
    case "system":
      return "System theme";
    default: {
      const _exhaustive: never = preference;
      return _exhaustive;
    }
  }
}
