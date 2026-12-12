create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select (user_id, username, display_name) on public.profiles to authenticated;
grant insert (user_id, username, display_name) on public.profiles to authenticated;
grant update (username, display_name, updated_at) on public.profiles to authenticated;

create policy "Read own profile" on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Create own profile" on public.profiles for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Update own profile" on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.save_profile(requested_username text, requested_display_name text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  insert into public.profiles (user_id, username, display_name)
  values (auth.uid(), requested_username, btrim(requested_display_name))
  on conflict (user_id) do update set
    username = excluded.username,
    display_name = excluded.display_name,
    updated_at = now()
  returning jsonb_build_object('username', username, 'display_name', display_name);
$$;

revoke execute on function public.save_profile(text, text) from public, anon;
grant execute on function public.save_profile(text, text) to authenticated;
