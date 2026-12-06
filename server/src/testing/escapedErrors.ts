import { errorMessage } from "../lib/errors.js";

export async function escapedErrors(run: () => Promise<void>, settleMs = 20): Promise<string[]> {
  const caught: string[] = [];
  const keep = (err: unknown): void => {
    caught.push(errorMessage(err));
  };
  process.on("unhandledRejection", keep);
  process.on("uncaughtException", keep);
  try {
    await run();
    await new Promise((resolve) => setTimeout(resolve, settleMs));
  } catch (err) {
    keep(err);
  } finally {
    process.off("unhandledRejection", keep);
    process.off("uncaughtException", keep);
  }
  return caught;
}
