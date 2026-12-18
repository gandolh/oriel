import type { Ref } from "react";
import { cn } from "../../lib/cn";

export interface AvatarGroundProps {
  ref?: Ref<HTMLDivElement>;
  /** Nothing under it: it reaches the page's bottom edge, which is then the floor. */
  last: boolean;
}

/** The strip the avatars walk on, 48 px high: its bottom edge is their floor, the message box's top edge. */
export function AvatarGround({ ref, last }: AvatarGroundProps) {
  return <div ref={ref} data-avatar-ground className={cn("h-12 shrink-0", last && "-mb-3")} />;
}
