-- SimpleWhiteboard publishing foundation
-- Phase 1: identity, publication metadata, version records, reports and private storage.
-- Drawing document serialization and publishing UI are implemented in later phases.

begin;

-- Keep updated_at consistent without relying on the browser clock.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Public profile data is deliberately separated from auth.users.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  display_name text not null default '',
  bio text not null default '',
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,24}$'),
  constraint profiles_display_name_length check (char_length(display_name) <= 40),
  constraint profiles_bio_length check (char_length(bio) <= 240)
);

create unique index profiles_username_lower_unique
  on public.profiles (lower(username));

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- A profile is created transactionally with its Auth account.
-- The username is supplied in sign-up user metadata; if omitted, a deterministic
-- fallback is generated. A collision intentionally rejects signup instead of
-- silently assigning a different username.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_username text;
  requested_display_name text;
begin
  requested_username := lower(coalesce(new.raw_user_meta_data ->> 'username', ''));
  requested_display_name := coalesce(new.raw_user_meta_data ->> 'display_name', '');

  if requested_username = '' then
    requested_username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 12);
  end if;

  if requested_username !~ '^[a-z0-9_]{3,24}$' then
    raise exception 'Username must be 3-24 characters and contain only lowercase letters, numbers, and underscores.';
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    requested_username,
    left(requested_display_name, 40)
  );

  return new;
end;
$$;

create trigger on_auth_user_created_create_profile
after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- These routines are trigger-only implementation details, not client RPCs.
revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

-- Work records contain metadata only. The actual document and preview live in
-- private Storage buckets and are referenced by immutable version records.
create table public.works (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  public_id text not null,
  status text not null default 'draft',
  published_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  constraint works_title_length check (
    char_length(btrim(title)) between 1 and 80
  ),
  constraint works_public_id_format check (
    public_id ~ '^[a-z0-9]+([_-][a-z0-9]+)*$'
    and char_length(public_id) between 3 and 48
  ),
  constraint works_status_check check (
    status in ('draft', 'published', 'unpublished')
  ),
  constraint works_published_state_consistent check (
    status <> 'published'
    or (published_version_id is not null and published_at is not null)
  ),
  constraint works_id_owner_unique unique (id, owner_id)
);

create unique index works_public_id_lower_unique
  on public.works (lower(public_id));

create index works_owner_updated_idx
  on public.works (owner_id, updated_at desc);

create index works_publication_feed_idx
  on public.works (published_at desc)
  where status = 'published';

create trigger works_set_updated_at
before update on public.works
for each row execute function public.set_updated_at();

-- Version records are append-only from the browser's perspective. Each version
-- points to one JSON document and one preview object in private Storage.
create table public.work_versions (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works (id) on delete cascade,
  version_number integer not null,
  document_path text not null unique,
  preview_path text not null unique,
  document_format_version integer not null default 1,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint work_versions_number_positive check (version_number > 0),
  constraint work_versions_format_positive check (document_format_version > 0),
  constraint work_versions_work_number_unique unique (work_id, version_number),
  constraint work_versions_work_id_unique unique (work_id, id),
  constraint work_versions_document_path_matches_identity check (
    document_path = created_by::text || '/' || work_id::text || '/' || id::text || '/document.json'
  ),
  constraint work_versions_preview_path_matches_identity check (
    preview_path = created_by::text || '/' || work_id::text || '/' || id::text || '/preview.png'
    or preview_path = created_by::text || '/' || work_id::text || '/' || id::text || '/preview.webp'
  )
);

-- A work can only point to a version belonging to that same work.
alter table public.works
  add constraint works_published_version_belongs_to_work
  foreign key (id, published_version_id)
  references public.work_versions (work_id, id)
  deferrable initially deferred;

-- Old public IDs are retained as permanent aliases for redirects.
create table public.work_id_aliases (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works (id) on delete cascade,
  old_public_id text not null,
  created_at timestamptz not null default now(),
  constraint work_id_aliases_format check (
    old_public_id ~ '^[a-z0-9]+([_-][a-z0-9]+)*$'
    and char_length(old_public_id) between 3 and 48
  )
);

create unique index work_id_aliases_old_id_lower_unique
  on public.work_id_aliases (lower(old_public_id));

create index work_id_aliases_work_idx
  on public.work_id_aliases (work_id);

-- Basic user reporting foundation. Moderation workflows and administrator roles
-- will be introduced in a later phase.
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  work_id uuid not null references public.works (id) on delete cascade,
  reason text not null,
  details text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now(),
  constraint reports_reason_check check (
    reason in ('inappropriate', 'copyright', 'spam', 'harassment', 'other')
  ),
  constraint reports_details_length check (char_length(details) <= 1000),
  constraint reports_status_check check (
    status in ('open', 'reviewing', 'resolved', 'dismissed')
  )
);

create index reports_work_created_idx
  on public.reports (work_id, created_at desc);

