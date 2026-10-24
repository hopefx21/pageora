-- Pageora initial schema
-- Money is stored as integer pesewas (minor units). GH₵29.00 = 2900.

-- ---------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------
-- Profiles (one per auth user). Role can only be changed with SQL by an operator.
-- ---------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text check (char_length(display_name) <= 80),
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- New sign-ups get a customer profile. Only display_name is taken from user metadata (never role).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, nullif(left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80), ''))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 500),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.authors (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  display_name text not null check (char_length(display_name) between 1 and 120),
  bio text check (char_length(bio) <= 3000),
  email text,
  phone text,
  website text,
  is_house boolean not null default false,
  is_demo boolean not null default false,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger authors_updated_at before update on public.authors
  for each row execute function public.set_updated_at();

create table public.books (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (char_length(title) between 1 and 200),
  subtitle text check (char_length(subtitle) <= 250),
  description text check (char_length(description) <= 10000),
  contents text check (char_length(contents) <= 5000),
  category_id uuid references public.categories (id) on delete set null,
  price_minor integer not null default 0 check (price_minor between 0 and 10000000),
  currency text not null default 'GHS' check (currency = 'GHS'),
  format text not null default 'PDF' check (format in ('PDF', 'EPUB', 'PDF & EPUB')),
  page_count integer check (page_count > 0),
  language text not null default 'English',
  isbn text,
  cover_path text,
  preview_path text,
  file_path text,
  file_size_bytes bigint,
  status text not null default 'draft' check (status in ('draft', 'published', 'unpublished', 'archived')),
  is_featured boolean not null default false,
  is_demo boolean not null default false,
  rights_cleared boolean not null default false,
  rights_notes text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A book can only be published with a cover, a private sale file, a price, and cleared rights.
  constraint books_publish_requirements check (
    status <> 'published'
    or (cover_path is not null and file_path is not null and rights_cleared and price_minor > 0)
  )
);
create index books_status_idx on public.books (status);
create index books_category_idx on public.books (category_id);
create trigger books_updated_at before update on public.books
  for each row execute function public.set_updated_at();

create table public.book_authors (
  book_id uuid not null references public.books (id) on delete cascade,
  author_id uuid not null references public.authors (id) on delete restrict,
  credit text not null default 'Author',
  position integer not null default 0,
  primary key (book_id, author_id)
);
create index book_authors_author_idx on public.book_authors (author_id);

-- ---------------------------------------------------------------
-- Commerce
-- ---------------------------------------------------------------
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  user_id uuid references public.profiles (id) on delete set null,
  email text not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'cancelled', 'refunded')),
  currency text not null default 'GHS',
  subtotal_minor integer not null check (subtotal_minor >= 0),
  total_minor integer not null check (total_minor > 0),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_user_idx on public.orders (user_id, created_at desc);
create index orders_status_idx on public.orders (status, created_at desc);
create trigger orders_updated_at before update on public.orders
  for each row execute function public.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  book_id uuid not null references public.books (id) on delete restrict,
  title_snapshot text not null,
  price_minor_snapshot integer not null check (price_minor_snapshot >= 0),
  -- [{author_id, agreement_id, share_bps, basis}] captured at checkout time
  author_share_snapshot jsonb not null default '[]'::jsonb,
  unique (order_id, book_id)
);
create index order_items_book_idx on public.order_items (book_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  provider text not null check (provider in ('flutterwave', 'mock')),
  tx_ref text not null unique,
  provider_transaction_id text,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default 'GHS',
  status text not null default 'initialized' check (status in ('initialized', 'pending', 'successful', 'failed', 'cancelled')),
  checkout_url text,
  failure_reason text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_transaction_id)
);
create index payments_order_idx on public.payments (order_id);
create trigger payments_updated_at before update on public.payments
  for each row execute function public.set_updated_at();

-- Every processed provider event. The unique key makes webhook replays harmless.
create table public.payment_events (
  id bigint generated always as identity primary key,
  provider text not null,
  event_key text not null unique,
  payment_id uuid references public.payments (id) on delete set null,
  outcome text,
  payload jsonb,
  received_at timestamptz not null default now()
);
create index payment_events_payment_idx on public.payment_events (payment_id);

-- "This customer owns this book." Downloads are checked against this table only.
create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  book_id uuid not null references public.books (id) on delete restrict,
  order_id uuid references public.orders (id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (user_id, book_id)
);
create index entitlements_book_idx on public.entitlements (book_id);
create index entitlements_order_idx on public.entitlements (order_id);

