-- Stage 2: author submissions with private manuscript upload, admin review decisions,
-- and copyright-owner tracking on books. Additive only: no tables or rows are deleted.
-- At the time of writing author_submissions has 0 rows; the status remap below is still
-- written to be safe if rows exist.

-- ---------------------------------------------------------------
-- 1. Author submissions: new fields
-- ---------------------------------------------------------------
alter table public.author_submissions
  add column if not exists intended_audience text check (char_length(intended_audience) <= 1000),
  add column if not exists author_bio text check (char_length(author_bio) <= 3000),
  add column if not exists category_id uuid references public.categories (id) on delete set null,
  -- Files live in the PRIVATE "submissions" bucket. Paths are never sent to the public.
  add column if not exists manuscript_path text,
  add column if not exists manuscript_filename text,
  add column if not exists manuscript_size_bytes bigint,
  add column if not exists cover_path text,
  add column if not exists privacy_consent_at timestamptz,
  -- Review decision
  add column if not exists decided_at timestamptz,
  add column if not exists decided_by uuid references public.profiles (id) on delete set null,
  add column if not exists decision_message text check (char_length(decision_message) <= 5000),
  add column if not exists author_notified_at timestamptz,
  -- A royalty rate Pageora PROPOSES. It is not agreed until a signed author_agreement exists.
  add column if not exists proposed_royalty_bps integer check (proposed_royalty_bps between 0 and 10000),
  -- Set once when an accepted submission becomes a draft book (prevents duplicate conversion).
  add column if not exists converted_book_id uuid unique references public.books (id) on delete set null,
  add column if not exists converted_author_id uuid references public.authors (id) on delete set null;

-- New status set, starting at pending_review.
alter table public.author_submissions drop constraint if exists author_submissions_status_check;
update public.author_submissions set status = case status
    when 'received' then 'pending_review'
    when 'info_requested' then 'revisions_requested'
    when 'declined' then 'rejected'
    when 'offered' then 'accepted'
    else status end
  where status in ('received', 'info_requested', 'declined', 'offered');
alter table public.author_submissions alter column status set default 'pending_review';
alter table public.author_submissions add constraint author_submissions_status_check
  check (status in ('pending_review', 'in_review', 'revisions_requested', 'accepted', 'rejected'));

create index if not exists author_submissions_status_idx on public.author_submissions (status, created_at desc);
create index if not exists author_submissions_category_idx on public.author_submissions (category_id);
create index if not exists author_submissions_decided_by_idx on public.author_submissions (decided_by);
create index if not exists author_submissions_converted_author_idx on public.author_submissions (converted_author_id);

-- ---------------------------------------------------------------
-- 2. Books: who owns the copyright, and which submission it came from
-- ---------------------------------------------------------------
alter table public.books
  add column if not exists copyright_holder text check (char_length(copyright_holder) <= 200),
  add column if not exists source text not null default 'house' check (source in ('house', 'partner'));

-- ---------------------------------------------------------------
-- 3. Private bucket for submitted manuscripts and covers
-- No storage policies are created, so only the API (service role) can read or write it.
-- Admins open files through short-lived signed links.
-- ---------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('submissions', 'submissions', false, 26214400, array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/epub+zip',
    'image/jpeg', 'image/png', 'image/webp'
  ])
on conflict (id) do nothing;

-- ---------------------------------------------------------------
-- 4. Turn an ACCEPTED submission into a DRAFT book (never published automatically)
-- Reuses an existing author with the same email instead of creating a duplicate.
-- Calling it twice returns the same book.
-- ---------------------------------------------------------------
create or replace function public.convert_submission_to_draft(p_submission_id uuid, p_actor_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_sub public.author_submissions;
  v_author_id uuid;
  v_book_id uuid;
  v_slug text;
  v_base text;
  v_n integer := 1;
begin
  select * into v_sub from public.author_submissions where id = p_submission_id for update;
  if not found then raise exception 'SUBMISSION_NOT_FOUND'; end if;
  if v_sub.converted_book_id is not null then return v_sub.converted_book_id; end if;
  if v_sub.status <> 'accepted' then raise exception 'SUBMISSION_NOT_ACCEPTED'; end if;

  select a.id into v_author_id from public.authors a
    where a.email is not null and lower(a.email) = lower(v_sub.email)
    order by a.created_at limit 1;

  if v_author_id is null then
    v_base := trim(both '-' from regexp_replace(lower(coalesce(nullif(v_sub.pen_name, ''), v_sub.full_name)), '[^a-z0-9]+', '-', 'g'));
    if v_base = '' then v_base := 'author'; end if;
    v_slug := v_base;
    while exists (select 1 from public.authors where slug = v_slug) loop
      v_n := v_n + 1; v_slug := v_base || '-' || v_n;
    end loop;
    insert into public.authors (slug, display_name, bio, email, phone, is_house, status)
    values (v_slug, coalesce(nullif(v_sub.pen_name, ''), v_sub.full_name), v_sub.author_bio, v_sub.email, v_sub.phone, false, 'active')
    returning id into v_author_id;
  end if;

  v_base := trim(both '-' from regexp_replace(lower(v_sub.working_title), '[^a-z0-9]+', '-', 'g'));
  if v_base = '' then v_base := 'untitled'; end if;
  v_slug := v_base; v_n := 1;
  while exists (select 1 from public.books where slug = v_slug) loop
    v_n := v_n + 1; v_slug := v_base || '-' || v_n;
  end loop;

  insert into public.books (slug, title, description, category_id, price_minor, status, source,
                            copyright_holder, rights_cleared, rights_notes)
  values (v_slug, v_sub.working_title, v_sub.synopsis, v_sub.category_id, 0, 'draft', 'partner',
          v_sub.full_name, false,
          'Created from submission ' || v_sub.reference || '. Rights NOT yet cleared: sign an author agreement first.')
  returning id into v_book_id;

  insert into public.book_authors (book_id, author_id, credit, position) values (v_book_id, v_author_id, 'Author', 0);

  update public.author_submissions
    set converted_book_id = v_book_id, converted_author_id = v_author_id
    where id = p_submission_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (p_actor_id, 'submission.converted', 'submission', p_submission_id::text,
          jsonb_build_object('book_id', v_book_id, 'author_id', v_author_id, 'reference', v_sub.reference));
  return v_book_id;
end $$;

revoke execute on function public.convert_submission_to_draft(uuid, uuid) from public, anon, authenticated;
grant execute on function public.convert_submission_to_draft(uuid, uuid) to service_role;
