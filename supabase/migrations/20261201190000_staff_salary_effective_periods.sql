-- Give monthly salary settings an explicit eligibility window.
-- Ayomide remains eligible through November 2026; Afolabi starts in December 2026.

alter table public.staff_salary_settings
  add column if not exists effective_from date not null default date '1900-01-01',
  add column if not exists effective_to date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'staff_salary_settings_effective_period_check'
      and conrelid = 'public.staff_salary_settings'::regclass
  ) then
    alter table public.staff_salary_settings
      add constraint staff_salary_settings_effective_period_check
      check (effective_to is null or effective_to >= effective_from);
  end if;
end $$;

update public.staff_salary_settings
set effective_to = date '2026-11-30', updated_at = now()
where staff_profile_id = 'b31ca06d-beb3-4d2c-879a-185558e663b2';

update public.staff_salary_settings
set effective_from = date '2026-12-01', effective_to = null, updated_at = now()
where staff_profile_id = '67eff5eb-2adc-46d8-9fc2-afabfafca01b';

create or replace function private.enforce_monthly_salary_effective_period()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_effective_from date;
  v_effective_to date;
begin
  if new.payroll_kind = 'monthly_salary' then
    select s.effective_from, s.effective_to
      into v_effective_from, v_effective_to
    from public.staff_salary_settings s
    where s.staff_profile_id = new.staff_profile_id;

    if not found then
      raise exception 'No salary setting exists for this staff member.';
    end if;

    if new.pay_period_start < v_effective_from
       or (v_effective_to is not null and new.pay_period_start > v_effective_to) then
      raise exception 'This staff member is not eligible for monthly salary in the selected pay period.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.enforce_monthly_salary_effective_period() from public, anon, authenticated;

drop trigger if exists enforce_monthly_salary_effective_period on public.staff_salary_records;
create trigger enforce_monthly_salary_effective_period
before insert or update of payroll_kind, staff_profile_id, pay_period_start
on public.staff_salary_records
for each row execute function private.enforce_monthly_salary_effective_period();