create table public.download_events (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete set null,
  book_id uuid references public.books (id) on delete set null,
  created_at timestamptz not null default now()
);
create index download_events_user_idx on public.download_events (user_id, created_at desc);
create index download_events_book_idx on public.download_events (book_id);

-- ---------------------------------------------------------------
-- Partner authors
-- ---------------------------------------------------------------
create table public.author_agreements (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.authors (id) on delete restrict,
  book_id uuid references public.books (id) on delete set null,
  rights_scope text not null default 'Ebook (PDF/EPUB) sale via Pageora website',
  territory text not null default 'Worldwide',
  exclusivity text not null default 'non_exclusive' check (exclusivity in ('exclusive', 'non_exclusive')),
  start_date date,
  end_date date,
  revenue_share_bps integer not null default 0 check (revenue_share_bps between 0 and 10000),
  calculation_basis text not null default 'gross_sale' check (calculation_basis in ('gross_sale', 'net_receipts')),
  status text not null default 'draft' check (status in ('draft', 'sent', 'signed', 'terminated')),
  signed_at date,
  agreement_file_path text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agreement_dates check (end_date is null or start_date is null or end_date >= start_date)
);
create index author_agreements_author_idx on public.author_agreements (author_id);
create index author_agreements_book_idx on public.author_agreements (book_id);
create trigger author_agreements_updated_at before update on public.author_agreements
  for each row execute function public.set_updated_at();

create table public.author_royalties (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items (id) on delete restrict,
  author_id uuid not null references public.authors (id) on delete restrict,
  agreement_id uuid references public.author_agreements (id) on delete set null,
  calculation_basis text not null,
  gross_minor integer not null,
  share_bps integer not null,
  amount_minor integer not null,
  currency text not null default 'GHS',
  status text not null default 'accrued' check (status in ('accrued', 'approved', 'paid', 'void')),
  payout_reference text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (order_item_id, author_id)
);
create index author_royalties_author_idx on public.author_royalties (author_id);
create index author_royalties_agreement_idx on public.author_royalties (agreement_id);

create table public.author_submissions (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  user_id uuid references public.profiles (id) on delete set null,
  full_name text not null,
  email text not null,
  phone text,
  pen_name text,
  working_title text not null,
  genre text,
  synopsis text not null,
  word_count integer,
  sample_url text,
  third_party_content text,
  confirms_rights boolean not null check (confirms_rights),
  status text not null default 'received' check (status in ('received', 'in_review', 'info_requested', 'offered', 'declined', 'accepted')),
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index author_submissions_user_idx on public.author_submissions (user_id);
create trigger author_submissions_updated_at before update on public.author_submissions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------
-- Support, newsletter, audit
-- ---------------------------------------------------------------
create table public.support_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  name text not null,
  email text not null,
  topic text not null check (topic in ('order', 'download', 'payment', 'refund', 'author', 'copyright', 'other')),
  order_number text,
  message text not null,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_requests_user_idx on public.support_requests (user_id);
create trigger support_requests_updated_at before update on public.support_requests
  for each row execute function public.set_updated_at();

create table public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  created_at timestamptz not null default now()
);
create unique index newsletter_email_idx on public.newsletter_subscribers (lower(email));

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);

-- ---------------------------------------------------------------
-- Row Level Security: on for every table.
-- The API uses the service role (bypasses RLS). These policies only matter if a
-- browser ever talks to the database directly with a user token: it sees very little.
-- ---------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.authors enable row level security;
alter table public.books enable row level security;
alter table public.book_authors enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
alter table public.entitlements enable row level security;
alter table public.download_events enable row level security;
alter table public.author_agreements enable row level security;
alter table public.author_royalties enable row level security;
alter table public.author_submissions enable row level security;
alter table public.support_requests enable row level security;
alter table public.newsletter_subscribers enable row level security;
alter table public.audit_log enable row level security;

create policy "Users read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

create policy "Anyone reads categories" on public.categories
  for select to anon, authenticated using (true);

create policy "Anyone reads published books" on public.books
  for select to anon, authenticated using (status = 'published');
-- Hide private columns (file path, rights notes) even for published rows.
revoke select on public.books from anon, authenticated;
grant select (id, slug, title, subtitle, description, contents, category_id, price_minor, currency, format,
  page_count, language, cover_path, preview_path, status, is_featured, is_demo, published_at)
  on public.books to anon, authenticated;

create policy "Users read own orders" on public.orders
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users read own order items" on public.order_items
  for select to authenticated using (
    exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );
create policy "Users read own entitlements" on public.entitlements
  for select to authenticated using ((select auth.uid()) = user_id);

