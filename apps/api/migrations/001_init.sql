-- Ruwa MVP schema. Money is always bigint minor units (kobo / cents).
create extension if not exists pgcrypto;

-- ───────────── Customers & identity ─────────────
create table users (
  id            uuid primary key default gen_random_uuid(),
  phone         text not null unique,
  email         text,
  first_name    text not null,
  last_name     text not null,
  tag           text unique,
  pin_hash      text,
  country       text not null default 'NG',
  status        text not null default 'active' check (status in ('active','frozen','closed')),
  kyc_tier      int  not null default 0 check (kyc_tier between 0 and 3),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table otp_codes (
  id           uuid primary key default gen_random_uuid(),
  phone        text not null,
  code_hash    text not null,
  purpose      text not null,
  attempts     int not null default 0,
  expires_at   timestamptz not null,
  consumed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index otp_codes_phone_idx on otp_codes (phone, created_at desc);

create table sessions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references users(id),
  refresh_token_hash text not null unique,
  device_name        text,
  expires_at         timestamptz not null,
  revoked_at         timestamptz,
  created_at         timestamptz not null default now()
);

create table kyc_checks (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users(id),
  type            text not null check (type in ('bvn','nin','address')),
  reference_last4 text not null,
  status          text not null check (status in ('pending','verified','rejected','manual_review')),
  provider_ref    text,
  reason          text,
  reviewed_by     uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table virtual_accounts (
  user_id        uuid primary key references users(id),
  bank_name      text not null,
  account_number text not null unique,
  account_name   text not null,
  provider_ref   text not null,
  created_at     timestamptz not null default now()
);

create table beneficiaries (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references users(id),
  bank_code      text not null,
  bank_name      text not null,
  account_number text not null,
  account_name   text not null,
  created_at     timestamptz not null default now(),
  unique (user_id, bank_code, account_number)
);

-- ───────────── Ledger (source of truth) ─────────────
-- Postings are signed: debit > 0, credit < 0. Every journal entry must sum to zero per currency.
create table ledger_accounts (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  name       text not null,
  type       text not null check (type in ('asset','liability','revenue','expense','equity')),
  currency   text not null check (currency in ('NGN','USD')),
  user_id    uuid references users(id),
  created_at timestamptz not null default now()
);
create unique index ledger_accounts_user_currency on ledger_accounts (user_id, currency) where user_id is not null;

create table journal_entries (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null,
  description     text not null,
  idempotency_key text not null unique,
  reverses_id     uuid references journal_entries(id),
  metadata        jsonb not null default '{}',
  created_at      timestamptz not null default now()
);

create table postings (
  id          bigserial primary key,
  entry_id    uuid not null references journal_entries(id),
  account_id  uuid not null references ledger_accounts(id),
  amount      bigint not null check (amount <> 0),
  currency    text not null,
  created_at  timestamptz not null default now()
);
create index postings_account_idx on postings (account_id, id);
create index postings_entry_idx on postings (entry_id);

-- Running balance per account, updated in the same transaction as the postings.
create table account_balances (
  account_id uuid primary key references ledger_accounts(id),
  balance    bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- Ledger rows are append-only.
create function ledger_forbid_change() returns trigger language plpgsql as $$
begin
  raise exception 'ledger rows are append-only (% on %)', tg_op, tg_table_name;
end $$;
create trigger postings_append_only before update or delete on postings
  for each row execute function ledger_forbid_change();
create trigger journal_entries_append_only before update or delete on journal_entries
  for each row execute function ledger_forbid_change();

-- Deferred check: each entry balances to zero per currency at commit time.
create function ledger_check_balanced() returns trigger language plpgsql as $$
declare bad record;
begin
  select currency, sum(amount) as total into bad
    from postings where entry_id = new.entry_id
    group by currency having sum(amount) <> 0 limit 1;
  if found then
    raise exception 'journal entry % does not balance in % (off by %)', new.entry_id, bad.currency, bad.total;
  end if;
  return null;
end $$;
create constraint trigger postings_balanced after insert on postings
  deferrable initially deferred for each row execute function ledger_check_balanced();

-- ───────────── Customer-facing transactions ─────────────
create table transactions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references users(id),
  type             text not null check (type in ('deposit','withdrawal','transfer_in','transfer_out','bill_payment','reversal')),
  status           text not null check (status in ('pending','successful','failed','reversed')),
  amount           bigint not null check (amount > 0),
  fee              bigint not null default 0 check (fee >= 0),
  currency         text not null default 'NGN',
  reference        text not null unique,
  provider         text,
  provider_ref     text,
  narration        text,
  counterparty     jsonb not null default '{}',
  metadata         jsonb not null default '{}',
  journal_entry_id uuid references journal_entries(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index transactions_user_idx on transactions (user_id, created_at desc);
create index transactions_status_idx on transactions (status) where status = 'pending';

-- Duplicate-request protection for every money-moving call.
create table idempotency_keys (
  user_id       uuid not null,
  key           text not null,
  request_hash  text not null,
  status_code   int,
  response      jsonb,
  created_at    timestamptz not null default now(),
  primary key (user_id, key)
);

create table webhook_events (
  id           uuid primary key default gen_random_uuid(),
  provider     text not null,
  event_id     text not null,
  payload      jsonb not null,
  processed_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (provider, event_id)
);

-- ───────────── Engagement ─────────────
create table notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id),
  title      text not null,
  body       text not null,
  category   text not null default 'account',
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on notifications (user_id, created_at desc);

create table support_tickets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id),
  subject     text not null,
  category    text not null default 'general',
  status      text not null default 'open' check (status in ('open','pending_customer','resolved','closed')),
  priority    text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  assigned_to uuid,
  transaction_id uuid references transactions(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table support_messages (
  id         uuid primary key default gen_random_uuid(),
  ticket_id  uuid not null references support_tickets(id),
  author     text not null check (author in ('customer','staff')),
  staff_id   uuid,
  body       text not null,
  created_at timestamptz not null default now()
);

-- ───────────── Staff console ─────────────
create table staff_users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  name          text not null,
  role          text not null check (role in ('admin','support','compliance','finance')),
  password_hash text not null,
  created_at    timestamptz not null default now()
);

create table audit_log (
  id          bigserial primary key,
  actor_type  text not null check (actor_type in ('customer','staff','system')),
  actor_id    text,
  action      text not null,
  target_type text,
  target_id   text,
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create trigger audit_log_append_only before update or delete on audit_log
  for each row execute function ledger_forbid_change();

create table feature_flags (
  key         text not null,
  country     text not null,
  enabled     boolean not null default false,
  description text not null,
  updated_at  timestamptz not null default now(),
  primary key (key, country)
);

insert into feature_flags (key, country, enabled, description) values
  ('wallet.ngn',        'NG', true,  'Naira wallet'),
  ('funding.bank',      'NG', true,  'Add money by bank transfer to a dedicated account'),
  ('withdrawals.bank',  'NG', true,  'Withdraw to Nigerian bank accounts'),
  ('transfers.p2p',     'NG', true,  'Send money to other Ruwa users'),
  ('bills.airtime',     'NG', true,  'Airtime top-ups'),
  ('bills.data',        'NG', true,  'Data bundles'),
  ('bills.electricity', 'NG', true,  'Prepaid and postpaid electricity'),
  ('bills.tv',          'NG', true,  'Cable TV subscriptions'),
  ('wallet.usd',        'NG', false, 'US dollar balance (Release 1 should-have, awaiting licensing)'),
  ('fx.convert',        'NG', false, 'Convert between naira and dollars'),
  ('lending.borrow',    'NG', false, 'Borrow naira against dollar savings (Release 2)'),
  ('pools.supply',      'NG', false, 'Earn by supplying liquidity (Release 3)');

-- System ledger accounts.
insert into ledger_accounts (code, name, type, currency) values
  ('NGN:settlement_bank',   'Settlement bank (partner)',     'asset',     'NGN'),
  ('NGN:payout_clearing',   'Payouts in flight',             'liability', 'NGN'),
  ('NGN:bills_clearing',    'Bill payments in flight',       'liability', 'NGN'),
  ('NGN:fee_revenue',       'Fee revenue',                   'revenue',   'NGN'),
  ('NGN:bill_commission',   'Bill payment commission',       'revenue',   'NGN'),
  ('NGN:provider_fees',     'Provider fees',                 'expense',   'NGN'),
  ('NGN:owner_equity',      'Owner equity',                  'equity',    'NGN');
insert into account_balances (account_id) select id from ledger_accounts;

