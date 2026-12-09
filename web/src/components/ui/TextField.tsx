import { Field } from "@base-ui/react/field";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn";

export interface TextFieldProps extends Omit<ComponentProps<typeof Field.Control>, "className"> {
  label: ReactNode;
  className?: string;
}

/** A labelled text input. */
export function TextField({ label, className, ...control }: TextFieldProps) {
  return (
    <Field.Root className={cn("flex flex-col gap-1", className)}>
      <Field.Label className="text-small font-semibold text-ink">{label}</Field.Label>
      <Field.Control
        {...control}
        className="min-h-9 rounded-control border border-line bg-surface px-2.5 text-body text-ink placeholder:text-ink-muted data-disabled:opacity-60"
      />
    </Field.Root>
  );
}
