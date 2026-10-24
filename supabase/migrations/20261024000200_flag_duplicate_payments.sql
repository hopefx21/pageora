-- If an order is already paid and a second, different payment succeeds for it
-- (customer paid twice), record it but flag it for a refund review.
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

revoke execute on function public.apply_payment_result(text, text, text, text, integer, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.apply_payment_result(text, text, text, text, integer, text, text, jsonb) to service_role;
