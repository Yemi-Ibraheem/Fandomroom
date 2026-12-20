-- Allow thread authors to customize the social share preview thumbnail image.
alter table public.threads
  add column if not exists share_image_url text;

create or replace function public.update_fandomroom_thread_share_image(
  p_thread_id uuid,
  p_share_image_url text default null
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_clean text := nullif(trim(coalesce(p_share_image_url, '')), '');
begin
  if v_user is null or (select auth.jwt() ->> 'is_anonymous') = 'true' then
    raise exception 'Sign in to update the social preview thumbnail.' using errcode = '28000';
  end if;

  if v_clean is not null
    and v_clean not like 'https://zbayifekoqasimvqreav.supabase.co/storage/v1/object/public/thread-images/%' then
    raise exception 'Choose an uploaded image from Fandom Room.';
  end if;

  update public.threads
  set share_image_url = v_clean
  where id = p_thread_id
    and author_id = v_user;

  if not found then
    raise exception 'You can only change the preview thumbnail on your own posts.';
  end if;

  return v_clean;
end;
$$;

revoke all on function public.update_fandomroom_thread_share_image(uuid, text) from public, anon;
grant execute on function public.update_fandomroom_thread_share_image(uuid, text) to authenticated;

notify pgrst, 'reload schema';
