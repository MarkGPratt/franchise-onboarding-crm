-- ============================================================================
-- The Surgeon Group — Process Flow: PAYE, soft launch, agreed launch date (30 Nov 2026)
--
--   1. Task 4.3 becomes the full employer registration: PAYE (and SDL) with SARS,
--      UIF with SARS and uFiling. Reworded in place, so no numbers move in Phase 4
--      and gate 4.15 keeps its number.
--   2. New task 10.14 — Soft launch with trial customers, before the course-complete
--      gate. The two Phase 10 gates move down one:
--        10.15  Training course complete — agreement in force   (was 10.14)
--        10.16  Launch readiness review — go / no-go             (was 10.15)
--      The lock (portal and database) matches gates by wording, not number, so it
--      keeps working; only the message text changes.
--   3. franchisees.launch_date — the launch date agreed at task 2.7. The Launch Plan
--      Gantt counts back from it. Filled from the lead's planned launch date where
--      the lead was converted and the franchisee has none yet.
--
-- Run after process_flow_updates.sql. Stops and changes nothing if the tasks it
-- expects are not there; does nothing if already applied.
-- ============================================================================

begin;

-- 0. Guards -------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from checklist_tasks where id = 'nt3_p10_soft') then
    raise exception 'Already applied. Nothing changed.';
  end if;
  if (select count(*) from checklist_tasks where section_id = 'ph_03' and text = '[PROOF] UIF registration completed') <> 1 then
    raise exception 'Aborting, nothing changed: task 4.3 "[PROOF] UIF registration completed" not found exactly once in ph_03.';
  end if;
  if (select count(*) from checklist_tasks where section_id = 'ph_09' and text ~* '^\s*\[GATE\]\s*(\[PROOF\]\s*)?Training course complete') <> 1 then
    raise exception 'Aborting, nothing changed: the Training course complete gate was not found exactly once in ph_09.';
  end if;
end $$;

create table if not exists bak3_checklist_tasks as select * from checklist_tasks;
alter table bak3_checklist_tasks enable row level security;

-- 1. PAYE: 4.3 becomes employer registration -------------------------------------------
update public.checklist_tasks
   set text = '[PROOF] Employer registration completed — PAYE with SARS (SDL too if annual payroll will exceed R500,000), and UIF with SARS and the Department of Employment and Labour (uFiling). See G033',
       updated_at = now()
 where section_id = 'ph_03' and text = '[PROOF] UIF registration completed';

-- 2. Soft launch: insert before the course-complete gate -------------------------------
update public.checklist_tasks t
   set position = t.position + 1, updated_at = now()
 where t.section_id = 'ph_09'
   and t.position >= (select position from checklist_tasks
                       where section_id = 'ph_09'
                         and text ~* '^\s*\[GATE\]\s*(\[PROOF\]\s*)?Training course complete');

insert into public.checklist_tasks (id, section_id, text, responsible, position)
select 'nt3_p10_soft', 'ph_09',
       '[PROOF] Soft launch — a handful of trial jobs for people you know (friends, family, neighbours, existing contacts), run end to end through the call centre, Eworks Manager and Yoco; customer feedback recorded and anything that went wrong fixed before go / no-go',
       'both',
       (select position - 1 from checklist_tasks
         where section_id = 'ph_09'
           and text ~* '^\s*\[GATE\]\s*(\[PROOF\]\s*)?Training course complete');

-- 3. Agreed launch date on the franchisee ------------------------------------------------
alter table public.franchisees add column if not exists launch_date date;

update public.franchisees f
   set launch_date = l.planned_launch_date
  from public.leads l
 where f.launch_date is null
   and l.planned_launch_date is not null
   and l.status = 'converted'
   and lower(btrim(l.email)) = lower(btrim(f.email));

-- 4. Lock message: the course-complete gate is now 10.15 --------------------------------
create or replace function public.process_flow_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_section text; v_text text; v_sub boolean := false;
  v_needs text[]; v_missing text; v_open int; v_cc text;
