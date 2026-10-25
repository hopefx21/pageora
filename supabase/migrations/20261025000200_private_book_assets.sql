-- Covers and previews are public only while a book is published.
-- Files are MOVED between a public bucket and a private one, never deleted.
-- Also records a malware-scan status for submitted manuscripts.

-- ---------------------------------------------------------------
-- 1. Private bucket for covers/previews of books that are not published.
--    No storage policies: only the API (service role) can read it, via short-lived links.
-- ---------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('withdrawn-assets', 'withdrawn-assets', false, 15728640,
   array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'application/pdf'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------
-- 2. Where each book's cover/preview currently lives.
--    Existing books keep 'public' (that is where their files are today). A draft with no
--    files is set to 'private' so its future uploads go to the private bucket.
--    New books default to 'private'.
-- ---------------------------------------------------------------
alter table public.books
  add column if not exists assets_location text not null default 'public'
  check (assets_location in ('public', 'private'));

update public.books
  set assets_location = 'private'
  where status <> 'published' and cover_path is null and preview_path is null;

alter table public.books alter column assets_location set default 'private';

-- A published book's cover/preview must be public (otherwise the store shows broken images).
alter table public.books drop constraint books_publish_requirements;
alter table public.books add constraint books_publish_requirements check (
  status <> 'published'
  or (
    cover_path is not null
    and file_path is not null
    and rights_cleared
    and price_minor > 0
    and nullif(btrim(coalesce(copyright_holder, '')), '') is not null
    and assets_location = 'public'
  )
);

-- Re-grant the safe book columns (new column is NOT exposed to browsers).
grant select (id, slug, title, subtitle, description, contents, category_id, price_minor, currency, format,
  page_count, language, cover_path, preview_path, status, is_featured, is_demo, published_at)
  on public.books to anon, authenticated;

-- ---------------------------------------------------------------
-- 3. Malware-scan status for submitted manuscripts. No scanner is connected yet, so
--    everything is 'not_scanned' and admins must acknowledge that before opening a file.
-- ---------------------------------------------------------------
alter table public.author_submissions
  add column if not exists scan_status text not null default 'not_scanned'
    check (scan_status in ('not_scanned', 'pending', 'clean', 'infected', 'error')),
  add column if not exists scan_detail text check (char_length(scan_detail) <= 500),
  add column if not exists scanned_at timestamptz;
