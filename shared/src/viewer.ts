import { z } from "zod";

export const VIEWER_PROTOCOL = "oriel.view.v1";

export const VIEWER_MAX_MESSAGE_BYTES = 64 * 1024;
export const VIEWER_MAX_TEXT = 32 * 1024;
export const VIEWER_MAX_SIZE = 1000;

export const VIEWER_CLOSE = {
  pageClosed: 1000,
  shuttingDown: 1001,
  unreadable: 1008,
  tooLarge: 1009,
  blockClosed: 4000,
  streamFailed: 4001,
  tooManyViewers: 4002,
} as const;

export const viewerIdSchema = z.string().regex(/^[\x21-\x2e\x30-\x7e]{1,200}$/);

export const viewerParamsSchema = z.object({ sessionId: viewerIdSchema, blockId: viewerIdSchema });
export type ViewerParams = z.infer<typeof viewerParamsSchema>;

export const rexKeySchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{1,32}$/),
  mods: z.string().regex(/^[a-z_+]{0,128}$/),
  consumed_mods: z.string().regex(/^[a-z_+]{0,128}$/),
  text: z.string().max(1024),
  unshifted_codepoint: z.number().int().min(0).max(0x10ffff),
  composing: z.boolean(),
  action: z.enum(["press", "release", "repeat"]),
});
export type RexKey = z.infer<typeof rexKeySchema>;

const sizeSchema = z.number().int().min(1).max(VIEWER_MAX_SIZE);

export const viewerInputSchema = z.object({ type: z.literal("input"), data: z.string().min(1).max(VIEWER_MAX_TEXT) });
export const viewerKeySchema = z.object({
  type: z.literal("key"),
  key: rexKeySchema,
  prefix: z.array(z.string().min(1).max(64)).max(8).optional(),
});
export const viewerPasteSchema = z.object({ type: z.literal("paste"), text: z.string().min(1).max(VIEWER_MAX_TEXT) });
export const viewerFocusSchema = z.object({ type: z.literal("focus"), action: z.enum(["in", "out"]) });
export const viewerResizeSchema = z.object({
  type: z.literal("resize"),
  cols: sizeSchema,
  rows: sizeSchema,
  claim: z.boolean().optional(),
});

export const MOUSE_BUTTONS = ["left", "middle", "right"] as const;
export const MOUSE_MODS = ["shift", "ctrl", "alt", "super"] as const;
export type MouseButton = (typeof MOUSE_BUTTONS)[number];
export type MouseMod = (typeof MOUSE_MODS)[number];

const cellSchema = z
  .number()
  .int()
  .min(0)
  .max(VIEWER_MAX_SIZE - 1);
const mouseButtonSchema = z.enum(MOUSE_BUTTONS);
const mouseModsSchema = z.array(z.enum(MOUSE_MODS)).max(MOUSE_MODS.length);

/** A press or release names its button; a motion names none. `buttons` are those held after the event. */
export const viewerMouseSchema = z
  .object({
    type: z.literal("mouse"),
    action: z.enum(["press", "release", "motion"]),
    button: mouseButtonSchema.optional(),
    buttons: z.array(mouseButtonSchema).max(MOUSE_BUTTONS.length),
    x: cellSchema,
    y: cellSchema,
    mods: mouseModsSchema,
  })
  .refine((mouse) => (mouse.action === "motion") === (mouse.button === undefined), {
    message: "a press or a release names its button, a motion none",
  });
/** One notch of the wheel. */
export const viewerWheelSchema = z.object({
  type: z.literal("wheel"),
  direction: z.enum(["up", "down"]),
  x: cellSchema,
  y: cellSchema,
  mods: mouseModsSchema,
});

export const viewerClientMessageSchema = z.discriminatedUnion("type", [
  viewerInputSchema,
  viewerKeySchema,
  viewerPasteSchema,
  viewerResizeSchema,
  viewerFocusSchema,
  viewerMouseSchema,
  viewerWheelSchema,
]);
export type ViewerClientMessage = z.infer<typeof viewerClientMessageSchema>;

export const blockThemeSchema = z.object({
  foreground: z.string().nullable(),
  background: z.string().nullable(),
  cursor: z.string().nullable(),
  palette: z.array(z.string()).nullable(),
  scheme: z.enum(["light", "dark"]).nullable(),
});
export type BlockTheme = z.infer<typeof blockThemeSchema>;

export const viewerStateSchema = z.enum(["opening", "live", "closed"]);

/** The reason a block stays opening while it is too large for Oriel to keep: its state message carries its size. */
export const VIEWER_TOO_LARGE = "too_large";

const terminalSizeSchema = z.number().int().min(1);

const cellSizeSchema = z.object({ width: terminalSizeSchema, height: terminalSizeSchema });
/** A cell in the pixels Rex counts pictures in: it says how many cells a picture sent without a size covers. */
export type CellSize = z.infer<typeof cellSizeSchema>;
/** Rex's own cell size when no client gives it one. Messages leave this one out. */
export const REX_CELL: CellSize = { width: 8, height: 16 };

export const viewerServerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("state"),
    state: viewerStateSchema,
    reason: z.string().optional(),
    cols: terminalSizeSchema.optional(),
    rows: terminalSizeSchema.optional(),
  }),
  z.object({
    type: z.literal("snapshot"),
    cols: terminalSizeSchema,
    rows: terminalSizeSchema,
    epoch: z.number().int(),
    data: z.string(),
    cell: cellSizeSchema.optional(),
    theme: blockThemeSchema.nullable(),
    exitCode: z.number().int().nullable(),
  }),
  z.object({
    type: z.literal("resize"),
    cols: terminalSizeSchema,
    rows: terminalSizeSchema,
    cell: cellSizeSchema.optional(),
  }),
  z.object({ type: z.literal("theme"), theme: blockThemeSchema }),
  z.object({ type: z.literal("exited"), code: z.number().int() }),
  z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
]);
export type ViewerServerMessage = z.infer<typeof viewerServerMessageSchema>;
