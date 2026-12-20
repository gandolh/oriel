import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { Textarea } from "@ui-sdk/react/textarea";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn";

export interface TextAreaProps extends Omit<
  ComponentProps<"textarea">,
  "className" | "value" | "defaultValue" | "disabled" | "onSubmit"
> {
  /** The field's name for screen readers; shown only to them. */
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  /** A line under the field, read with it: why it is disabled, or what happened to the last send. */
  description?: ReactNode;
  className?: string;
}

/**
 * A labelled multi-line text field, on ui-sdk's Field and Textarea: as high as a button, six lines at most (its
 * caller sets the height in between). The textarea's own props (rows, keys, ref) pass through.
 */
export function TextArea({
  label,
  value,
  onValueChange,
  disabled,
  description,
  className,
  ...textarea
}: TextAreaProps) {
  return (
    <Field disabled={disabled} className={cn("flex min-w-0 flex-1 flex-col gap-1", className)}>
      <FieldLabel className="sr-only">{label}</FieldLabel>
      <Textarea
        {...textarea}
        value={value}
        onValueChange={(next) => onValueChange(next)}
        className="block max-h-[calc(6lh+16px)] min-h-9 w-full resize-none overflow-y-auto rounded-control border border-line bg-surface px-2.5 py-[7px] font-mono text-small text-ink placeholder:font-sans placeholder:text-ink-muted data-disabled:opacity-60"
      />
      <FieldDescription aria-live="polite" className="m-0 min-h-5 text-small text-ink-muted">
        {description}
      </FieldDescription>
    </Field>
  );
}
