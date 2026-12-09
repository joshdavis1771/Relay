begin;

create table public.relay_workspace (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 0
);
insert into public.relay_workspace default values;

create table public.relay_conversations (
  id text primary key,
  payload jsonb not null check (jsonb_typeof(payload) = 'object')
);
create table public.relay_delivery_attempts (
  id text primary key,
  status text not null check (status in ('pending', 'sent'))
);
create table public.relay_assignment_notices (
  id uuid primary key,
  member text not null,
  conversation_id text not null,
  created bigint not null,
  is_read boolean not null
);
create table public.relay_push_devices (
  id text primary key,
  member text not null,
  subscription jsonb not null
);

alter table public.relay_workspace enable row level security;
alter table public.relay_conversations enable row level security;
alter table public.relay_delivery_attempts enable row level security;
alter table public.relay_assignment_notices enable row level security;
alter table public.relay_push_devices enable row level security;

revoke all on public.relay_workspace, public.relay_conversations, public.relay_delivery_attempts,
  public.relay_assignment_notices, public.relay_push_devices from anon, authenticated;
grant select, insert, update, delete on public.relay_workspace, public.relay_conversations,
  public.relay_delivery_attempts, public.relay_assignment_notices, public.relay_push_devices to service_role;

-- Rebuild the workspace snapshot expected by the Node server.
create function public.relay_load() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('revision', revision, 'data', jsonb_build_object(
    'threads', coalesce((select jsonb_object_agg(id, payload) from public.relay_conversations), '{}'),
    'attempts', coalesce((select jsonb_object_agg(id, status) from public.relay_delivery_attempts), '{}'),
    'notifications', coalesce((select jsonb_object_agg(member, alerts) from (
      select member, jsonb_agg(jsonb_build_object('id', id, 'threadId', conversation_id,
        'created', created, 'read', is_read) order by created desc, id desc) as alerts
      from public.relay_assignment_notices group by member
    ) grouped), '{}'),
    'pushSubscriptions', coalesce((select jsonb_object_agg(id,
      jsonb_build_object('member', member, 'subscription', subscription)) from public.relay_push_devices), '{}')
  )) from public.relay_workspace where singleton;
$$;

create function public.relay_save(expected_revision bigint, snapshot jsonb) returns bigint
language plpgsql set search_path = '' as $$
declare next_revision bigint;
begin
  -- Advance the revision in the same transaction as the snapshot changes.
  update public.relay_workspace set revision = revision + 1
    where singleton and revision = expected_revision
    returning revision into next_revision;
  if not found then
    raise exception 'Relay workspace changed; reload before writing' using errcode = '40001';
  end if;

  insert into public.relay_conversations (id, payload)
    select key, value from jsonb_each(snapshot -> 'threads')
    on conflict (id) do update set payload = excluded.payload
    where relay_conversations.payload is distinct from excluded.payload;
  delete from public.relay_conversations where not ((snapshot -> 'threads') ? id);

  insert into public.relay_delivery_attempts (id, status)
    select key, value from jsonb_each_text(snapshot -> 'attempts')
    on conflict (id) do update set status = excluded.status
    where relay_delivery_attempts.status is distinct from excluded.status;
  delete from public.relay_delivery_attempts where not ((snapshot -> 'attempts') ? id);

  insert into public.relay_assignment_notices (id, member, conversation_id, created, is_read)
    select (notice ->> 'id')::uuid, member.key, notice ->> 'threadId',
      (notice ->> 'created')::bigint, (notice ->> 'read')::boolean
    from jsonb_each(snapshot -> 'notifications') member
    cross join lateral jsonb_array_elements(member.value) notice
    on conflict (id) do update set is_read = excluded.is_read
    where relay_assignment_notices.is_read is distinct from excluded.is_read;
  delete from public.relay_assignment_notices current_notice where not exists (
    select 1 from jsonb_array_elements(coalesce(snapshot -> 'notifications' -> current_notice.member, '[]')) notice
    where notice ->> 'id' = current_notice.id::text
  );

  insert into public.relay_push_devices (id, member, subscription)
    select key, value ->> 'member', value -> 'subscription' from jsonb_each(snapshot -> 'pushSubscriptions')
    on conflict (id) do update set member = excluded.member, subscription = excluded.subscription
    where (relay_push_devices.member, relay_push_devices.subscription) is distinct from (excluded.member, excluded.subscription);
  delete from public.relay_push_devices where not ((snapshot -> 'pushSubscriptions') ? id);

  return next_revision;
end;
$$;

revoke execute on function public.relay_load(), public.relay_save(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.relay_load(), public.relay_save(bigint, jsonb) to service_role;

commit;