-- Storage buckets remain private. Public access to a published document or
-- preview is granted by Storage RLS only when its work is currently published.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('work-documents', 'work-documents', false, 10485760, array['application/json']),
  ('work-previews', 'work-previews', false, 2097152, array['image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Enable RLS on every application table.
alter table public.profiles enable row level security;
alter table public.works enable row level security;
alter table public.work_versions enable row level security;
alter table public.work_id_aliases enable row level security;
alter table public.reports enable row level security;

-- Remove broad defaults, then grant only the operations used by the app.
revoke all on public.profiles, public.works, public.work_versions,
  public.work_id_aliases, public.reports from anon, authenticated;

grant select on public.profiles to anon, authenticated;
grant select, update on public.profiles to authenticated;

grant select on public.works to anon, authenticated;
grant insert, update, delete on public.works to authenticated;

grant select on public.work_versions to anon, authenticated;
grant insert on public.work_versions to authenticated;

grant select on public.work_id_aliases to anon, authenticated;
grant insert on public.work_id_aliases to authenticated;

grant insert, select on public.reports to authenticated;

-- Profiles are public; only the account owner can edit their own profile.
create policy "Profiles are publicly readable"
on public.profiles for select
to anon, authenticated
using (true);

create policy "Users update their own profile"
on public.profiles for update
to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

-- Public visitors see only published work. Owners can see all their own work.
create policy "Published works are publicly readable"
on public.works for select
to anon, authenticated
using (status = 'published' or (select auth.uid()) = owner_id);

create policy "Users create their own works"
on public.works for insert
to authenticated
with check (
  (select auth.uid()) = owner_id
  and status = 'draft'
  and published_version_id is null
  and published_at is null
);

create policy "Users update their own works"
on public.works for update
to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);

create policy "Users delete their own works"
on public.works for delete
to authenticated
using ((select auth.uid()) = owner_id);

-- Versions are readable by the owner and by everyone when their parent work is
-- published. A version can only be appended to a work owned by the caller.
create policy "Published versions and owner versions are readable"
on public.work_versions for select
to anon, authenticated
using (
  exists (
    select 1
    from public.works w
    where w.id = work_versions.work_id
      and (w.status = 'published' or w.owner_id = (select auth.uid()))
  )
);

create policy "Owners append work versions"
on public.work_versions for insert
to authenticated
with check (
  created_by = (select auth.uid())
  and exists (
    select 1
    from public.works w
    where w.id = work_versions.work_id
      and w.owner_id = (select auth.uid())
  )
);

-- Alias lookup is public only while the destination work is published.
create policy "Published work aliases are publicly readable"
on public.work_id_aliases for select
to anon, authenticated
using (
  exists (
    select 1 from public.works w
    where w.id = work_id
      and (w.status = 'published' or w.owner_id = (select auth.uid()))
  )
);

create policy "Owners create aliases for their own works"
on public.work_id_aliases for insert
to authenticated
with check (
  exists (
    select 1 from public.works w
    where w.id = work_id
      and w.owner_id = (select auth.uid())
  )
);

-- Authenticated users can submit reports and read only their own submissions.
create policy "Users submit reports"
on public.reports for insert
to authenticated
with check (
  reporter_id = (select auth.uid())
  and exists (
    select 1 from public.works w
    where w.id = work_id
      and w.status = 'published'
  )
);

create policy "Users read their own reports"
on public.reports for select
to authenticated
using (reporter_id = (select auth.uid()));

-- Storage ownership is encoded in the first path segment:
-- <auth-user-uuid>/<work-uuid>/<version-uuid>/document.json or preview.png.
create policy "Owners read their own work documents"
on storage.objects for select
to authenticated
using (
  bucket_id = 'work-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Published work documents are readable"
on storage.objects for select
to anon, authenticated
using (
  bucket_id = 'work-documents'
  and exists (
    select 1
    from public.work_versions v
    join public.works w on w.id = v.work_id
    where v.document_path = storage.objects.name
      and w.status = 'published'
  )
);

create policy "Owners upload work documents"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'work-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Owners update work documents"
on storage.objects for update
to authenticated
using (
  bucket_id = 'work-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'work-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Owners delete work documents"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'work-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Owners read their own previews"
on storage.objects for select
to authenticated
using (
  bucket_id = 'work-previews'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Published work previews are readable"
on storage.objects for select
to anon, authenticated
using (
  bucket_id = 'work-previews'
  and exists (
    select 1
    from public.work_versions v
    join public.works w on w.id = v.work_id
    where v.preview_path = storage.objects.name
      and w.status = 'published'
  )
);

create policy "Owners upload work previews"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'work-previews'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Owners update work previews"
on storage.objects for update
to authenticated
using (
  bucket_id = 'work-previews'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'work-previews'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Owners delete work previews"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'work-previews'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

commit;
