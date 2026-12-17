import { Field } from "@base-ui/react/field";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn";

export interface TextAreaProps extends Omit<ComponentProps<"textarea">, "className" | "value" | "disabled"> {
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
 * A labelled multi-line text field, on Base UI's Field: as high as a button, six lines at most (its caller sets the
 * height in between). The textarea's own props (rows, keys, ref) pass through.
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
    <Field.Root disabled={disabled} className={cn("flex min-w-0 flex-1 flex-col gap-1", className)}>
      <Field.Label className="sr-only">{label}</Field.Label>
      <Field.Control
        value={value}
        onValueChange={onValueChange}
        render={
          <textarea
            {...textarea}
            className="block max-h-[calc(6lh+16px)] min-h-9 w-full resize-none overflow-y-auto rounded-control border border-line bg-surface px-2.5 py-[7px] font-mono text-small text-ink placeholder:font-sans placeholder:text-ink-muted data-disabled:opacity-60"
          />
        }
      />
      <Field.Description aria-live="polite" className="m-0 min-h-5 text-small text-ink-muted">
        {description}
      </Field.Description>
    </Field.Root>
  );
}
