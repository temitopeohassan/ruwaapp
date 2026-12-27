-- A user's customer record at a payments/KYC partner (Paystack customer codes).
create table provider_customers (
  provider     text not null,
  user_id      uuid not null references users(id),
  customer_ref text not null,
  created_at   timestamptz not null default now(),
  primary key (provider, user_id),
  unique (provider, customer_ref)
);

-- BVN checks can now wait for a partner's answer. One at a time per user.
create unique index kyc_checks_one_pending on kyc_checks (user_id, type) where status = 'pending';
