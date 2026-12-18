import { Switch } from "../../components/ui/Switch";

export interface AvatarsSwitchProps {
  shown: boolean;
  onShownChange: (shown: boolean) => void;
}

/** Turns the avatars and their strip off, beside the theme switch, never on the strip it hides. */
export function AvatarsSwitch({ shown, onShownChange }: AvatarsSwitchProps) {
  return <Switch label="Avatars" checked={shown} onCheckedChange={(checked) => onShownChange(checked)} />;
}
