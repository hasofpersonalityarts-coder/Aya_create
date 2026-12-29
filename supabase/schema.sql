-- Historique des conversations d'Aya.
-- À exécuter une seule fois : Supabase > SQL Editor > New query > coller tout > Run.
-- Chaque personne connectée ne peut lire et modifier que ses propres données (RLS).

begin;

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.messages (
  id bigint generated always as identity primary key, -- donne aussi l'ordre des messages
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender text not null check (sender in ('user', 'aya')),
  body text not null default '' check (char_length(body) <= 50000),
  file_type text check (file_type in ('image', 'pdf')),
  file_name text check (char_length(file_name) <= 300),
  file_path text, -- chemin de l'image dans le bucket "aya-files"
  created_at timestamptz not null default now()
);

create index conversations_user_idx on public.conversations (user_id, updated_at desc);
create index messages_conversation_idx on public.messages (conversation_id, id);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

-- Les visiteurs non connectés n'ont aucun accès.
revoke all on public.conversations, public.messages from anon, authenticated;
grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, delete on public.messages to authenticated;

create policy "Own conversations" on public.conversations
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Messages of own conversations" on public.messages
  for all to authenticated
  using (exists (
    select 1 from public.conversations c
    where c.id = conversation_id and c.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.conversations c
    where c.id = conversation_id and c.user_id = (select auth.uid())
  ));

-- Un nouveau message fait remonter sa conversation en haut de la liste.
create function public.touch_conversation() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;

create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation();

-- Images privées, rangées dans un dossier par personne : <user_id>/<conversation_id>/<fichier>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('aya-files', 'aya-files', false, 3145728, array['image/jpeg']);

create policy "Read own aya files" on storage.objects
  for select to authenticated
  using (bucket_id = 'aya-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Upload own aya files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'aya-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Delete own aya files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'aya-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
