// Postgres lewat DATABASE_URL. Tanpa itu, pengembangan lokal memakai Postgres tertanam (PGlite) di .data/.
import { SCHEMA } from './schema.ts';

export type Row = Record<string, any>;
export type Query = <T extends Row = Row>(sql: string, params?: unknown[]) => Promise<T[]>;
type Db = { query: Query; tx: <T>(work: (query: Query) => Promise<T>) => Promise<T> };

async function open(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    pool.on('error', (e) => console.error('db pool', e.message));
    await pool.query(SCHEMA);
    return {
      query: async (sql, params) => (await pool.query(sql, params)).rows as any,
      tx: async (work) => {
        const client = await pool.connect();
        try {
          await client.query('begin');
          const out = await work(async (sql, params) => (await client.query(sql, params)).rows as any);
          await client.query('commit');
          return out;
        } catch (e) {
          await client.query('rollback').catch(() => {});
          throw e;
        } finally { client.release(); }
      },
    };
  }
  if (process.env.NODE_ENV === 'production' && !process.env.LOCAL_DB) throw new Error('DATABASE_URL is not set.');
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.LOCAL_DB ?? '.data/pg';
  if (dir !== 'memory://') (await import('node:fs')).mkdirSync(dir, { recursive: true });
  const lite = new PGlite(dir);
  await lite.exec(SCHEMA);
  return {
    query: async (sql, params) => (await lite.query(sql, params)).rows as any,
    tx: (work) => lite.transaction((t) => work(async (sql, params) => (await t.query(sql, params)).rows as any)) as any,
  };
}

// Disimpan di globalThis agar hot reload tidak membuka database dua kali.
const slot = globalThis as unknown as { ornitDb?: Promise<Db> };
const db = () => (slot.ornitDb ??= open().catch((e) => { slot.ornitDb = undefined; throw e; }));

export const query: Query = async (sql, params) => (await db()).query(sql, params);
export const tx: Db['tx'] = async (work) => (await db()).tx(work);
