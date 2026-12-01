import { WorkspaceTabs } from "@/components/admin/WorkspaceTabs";
import { SalaryAdvanceRequests } from "@/components/admin/SalaryAdvanceRequests";
import { SpaCommissions } from "@/components/admin/SpaCommissions";
import type { SpaCommission } from "@/lib/spa-commissions";
import type { SalaryAdvance } from "@/components/StaffSalaryAdvance";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, RefreshCw, Wallet } from "lucide-react";
import { AdminWorkspaceShell } from "@/components/admin/AdminWorkspaceShell";
import {
  IfeanyiContractPayroll,
  type ContractSummary,
} from "@/components/admin/IfeanyiContractPayroll";
import { supabase } from "@/lib/supabase";
import { grossSalaryFromRecord } from "@/lib/monthly-finance";
import {
  calculatePtPayout,
  calendarDate,
  lagosToday,
  formatDate,
  formatMoney,
  type Trainer,
  type PtMembership,
  type Assignment,
  type Evaluation,
  type PtPayoutRun,
} from "@/lib/pt-payroll";

export const Route = createFileRoute("/management-salary-payments")({ component: SalaryPayments });
type Staff = { id: string; full_name: string; position: string | null; status: string };
type Setting = { staff_profile_id: string; current_monthly_salary: number; currency: string; effective_from: string; effective_to: string | null };
type Payment = {
  gross_salary_amount: number | null;
  salary_advance_deduction: number;
  id: string;
  staff_profile_id: string;
  amount: number;
  currency: string;
  pay_period_start: string | null;
  pay_period_end: string | null;
  payment_date: string | null;
  scheduled_pay_date: string | null;
  status: string;
  payroll_kind: string | null;
  pt_payout_run_id: string | null;
  notes: string | null;
};
type Data = {
  spaCommissions: SpaCommission[];
  advances: SalaryAdvance[];
  staff: Staff[];
  settings: Setting[];
  payments: Payment[];
  trainers: Trainer[];
  memberships: PtMembership[];
  assignments: Assignment[];
  evaluations: Evaluation[];
  runs: PtPayoutRun[];
};
const empty: Data = {
  spaCommissions: [],
  advances: [],
  staff: [],
  settings: [],
  payments: [],
  trainers: [],
  memberships: [],
  assignments: [],
  evaluations: [],
  runs: [],
};
// Exclude the administrative placeholder, not active staff with saved salaries.
// Coach Ifeanyi's commission-only contract is handled in its own section.
const NON_PAYROLL_STAFF_IDS = new Set([
  "48031602-21f1-4210-945e-2fefd83e6f52", // Super Plus Fitness Admin
]);
const excluded = (staff: Staff) =>
  NON_PAYROLL_STAFF_IDS.has(staff.id) || /ifeanyi/i.test(staff.full_name);
const money = (amount: number, currency = "NGN") =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency, maximumFractionDigits: 2 }).format(
    amount,
  );
