import { CHARACTERS, TINTS } from "./sprites.generated";

export type Character = keyof typeof CHARACTERS;
export type Tint = keyof typeof TINTS;

const CHARACTER_NAMES = Object.keys(CHARACTERS) as Character[];
const TINT_NAMES = Object.keys(TINTS) as Tint[];

/** FNV-1a, 32 bits: the same text always gives the same number, in every browser and after every reload. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

/** A session's character and tint, from its id alone, so it keeps its avatar across reloads. */
export function avatarIdentity(sessionId: string): { character: Character; tint: Tint } {
  const value = hash(sessionId);
  return {
    character: CHARACTER_NAMES[value % CHARACTER_NAMES.length] ?? "walker",
    tint: TINT_NAMES[Math.floor(value / CHARACTER_NAMES.length) % TINT_NAMES.length] ?? "terracotta",
  };
}
