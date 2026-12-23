// Runs every time a connection pool opens, so every statement must be safe to repeat.
// RLS is on without policies: on Supabase, the tables can't be read through its public API.
const TABLES = ['nonces', 'accounts', 'sessions', 'agents', 'versions', 'agent_keys', 'guards', 'checks', 'actions', 'webhooks', 'deliveries', 'site', 'admin_sessions', 'admin_tries'];

export const SCHEMA = `
create table if not exists nonces (nonce text primary key, expires_at timestamptz not null);
create table if not exists accounts (id text primary key, wallet text not null unique, created_at timestamptz not null default now());
create table if not exists sessions (token_hash text primary key, account_id text not null references accounts on delete cascade, expires_at timestamptz not null);
create table if not exists agents (id text primary key, account_id text not null references accounts on delete cascade, name text not null, about text not null default '', created_at timestamptz not null default now());
create table if not exists versions (id text primary key, agent_id text not null references agents on delete cascade, label text not null, created_at timestamptz not null default now(), unique (agent_id, label));
create table if not exists agent_keys (id text primary key, agent_id text not null references agents on delete cascade, key_hash text not null unique, hint text not null, created_at timestamptz not null default now(), revoked_at timestamptz);
create table if not exists guards (
  id text primary key, version_id text not null references versions on delete cascade, wallet text not null, limits jsonb not null,
  proof_message text not null, proof_signature text not null, public_id text unique,
  started_at timestamptz not null, stopped_at timestamptz,
  read_block bigint not null, read_nonce int not null, read_at timestamptz not null,
  day date not null, day_start_usd double precision not null, day_flow_usd double precision not null default 0);
create unique index if not exists one_running_guard on guards (wallet) where stopped_at is null;
create table if not exists checks (
  id text primary key, guard_id text not null references guards on delete cascade, key_id text references agent_keys on delete set null,
  action jsonb not null, usd double precision not null default 0, reason text, decision text not null, rules jsonb not null, problem text, message text not null,
  ai jsonb not null, receipt_id text unique, reply_hash text, created_at timestamptz not null default now());
create index if not exists checks_by_guard on checks (guard_id, created_at desc);
create index if not exists checks_by_key on checks (key_id, created_at desc);
create table if not exists actions (
  id bigint generated always as identity primary key, guard_id text not null references guards on delete cascade, tx_hash text not null,
  kind text not null, what text not null, usd double precision not null default 0, label text not null,
  check_id text unique references checks on delete set null, at timestamptz not null, unique (guard_id, tx_hash));
create index if not exists actions_by_guard on actions (guard_id, at desc);
alter table agent_keys add column if not exists test boolean not null default false;
alter table checks add column if not exists test boolean not null default false;
alter table checks add column if not exists approval text;
alter table checks add column if not exists decided_at timestamptz;
create index if not exists checks_waiting on checks (created_at) where approval = 'waiting';
create table if not exists webhooks (account_id text primary key references accounts on delete cascade, url text not null, secret text not null, on_block boolean not null, on_action boolean not null, created_at timestamptz not null default now());
create table if not exists deliveries (
  id text primary key, account_id text not null references webhooks on delete cascade, event text not null, payload jsonb not null,
  attempts int not null default 0, next_at timestamptz not null default now(), status text, delivered_at timestamptz, created_at timestamptz not null default now());
alter table webhooks add column if not exists on_approval boolean not null default true;
create table if not exists site (key text primary key, value text not null);
create table if not exists admin_sessions (token_hash text primary key, expires_at timestamptz not null);
create table if not exists admin_tries (at timestamptz not null default now());
create index if not exists deliveries_due on deliveries (next_at) where delivered_at is null;
create index if not exists deliveries_by_account on deliveries (account_id, created_at desc);
${TABLES.map((t) => `alter table ${t} enable row level security;`).join('\n')}
`;
