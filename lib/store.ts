'use client';
// Guards made by demo visitors, kept in the browser only. Real guards live in lib/server.
import { useSyncExternalStore } from 'react';
import { guards as seeded, type Guard } from './demo';

const KEY = 'demo-guards-v1';
const NONE: Guard[] = [];
let raw: string | null = null;
let cache = NONE;
let memory: string | null = null; // fallback when storage is blocked
const listeners = new Set<() => void>();

function read(): Guard[] {
  let next = memory;
  try { next = localStorage.getItem(KEY) ?? memory; } catch {}
  if (next !== raw) {
    raw = next;
    try { cache = next ? (JSON.parse(next) as Guard[]) : NONE; } catch { cache = NONE; }
  }
  return cache;
}
function write(list: Guard[]) {
  memory = JSON.stringify(list);
  try { localStorage.setItem(KEY, memory); } catch {}
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  addEventListener('storage', l);
  return () => { listeners.delete(l); removeEventListener('storage', l); };
};

const subscribeNothing = () => () => {};
/** false during server rendering, so a local guard is not taken for missing too early. */
export const useReady = () => useSyncExternalStore(subscribeNothing, () => true, () => false);

export function useGuards() {
  const local = useSyncExternalStore(subscribe, read, () => NONE);
  return {
    guards: [...local, ...seeded],
    add: (g: Guard) => write([g, ...read()]),
    stop: (id: string) => write(read().map((g) => (g.id === id ? { ...g, status: 'Stopped' as const } : g))),
    remove: (id: string) => write(read().filter((g) => g.id !== id)),
  };
}
