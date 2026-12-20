import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn";

export interface TextFieldProps extends Omit<ComponentProps<typeof Input>, "className"> {
  label: ReactNode;
  className?: string;
}

/** A labelled text input. */
export function TextField({ label, className, ...input }: TextFieldProps) {
  return (
    <Field className={cn("flex flex-col gap-1", className)}>
      <FieldLabel className="text-small font-semibold text-ink">{label}</FieldLabel>
      <Input
        {...input}
        className="min-h-9 rounded-control border border-line bg-surface px-2.5 text-body text-ink placeholder:text-ink-muted data-disabled:opacity-60"
      />
    </Field>
  );
}
