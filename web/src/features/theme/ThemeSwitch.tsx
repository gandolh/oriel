import { RadioGroup } from "../../components/ui/RadioGroup";
import { setTheme, useTheme, type Theme } from "./theme";

const THEMES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

export function ThemeSwitch() {
  return <RadioGroup<Theme> label="Theme" options={THEMES} value={useTheme()} onValueChange={setTheme} />;
}
