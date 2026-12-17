import { Switch as BaseSwitch } from "@base-ui/react/switch";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn";

export interface SwitchProps extends Omit<ComponentProps<typeof BaseSwitch.Root>, "className" | "children"> {
  label: ReactNode;
  className?: string;
}

/** An on/off setting that applies at once. The whole row is the click target. */
export function Switch({ label, className, ...props }: SwitchProps) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-2 text-small font-semibold text-ink", className)}>
      <BaseSwitch.Root
        {...props}
        className="flex h-5 w-9 shrink-0 items-center rounded-full bg-control p-0.5 ring-1 ring-outline data-checked:bg-accent data-disabled:opacity-60 motion-safe:transition-colors"
      >
        <BaseSwitch.Thumb className="size-4 rounded-full bg-control-raised ring-1 ring-outline data-checked:translate-x-4 motion-safe:transition-transform" />
      </BaseSwitch.Root>
      {label}
    </label>
  );
}
