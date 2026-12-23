// Hasil Server Action: kesalahan yang dikenal menjadi pesan, sisanya dicatat di log.
import { ApiError } from './errors.ts';

export type Result<T = object> = Promise<({ error: null } & T) | { error: string }>;
export async function attempt<T extends object>(work: () => Promise<T>): Result<T> {
  try { return { error: null, ...(await work()) }; } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    console.error(e);
    return { error: 'Something failed here. Try again.' };
  }
}
