-- Fandom Room Tier Lists support.
-- Extends threads and thread_items to support TierMaker-style tier lists alongside polls and rankings,
-- and enables Agree/Disagree feedback on tier_list threads.

alter table public.threads
  add column if not exists tier_config jsonb;

alter table public.threads
  drop constraint if exists threads_thread_type_check;
alter table public.threads
  add constraint threads_thread_type_check
  check (thread_type in ('poll', 'ranking', 'tier_list'));

alter table public.threads
  drop constraint if exists thread_mode_matches_type;
alter table public.threads
  add constraint thread_mode_matches_type check (
    (thread_type = 'poll' and poll_mode is not null and ranking_mode is null and tier_config is null)
    or (thread_type = 'ranking' and ranking_mode is not null and poll_mode is null and tier_config is null)
    or (thread_type = 'tier_list' and poll_mode is null and ranking_mode is null and closes_at is null and tier_config is not null and jsonb_typeof(tier_config) = 'array')
  );

alter table public.thread_items
  add column if not exists tier_key text;

create index if not exists thread_items_thread_tier_idx
  on public.thread_items (thread_id, tier_key, position);

drop function if exists public.create_fandomroom_thread(uuid, text, text, text, text, text, text, text, timestamptz, jsonb);

create or replace function public.create_fandomroom_thread(
  p_thread_id uuid,
  p_thread_type text,
  p_title text,
  p_context text,
  p_topic text,
  p_anime_slug text,
  p_poll_mode text,
  p_ranking_mode text,
  p_closes_at timestamptz,
  p_items jsonb,
  p_tier_config jsonb default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_count integer;
  v_tier_count integer;
  v_valid_tiers integer;
  v_tier_ids text[];
begin
  if v_user is null or (select auth.jwt() ->> 'is_anonymous') = 'true' then
    raise exception 'Create an account and sign in to create a thread.' using errcode = '28000';
  end if;
  if p_thread_type not in ('poll', 'ranking', 'tier_list') then
    raise exception 'Choose a poll, ranking, or tier list.';
  end if;
  if p_title is null or char_length(trim(p_title)) not between 5 and 180 then
    raise exception 'Title must be 5 to 180 characters.';
  end if;
  if p_context is not null and char_length(p_context) > 1000 then
    raise exception 'Context must be 1000 characters or fewer.';
  end if;
  if pg_catalog.jsonb_typeof(p_items) <> 'array' then
    raise exception 'Add image choices to this thread.';
  end if;

  v_count := pg_catalog.jsonb_array_length(p_items);
  if p_thread_type = 'tier_list' then
    if v_count < 2 or v_count > 100 then
      raise exception 'Add between 2 and 100 images to a tier list.';
    end if;
    if p_poll_mode is not null or p_ranking_mode is not null or p_closes_at is not null then
      raise exception 'Invalid settings for a tier list.';
    end if;
    if p_tier_config is null or pg_catalog.jsonb_typeof(p_tier_config) <> 'array' then
      raise exception 'Add at least one tier to this tier list.';
    end if;
    v_tier_count := pg_catalog.jsonb_array_length(p_tier_config);
    if v_tier_count < 1 or v_tier_count > 12 then
      raise exception 'A tier list must have between 1 and 12 tiers.';
    end if;
    select pg_catalog.count(*), pg_catalog.array_agg(t.value ->> 'id')
      into v_valid_tiers, v_tier_ids
    from pg_catalog.jsonb_array_elements(p_tier_config) as t(value)
    where pg_catalog.jsonb_typeof(t.value) = 'object'
      and pg_catalog.char_length(trim(coalesce(t.value ->> 'id', ''))) between 1 and 40
      and pg_catalog.char_length(trim(coalesce(t.value ->> 'label', ''))) between 1 and 40
      and coalesce(t.value ->> 'color', '') ~ '^#[0-9A-Fa-f]{6}$';
    if v_valid_tiers <> v_tier_count then
      raise exception 'Each tier needs a valid label and color.';
    end if;
  else
    if v_count < 2 or v_count > 12 then
      raise exception 'Add between 2 and 12 image choices.';
    end if;
    if p_tier_config is not null then
      raise exception 'Tier configuration is only allowed for tier lists.';
    end if;
    if p_thread_type = 'poll' and (p_poll_mode not in ('single', 'multiple') or p_ranking_mode is not null) then
      raise exception 'Choose a valid poll response format.';
    end if;
    if p_thread_type = 'ranking' and (p_ranking_mode not in ('full', 'top_three') or p_poll_mode is not null or p_closes_at is not null) then
      raise exception 'Choose a valid ranking format.';
    end if;
    if p_closes_at is not null and p_closes_at <= pg_catalog.now() then
      raise exception 'Choose a future poll closing time.';
    end if;
  end if;

  insert into public.threads (id, author_id, thread_type, title, context, topic, anime_slug, poll_mode, ranking_mode, closes_at, tier_config)
  values (
    p_thread_id,
    v_user,
    p_thread_type,
    trim(p_title),
    coalesce(p_context, ''),
    coalesce(nullif(trim(p_topic), ''), 'Anime'),
    coalesce(nullif(trim(p_anime_slug), ''), 'general'),
    p_poll_mode,
    p_ranking_mode,
    p_closes_at,
    case when p_thread_type = 'tier_list' then p_tier_config else null end
  );

  insert into public.thread_items (thread_id, label, image_url, position, tier_key)
  select
    p_thread_id,
    trim(item.value ->> 'label'),
    item.value ->> 'image_url',
    item.ordinality::integer,
    case
      when p_thread_type = 'tier_list' then nullif(trim(coalesce(item.value ->> 'tier_key', '')), '')
      else null
    end
  from pg_catalog.jsonb_array_elements(p_items) with ordinality as item(value, ordinality)
  where pg_catalog.jsonb_typeof(item.value) = 'object'
    and pg_catalog.char_length(trim(coalesce(item.value ->> 'label', ''))) between 1 and 100
    and (item.value ->> 'image_url') like 'https://zbayifekoqasimvqreav.supabase.co/storage/v1/object/public/thread-images/%'
    and (
      p_thread_type <> 'tier_list'
      or nullif(trim(coalesce(item.value ->> 'tier_key', '')), '') is null
      or (item.value ->> 'tier_key') = any(v_tier_ids)
    );

  if (select pg_catalog.count(*) from public.thread_items i where i.thread_id = p_thread_id) <> v_count then
    raise exception 'Each choice needs a label and an uploaded image.';
  end if;

  return p_thread_id;
end;
$$;

revoke all on function public.create_fandomroom_thread(uuid, text, text, text, text, text, text, text, timestamptz, jsonb, jsonb) from public, anon;
grant execute on function public.create_fandomroom_thread(uuid, text, text, text, text, text, text, text, timestamptz, jsonb, jsonb) to authenticated;

-- Allow Agree/Disagree feedback on both rankings and tier lists.
create or replace function private.get_fandomroom_ranking_feedback(p_thread_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'agree', count(*) filter (where f.opinion = 'agree'),
    'disagree', count(*) filter (where f.opinion = 'disagree'),
    'my_vote', max(f.opinion) filter (where f.user_id = (select auth.uid()))
  )
  from public.thread_ranking_feedback f
  where f.thread_id = p_thread_id
    and exists (
      select 1 from public.threads t
      where t.id = p_thread_id and t.thread_type in ('ranking', 'tier_list')
    );
$$;

create or replace function private.submit_fandomroom_ranking_feedback(p_thread_id uuid, p_opinion text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or (select auth.jwt() ->> 'is_anonymous') = 'true' then
    raise exception 'Sign in to vote on this list.';
  end if;
  if p_opinion not in ('agree', 'disagree') then
    raise exception 'Choose agree or disagree.';
  end if;
  if not exists (
    select 1 from public.threads t
    where t.id = p_thread_id and t.thread_type in ('ranking', 'tier_list')
  ) then
    raise exception 'Ranking or tier list not found.';
  end if;
  insert into public.thread_ranking_feedback (thread_id, user_id, opinion)
  values (p_thread_id, (select auth.uid()), p_opinion)
  on conflict (thread_id, user_id) do update set opinion = excluded.opinion, created_at = now();
end;
$$;