-- No client write access anywhere: all writes go through the API.
revoke insert, update, delete on all tables in schema public from anon, authenticated;

-- ---------------------------------------------------------------
-- Money-critical functions (service role only)
-- ---------------------------------------------------------------

-- Creates a pending order using prices from the database, never from the browser.
create or replace function public.create_pending_order(p_user_id uuid, p_book_ids uuid[], p_allow_demo boolean default false)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_email text;
  v_found integer;
  v_total integer;
  v_order public.orders;
  v_number text;
begin
  select array_agg(distinct x) into v_ids from unnest(p_book_ids) as x where x is not null;
  if v_ids is null or cardinality(v_ids) = 0 then
    raise exception 'EMPTY_CART';
  end if;
  if cardinality(v_ids) > 20 then
    raise exception 'TOO_MANY_ITEMS';
  end if;

  select u.email into v_email from auth.users u where u.id = p_user_id;
  if v_email is null then
    raise exception 'USER_NOT_FOUND';
  end if;

  select count(*), coalesce(sum(b.price_minor), 0) into v_found, v_total
  from public.books b
  where b.id = any (v_ids) and b.status = 'published' and b.price_minor > 0
    and (p_allow_demo or not b.is_demo);
  if v_found <> cardinality(v_ids) then
    raise exception 'BOOK_UNAVAILABLE';
  end if;

  if exists (
    select 1 from public.entitlements e
    where e.user_id = p_user_id and e.book_id = any (v_ids) and e.revoked_at is null
  ) then
    raise exception 'ALREADY_OWNED';
  end if;

  v_number := 'PGO-' || to_char(now() at time zone 'utc', 'YYMMDD') || '-'
    || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));

  insert into public.orders (order_number, user_id, email, status, currency, subtotal_minor, total_minor)
  values (v_number, p_user_id, v_email, 'pending', 'GHS', v_total, v_total)
  returning * into v_order;

  insert into public.order_items (order_id, book_id, title_snapshot, price_minor_snapshot, author_share_snapshot)
  select v_order.id, b.id, b.title, b.price_minor,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'author_id', a.author_id, 'agreement_id', a.id,
        'share_bps', a.revenue_share_bps, 'basis', a.calculation_basis))
      from public.author_agreements a
      where a.book_id = b.id and a.status = 'signed' and a.revenue_share_bps > 0
        and (a.start_date is null or a.start_date <= current_date)
        and (a.end_date is null or a.end_date >= current_date)
    ), '[]'::jsonb)
  from public.books b
  where b.id = any (v_ids);

  return v_order;
end $$;

