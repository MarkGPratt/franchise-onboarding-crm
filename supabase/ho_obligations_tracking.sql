-- ============================================================================
-- Head Office Obligations: which franchisees are tracked (8 Dec 2026)
--
-- Adds franchisees.ho_tracked. Only tracked franchisees appear on
-- Obligations > To do / By franchisee / By person and in the weekly email.
-- Nothing is deleted: untick / tick under Obligations > Register > Franchisees tracked.
--
-- Mark, 8 Dec 2026: keep only Zodwa, Dirk, Vernon, Andre, Jonathan and Ramesh.
-- Safe to re-run. Run in the Supabase SQL Editor, then check the list it shows.
-- ============================================================================
begin;

alter table public.franchisees add column if not exists ho_tracked boolean not null default true;

update public.franchisees
   set ho_tracked = (
         name ilike 'zodwa%'
      or name ilike 'dirk loubser%'
      or name ilike 'vernon le roux%'
      or name ilike 'andre van huy%'
      or name ilike 'jonathan boshoff%'
      or name ilike 'ramesh morar%'
   );

commit;

-- Check: these are the franchisees still on the Obligations list
select name, territory, division from public.franchisees where ho_tracked order by name;
