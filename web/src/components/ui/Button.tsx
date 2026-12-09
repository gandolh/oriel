import { Button as BaseButton } from "@base-ui/react/button";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

const LOOKS = {
  default: "bg-control text-ink hover:not-data-disabled:bg-control-hover",
  quiet:
    "justify-start bg-transparent text-ink-muted hover:not-data-disabled:bg-control-hover hover:not-data-disabled:text-ink aria-[current=true]:bg-control-raised aria-[current=true]:font-semibold aria-[current=true]:text-ink aria-[current=true]:ring-1 aria-[current=true]:ring-outline",
} as const;

export interface ButtonProps extends Omit<ComponentProps<typeof BaseButton>, "className"> {
  look?: keyof typeof LOOKS;
  className?: string;
}

/** Oriel's button, on Base UI's. `quiet` is a list entry: it shows `aria-current` as the chosen one. */
export function Button({ look = "default", className, ...props }: ButtonProps) {
  return (
    <BaseButton
      {...props}
      className={cn(
        "inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-control border-0 px-3 text-small font-semibold select-none data-disabled:cursor-default data-disabled:opacity-60",
        LOOKS[look],
        className,
      )}
    />
  );
}