-- Applies a provider-verified payment result. Atomic and idempotent:
-- a repeated event_key returns 'duplicate' and changes nothing.
create or replace function public.apply_payment_result(
  p_provider text,
  p_tx_ref text,
  p_provider_transaction_id text,
  p_status text,              -- successful | failed | cancelled | pending
  p_amount_minor integer,
  p_currency text,
  p_event_key text,
  p_payload jsonb default null
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_payment public.payments;
  v_order public.orders;
  v_outcome text;
begin
  if p_status not in ('successful', 'failed', 'cancelled', 'pending') then
    raise exception 'INVALID_STATUS';
  end if;

  insert into public.payment_events (provider, event_key, payload)
  values (p_provider, p_event_key, p_payload)
  on conflict (event_key) do nothing;
  if not found then
    return 'duplicate';
  end if;

  select * into v_payment from public.payments
  where tx_ref = p_tx_ref and provider = p_provider
  for update;
  if not found then
    update public.payment_events set outcome = 'unknown_reference' where event_key = p_event_key;
    return 'unknown_reference';
  end if;

  select * into v_order from public.orders where id = v_payment.order_id for update;

  if v_payment.status = 'successful' then
    v_outcome := 'already_successful';
  elsif p_status = 'successful' then
    if p_amount_minor is null or p_amount_minor < v_payment.amount_minor or p_currency is distinct from v_payment.currency then
      update public.payments
        set status = 'failed', failure_reason = 'amount_or_currency_mismatch',
            provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id)
        where id = v_payment.id;
      update public.orders set status = 'failed' where id = v_order.id and status = 'pending';
      v_outcome := 'mismatch';
    elsif v_order.status = 'refunded' then
      update public.payments
        set status = 'successful', verified_at = now(),
            provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id)
        where id = v_payment.id;
      v_outcome := 'paid_after_refund_needs_review';
    else
      update public.payments
        set status = 'successful', verified_at = now(), failure_reason = null,
            provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id)
        where id = v_payment.id;
      update public.orders set status = 'paid', paid_at = coalesce(paid_at, now()) where id = v_order.id;

      insert into public.entitlements (user_id, book_id, order_id)
      select v_order.user_id, oi.book_id, v_order.id
      from public.order_items oi
      where oi.order_id = v_order.id and v_order.user_id is not null
      on conflict (user_id, book_id) do update
        set revoked_at = null, order_id = excluded.order_id, granted_at = now()
        where public.entitlements.revoked_at is not null;

      insert into public.author_royalties
        (order_item_id, author_id, agreement_id, calculation_basis, gross_minor, share_bps, amount_minor, currency)
      select oi.id, (s ->> 'author_id')::uuid, (s ->> 'agreement_id')::uuid, s ->> 'basis',
        oi.price_minor_snapshot, (s ->> 'share_bps')::integer,
        floor(oi.price_minor_snapshot::numeric * (s ->> 'share_bps')::integer / 10000)::integer,
        v_order.currency
      from public.order_items oi
      cross join lateral jsonb_array_elements(oi.author_share_snapshot) s
      where oi.order_id = v_order.id
      on conflict (order_item_id, author_id) do nothing;

      v_outcome := 'paid';
    end if;
  elsif p_status in ('failed', 'cancelled') then
    update public.payments
      set status = p_status,
          provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id)
      where id = v_payment.id;
    update public.orders set status = p_status where id = v_order.id and status = 'pending';
    v_outcome := p_status;
  else
    update public.payments set status = 'pending' where id = v_payment.id and status = 'initialized';
    v_outcome := 'pending';
  end if;

  update public.payment_events set payment_id = v_payment.id, outcome = v_outcome where event_key = p_event_key;
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (null, 'payment.' || v_outcome, 'order', v_order.id::text,
    jsonb_build_object('tx_ref', p_tx_ref, 'provider', p_provider, 'status', p_status,
      'amount_minor', p_amount_minor, 'currency', p_currency));
  return v_outcome;
end $$;

-- Marks an order refunded (after the refund is done in the provider dashboard) and removes access.
create or replace function public.mark_order_refunded(p_order_id uuid, p_actor_id uuid, p_note text default null)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
begin
  update public.orders set status = 'refunded' where id = p_order_id and status = 'paid'
  returning * into v_order;
  if not found then
    raise exception 'ORDER_NOT_REFUNDABLE';
  end if;
  update public.entitlements set revoked_at = now() where order_id = p_order_id and revoked_at is null;
  update public.author_royalties r set status = 'void'
    from public.order_items oi
    where r.order_item_id = oi.id and oi.order_id = p_order_id and r.status in ('accrued', 'approved');
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (p_actor_id, 'order.refunded', 'order', p_order_id::text, jsonb_build_object('note', p_note));
  return v_order;
end $$;

revoke execute on function public.create_pending_order(uuid, uuid[], boolean) from public, anon, authenticated;
revoke execute on function public.apply_payment_result(text, text, text, text, integer, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.mark_order_refunded(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.create_pending_order(uuid, uuid[], boolean) to service_role;
grant execute on function public.apply_payment_result(text, text, text, text, integer, text, text, jsonb) to service_role;
grant execute on function public.mark_order_refunded(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------
-- Storage buckets
-- covers + previews are public (marketing material). ebooks + agreements are private.
-- No storage.objects policies are created for anon/authenticated, so private buckets
-- are only reachable through the API (service role) and short-lived signed URLs.
-- ---------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('covers', 'covers', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']),
  ('previews', 'previews', true, 15728640, array['application/pdf']),
  ('ebooks', 'ebooks', false, 52428800, array['application/pdf', 'application/epub+zip']),
  ('agreements', 'agreements', false, 15728640, array['application/pdf'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------
-- Starter categories (structural data, not demo content)
-- ---------------------------------------------------------------
insert into public.categories (slug, name, description, sort_order) values
  ('money-personal-finance', 'Money & Personal Finance', 'Practical guides to budgeting, saving and building financial confidence.', 10),
  ('business-entrepreneurship', 'Business & Entrepreneurship', 'Workbooks and guides for starting and growing small businesses.', 20),
  ('fiction', 'Fiction', 'Novels, novellas and short stories from new and established voices.', 30),
  ('personal-growth', 'Personal Growth', 'Books on habits, learning, careers and wellbeing.', 40),
  ('culture-history', 'Culture & History', 'Writing on Ghanaian and African history, culture and ideas.', 50)
on conflict (slug) do nothing;
