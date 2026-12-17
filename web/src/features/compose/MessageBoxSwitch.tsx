import { Switch } from "../../components/ui/Switch";

export interface MessageBoxSwitchProps {
  shown: boolean;
  onShownChange: (shown: boolean) => void;
}

/** The box's off switch, beside the theme switch: hiding the box gives the terminal its rows back. */
export function MessageBoxSwitch({ shown, onShownChange }: MessageBoxSwitchProps) {
  return <Switch label="Message box" checked={shown} onCheckedChange={(checked) => onShownChange(checked)} />;
}
