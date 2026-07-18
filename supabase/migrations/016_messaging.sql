-- 016_messaging.sql
-- 1:1 direct messages with request-to-message: the first message opens a
-- `pending` conversation; the recipient must accept before both sides can
-- chat. Decline freezes the pair (soft block for the beta).
--
-- Design notes:
--   - Two canonical participant columns (user_a < user_b enforced by CHECK)
--     instead of a join table: race-safe find-or-create via the unique pair
--     constraint, and conversations RLS references only its own columns so
--     there is no policy recursion with messages. A join table only becomes
--     necessary for group chat.
--   - messages.reported is a stub for a future report flow (mirrors
--     spot_reviews.reported); no UI writes it yet.
--
-- Depends on:
--   - 006_profiles.sql (set_updated_at)
-- Idempotent.

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  initiated_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','accepted','declined')),

  -- denormalized for inbox sort; owned by the messages AFTER INSERT trigger
  last_message_at        timestamptz,
  last_message_preview   text,
  last_message_sender_id uuid references auth.users(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint conversations_distinct    check (user_a <> user_b),
  constraint conversations_canonical   check (user_a < user_b),
  constraint conversations_pair_unique unique (user_a, user_b)
);

create index if not exists conversations_user_a_idx
  on public.conversations (user_a, last_message_at desc);
create index if not exists conversations_user_b_idx
  on public.conversations (user_b, last_message_at desc);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(body) between 1 and 4000),
  read_at timestamptz,
  reported boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists messages_convo_recent_idx
  on public.messages (conversation_id, created_at desc);
create index if not exists messages_unread_idx
  on public.messages (conversation_id)
  where read_at is null;

drop trigger if exists conversations_set_updated_at on public.conversations;
create trigger conversations_set_updated_at
  before update on public.conversations
  for each row
  execute function public.set_updated_at();

-- Denormalize the latest message onto the conversation. SECURITY DEFINER:
-- the sender has no UPDATE grant on conversations (only recipients may flip
-- status), so the bump must run with the function owner's rights.
create or replace function public.bump_conversation_on_message()
returns trigger
security definer
set search_path = public
language plpgsql as $$
begin
  update public.conversations
     set last_message_at = new.created_at,
         last_message_preview = left(new.body, 140),
         last_message_sender_id = new.sender_id
   where id = new.conversation_id;
  return new;
end; $$;

-- Trigger-only: default EXECUTE grants would expose this SECURITY DEFINER
-- function via PostgREST /rpc — revoke so only the trigger can run it.
revoke execute on function public.bump_conversation_on_message() from public, anon, authenticated;

drop trigger if exists messages_bump_conversation on public.messages;
create trigger messages_bump_conversation
  after insert on public.messages
  for each row
  execute function public.bump_conversation_on_message();

-- ---------------------------------------------------------------------------
-- RLS: conversations — participants only. Policies reference only this
-- table's own columns (no subquery on messages) to avoid policy recursion.
-- ---------------------------------------------------------------------------
alter table public.conversations enable row level security;

drop policy if exists conversations_participant_read on public.conversations;
create policy conversations_participant_read
  on public.conversations
  for select
  using (auth.uid() = user_a or auth.uid() = user_b);

drop policy if exists conversations_participant_insert on public.conversations;
create policy conversations_participant_insert
  on public.conversations
  for insert
  with check (
    (auth.uid() = user_a or auth.uid() = user_b)
    and initiated_by = auth.uid()
  );

-- Only the recipient (not the initiator) may respond to a pending request.
drop policy if exists conversations_recipient_respond on public.conversations;
create policy conversations_recipient_respond
  on public.conversations
  for update
  using (
    (auth.uid() = user_a or auth.uid() = user_b)
    and auth.uid() <> initiated_by
    and status = 'pending'
  )
  with check (
    (auth.uid() = user_a or auth.uid() = user_b)
    and auth.uid() <> initiated_by
  );

-- Column-level hardening: recipients may only flip status; denorm fields are
-- trigger-owned (same pattern as 013's helpful_count grants).
revoke update on public.conversations from authenticated, anon;
grant update (status) on public.conversations to authenticated;

-- ---------------------------------------------------------------------------
-- RLS: messages — participants read; sending requires accepted status, or
-- pending + you are the requester (the request thread itself).
-- ---------------------------------------------------------------------------
alter table public.messages enable row level security;

drop policy if exists messages_participant_read on public.messages;
create policy messages_participant_read
  on public.messages
  for select
  using (
    exists (
      select 1 from public.conversations c
       where c.id = messages.conversation_id
         and (c.user_a = auth.uid() or c.user_b = auth.uid())
    )
  );

drop policy if exists messages_sender_insert on public.messages;
create policy messages_sender_insert
  on public.messages
  for insert
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.conversations c
       where c.id = messages.conversation_id
         and (c.user_a = auth.uid() or c.user_b = auth.uid())
         and (
           c.status = 'accepted'
           or (c.status = 'pending' and c.initiated_by = auth.uid())
         )
    )
  );

-- Recipient may mark messages read; column grant below stops body edits.
drop policy if exists messages_recipient_update on public.messages;
create policy messages_recipient_update
  on public.messages
  for update
  using (
    sender_id <> auth.uid()
    and exists (
      select 1 from public.conversations c
       where c.id = messages.conversation_id
         and (c.user_a = auth.uid() or c.user_b = auth.uid())
    )
  )
  with check (
    sender_id <> auth.uid()
    and exists (
      select 1 from public.conversations c
       where c.id = messages.conversation_id
         and (c.user_a = auth.uid() or c.user_b = auth.uid())
    )
  );

revoke update on public.messages from authenticated, anon;
grant update (read_at) on public.messages to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: postgres_changes streams honor RLS SELECT, so only participants
-- receive events. No prior migration touches the publication; guard because
-- ALTER PUBLICATION ADD TABLE errors if the table is already a member.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table public.conversations;
  end if;
end $$;
