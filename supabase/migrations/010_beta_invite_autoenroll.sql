-- 010_beta_invite_autoenroll.sql
-- Dashboard "Invite user" creates an auth.users row but nothing in
-- beta_signups, so the BETA_INVITE_ONLY gate rejected explicitly invited
-- users ("You're not on the beta list yet"). Enroll them at invite time.
-- Applied to prod 2026-06-12 via MCP (with a one-off backfill of invited
-- users who were missing from beta_signups).

create or replace function public.handle_invited_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.invited_at is not null then
    insert into public.beta_signups (email)
    values (lower(new.email))
    on conflict (lower(email)) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_invited on auth.users;
create trigger on_auth_user_invited
  after insert on auth.users
  for each row execute function public.handle_invited_user();
