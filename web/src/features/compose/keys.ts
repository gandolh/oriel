export interface BoxKeyEvent {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  isComposing: boolean;
  keyCode: number;
}

/** Where the caret is in the box's text, for Up and Down to know when they leave it. */
export interface Caret {
  onFirstLine: boolean;
  onLastLine: boolean;
}

/**
 * What a key in the box does beyond the textarea's own editing: `send`, `hold` (kept from the textarea, nothing
 * sent), a step `older` or `newer` in the history, or focus back to the `terminal`. Null leaves it to the textarea.
 */
export type BoxKeyAction = "send" | "hold" | "older" | "newer" | "terminal" | null;

/** Safari has sent the Enter that ends a composition after `compositionend`, with `isComposing` false but 229. */
const IME_KEY_CODE = 229;

function composing(event: BoxKeyEvent): boolean {
  return event.isComposing || event.keyCode === IME_KEY_CODE;
}

function plain(event: BoxKeyEvent): boolean {
  return !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;
}

/**
 * Enter sends and Shift+Enter is left to the textarea, which adds a line, as in chat apps. An Enter that ends an
 * input method's composition picks the text and never sends (the web-platform guide's IME-safe Enter). Up on the
 * first line and Down on the last walk the history; Escape gives focus back to the terminal. During a composition
 * those three are the input method's.
 */
export function boxKeyAction(event: BoxKeyEvent, caret: Caret): BoxKeyAction {
  if (event.key === "Enter" && !event.shiftKey) return composing(event) ? "hold" : "send";
  if (composing(event) || !plain(event)) return null;
  switch (event.key) {
    case "ArrowUp":
      return caret.onFirstLine ? "older" : null;
    case "ArrowDown":
      return caret.onLastLine ? "newer" : null;
    case "Escape":
      return "terminal";
    default:
      return null;
  }
}
