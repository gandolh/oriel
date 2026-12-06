import { Radio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import type { ReactNode } from "react";

interface RadioOption<Value extends string> {
  value: Value;
  label: ReactNode;
}

export interface RadioGroupProps<Value extends string> {
  label: string;
  options: readonly RadioOption<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
}

export function RadioGroup<Value extends string>({ label, options, value, onValueChange }: RadioGroupProps<Value>) {
  return (
    <BaseRadioGroup<Value>
      aria-label={label}
      value={value}
      onValueChange={onValueChange}
      className="inline-flex gap-1 rounded-control bg-control p-1"
    >
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          className="inline-flex min-h-9 cursor-pointer items-center rounded-inner border-0 bg-transparent px-4 text-small font-semibold text-ink-muted hover:not-data-checked:bg-control-hover hover:not-data-checked:text-ink data-checked:bg-control-raised data-checked:font-bold data-checked:text-ink data-checked:ring-1 data-checked:ring-outline"
        >
          {option.label}
        </Radio.Root>
      ))}
    </BaseRadioGroup>
  );
}
