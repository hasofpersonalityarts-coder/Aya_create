-- Mode artiste : galerie de croquis et limites d'images par jour.
-- À exécuter une seule fois, après schema.sql : Supabase > SQL Editor > New query > coller tout > Run.

begin;

create table public.sketches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tool text not null check (tool in ('sketch', 'photo', 'adjust')),
  prompt text not null default '' check (char_length(prompt) <= 2000),
  parent_id uuid references public.sketches (id) on delete set null, -- croquis de départ d'une retouche
  file_path text not null, -- chemin de l'image dans le bucket "aya-files"
  created_at timestamptz not null default now()
);

create index sketches_user_idx on public.sketches (user_id, created_at desc);
create index sketches_parent_idx on public.sketches (parent_id);

alter table public.sketches enable row level security;
revoke all on public.sketches from anon, authenticated;
grant select, insert, delete on public.sketches to authenticated;

create policy "Own sketches" on public.sketches
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Nombre d'images par personne et par jour. Aucun accès direct : seule la fonction ci-dessous y touche.
create table public.art_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  images integer not null,
  primary key (user_id, day)
);
create index art_usage_day_idx on public.art_usage (day);
alter table public.art_usage enable row level security;
revoke all on public.art_usage from anon, authenticated;

-- Décompte une image et renvoie ce qu'il reste aujourd'hui à la personne.
-- Renvoie -1 si sa limite est atteinte, -2 si la limite de tout le site est atteinte.
create function public.take_art_credit() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  user_limit constant integer := 30;   -- images par personne et par jour
  global_limit constant integer := 90; -- images pour tout le monde et par jour : l'offre gratuite de Cloudflare en permet environ 95
  today constant date := (now() at time zone 'utc')::date;
  uid constant uuid := auth.uid();
  used integer;
begin
  if uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  -- Une seule demande à la fois, sinon 3 croquis en parallèle pourraient dépasser la limite.
  perform pg_advisory_xact_lock(hashtext('take_art_credit'));

  select coalesce(sum(images), 0) into used from public.art_usage where day = today and user_id = uid;
  if used >= user_limit then return -1; end if;
  if (select coalesce(sum(images), 0) from public.art_usage where day = today) >= global_limit then return -2; end if;

  insert into public.art_usage as usage (user_id, day, images) values (uid, today, 1)
  on conflict (user_id, day) do update set images = usage.images + 1;
  return user_limit - used - 1;
end;
$$;
revoke execute on function public.take_art_credit() from public, anon;
grant execute on function public.take_art_credit() to authenticated;

commit;
