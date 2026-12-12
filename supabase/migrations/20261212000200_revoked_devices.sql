create table public.revoked_messaging_devices (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  device_id text not null check (device_id ~ '^[A-F0-9]{32}$'),
  revoked_at timestamptz not null default now(),
  primary key (user_id, device_id)
);

alter table public.revoked_messaging_devices enable row level security;
revoke all on public.revoked_messaging_devices from public, anon, authenticated;
grant select (device_id) on public.revoked_messaging_devices to authenticated;
grant insert (device_id) on public.revoked_messaging_devices to authenticated;

create policy "Read own revoked device IDs" on public.revoked_messaging_devices for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Record own revoked device IDs" on public.revoked_messaging_devices for insert to authenticated
  with check (user_id = (select auth.uid()));
