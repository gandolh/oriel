import { z } from "zod";

export const SESSION_LABEL_MAX = 128;
export const WINDOW_LABEL_MAX = 128;

const idempotencyKeySchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);

export const sessionListItemSchema = z.object({ id: z.string(), label: z.string() });
export type SessionListItem = z.infer<typeof sessionListItemSchema>;

export const sessionListSchema = z.object({ sessions: z.array(sessionListItemSchema) });
export type SessionList = z.infer<typeof sessionListSchema>;

/** One of Oriel's folders. A session belongs to it when the session's label is its name. */
export const listedFolderSchema = z.object({
  name: z.string(),
  /** The path as the owner wrote it, to show. */
  path: z.string(),
  exists: z.boolean(),
  /** An earlier folder of the list has the same name, so no session can be made for this one. */
  taken: z.boolean(),
  sessionId: z.string().nullable(),
});
export const folderListSchema = z.object({ folders: z.array(listedFolderSchema) });
export type FolderList = z.infer<typeof folderListSchema>;

/** A folder as the page names it: its place in the list, from 0, and its name there. Never a path. */
export const chosenFolderSchema = z.object({ place: z.number().int().min(0), name: z.string() });
export type ChosenFolder = z.infer<typeof chosenFolderSchema>;

export const createSessionBodySchema = z
  .object({
    label: z.string().trim().max(SESSION_LABEL_MAX).optional(),
    folder: chosenFolderSchema.optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .refine(({ label, folder }) => !(label && folder), "a session for a folder takes the folder's name as its label");
export type CreateSessionBody = z.infer<typeof createSessionBodySchema>;

export const createdSessionSchema = z.object({ id: z.string(), blockId: z.string() });
export type CreatedSession = z.infer<typeof createdSessionSchema>;

export const attachedSessionSchema = z.object({ id: z.string(), label: z.string(), blockId: z.string().nullable() });
export type AttachedSession = z.infer<typeof attachedSessionSchema>;

/** Asks for a new window or a new pane. The same key again answers the one it made. */
export const newShellBodySchema = z.object({ idempotencyKey: idempotencyKeySchema });

/** An empty label takes the window's name off: Rex then gives it the one it makes from the window's id. */
export const renameWindowBodySchema = z.object({
  label: z
    .string()
    .trim()
    .max(WINDOW_LABEL_MAX)
    .regex(/^\P{Cc}*$/u, "must hold no control character"),
});

export const openedWindowSchema = z.object({ windowId: z.string(), blockId: z.string() });
export type OpenedWindow = z.infer<typeof openedWindowSchema>;

export const newBlockSchema = z.object({ blockId: z.string() });
export type NewBlock = z.infer<typeof newBlockSchema>;

/** What the page shows for a chosen window or block: the viewer opens on `blockId`, null when the window has none. */
export const chosenBlockSchema = z.object({ windowId: z.string(), blockId: z.string().nullable() });
export type ChosenBlock = z.infer<typeof chosenBlockSchema>;
