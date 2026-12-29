-- Studio : conversations du mode artiste, croquis gardés et bibliothèque de style.
-- À exécuter une seule fois, après art-mode.sql : Supabase > SQL Editor > New query > coller tout > Run.
-- Ne touche pas aux conversations du chat normal.

begin;

create table public.art_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.art_messages (
  id bigint generated always as identity primary key, -- donne aussi l'ordre des messages
  chat_id uuid not null references public.art_chats (id) on delete cascade,
  sender text not null check (sender in ('user', 'aya')),
  body text not null default '' check (char_length(body) <= 50000),
  image_path text, -- image jointe, dans le bucket "aya-files"
  sketch_ids uuid[] not null default '{}' check (cardinality(sketch_ids) <= 3), -- croquis dessinés avec ce message
  created_at timestamptz not null default now()
);

create index art_chats_user_idx on public.art_chats (user_id, updated_at desc);
create index art_messages_chat_idx on public.art_messages (chat_id, id);

-- Les croquis déjà dans la galerie sont considérés comme gardés ; les prochains, seulement si on les garde.
alter table public.sketches
  add column kept boolean not null default true,
  add column style text check (style in ('clean', 'rough', 'mannequin', 'mine')), -- mine : guidé par la bibliothèque
  add column ref_ids uuid[] not null default '{}' check (cardinality(ref_ids) <= 4), -- références utilisées (table style_refs)
  add column chat_id uuid references public.art_chats (id) on delete set null; -- un croquis gardé survit à sa conversation
alter table public.sketches alter column kept set default false;
create index sketches_chat_idx on public.sketches (chat_id);
grant update (kept) on public.sketches to authenticated;

-- Bibliothèque "My style" : les dessins dont Aya reprend le trait.
create table public.style_refs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  file_path text not null, -- chemin de l'image dans le bucket "aya-files"
  tags text[] not null default '{}' check (cardinality(tags) <= 12 and char_length(array_to_string(tags, ',')) <= 500),
  notes text not null default '' check (char_length(notes) <= 600), -- le trait, décrit en anglais pour le générateur
  created_at timestamptz not null default now()
);
create index style_refs_user_idx on public.style_refs (user_id, created_at desc);
alter table public.style_refs enable row level security;
revoke all on public.style_refs from anon, authenticated;
grant select, insert, delete on public.style_refs to authenticated;
grant update (tags, notes) on public.style_refs to authenticated;

create policy "Own style references" on public.style_refs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.art_chats enable row level security;
alter table public.art_messages enable row level security;
revoke all on public.art_chats, public.art_messages from anon, authenticated;
grant select, insert, delete on public.art_chats, public.art_messages to authenticated;
grant update (title, pinned) on public.art_chats to authenticated;

create policy "Own art chats" on public.art_chats
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Messages of own art chats" on public.art_messages
  for all to authenticated
  using (exists (
    select 1 from public.art_chats c
    where c.id = chat_id and c.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.art_chats c
    where c.id = chat_id and c.user_id = (select auth.uid())
  ));

-- Un nouveau message fait remonter sa conversation en haut de la liste.
-- "security definer" : la page n'a pas le droit de modifier updated_at elle-même.
create function public.touch_art_chat() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.art_chats set updated_at = now() where id = new.chat_id;
  return new;
end;
$$;
revoke execute on function public.touch_art_chat() from public, anon, authenticated;

create trigger art_messages_touch_chat
  after insert on public.art_messages
  for each row execute function public.touch_art_chat();

commit;
