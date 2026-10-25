-- Free books (no payment, added to the reader's library) and clear labelling of test (mock)
-- payments so they are never counted as real money. Additive: no rows are deleted.

-- ---------------------------------------------------------------
-- 1. Free vs paid books
-- ---------------------------------------------------------------
alter table public.books
  add column if not exists access_type text not null default 'paid' check (access_type in ('paid', 'free'));

-- A free book never has a price (even as a draft), so it can't be charged for by mistake.
alter table public.books add constraint books_free_has_no_price check (access_type <> 'free' or price_minor = 0);

alter table public.books drop constraint books_publish_requirements;
alter table public.books add constraint books_publish_requirements check (
  status <> 'published'
  or (
    cover_path is not null
    and file_path is not null
    and rights_cleared
    and nullif(btrim(coalesce(copyright_holder, '')), '') is not null
    and assets_location = 'public'
    and ((access_type = 'paid' and price_minor > 0) or (access_type = 'free' and price_minor = 0))
  )
);

-- The catalogue may show whether a book is free.
grant select (id, slug, title, subtitle, description, contents, category_id, price_minor, currency, format,
  page_count, language, cover_path, preview_path, status, is_featured, is_demo, published_at, access_type)
  on public.books to anon, authenticated;

-- How a reader got a book: bought it, or claimed it free.
alter table public.entitlements
  add column if not exists source text not null default 'purchase' check (source in ('purchase', 'free'));

-- ---------------------------------------------------------------
-- 2. Test (mock) payments are labelled, never counted as revenue
-- ---------------------------------------------------------------
alter table public.orders add column if not exists is_test boolean not null default false;
alter table public.author_royalties add column if not exists is_test boolean not null default false;

-- Label existing orders that were paid only through the development mock provider.
update public.orders o set is_test = true
  where exists (select 1 from public.payments p where p.order_id = o.id and p.provider = 'mock')
    and not exists (select 1 from public.payments p where p.order_id = o.id and p.provider <> 'mock');
update public.author_royalties r set is_test = true
  from public.order_items oi join public.orders o on o.id = oi.order_id
  where r.order_item_id = oi.id and o.is_test;

-- ---------------------------------------------------------------
-- 3. Orders are for PAID books only (free books are claimed, not bought)
-- ---------------------------------------------------------------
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

  if exists (select 1 from public.books b where b.id = any (v_ids) and b.access_type = 'free') then
    raise exception 'FREE_BOOK';
  end if;

  select count(*), coalesce(sum(b.price_minor), 0) into v_found, v_total
  from public.books b
  where b.id = any (v_ids) and b.status = 'published' and b.access_type = 'paid' and b.price_minor > 0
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

-- ---------------------------------------------------------------
-- 4. Payment results: same logic as before, plus test labelling for the mock provider
-- ---------------------------------------------------------------
create or replace function public.apply_payment_result(
  p_provider text,
  p_tx_ref text,
  p_provider_transaction_id text,
  p_status text,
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
  v_is_test boolean := (p_provider = 'mock');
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
    elsif v_order.status in ('paid', 'refunded') then
      update public.payments
        set status = 'successful', verified_at = now(), failure_reason = 'duplicate_payment_review_refund',
            provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id)
        where id = v_payment.id;
      v_outcome := 'duplicate_payment_needs_review';
    else
      update public.payments
        set status = 'successful', verified_at = now(), failure_reason = null,
            provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id)
        where id = v_payment.id;
      update public.orders set status = 'paid', paid_at = coalesce(paid_at, now()), is_test = v_is_test where id = v_order.id;

      insert into public.entitlements (user_id, book_id, order_id, source)
      select v_order.user_id, oi.book_id, v_order.id, 'purchase'
      from public.order_items oi
      where oi.order_id = v_order.id and v_order.user_id is not null
      on conflict (user_id, book_id) do update
        set revoked_at = null, order_id = excluded.order_id, granted_at = now(), source = 'purchase'
        where public.entitlements.revoked_at is not null;

      insert into public.author_royalties
        (order_item_id, author_id, agreement_id, calculation_basis, gross_minor, share_bps, amount_minor, currency, is_test)
      select oi.id, (s ->> 'author_id')::uuid, (s ->> 'agreement_id')::uuid, s ->> 'basis',
        oi.price_minor_snapshot, (s ->> 'share_bps')::integer,
        floor(oi.price_minor_snapshot::numeric * (s ->> 'share_bps')::integer / 10000)::integer,
        v_order.currency, v_is_test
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
      'amount_minor', p_amount_minor, 'currency', p_currency, 'is_test', v_is_test));
  return v_outcome;
end $$;

-- ---------------------------------------------------------------
-- 5. Claiming a free book: adds it to the reader's library. No order, no payment.
-- ---------------------------------------------------------------
create or replace function public.claim_free_book(p_user_id uuid, p_book_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_book public.books;
begin
  select * into v_book from public.books where id = p_book_id;
  if not found or v_book.status <> 'published' then raise exception 'BOOK_UNAVAILABLE'; end if;
  if v_book.access_type <> 'free' then raise exception 'NOT_FREE'; end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then raise exception 'USER_NOT_FOUND'; end if;

  insert into public.entitlements (user_id, book_id, order_id, source)
  values (p_user_id, p_book_id, null, 'free')
  on conflict (user_id, book_id) do nothing;
  if not found then
    return 'already_in_library';
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (p_user_id, 'library.free_claimed', 'book', p_book_id::text, null);
  return 'added';
end $$;

revoke execute on function public.create_pending_order(uuid, uuid[], boolean) from public, anon, authenticated;
revoke execute on function public.apply_payment_result(text, text, text, text, integer, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.claim_free_book(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_pending_order(uuid, uuid[], boolean) to service_role;
grant execute on function public.apply_payment_result(text, text, text, text, integer, text, text, jsonb) to service_role;
grant execute on function public.claim_free_book(uuid, uuid) to service_role;
