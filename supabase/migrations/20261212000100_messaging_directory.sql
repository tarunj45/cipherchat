alter table public.profiles add column discoverable boolean not null default true;
alter table public.profiles add column messaging_enabled boolean not null default false;
grant select (discoverable) on public.profiles to authenticated;
grant update (discoverable) on public.profiles to authenticated;

create schema if not exists private;
create table private.directory_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minute_start timestamptz not null,
  lookups integer not null check (lookups between 1 and 30)
);

create function public.mark_messaging_enabled()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles set messaging_enabled = true where user_id = (select auth.uid());
$$;

create function public.find_messaging_contact(requested_username text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  requester uuid := auth.uid();
  window_start timestamptz := date_trunc('minute', clock_timestamp());
begin
  if requester is null or requested_username is null or requested_username !~ '^[a-z0-9_]{3,24}$' then
    return null;
  end if;

  insert into private.directory_rate_limits as limits (user_id, minute_start, lookups)
  values (requester, window_start, 1)
  on conflict (user_id) do update set
    minute_start = excluded.minute_start,
    lookups = case when limits.minute_start < excluded.minute_start then 1 else limits.lookups + 1 end
  where limits.minute_start < excluded.minute_start or limits.lookups < 30;

  if not found then
    raise sqlstate 'PT429' using message = 'Directory lookup limit exceeded';
  end if;

  return (select jsonb_build_object('user_id', user_id, 'username', username, 'display_name', display_name)
    from public.profiles
    where username = requested_username and discoverable and messaging_enabled and user_id <> requester);
end;
$$;

revoke execute on function public.mark_messaging_enabled() from public, anon;
revoke execute on function public.find_messaging_contact(text) from public, anon;
grant execute on function public.mark_messaging_enabled() to authenticated;
grant execute on function public.find_messaging_contact(text) to authenticated;

create function public.set_profile_discoverable(visible boolean)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  update public.profiles set discoverable = visible
  where user_id = (select auth.uid())
  returning jsonb_build_object('discoverable', discoverable);
$$;

revoke execute on function public.set_profile_discoverable(boolean) from public, anon;
grant execute on function public.set_profile_discoverable(boolean) to authenticated;