const cents = (amount: number) => Math.round(Number(amount) * 100) / 100;
async function readAll<T>(table: string, columns: string, ptOnly = false): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = supabase
      .from(table)
      .select(columns)
      .order(
        table === "staff_salary_settings"
          ? "staff_profile_id"
          : table === "pt_assignments" || table === "pt_evaluations"
            ? "membership_id"
            : "id",
      )
      .range(offset, offset + 499);
    if (ptOnly) query = query.ilike("plan_name", "Personal Training%");
    const { data, error } = await query;
    if (error) throw error;
    const batch = (data || []) as T[];
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}
function SalaryPayments() {
  const [workspaceView, setWorkspaceView] = useState("due");
  const [data, setData] = useState<Data>(empty);
  const [contractSummary, setContractSummary] = useState<ContractSummary>({ total: 0, paid: 0 });
  const [month, setMonth] = useState(() => lagosToday().slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState("");
  const [overrides, setOverrides] = useState<Record<string, string | undefined>>({});
  const [adjusting, setAdjusting] = useState("");
  const today = lagosToday();
  const monthOptions = useMemo(() => {
    const options: { value: string; label: string }[] = [];
    const cursor = new Date(Date.UTC(2026, 9, 1));
    const latest = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    while (cursor <= latest) {
      const value = cursor.toISOString().slice(0, 7);
      options.push({
        value,
        label: new Intl.DateTimeFormat("en", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(cursor),
      });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    return options.reverse();
  }, [today]);
  const start = `${month}-01`;
  const parsed = new Date(start + "T12:00:00Z");
  const due = calendarDate(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, 1);
  const end = calendarDate(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, 0);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    async function load() {
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (authError || !auth.user) throw Error("Sign in through the Staff Portal first.");
        const { data: account, error: accountError } = await supabase
          .from("staff_users")
          .select("role,active")
          .eq("auth_user_id", auth.user.id)
          .maybeSingle();
        if (accountError) throw accountError;
        if (!account?.active || !["admin", "owner"].includes(account.role))
          throw Error("Salary payments are available to active admin and owner accounts.");
        const [
          staff,
          settings,
          payments,
          trainers,
          memberships,
          assignments,
          evaluations,
          runs,
          advances,
          spaCommissions,
        ] = await Promise.all([
          readAll<Staff>("staff_profiles", "id,full_name,position,status"),
          readAll<Setting>(
            "staff_salary_settings",
            "staff_profile_id,current_monthly_salary,currency,effective_from,effective_to",
          ),
          readAll<Payment>(
            "staff_salary_records",
            "id,staff_profile_id,amount,currency,pay_period_start,pay_period_end,payment_date,scheduled_pay_date,status,payroll_kind,pt_payout_run_id,notes,gross_salary_amount,salary_advance_deduction",
          ),
          // pt_trainers has staff_profile_id as its key, rather than id.
          supabase
            .from("pt_trainers")
            .select("staff_profile_id,display_name,active,sort_order")
            .order("sort_order")
            .then(({ data, error }) => {
              if (error) throw error;
              return (data || []) as Omit<Trainer, "staff_title">[];
            }),
          readAll<PtMembership>(
            "memberships",
            "id,member_id,plan_name,start_date,end_date,status,payment_status,created_at",
            true,
          ),
          readAll<Assignment>(
            "pt_assignments",
            "membership_id,member_id,trainer_staff_profile_id,updated_at",
          ),
          readAll<Evaluation>(
            "pt_evaluations",
            "membership_id,member_id,trainer_staff_profile_id,overall_rating,submitted_at",
          ),
          readAll<PtPayoutRun>(
            "pt_semimonthly_payout_runs",
            "id,period_start,period_end,pay_date,auto_payout_pool,payout_pool,breakdown,status,financial_locked,paid_at,created_by,updated_at",
          ),
          readAll<SalaryAdvance>(
            "staff_salary_advances",
            "id,staff_profile_id,salary_month,amount,salary_snapshot,currency,reason,status,requested_at,review_note,paid_at",
          ),
          readAll<SpaCommission>(
            "spa_staff_commissions",
            "id,booking_id,source,staff_profile_id,service_name,customer_name,service_date,service_amount,commission_rate,commission_amount,notes,status,paid_at,created_at",
          ),
        ]);
        if (!cancelled) {
          setData({
            staff,
            settings,
            payments,
            memberships,
            assignments,
            evaluations,
            runs,
            advances,
            spaCommissions,
            trainers: trainers
              .filter(
                (trainer) =>
                  !excluded(
                    staff.find((person) => person.id === trainer.staff_profile_id) || {
                      id: "",
                      full_name: trainer.display_name,
                      position: null,
                      status: "",
                    },
                  ),
              )
              .map((trainer) => ({
                ...trainer,
                staff_title:
                  staff.find((person) => person.id === trainer.staff_profile_id)?.position || null,
              })),
          });
          setAuthorized(true);
        }
      } catch (cause) {
        if (!cancelled) {
          setAuthorized(false);
          setError(cause instanceof Error ? cause.message : "Unable to load payroll.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [reload]);
  const salaryRows = useMemo(
    () =>
      data.staff
        .filter((staff) => {
          if (staff.status !== "approved" || excluded(staff)) return false;
          const hasEffectiveSalary = data.settings.some(
            (setting) =>
              setting.staff_profile_id === staff.id &&
              start >= setting.effective_from &&
              (setting.effective_to === null || start <= setting.effective_to),
          );
          const hasMonthlyRecord = data.payments.some(
            (payment) =>
              payment.staff_profile_id === staff.id &&
              payment.pay_period_start === start &&
              payment.pay_period_end === end &&
              payment.status !== "cancelled" &&
              (payment.payroll_kind === null || payment.payroll_kind === "monthly_salary"),
          );
          return hasEffectiveSalary || hasMonthlyRecord;
        })
        .map((staff) => {
          const records = data.payments.filter(
            (payment) =>
              payment.staff_profile_id === staff.id &&
              payment.pay_period_start === start &&
              payment.pay_period_end === end &&
              payment.status !== "cancelled" &&
              (payment.payroll_kind === null || payment.payroll_kind === "monthly_salary"),
          );
          const record = records[0];
          const setting = data.settings.find(
            (setting) =>
              setting.staff_profile_id === staff.id &&
              start >= setting.effective_from &&
              (setting.effective_to === null || start <= setting.effective_to),
          );
          const gross = record
            ? grossSalaryFromRecord(record)
            : setting
              ? Number(setting.current_monthly_salary)
              : null;
          const advance =
            record?.status === "paid"
              ? Number(record.salary_advance_deduction || 0)
              : data.advances
                  .filter(
                    (item) =>
                      item.staff_profile_id === staff.id &&
                      item.salary_month === start &&
                      item.status === "paid",
                  )
                  .reduce((sum, item) => sum + Number(item.amount), 0);
          const unresolved = data.advances.some(
            (item) =>
              item.staff_profile_id === staff.id &&
              item.salary_month === start &&
              ["pending", "approved"].includes(item.status),
          );
          const amount =
            record?.status === "paid"
              ? Number(record.amount)
              : gross === null
                ? null
                : Math.max(0, cents(gross - advance));
          return {
            staff,
            record,
            conflict: records.length > 1,
            amount,
            gross,
            advance,
            unresolved,
            currency: record?.currency || setting?.currency || "NGN",
            paid: record?.status === "paid",
          };
        }),
    [data, start, end],
  );
  const ptPeriods = useMemo(
    () =>
      [start, `${month}-16`].map((periodStart) => {
        const run = data.runs.find((run) => run.period_start === periodStart) || null;
        const calculation = calculatePtPayout({
          trainers: data.trainers,
          memberships: data.memberships,
          evaluations: data.evaluations,
          assignmentMap: new Map(
            data.assignments.map((assignment) => [assignment.membership_id, assignment]),
          ),
          payoutPeriodStart: periodStart,
          payoutPool: overrides[periodStart] ?? null,
          payoutRuns: data.runs,
          selectedPayoutRun: run,
          today,
        });
        const locked = run?.status === "paid" || run?.financial_locked === true;
        const dirty =
          run !== null &&
          !locked &&
          (Math.abs(Number(run.auto_payout_pool) - calculation.autoPool) > 0.01 ||
            Math.abs(Number(run.payout_pool) - calculation.pool) > 0.01 ||
            JSON.stringify(run.breakdown) !== JSON.stringify(calculation.rows));
        const override = overrides[periodStart];
        const invalid =
          override !== undefined &&
          (!override.trim() || !Number.isFinite(Number(override)) || Number(override) < 0);
        const rows = calculation.rows.map((row) => ({
          ...row,
          payment: data.payments.find(
            (payment) =>
              payment.pt_payout_run_id === run?.id &&
              payment.staff_profile_id === row.trainer_staff_profile_id &&
              payment.status === "paid",
          ),
        }));
        return { ...calculation, run, locked, dirty, invalid, rows };
      }),
    [data, month, start, today, overrides],
  );
  const totals = useMemo(() => {
    const byCurrency: Record<
      string,
      { salary: number; pt: number; spa: number; paid: number; due: number }
    > = {};
    const entry = (currency: string) =>
      (byCurrency[currency] ||= { salary: 0, pt: 0, spa: 0, paid: 0, due: 0 });
    salaryRows.forEach((row) => {
      if (row.amount !== null && !row.conflict) {
        const total = entry(row.currency);
        total.salary += row.gross || 0;
        total.paid += row.advance;
        if (row.paid) total.paid += row.amount;
        else total.due += row.amount;
      }
    });
    ptPeriods.forEach((period) =>
      period.rows.forEach((row) => {
        const total = entry("NGN");
        const amount = cents(row.recommended_payout);
        total.pt += amount;
        if (row.payment || period.run?.status === "paid") total.paid += amount;
        else total.due += amount;
      }),
    );
    const contract = entry("NGN");
    contract.pt += contractSummary.total;
    contract.paid += contractSummary.paid;
    contract.due += contractSummary.total - contractSummary.paid;
    data.spaCommissions
      .filter((item) => item.service_date.slice(0, 7) === month)
      .forEach((item) => {
        const total = entry("NGN");
        const amount = cents(item.commission_amount);
        total.spa += amount;
        if (item.status === "paid") total.paid += amount;
        else total.due += amount;
      });
    return Object.entries(byCurrency);
  }, [salaryRows, ptPeriods, contractSummary, data.spaCommissions, month]);
  async function act(
    key: string,
    confirmation: string | null,
    action: () => PromiseLike<{ error: { message: string } | null }>,
  ) {
    if (loading || busy || (confirmation && !window.confirm(confirmation))) return;
    setBusy(key);
    setError("");
    setMessage("");
    try {
      const { error } = await action();
      if (error) throw Error(error.message);
      setMessage("Saved. Payment history is updated for recorded payments.");
      setOverrides({});
      setAdjusting("");
      setReload((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save payment.");
    } finally {
      setBusy("");
    }
  }
  const disabled = loading || !!busy;
  const matches = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase());
  return (
    <AdminWorkspaceShell
      title="Salary payments"
      subtitle="Monthly staff salaries, coach PT payouts and 30% spa service commissions."
      active="/management-salary-payments"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="text-xs font-bold">
          Salary month
          <select
            value={month}
            disabled={disabled}
            onChange={(event) => {
              if (event.target.value) {
                setMonth(event.target.value);
                setOverrides({});
                setAdjusting("");
                setMessage("");
              }
            }}
            aria-label="Choose salary month"
            className="mt-2 block min-h-12 min-w-64 max-w-full touch-manipulation rounded-xl border border-[var(--portal-border)] bg-white px-4 py-3 text-base font-semibold"
          >
            {monthOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={disabled}
          onClick={() => setReload((value) => value + 1)}
          className="inline-flex items-center gap-2 rounded-xl border bg-white p-3 text-xs font-bold disabled:opacity-40"
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-800">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="mt-4 rounded-xl bg-green-50 p-4 text-sm text-green-800">
          {message}
        </p>
      )}
      {loading && (
        <p role="status" className="mt-5 text-sm">
          Loading salaries and PT payments…
        </p>
      )}
      {authorized && (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {totals.map(([currency, total]) => (
              <div key={currency} className="rounded-2xl bg-[var(--portal-ink)] p-5 text-white">
                <p className="text-xs font-bold text-white/70">Total outstanding · {currency}</p>
                <p className="mt-1 text-3xl font-black">{money(total.due, currency)}</p>
                <p className="mt-3 text-xs leading-6 text-white/75">
                  Monthly salary {money(total.salary, currency)} · PT {money(total.pt, currency)} ·
                  Spa {money(total.spa, currency)}
                  <br />
                  Marked paid {money(total.paid, currency)}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-[color:var(--portal-muted)]">
            Current-month amounts are provisional until the period closes. Monthly salaries use
            saved staff salary settings. Choose a section to review salaries, commission payments or
            advances.
          </p>
          <WorkspaceTabs
            value={workspaceView}
            onChange={setWorkspaceView}
            label="Salary and commission sections"
            items={[
              { value: "due", label: "Due now" },
              { value: "salary", label: "Salaries" },
              { value: "pt", label: "Coach PT" },
              { value: "contract", label: "Ifeanyi" },
              { value: "spa", label: "Spa" },
              {
                value: "advances",
                label: "Advances",
                count: data.advances.filter(
                  (item) =>
                    item.salary_month === start && ["pending", "approved"].includes(item.status),
                ).length,
              },
            ]}
          />
          <div hidden={workspaceView !== "advances"}>
            {" "}
            <SalaryAdvanceRequests
              requests={data.advances.filter((request) => request.salary_month === start)}
              staff={data.staff}
              busy={disabled}
              onAction={(request, action, note) =>
                void act(
                  `advance-${request.id}`,
                  action === "paid"
                    ? `Confirm ${money(request.amount, request.currency)} has been transferred to this staff member? This permanently records the advance and reduces their remaining salary.`
                    : null,
                  () =>
                    supabase.rpc("management_review_salary_advance", {
                      p_request_id: request.id,
                      p_action: action,
                      p_note: note,
                    }),
                )
              }
            />
          </div>
          <div hidden={workspaceView !== "contract"}>
            {" "}
            <IfeanyiContractPayroll month={month} reload={reload} onSummary={setContractSummary} />
          </div>
          <div hidden={workspaceView !== "spa"}>
            {" "}
            <SpaCommissions
              month={month}
              staff={data.staff}
              records={data.spaCommissions}
              disabled={disabled}
              onChanged={() => setReload((value) => value + 1)}
            />
          </div>
          {workspaceView === "due" && (
            <section className="mt-5 rounded-2xl border bg-white p-5">
              <h2 className="text-xl font-black">Ready for this payday</h2>
              <p className="mt-2 text-sm text-[var(--portal-muted)]">
                Only salaries and in-house PT payouts whose pay date has arrived are listed below.
                Review contract commissions, spa commissions and advances in their own sections.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  className="min-h-11 rounded-xl border px-3 text-xs font-bold"
                  onClick={() => setWorkspaceView("contract")}
                >
                  Review Ifeanyi commissions
                </button>
                <button
                  className="min-h-11 rounded-xl border px-3 text-xs font-bold"
                  onClick={() => setWorkspaceView("spa")}
                >
                  Review spa commissions
                </button>
                <button
                  className="min-h-11 rounded-xl border px-3 text-xs font-bold"
                  onClick={() => setWorkspaceView("advances")}
                >
                  Review advances
                </button>
              </div>
              {today < due &&
                !ptPeriods.some(
                  (period) =>
                    period.payDate <= today &&
                    period.rows.some(
                      (row) =>
                        row.recommended_payout > 0 && !row.payment && period.run?.status !== "paid",
                    ),
                ) && (
                  <p className="mt-4 rounded-xl bg-[var(--portal-canvas)] p-4 text-sm">
                    No monthly salaries or in-house PT payments are currently due in this month.
                    Check the commission sections for other payments.
                  </p>
                )}
            </section>
          )}
          <label hidden={!["salary", "pt", "due"].includes(workspaceView)} className="mt-5 block">
            <span className="sr-only">Search staff</span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search staff name"
              className="w-full rounded-xl border bg-white p-3 text-sm"
            />
          </label>
          <section
            hidden={workspaceView !== "salary" && !(workspaceView === "due" && today >= due)}
            className="mt-5 rounded-2xl border bg-white p-4 sm:p-6"
          >
            <h2 className="flex items-center gap-2 text-xl font-black">
              <Wallet size={20} />
              Monthly salaries
            </h2>
            <p className="mt-2 text-xs text-[color:var(--portal-muted)]">
              {formatDate(start)} – {formatDate(end)} · Pay date: {formatDate(due)}
            </p>
            <div className="mt-4 space-y-3">
              {salaryRows
                .filter(
                  (row) => matches(row.staff.full_name) && (workspaceView !== "due" || !row.paid),
                )
                .map((row) => (
                  <article
                    key={row.staff.id}
                    className="rounded-xl border bg-[var(--portal-canvas)] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-bold">{row.staff.full_name}</h3>
                        <p className="mt-1 text-xs text-[color:var(--portal-muted)]">
                          {row.staff.position || "Staff"}
                        </p>
                      </div>
                      <strong>
                        {row.amount === null ? "Salary not set" : money(row.amount, row.currency)}
                      </strong>
                    </div>
                    {row.advance > 0 && (
                      <p className="mt-2 text-xs text-[color:var(--portal-muted)]">
                        Base salary {money(row.gross || 0, row.currency)} · Advance paid{" "}
                        {money(row.advance, row.currency)} · Remaining salary{" "}
                        {money(row.amount || 0, row.currency)}
                      </p>
                    )}
                    {row.unresolved && (
                      <p className="mt-2 text-xs text-amber-900">
                        Review outstanding advance requests before settling this salary.
                      </p>
                    )}
                    {row.conflict ? (
                      <p className="mt-3 text-xs text-red-800">
                        Multiple salary entries exist. Review payroll records before payment.
                      </p>
                    ) : row.paid ? (
                      <p className="mt-3 text-xs font-bold text-green-800">
                        <CheckCircle2 size={14} className="mr-1 inline" />
                        Paid {row.record?.payment_date ? formatDate(row.record.payment_date) : ""} ·
                        recorded in staff history
                      </p>
                    ) : (
                      <button
                        disabled={
                          disabled ||
                          row.amount === null ||
                          row.gross === null ||
                          row.gross <= 0 ||
                          row.unresolved ||
                          today < due
                        }
                        onClick={() =>
                          void act(
                            `salary-${row.staff.id}`,
                            `Confirm ${money(row.amount || 0, row.currency)} salary has been paid to ${row.staff.full_name} for ${month}? This records the payment and locks the amount.`,
                            () =>
                              supabase.rpc("management_mark_monthly_salary_paid", {
                                p_staff_profile_id: row.staff.id,
                                p_month_start: start,
                                p_expected_amount: row.amount,
                                p_expected_currency: row.currency,
                              }),
                          )
                        }
                        className="mt-3 rounded-xl bg-[var(--portal-ink)] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40"
                      >
                        {busy === `salary-${row.staff.id}`
                          ? "Saving…"
                          : row.amount === null
                            ? "Set salary in Staff management"
                            : today < due
                              ? `Due ${formatDate(due)}`
                              : "Mark salary paid"}
                      </button>
                    )}
                  </article>
                ))}
            </div>
            <a
              href="/management-staff-management"
              className="mt-4 inline-block text-xs font-bold underline"
            >
              Manage staff salary settings
            </a>
          </section>
          {ptPeriods.map((period, index) => (
            <section
              hidden={
                workspaceView !== "pt" &&
                !(
                  workspaceView === "due" &&
                  period.payDate <= today &&
                  period.rows.some(
                    (row) =>
                      row.recommended_payout > 0 && !row.payment && period.run?.status !== "paid",
                  )
                )
              }
              key={period.periodStart}
              className="mt-5 rounded-2xl border bg-white p-4 sm:p-6"
            >
              <h2 className="text-xl font-black">
                Coach PT · {index === 0 ? "First half" : "Second half"}
              </h2>
              <p className="mt-2 text-sm font-bold">
                {formatDate(period.periodStart)} – {formatDate(period.periodEnd)}
              </p>
              <p className="mt-1 text-xs text-[color:var(--portal-muted)]">
                Pay date: {formatDate(period.payDate)}
                {index === 1 ? " · with salary" : ""}
              </p>
              <div className="mt-4 rounded-xl bg-[var(--portal-canvas)] p-4">
                <p className="text-xs font-bold">Automatic 50/30/20 pool</p>
                <p className="mt-1 text-2xl font-black">{formatMoney(period.autoPool)}</p>
                {period.poolOverridden && (
                  <p className="mt-2 text-xs font-bold text-amber-900">
                    Manually adjusted: {formatMoney(period.pool)} · automatic:{" "}
                    {formatMoney(period.autoPool)}
                  </p>
                )}
                {!period.locked && (
                  <div className="mt-3 space-y-3">
                    <button
                      disabled={disabled || period.fullEligibleCount === 0}
                      onClick={() =>
                        setAdjusting(adjusting === period.periodStart ? "" : period.periodStart)
                      }
                      className="text-xs font-bold underline disabled:opacity-40"
                    >
                      Adjust pool
                    </button>
                    {adjusting === period.periodStart && (
                      <label className="block text-xs font-bold">
                        Override amount (₦)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={overrides[period.periodStart] ?? String(period.pool)}
                          disabled={disabled}
                          onChange={(event) =>
                            setOverrides((values) => ({
                              ...values,
                              [period.periodStart]: event.target.value,
                            }))
                          }
                          className="mt-1 block w-full rounded-xl border bg-white p-3 text-sm"
                        />
                      </label>
                    )}
                    {(overrides[period.periodStart] !== undefined || period.poolOverridden) && (
                      <button
                        disabled={disabled}
                        onClick={() =>
                          setOverrides((values) => ({
                            ...values,
                            [period.periodStart]: String(period.autoPool),
                          }))
                        }
                        className="ml-3 text-xs font-bold underline"
                      >
                        Use automatic amount
                      </button>
                    )}
                  </div>
                )}
                {period.invalid && (
                  <p className="mt-2 text-xs text-red-800">Enter a valid amount of ₦0 or more.</p>
                )}
                {period.locked && (
                  <p className="mt-2 text-xs font-bold text-green-800">
                    {period.run?.status === "paid" ? "Paid" : "Part-paid"} · figures locked
                  </p>
                )}
              </div>
              {period.unassignedCount > 0 && !period.locked && (
                <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                  {period.unassignedCount} PT trainees have no assigned coach. Review PT assignments
                  before finalising.
                </p>
              )}
              {!period.locked && (
                <button
                  disabled={disabled || period.invalid || period.totalRecommended <= 0}
                  onClick={() =>
                    void act(`save-${period.periodStart}`, null, () =>
                      supabase.rpc("management_save_pt_semimonthly_payout_run", {
                        p_period_start: period.periodStart,
                        p_auto_payout_pool: period.autoPool,
                        p_payout_pool: period.pool,
                        p_breakdown: period.rows.map(({ payment, ...row }) => row),
                      }),
                    )
                  }
                  className="mt-3 rounded-xl bg-[var(--portal-ink)] px-4 py-3 text-xs font-bold text-white disabled:opacity-40"
                >
                  {busy === `save-${period.periodStart}` ? "Saving…" : "Save PT payout"}
                </button>
              )}
              {period.dirty && (
                <p className="mt-2 text-xs text-amber-900">
                  Calculation changed. Save before marking any coach paid.
                </p>
              )}
              <div className="mt-4 space-y-3">
                {period.rows
                  .filter((row) => matches(row.trainer_name))
                  .map((row) => {
                    const paid = !!row.payment || period.run?.status === "paid";
                    const amount = cents(row.recommended_payout);
                    return (
                      <article key={row.trainer_staff_profile_id} className="rounded-xl border p-4">
                        <div className="flex flex-wrap justify-between gap-3">
                          <div>
                            <h3 className="font-bold">{row.trainer_name}</h3>
                            <p className="mt-1 text-xs text-[color:var(--portal-muted)]">
                              {row.trainee_count} trainees ·{" "}
                              {row.full_pool_eligible
                                ? "50/30/20 eligible"
                                : row.trainee_count > 0
                                  ? "₦10k commission only"
                                  : "No PT payout"}
                            </p>
                          </div>
                          <strong>{money(amount)}</strong>
                        </div>
                        {row.full_pool_eligible ? (
                          <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-[var(--portal-canvas)] p-3 text-xs">
                            {[
                              ["Team", row.team_share],
                              ["Workload", row.workload_share],
                              ["Performance", row.performance_share],
                            ].map(([label, value]) => (
                              <div key={String(label)}>
                                <p className="text-[color:var(--portal-muted)]">{label}</p>
                                <p className="mt-1 break-words font-bold">{money(Number(value))}</p>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-3 text-xs text-[color:var(--portal-muted)]">
                            Fixed commission: {money(Number(row.trainee_commission || 0))} ·{" "}
                            {row.payable_membership_count || 0} payable membership cycles
                          </p>
                        )}
                        {paid ? (
                          <p className="mt-3 text-xs font-bold text-green-800">
                            Paid{" "}
                            {row.payment?.payment_date ? formatDate(row.payment.payment_date) : ""}{" "}
                            · recorded in staff history
                          </p>
                        ) : amount <= 0 ? (
                          <p className="mt-3 text-xs text-[color:var(--portal-muted)]">
                            No payment due.
                          </p>
                        ) : (
                          <button
                            disabled={
                              disabled ||
                              !period.run ||
                              period.dirty ||
                              period.invalid ||
                              today < period.payDate
                            }
                            onClick={() =>
                              void act(
                                `pt-${period.periodStart}-${row.trainer_staff_profile_id}`,
                                `Confirm ${money(amount)} PT payment has been paid to ${row.trainer_name} for ${formatDate(period.periodStart)} – ${formatDate(period.periodEnd)}? The period's figures will be locked.`,
                                () =>
                                  supabase.rpc("management_mark_coach_pt_paid", {
                                    p_staff_profile_id: row.trainer_staff_profile_id,
                                    p_payout_run_id: period.run?.id,
                                    p_expected_amount: amount,
                                  }),
                              )
                            }
                            className="mt-3 rounded-xl bg-[var(--portal-ink)] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40"
                          >
                            {today < period.payDate
                              ? `Due ${formatDate(period.payDate)}`
                              : !period.run || period.dirty
                                ? "Save payout first"
                                : "Mark PT paid"}
                          </button>
                        )}
                      </article>
                    );
                  })}
              </div>
              <div className="mt-4 flex flex-wrap justify-between gap-2 rounded-xl bg-[var(--portal-ink)] p-4 text-sm font-bold text-white">
                <span>Total PT payroll for this payday</span>
                <span>{money(period.totalRecommended)}</span>
              </div>
            </section>
          ))}
          <div className="mt-5 flex flex-wrap gap-4 text-xs font-bold">
            <a href="/management-payroll" className="underline">
              Payment records
            </a>
            <a href="/management-personal-training" className="underline">
              PT assignments and evaluations
            </a>
          </div>
        </>
      )}
    </AdminWorkspaceShell>
  );
}
