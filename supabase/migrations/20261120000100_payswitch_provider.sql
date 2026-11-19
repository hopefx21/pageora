-- PaySwitch theTeller as a payment provider.
-- Non-destructive: no rows are changed or deleted.
--  1. Allow 'payswitch' in payments.provider (existing values 'flutterwave' and 'mock' stay allowed).
--  2. A small partial index so the background check can find waiting payments quickly.
-- Order/payment states (pending, successful, failed, cancelled) and apply_payment_result are reused unchanged.

begin;

alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments add constraint payments_provider_check
  check (provider in ('flutterwave', 'mock', 'payswitch'));

create index if not exists payments_waiting_idx
  on public.payments (provider, created_at)
  where status in ('initialized', 'pending');

commit;
