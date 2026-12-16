import { useCallback, useEffect, useState } from "react";
import { AppShell } from "./AppShell";
import { CompanionRuntime } from "./CompanionRuntime";
import {
  applyTheme,
  cycleThemePreference,
  initTheme,
  syncThemeWithMain,
  type ThemePreference,
} from "./theme/theme";

export function App() {
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => initTheme());

  useEffect(() => {
    applyTheme(themePreference);
    void syncThemeWithMain(themePreference);
  }, [themePreference]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (themePreference === "system") applyTheme("system");
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [themePreference]);

  useEffect(() => {
    const companion = window.companion;
    if (!companion?.onThemeChanged) return;
    return companion.onThemeChanged((preference) => {
      setThemePreference(preference);
      applyTheme(preference);
    });
  }, []);

  useEffect(() => {
    void window.companion?.getTheme?.().then((preference) => {
      if (preference === "light" || preference === "dark" || preference === "system") {
        setThemePreference(preference);
        applyTheme(preference);
      }
    });
  }, []);

  const cycleTheme = useCallback(() => {
    setThemePreference((prev) => cycleThemePreference(prev));
  }, []);

  return (
    <CompanionRuntime>
      <AppShell themePreference={themePreference} onCycleTheme={cycleTheme} />
    </CompanionRuntime>
  );
}