begin
  if not new.completed or (tg_op = 'UPDATE' and old.completed) then return new; end if;

  select section_id, text into v_section, v_text from checklist_tasks where id = new.task_id;
  if v_section is null then
    select t.section_id, t.text into v_section, v_text
      from checklist_subtasks s join checklist_tasks t on t.id = s.task_id where s.id = new.task_id;
    v_sub := true;
  end if;
  if v_section is null then return new; end if;

  v_needs := process_flow_needs(v_section);
  if not v_sub and v_text ~* '^\s*\[GATE\].*Technician and staff training signed off' then
    v_needs := v_needs || array['ph_05'];
  end if;

  select string_agg(regexp_replace(t.text, '\[(GATE|PROOF)\]\s*', '', 'g'), '; ' order by s.position, t.position)
    into v_missing
    from checklist_tasks t join checklist_sections s on s.id = t.section_id
   where t.section_id = any(v_needs) and t.text ~* '^\s*\[GATE\]'
     and not exists (select 1 from task_progress p
                      where p.franchisee_id = new.franchisee_id and p.task_id = t.id and p.completed);
  if v_missing is not null then
    raise exception 'Locked until: %', left(v_missing, 300);
  end if;

  if not v_sub and v_text ~* '^\s*\[GATE\]\s*(\[PROOF\]\s*)?Training course complete' then
    select count(*) into v_open
      from checklist_tasks t
     where t.section_id = any(array['ph_00','ph_01','ph_02','ph_cond','ph_03','ph_04','ph_05','ph_06','ph_07','ph_08','ph_09'])
       and t.id <> new.task_id
       and t.text !~* '^\s*\[GATE\]\s*(\[PROOF\]\s*)?Launch readiness review'
       and not exists (select 1 from task_progress p
                        where p.franchisee_id = new.franchisee_id and p.task_id = t.id and p.completed);
    if v_open > 0 then
      raise exception 'Locked until every task in Phases 0–10 is ticked (% still open)', v_open;
    end if;
  end if;

  if not v_sub and v_text ~* '^\s*\[GATE\]\s*(\[PROOF\]\s*)?Launch readiness review' then
    select t.id into v_cc from checklist_tasks t
     where t.text ~* '^\s*\[GATE\]\s*(\[PROOF\]\s*)?Training course complete' limit 1;
    if v_cc is not null and not exists (select 1 from task_progress p
        where p.franchisee_id = new.franchisee_id and p.task_id = v_cc and p.completed) then
      raise exception 'Locked until: Training course complete (10.15)';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists process_flow_lock on public.task_progress;
create trigger process_flow_lock before insert or update on public.task_progress
  for each row execute function public.process_flow_lock();

-- 5. Knowledge check reference -------------------------------------------------------
do $$
begin
  if to_regclass('public.quiz_questions') is not null then
    update public.quiz_questions set reference = 'tasks 0.5, 10.15; cl 3.1(c)'
     where id = 'onboarding_05' and reference = 'tasks 0.5, 10.14; cl 3.1(c)';
  end if;
end $$;

-- 6. Check: Phase 10 has 16 tasks, the soft launch sits directly before the gate ----------
do $$
declare n int; ok boolean;
begin
  select count(*) into n from checklist_tasks where section_id = 'ph_09';
  select exists (
    select 1 from checklist_tasks s join checklist_tasks g
      on g.section_id = s.section_id and g.position = s.position + 1
     where s.id = 'nt3_p10_soft'
       and g.text ~* '^\s*\[GATE\]\s*(\[PROOF\]\s*)?Training course complete') into ok;
  if n <> 16 or not ok then
    raise exception 'Aborting, nothing changed: Phase 10 has % tasks (expected 16) or the soft launch is not directly before the gate.', n;
  end if;
end $$;

commit;

-- ROLLBACK, if needed:
--   begin;
--   delete from task_progress where task_id = 'nt3_p10_soft';
--   delete from checklist_tasks where id = 'nt3_p10_soft';
--   update checklist_tasks t set text = b.text, position = b.position
--     from bak3_checklist_tasks b where t.id = b.id and t.section_id in ('ph_03','ph_09');
--   commit;
