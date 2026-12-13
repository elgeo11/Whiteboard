-- Published artwork discussions and engagement.
begin;

create table public.work_comments (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index work_comments_work_created_idx on public.work_comments(work_id, created_at desc);

alter table public.work_comments enable row level security;
grant select on public.work_comments to anon, authenticated;
grant insert, update, delete on public.work_comments to authenticated;

create policy "Comments on published work are publicly readable"
on public.work_comments for select to anon, authenticated
using (exists (select 1 from public.works w where w.id = work_id and w.status = 'published'));
create policy "Signed-in users comment on published work"
on public.work_comments for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.works w where w.id = work_id and w.status = 'published'
));
create policy "Users edit their own comments"
on public.work_comments for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()) and char_length(body) between 1 and 1000);
create policy "Users delete their own comments"
on public.work_comments for delete to authenticated
using (user_id = (select auth.uid()));

commit;
