-- Social profile features: follows, likes and private saves.
begin;

create table public.profile_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followed_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  constraint profile_follows_not_self check (follower_id <> followed_id)
);
create index profile_follows_followed_idx on public.profile_follows(followed_id, created_at desc);

create table public.work_likes (
  user_id uuid not null references auth.users(id) on delete cascade,
  work_id uuid not null references public.works(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, work_id)
);
create index work_likes_work_idx on public.work_likes(work_id, created_at desc);

create table public.work_saves (
  user_id uuid not null references auth.users(id) on delete cascade,
  work_id uuid not null references public.works(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, work_id)
);
create index work_saves_user_idx on public.work_saves(user_id, created_at desc);

alter table public.profile_follows enable row level security;
alter table public.work_likes enable row level security;
alter table public.work_saves enable row level security;

grant select on public.profile_follows to anon, authenticated;
grant insert, delete on public.profile_follows to authenticated;
grant select on public.work_likes to anon, authenticated;
grant insert, delete on public.work_likes to authenticated;
grant select, insert, delete on public.work_saves to authenticated;

create policy "Follow counts are publicly visible"
on public.profile_follows for select to anon, authenticated using (true);
create policy "Users follow profiles"
on public.profile_follows for insert to authenticated
with check (follower_id = (select auth.uid()) and exists (
  select 1 from public.profiles p where p.id = followed_id
));
create policy "Users unfollow profiles"
on public.profile_follows for delete to authenticated
using (follower_id = (select auth.uid()));

create policy "Like counts are publicly visible"
on public.work_likes for select to anon, authenticated using (true);
create policy "Users like published works"
on public.work_likes for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.works w where w.id = work_id and w.status = 'published'
));
create policy "Users remove their likes"
on public.work_likes for delete to authenticated
using (user_id = (select auth.uid()));

create policy "Saves are private to their owner"
on public.work_saves for select to authenticated
using (user_id = (select auth.uid()));
create policy "Users save published works"
on public.work_saves for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.works w where w.id = work_id and w.status = 'published'
));
create policy "Users remove their saves"
on public.work_saves for delete to authenticated
using (user_id = (select auth.uid()));

create or replace function public.get_profile_stats(target_profile_id uuid)
returns table(posts_count bigint, following_count bigint, followers_count bigint, likes_count bigint, saves_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.works w where w.owner_id = target_profile_id and w.status = 'published'),
    (select count(*) from public.profile_follows f where f.follower_id = target_profile_id),
    (select count(*) from public.profile_follows f where f.followed_id = target_profile_id),
    (select count(*) from public.work_likes l join public.works w on w.id = l.work_id where w.owner_id = target_profile_id and w.status = 'published'),
    (select count(*) from public.work_saves s join public.works w on w.id = s.work_id where w.owner_id = target_profile_id and w.status = 'published');
$$;
revoke all on function public.get_profile_stats(uuid) from public;
grant execute on function public.get_profile_stats(uuid) to anon, authenticated;

create or replace function public.get_work_save_count(target_work_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) from public.work_saves s
  join public.works w on w.id = s.work_id
  where s.work_id = target_work_id and w.status = 'published';
$$;
revoke all on function public.get_work_save_count(uuid) from public;
grant execute on function public.get_work_save_count(uuid) to anon, authenticated;

commit;
