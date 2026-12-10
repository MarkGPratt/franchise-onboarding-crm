-- Final Documents (admin only): final Word + PDF versions of the master
-- franchise agreement and the three division annexures.
-- Run once in the Supabase SQL editor.

insert into storage.buckets (id, name, public)
values ('admin-final-documents', 'admin-final-documents', false)
on conflict (id) do update set public = false;

create table if not exists public.final_documents (
  id uuid primary key default gen_random_uuid(),
  doc_key text not null check (doc_key in ('master','drain','electro','aircon')),
  file_type text not null check (file_type in ('docx','pdf')),
  version_label text not null,
  file_name text not null,
  file_path text not null,
  size_bytes bigint,
  notes text,
  is_current boolean not null default true,
  uploaded_by text,
  uploaded_at timestamptz not null default now()
);

create index if not exists final_documents_slot_idx
  on public.final_documents (doc_key, file_type, uploaded_at desc);

alter table public.final_documents enable row level security;

drop policy if exists "final_documents admin all" on public.final_documents;
create policy "final_documents admin all" on public.final_documents
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Storage: only admins can read, write or delete in this bucket.
drop policy if exists "admin_final_docs select" on storage.objects;
drop policy if exists "admin_final_docs insert" on storage.objects;
drop policy if exists "admin_final_docs update" on storage.objects;
drop policy if exists "admin_final_docs delete" on storage.objects;

create policy "admin_final_docs select" on storage.objects
  for select to authenticated
  using (bucket_id = 'admin-final-documents' and public.is_admin());
create policy "admin_final_docs insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'admin-final-documents' and public.is_admin());
create policy "admin_final_docs update" on storage.objects
  for update to authenticated
  using (bucket_id = 'admin-final-documents' and public.is_admin());
create policy "admin_final_docs delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'admin-final-documents' and public.is_admin());

-- NOTE: the existing "any authenticated user can read" policy on
-- storage.objects (from storage_private.sql) should be scoped to its own
-- bucket so it does not expose this one. Check with:
--   select policyname, qual from pg_policies
--   where schemaname='storage' and tablename='objects';
