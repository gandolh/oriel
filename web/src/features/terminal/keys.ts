import type { RexKey } from "@oriel/shared";

const REX_KEYS = new Set(
  (
    "backquote backslash bracket_left bracket_right comma digit_0 digit_1 digit_2 digit_3 digit_4 digit_5 digit_6 " +
    "digit_7 digit_8 digit_9 equal intl_backslash intl_ro intl_yen key_a key_b key_c key_d key_e key_f key_g key_h " +
    "key_i key_j key_k key_l key_m key_n key_o key_p key_q key_r key_s key_t key_u key_v key_w key_x key_y key_z " +
    "minus period quote semicolon slash alt_left alt_right backspace caps_lock context_menu control_left " +
    "control_right enter meta_left meta_right shift_left shift_right space tab convert kana_mode non_convert " +
    "delete end help home insert page_down page_up arrow_down arrow_left arrow_right arrow_up num_lock numpad_0 " +
    "numpad_1 numpad_2 numpad_3 numpad_4 numpad_5 numpad_6 numpad_7 numpad_8 numpad_9 numpad_add " +
    "numpad_backspace numpad_clear numpad_clear_entry numpad_comma numpad_decimal numpad_divide numpad_enter " +
    "numpad_equal numpad_memory_add numpad_memory_clear numpad_memory_recall numpad_memory_store " +
    "numpad_memory_subtract numpad_multiply numpad_paren_left numpad_paren_right numpad_subtract numpad_separator " +
    "numpad_up numpad_down numpad_right numpad_left numpad_begin numpad_home numpad_end numpad_insert " +
    "numpad_delete numpad_page_up numpad_page_down escape f1 f2 f3 f4 f5 f6 f7 f8 f9 f10 f11 f12 f13 f14 f15 " +
    "f16 f17 f18 f19 f20 f21 f22 f23 f24 f25 fn fn_lock print_screen scroll_lock pause browser_back " +
    "browser_favorites browser_forward browser_home browser_refresh browser_search browser_stop eject " +
    "launch_app_1 launch_app_2 launch_mail media_play_pause media_select media_stop media_track_next " +
    "media_track_previous power sleep audio_volume_down audio_volume_mute audio_volume_up wake_up copy cut paste"
  ).split(" "),
);

/** `KeyboardEvent.code` in Rex's spelling: `KeyA` → `key_a`, `Digit1` → `digit_1`, `F5` → `f5`. */
export function rexKeyName(code: string): string {
  const snake = /^F\d+$/.test(code)
    ? code.toLowerCase()
    : code
        .replace(/([a-z])([A-Z])/g, "$1_$2")
        .replace(/([A-Za-z])(\d)/g, "$1_$2")
        .toLowerCase();
  return REX_KEYS.has(snake) ? snake : "unidentified";
}

export interface KeyEventLike {
  code: string;
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  getModifierState(key: string): boolean;
}

const RIGHT_HAND: Record<string, "shift_side" | "ctrl_side" | "alt_side" | "super_side"> = {
  ShiftRight: "shift_side",
  ControlRight: "ctrl_side",
  AltRight: "alt_side",
  MetaRight: "super_side",
};

/** Which right-hand modifiers are down, kept from the modifier keys' own events. */
export class ModifierSides {
  private readonly down = new Set<string>();

  note(code: string, pressed: boolean): void {
    if (!(code in RIGHT_HAND)) return;
    if (pressed) this.down.add(code);
    else this.down.delete(code);
  }

  has(side: string): boolean {
    return [...this.down].some((code) => RIGHT_HAND[code] === side);
  }

  clear(): void {
    this.down.clear();
  }
}

const MOD_ORDER = [
  "shift",
  "ctrl",
  "alt",
  "super",
  "caps_lock",
  "num_lock",
  "shift_side",
  "ctrl_side",
  "alt_side",
  "super_side",
] as const;

function joinMods(held: ReadonlySet<string>): string {
  return MOD_ORDER.filter((name) => held.has(name)).join("+");
}

function printable(key: string): string | null {
  return [...key].length === 1 ? key : null;
}

function codepointOf(text: string): number {
  return text.codePointAt(0) ?? 0;
}

/** The character a key types without Shift, for bindings such as ctrl+n to follow the keyboard layout. */
export function unshiftedCodepoint(event: KeyEventLike, layout: ReadonlyMap<string, string> | null): number {
  const mapped = layout?.get(event.code);
  if (mapped && printable(mapped)) return codepointOf(mapped);
  const letter = /^Key([A-Z])$/.exec(event.code);
  if (letter?.[1]) return codepointOf(letter[1].toLowerCase());
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code);
  if (digit?.[1]) return codepointOf(digit[1]);
  if (event.code === "Space") return 0x20;
  const text = printable(event.key);
  return text && !event.shiftKey ? codepointOf(text.toLowerCase()) : 0;
}

/** A browser key event as Rex's `client.key` takes it. */
export function toRexKey(
  event: KeyEventLike,
  action: RexKey["action"],
  sides: ModifierSides,
  layout: ReadonlyMap<string, string> | null,
): RexKey {
  const altGraph = event.getModifierState("AltGraph");
  const held = new Set<string>();
  if (event.shiftKey) held.add("shift");
  if (event.ctrlKey || altGraph) held.add("ctrl");
  if (event.altKey || altGraph) held.add("alt");
  if (event.metaKey) held.add("super");
  if (event.getModifierState("CapsLock")) held.add("caps_lock");
  if (event.getModifierState("NumLock")) held.add("num_lock");
  for (const side of ["shift_side", "ctrl_side", "alt_side", "super_side"]) if (sides.has(side)) held.add(side);

  const unshifted = unshiftedCodepoint(event, layout);
  const chord = !altGraph && (event.ctrlKey || event.altKey || event.metaKey);
  const typed = action === "release" || chord ? null : printable(event.key);
  const consumed = new Set<string>();
  if (typed !== null) {
    if (event.shiftKey && codepointOf(typed) !== unshifted) consumed.add("shift");
    if (altGraph) {
      consumed.add("ctrl");
      consumed.add("alt");
    }
  }
  return {
    key: rexKeyName(event.code),
    mods: joinMods(held),
    consumed_mods: joinMods(consumed),
    text: typed ?? "",
    unshifted_codepoint: unshifted,
    composing: false,
    action,
  };
}
