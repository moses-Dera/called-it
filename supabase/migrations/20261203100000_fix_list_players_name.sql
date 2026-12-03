-- Fix list_players to show @handle instead of generic "Player" when display name is empty.
create or replace function public.list_players(p_search text default null)
returns table (id uuid, name text, avatar int)
language sql stable security definer set search_path = public as $$
  select p.id,
         coalesce(nullif(p.name, ''), '@' || p.handle, 'Player'),
         p.avatar
    from public.profiles p
   where p.id <> auth.uid()
     and (coalesce(p_search, '') = ''
          or p.name ilike '%' || p_search || '%'
          or p.handle ilike '%' || p_search || '%')
   order by p.name nulls last
   limit 40
$$;
