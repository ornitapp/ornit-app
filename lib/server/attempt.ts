// Server Action results: known errors become a message, the rest go to the log.
import { ApiError } from './errors.ts';

export type Result<T = object> = Promise<({ error: null } & T) | { error: string }>;
export async function attempt<T extends object>(work: () => Promise<T>): Result<T> {
  try { return { error: null, ...(await work()) }; } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    console.error(e);
    return { error: 'Something failed here. Try again.' };
  }
}
