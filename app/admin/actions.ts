'use server';
import { revalidatePath } from 'next/cache';
import { attempt } from '@/lib/server/attempt';
import { ApiError } from '@/lib/server/errors';
import { adminEnter, adminLeave, isAdmin, parseSite, saveSite, type Site } from '@/lib/server/site';

export const enterAdmin = async (password: string) => attempt(async () => { await adminEnter(password); revalidatePath('/admin'); return {}; });
export const leaveAdmin = async () => attempt(async () => { await adminLeave(); revalidatePath('/admin'); return {}; });
export const updateSite = async (raw: Site) => attempt(async () => {
  if (!(await isAdmin())) throw new ApiError(401, 'unauthorized', 'You are signed out. Sign in again.');
  const site = parseSite(raw ?? {});
  await saveSite(site);
  revalidatePath('/', 'layout'); // the links are on every page
  return { site };
});
