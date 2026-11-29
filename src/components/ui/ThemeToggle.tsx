import { Monitor, Moon, Sun } from "lucide-react";
import type { ThemePreference } from "../../theme/theme";
import { themePreferenceLabel } from "../../theme/theme";
import { IconButton } from "./IconButton";

type Props = {
  preference: ThemePreference;
  onCycle: () => void;
};

export function ThemeToggle({ preference, onCycle }: Props) {
  const label = themePreferenceLabel(preference);
  const icon =
    preference === "light" ? (
      <Sun aria-hidden />
    ) : preference === "dark" ? (
      <Moon aria-hidden />
    ) : (
      <Monitor aria-hidden />
    );

  return (
    <IconButton
      label={label}
      className="theme-toggle"
      onClick={onCycle}
      title={`${label} — click to cycle`}
    >
      {icon}
    </IconButton>
  );
}
