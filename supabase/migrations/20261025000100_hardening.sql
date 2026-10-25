-- Hardening: database-level business rules and least-privilege permissions.
-- Additive for data (no rows deleted). The API uses the service_role key, which is not
-- affected; the browser only uses Supabase for sign-in, so no app feature changes.

-- ---------------------------------------------------------------
-- 1. A signed agreement must have a signing date (was enforced by the API only).
-- ---------------------------------------------------------------
alter table public.author_agreements
  add constraint agreement_signed_requires_date check (status <> 'signed' or signed_at is not null);

-- ---------------------------------------------------------------
-- 2. A published book must name its copyright owner (was enforced by the API only).
--    The three published demonstration books have none yet, so record the truth first:
--    their placeholder content was written by Pageora for testing.
-- ---------------------------------------------------------------
update public.books
  set copyright_holder = 'Pageora (demonstration content)'
  where is_demo and nullif(btrim(coalesce(copyright_holder, '')), '') is null;

alter table public.books drop constraint books_publish_requirements;
alter table public.books add constraint books_publish_requirements check (
  status <> 'published'
  or (
    cover_path is not null
    and file_path is not null
    and rights_cleared
    and price_minor > 0
    and nullif(btrim(coalesce(copyright_holder, '')), '') is not null
  )
);

-- ---------------------------------------------------------------
-- 3. Least privilege for the browser roles (anon = visitors, authenticated = signed-in users).
--    Remove everything, then grant back only what the row-level security policies use.
--    (Revoking a table privilege also removes its column privileges, so books is re-granted.)
-- ---------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- Public catalogue data (policies: "Anyone reads categories", "Anyone reads published books")
grant select on public.categories to anon, authenticated;
grant select (id, slug, title, subtitle, description, contents, category_id, price_minor, currency, format,
  page_count, language, cover_path, preview_path, status, is_featured, is_demo, published_at)
  on public.books to anon, authenticated;

-- A signed-in user's own rows only (policies: "Users read own ...")
grant select on public.profiles, public.orders, public.order_items, public.entitlements to authenticated;

-- The API's server key keeps full access to call the money-critical functions.
grant execute on function public.create_pending_order(uuid, uuid[], boolean) to service_role;
grant execute on function public.apply_payment_result(text, text, text, text, integer, text, text, jsonb) to service_role;
grant execute on function public.mark_order_refunded(uuid, uuid, text) to service_role;
grant execute on function public.convert_submission_to_draft(uuid, uuid) to service_role;

-- ---------------------------------------------------------------
-- 4. Future tables, sequences and functions created by migrations (role postgres) no longer
--    get automatic access for the browser roles. Each future migration must grant explicitly.
-- ---------------------------------------------------------------
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;
