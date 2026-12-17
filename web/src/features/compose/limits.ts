import { VIEWER_MAX_MESSAGE_BYTES, VIEWER_MAX_TEXT } from "@oriel/shared";

const encoder = new TextEncoder();

function kib(bytes: number): string {
  return `${(Math.ceil((bytes / 1024) * 10) / 10).toFixed(1)} KiB`;
}

/**
 * Why a text can't go to the terminal in one paste, or null when it can. The viewer socket takes a paste of 32 KiB
 * at most in a message of 64 KiB at most, and closes for good on either; the text is counted as UTF-8, which is at
 * least its length in UTF-16 units (what the server counts), and the message as the JSON the socket carries, where
 * backslashes, quotes, newlines and control characters take two to six bytes each.
 */
export function refusal(text: string): string | null {
  const bytes = encoder.encode(text).length;
  if (bytes > VIEWER_MAX_TEXT) {
    return `Not sent: the text is ${kib(bytes)}, and the box sends at most ${VIEWER_MAX_TEXT / 1024} KiB at once.`;
  }
  const message = encoder.encode(JSON.stringify({ type: "paste", text })).length;
  if (message > VIEWER_MAX_MESSAGE_BYTES) {
    return `Not sent: with its line breaks, quotes and backslashes escaped, the text takes ${kib(message)} on its way, over the ${VIEWER_MAX_MESSAGE_BYTES / 1024} KiB limit.`;
  }
  return null;
}
