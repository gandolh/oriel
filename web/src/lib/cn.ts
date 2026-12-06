import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["small", "body", "heading"],
      radius: ["card", "control", "inner"],
      shadow: ["card"],
      font: ["sans", "mono"],
      container: ["page"],
    },
    classGroups: {
      "max-w": [{ "max-w": ["page"] }],
    },
  },
  override: {
    conflictingClassGroups: { "font-size": [] },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
