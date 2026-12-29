import { homedir } from "node:os";
import type { ChosenFolder, CreatedSession, FolderList } from "@oriel/shared";
import { listResultSchema, type RexClient, type RexLogger, type SessionModel } from "../../domain/rex/index.js";
import { ApiError, errorMessage } from "../../lib/errors.js";
import { readFolders, type Folder } from "../../lib/folders.js";
import { createSession } from "./create-session.js";

export interface SessionFoldersOptions {
  rex: Pick<RexClient, "call">;
  sessions: Pick<SessionModel, "sessions">;
  foldersFile: string;
  logger: RexLogger;
}

/**
 * The owner's list of folders and the session of each. Rex keeps no folder on a session, so a session belongs to the
 * first folder on the list that has its label for a name. The list is read from its file at every call.
 */
export class SessionFolders {
  private readonly options: SessionFoldersOptions;
  /** The last session made here for each folder name, with the key it was asked for with. */
  private readonly made = new Map<string, { idempotencyKey: string; session: CreatedSession }>();
  private lastMake: Promise<unknown> = Promise.resolve();

  constructor(options: SessionFoldersOptions) {
    this.options = options;
  }

  async list(): Promise<FolderList> {
    const folders = await this.read();
    const sessions = this.options.sessions.sessions();
    return {
      folders: folders.map(({ name, path, exists, taken }) => {
        const session = taken ? undefined : sessions.find(({ label }) => label === name);
        return { name, path, exists, taken, sessionId: session?.session_id ?? null };
      }),
    };
  }

  /** The folder a new shell of the session starts in, undefined when the session has none or it is gone. */
  async startOf(sessionId: string): Promise<string | undefined> {
    const session = this.options.sessions.sessions().find(({ session_id: id }) => id === sessionId);
    const folder = (await this.read()).find(({ name }) => name === session?.label);
    return folder?.exists ? folder.directory : undefined;
  }

  /** Makes the folder's session. One at a time, so that two at once can't make a folder two sessions. */
  make(chosen: ChosenFolder, idempotencyKey: string): Promise<CreatedSession> {
    const making = this.lastMake.then(() => this.makeNow(chosen, idempotencyKey));
    this.lastMake = making.catch(() => undefined);
    return making;
  }

  private async makeNow({ place, name }: ChosenFolder, idempotencyKey: string): Promise<CreatedSession> {
    const { rex } = this.options;
    const folder = (await this.read())[place];
    if (folder?.name !== name) throw new ApiError("folder_not_listed", "That folder isn't on Oriel's list");
    if (folder.taken) throw new ApiError("folder_taken", "An earlier folder on the list has the same name");
    if (!folder.exists) throw new ApiError("folder_missing", "That folder doesn't exist");

    const { sessions } = listResultSchema.parse(await rex.call("session.list"));
    const open = sessions?.filter(({ label }) => label === name) ?? [];
    if (open.length > 0) {
      const made = this.made.get(name);
      const again =
        made?.idempotencyKey === idempotencyKey && open.some(({ session_id: id }) => id === made.session.id);
      if (again) return made.session;
      throw new ApiError("folder_taken", "That folder already has a session");
    }
    const session = await createSession(rex, { label: name, directory: folder.directory, idempotencyKey });
    this.made.set(name, { idempotencyKey, session });
    return session;
  }

  /** The list, empty when its file can't be read: a tab still opens then, where Rex starts shells. */
  private async read(): Promise<Folder[]> {
    try {
      return await readFolders(this.options.foldersFile, homedir());
    } catch (err) {
      this.options.logger.warn(`the list of folders can't be read: ${errorMessage(err)}`);
      return [];
    }
  }
}
