import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  Activity, AlertCircle, ArrowRight, Award, BarChart3, BookOpen, CalendarDays,
  CheckCircle2, Clock3, CreditCard, Dumbbell, ExternalLink, Flame, Home,
  Lightbulb, Loader2, LogOut, Medal, Megaphone, MessageCircle, MessageSquareWarning, PencilLine, QrCode,
  RefreshCw, ShieldCheck, Sparkles, Star, Target, Trophy, UserRound, Users,
} from "lucide-react";
import { MemberCompanionWelcome, CompanionEmptyState } from "@/components/assistant/SuperCompanion";
import { Button } from "@/components/ui/button";
import { AnnouncementSurface } from "@/components/announcements/AnnouncementSurface";
import { supabase } from "@/lib/supabase";
import { getFunctionErrorMessage, getUserErrorMessage } from "@/lib/user-error";
import { membershipPlans, formatNaira } from "@/lib/site-data";

type Member = {
  id: string;
  full_name: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email: string | null;
  phone: string | null;
};
type Membership = {
  id: string;
  plan_name: string | null;
  name?: string | null;
  plan?: string | null;
  start_date: string | null;
  end_date: string | null;
  created_at: string;
  payment_status?: string | null;
  status?: string | null;
};
type BlogPreview = {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  category: string;
  published_at: string | null;
  featured_image: string | null;
};
type Visit = { id: string; checked_in_at: string; checked_out_at: string | null };
type PtTrainer = { staff_profile_id: string; display_name: string };
type PtAssignment = { membership_id: string; member_id: string; trainer_staff_profile_id: string; updated_at: string };
type PtEvaluation = {
  membership_id: string;
  member_id: string;
  trainer_staff_profile_id: string;
  overall_rating: number;
  professionalism_rating: number;
  punctuality_rating: number;
  communication_rating: number;
  coaching_quality_rating: number;
  motivation_rating: number;
  program_consistency: boolean;
  comments: string | null;
  continuation_choice: "continue" | "change" | "finish";
  requested_trainer_staff_profile_id: string | null;
  change_reason: string | null;
  management_status: string;
  submitted_at: string;
};
type DashboardTab = "home" | "activity" | "community" | "profile";

type MemberDashboardV2Props = {
  previewMemberId?: string;
  readOnly?: boolean;
};

const DAY = 86400000;
const LAGOS = "Africa/Lagos";
const whatsappGroup = "https://chat.whatsapp.com/FysNYsQkx3rAqlB5WS4k6s?s=cl&p=i&mlu=4&ilr=4";
const receptionPhone = "2347054263170";
const supportMessage = "Hello Super Plus Fitness, I would like to request a correction to the contact details on my member profile. Please help me verify the change.";
const classMessage = "Hello Super Plus Fitness, please send me the current group-class timetable and available sessions.";
const ptMessage = "Hello Super Plus Fitness, I would like to request or book a personal training session. Please share the available options.";

function dateOnly(value: unknown) {
  return value ? String(value).trim().slice(0, 10) || null : null;
}
function getLocalDateString() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: LAGOS, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const pick = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return pick("year") + "-" + pick("month") + "-" + pick("day");
}
function addDays(value: string, days: number) {
  const date = new Date(value + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function daysBetween(start: string | null, end: string | null) {
  if (!start || !end) return null;
  return Math.round((Date.parse(end + "T12:00:00Z") - Date.parse(start + "T12:00:00Z")) / DAY);
}
function formatDate(value: string | null | undefined) {
  const date = dateOnly(value);
  if (!date) return "Not available";
  const parsed = new Date(date + "T12:00:00Z");
  return new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(parsed);
}
function toLagosKey(value: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: LAGOS, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  const pick = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return pick("year") + "-" + pick("month") + "-" + pick("day");
}
function startOfWeek(value: string) {
  const date = new Date(value + "T12:00:00Z");
  const day = date.getUTCDay();
  return addDays(value, -(day === 0 ? 6 : day - 1));
}
function formatVisit(value: string) {
  return new Intl.DateTimeFormat("en-NG", {
    timeZone: LAGOS, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true,
  }).format(new Date(value));
}
function lagosHour(value: string) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: LAGOS, hour: "2-digit", hour12: false }).format(new Date(value)));
}
function monthLabel(key: string) {
  return new Intl.DateTimeFormat("en-NG", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(key.slice(0, 7) + "-01T12:00:00Z"));
}
function money(value: number) {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(value);
}
function getContinuousMembership(memberships: Membership[]): Membership | null {
  if (!memberships.length) return null;
  const today = getLocalDateString();
  const normalized = memberships.map((item) => ({ ...item, normalizedStart: dateOnly(item.start_date), normalizedEnd: dateOnly(item.end_date) }))
    .filter((item) => item.normalizedStart && item.normalizedEnd)
    .sort((a, b) => String(a.normalizedStart).localeCompare(String(b.normalizedStart)));
  if (!normalized.length) return null;
  const index = normalized.findIndex((item) => String(item.normalizedStart) <= today && today <= String(item.normalizedEnd));
  if (index < 0) return [...normalized].sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0] || null;
  const current = normalized[index]!;
  const start = String(current.normalizedStart);
  let end = String(current.normalizedEnd);
  for (let i = index + 1; i < normalized.length; i++) {
    const next = normalized[i]!;
    if (String(next.normalizedStart) <= addDays(end, 1)) {
      if (String(next.normalizedEnd) > end) end = String(next.normalizedEnd);
    } else break;
  }
  return { ...current, start_date: start, end_date: end };
}

export function MemberDashboardV2({ previewMemberId, readOnly = false }: MemberDashboardV2Props = {}) {
  const navigate = useNavigate();
  const previewMode = Boolean(previewMemberId && readOnly);
  const [loading, setLoading] = useState(true);
  const [member, setMember] = useState<Member | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [membershipHistory, setMembershipHistory] = useState<Membership[]>([]);
  const [ptTrainers, setPtTrainers] = useState<PtTrainer[]>([]);
  const [ptAssignments, setPtAssignments] = useState<PtAssignment[]>([]);
  const [ptEvaluations, setPtEvaluations] = useState<PtEvaluation[]>([]);
  const [selectedTrainerId, setSelectedTrainerId] = useState("");
  const [ptOverall, setPtOverall] = useState(0);
  const [ptProfessionalism, setPtProfessionalism] = useState(5);
  const [ptPunctuality, setPtPunctuality] = useState(5);
  const [ptCommunication, setPtCommunication] = useState(5);
  const [ptCoaching, setPtCoaching] = useState(5);
  const [ptMotivation, setPtMotivation] = useState(5);
  const [ptConsistent, setPtConsistent] = useState(true);
  const [ptComments, setPtComments] = useState("");
  const [ptChoice, setPtChoice] = useState<"" | "continue" | "change" | "finish">("");
  const [ptRequestedTrainerId, setPtRequestedTrainerId] = useState("");
  const [ptChangeReason, setPtChangeReason] = useState("");
  const [ptEvaluationSaving, setPtEvaluationSaving] = useState(false);
  const [ptEvaluationError, setPtEvaluationError] = useState("");
  const [ptEvaluationMessage, setPtEvaluationMessage] = useState("");
  const [ptReportOpen, setPtReportOpen] = useState(false);
  const [ptReportCategory, setPtReportCategory] = useState("training_quality");
  const [ptReportDetails, setPtReportDetails] = useState("");
  const [ptReportIncidentDate, setPtReportIncidentDate] = useState("");
  const [ptReportSaving, setPtReportSaving] = useState(false);
  const [ptReportError, setPtReportError] = useState("");
  const [ptReportMessage, setPtReportMessage] = useState("");
  const [memberFeedbackOpen, setMemberFeedbackOpen] = useState(false);
  const [memberFeedbackType, setMemberFeedbackType] = useState<"suggestion" | "issue">("suggestion");
  const [memberFeedbackCategory, setMemberFeedbackCategory] = useState("service");
  const [memberFeedbackSubject, setMemberFeedbackSubject] = useState("");
  const [memberFeedbackDetails, setMemberFeedbackDetails] = useState("");
  const [memberFeedbackSaving, setMemberFeedbackSaving] = useState(false);
  const [memberFeedbackError, setMemberFeedbackError] = useState("");
  const [memberFeedbackMessage, setMemberFeedbackMessage] = useState("");
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<DashboardTab>("home");
  const [showPlans, setShowPlans] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState("");
  const [coupon, setCoupon] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const [visits, setVisits] = useState<Visit[]>([]);
  const [monthlyVisits, setMonthlyVisits] = useState<number | null>(null);
  const [totalVisits, setTotalVisits] = useState<number | null>(null);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [attendanceError, setAttendanceError] = useState("");
  const [posts, setPosts] = useState<BlogPreview[]>([]);
  const [blogLoading, setBlogLoading] = useState(true);
  const [blogUnavailable, setBlogUnavailable] = useState(false);
  const [weeklyGoal, setWeeklyGoal] = useState(3);
  const [celebration, setCelebration] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadMember() {
      setLoading(true);
      setError("");
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!active) return;
        if (!session) { navigate({ to: "/login" }); return; }

        let person: Member | null = null;
        if (previewMemberId) {
          const { data: staffUser, error: staffError } = await supabase
            .from("staff_users")
            .select("role,active")
            .eq("auth_user_id", session.user.id)
            .maybeSingle();
          if (staffError) throw staffError;
          const staffRole = String(staffUser?.role || "").toLowerCase();
          if (!staffUser?.active || !["admin", "owner", "manager"].includes(staffRole)) {
            throw new Error("Only an active management account can preview a member dashboard.");
          }
          const { data: previewPerson, error: previewMemberError } = await supabase
            .from("members")
            .select("*")
            .eq("id", previewMemberId)
            .maybeSingle();
          if (previewMemberError) throw previewMemberError;
          person = previewPerson as Member | null;
          if (!person) throw new Error("Member profile not found.");
        } else {
          const { data: linkResult, error: linkError } = await supabase.rpc("link_member_account");
          if (linkError) {
            console.error("Member account linking error:", linkError);
            throw new Error("Your login was successful, but we couldn't connect it to your gym membership. Please try again. If this continues, contact Super Plus Fitness reception.");
          }

          const linkStatus = linkResult as
            | { success?: boolean; linked?: boolean; already_linked?: boolean; reason?: string }
            | null;
          if (!linkStatus?.success) {
            throw new Error(
              linkStatus?.reason ||
                "Your login was successful, but no matching gym membership could be connected. Please contact Super Plus Fitness reception.",
            );
          }

          const { data: linkedPerson, error: memberError } = await supabase
            .from("members")
            .select("*")
            .eq("auth_user_id", session.user.id)
            .maybeSingle();
          if (memberError) throw memberError;
          person = linkedPerson as Member | null;
          if (!person) {
            throw new Error("Your login was successful, but your member profile is still not visible. Please contact Super Plus Fitness reception.");
          }
        }
        if (!active) return;
        setMember(person as Member);
        const [membershipResult, assignmentResult, evaluationResult, trainerResult] = await Promise.all([
          supabase.from("memberships").select("*").eq("member_id", person.id).order("created_at", { ascending: false }),
          supabase.from("pt_assignments").select("membership_id,member_id,trainer_staff_profile_id,updated_at").eq("member_id", person.id).order("updated_at", { ascending: false }),
          supabase.from("pt_evaluations").select("membership_id,member_id,trainer_staff_profile_id,overall_rating,professionalism_rating,punctuality_rating,communication_rating,coaching_quality_rating,motivation_rating,program_consistency,comments,continuation_choice,requested_trainer_staff_profile_id,change_reason,management_status,submitted_at").eq("member_id", person.id).order("submitted_at", { ascending: false }),
          supabase.from("pt_trainers").select("staff_profile_id,display_name").eq("active", true).order("sort_order", { ascending: true }),
        ]);
        if (!active) return;
        const dataError = membershipResult.error || assignmentResult.error || evaluationResult.error || trainerResult.error;
        if (dataError) throw dataError;
        const membershipRows = (membershipResult.data || []) as Membership[];
        setMembershipHistory(membershipRows);
        setMembership(getContinuousMembership(membershipRows));
        setPtAssignments((assignmentResult.data || []) as PtAssignment[]);
        setPtEvaluations((evaluationResult.data || []) as PtEvaluation[]);
        setPtTrainers((trainerResult.data || []) as PtTrainer[]);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : previewMode ? "Unable to load this dashboard preview." : "Unable to load your account.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadMember();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session && active) navigate({ to: "/login" });
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [navigate, previewMemberId, previewMode]);

  useEffect(() => {
    if (readOnly || !member?.id) return;
    try {
      const saved = window.localStorage.getItem("spf-weekly-goal:" + member.id);
      if (saved && [2, 3, 4, 5, 6].includes(Number(saved))) setWeeklyGoal(Number(saved));
    } catch { /* local storage unavailable */ }
  }, [member?.id, readOnly]);

  useEffect(() => {
    if (readOnly || !member?.id) return;
    try { window.localStorage.setItem("spf-weekly-goal:" + member.id, String(weeklyGoal)); }
    catch { /* local storage unavailable */ }
  }, [member?.id, weeklyGoal, readOnly]);

  useEffect(() => {
    if (!member?.id) return;
    let active = true;
    const memberId = member.id;
    async function loadAttendance() {
      setAttendanceLoading(true);
      setAttendanceError("");
      const today = getLocalDateString();
      const monthStart = today.slice(0, 7) + "-01T00:00:00+01:00";
      const historyStart = new Date(Date.now() - 370 * DAY).toISOString();
      const [monthly, total, history] = await Promise.all([
        supabase.from("attendance").select("id", { count: "exact", head: true }).eq("member_id", memberId).gte("checked_in_at", monthStart),
        supabase.from("attendance").select("id", { count: "exact", head: true }).eq("member_id", memberId),
        supabase.from("attendance").select("id,checked_in_at,checked_out_at").eq("member_id", memberId).gte("checked_in_at", historyStart).order("checked_in_at", { ascending: false }).limit(600),
      ]);
      if (!active) return;
      if (monthly.error || total.error || history.error) {
        setAttendanceError("Attendance is unavailable right now. Your check-in records have not been changed.");
        setMonthlyVisits(null);
        setTotalVisits(null);
        setVisits([]);
      } else {
        setMonthlyVisits(monthly.count ?? 0);
        setTotalVisits(total.count ?? 0);
        setVisits((history.data || []) as Visit[]);
      }
      setAttendanceLoading(false);
    }
    void loadAttendance();
    return () => { active = false; };
  }, [member?.id]);

  useEffect(() => {
    let active = true;
    async function loadBlog() {
      const { data, error: blogError } = await supabase.from("blog_posts")
        .select("id,title,slug,excerpt,category,published_at,featured_image")
        .eq("status", "published").not("published_at", "is", null)
        .lte("published_at", new Date().toISOString()).order("published_at", { ascending: false }).limit(4);
      if (!active) return;
      setBlogUnavailable(Boolean(blogError));
      if (!blogError && data) setPosts(data as BlogPreview[]);
      setBlogLoading(false);
    }
    void loadBlog();
    return () => { active = false; };
  }, []);

  async function handleLogout() {
    if (readOnly) return;
    await supabase.auth.signOut();
    navigate({ to: "/login" });
  }
  async function handlePayment() {
    if (readOnly) {
      setPaymentError("Payments are disabled in read-only admin preview.");
      return;
    }
    if (!selectedPlan) { setPaymentError("Please select a membership plan."); return; }
    if (selectedPlan === "family") { window.location.href = "/member-family"; return; }
    const cleanCoupon = coupon.trim().toUpperCase();
    setPaymentLoading(true);
    setPaymentError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate({ to: "/login" }); return; }
      const { data, error: functionError } = await supabase.functions.invoke("initialize-payment", {
        body: { planId: selectedPlan, ...(cleanCoupon ? { couponCode: cleanCoupon } : {}), ...((selectedPlan === "personal-training" || selectedPlan === "personal-training-only") ? { trainerStaffProfileId: selectedTrainerId } : {}) },
      });
      if (functionError) throw new Error(await getFunctionErrorMessage(functionError, "Unable to start payment."));
      if (!data?.authorization_url) throw new Error(data?.error || "Unable to create Paystack payment.");
      window.location.href = data.authorization_url;
    } catch (cause) {
      setPaymentError(getUserErrorMessage(cause, "Unable to start payment. Please try again."));
      setPaymentLoading(false);
    }
  }

  const fullName = member?.full_name || ((member?.first_name ?? "") + " " + (member?.last_name ?? "")).trim() || "Member";
  const firstName = fullName.split(/\s+/)[0] || "Member";
  const planName = membership?.plan_name || membership?.name || membership?.plan || "Membership";
  const startDate = membership?.start_date || null;
  const expiryDate = membership?.end_date || null;
  const today = getLocalDateString();
  const ptMemberships = membershipHistory.filter((row) => /^Personal Training(?: Only)?$/i.test(row.plan_name || row.name || row.plan || ""));
  const ptAssignmentMap = new Map(ptAssignments.map((row) => [row.membership_id, row]));
  const ptEvaluationMap = new Map(ptEvaluations.map((row) => [row.membership_id, row]));
  const ptTrainerMap = new Map(ptTrainers.map((row) => [row.staff_profile_id, row]));
  const latestPtAssignment = ptAssignments[0] || null;
  const ptEvaluationMembership = ptMemberships.find((row) => {
    const end = dateOnly(row.end_date);
    if (!end || !ptAssignmentMap.has(row.id) || ptEvaluationMap.has(row.id)) return false;
    return today >= addDays(end, -7) && today <= addDays(end, 7);
  }) || null;
  const ptEvaluationAssignment = ptEvaluationMembership ? ptAssignmentMap.get(ptEvaluationMembership.id) || null : null;
  const ptEvaluationCoach = ptEvaluationAssignment ? ptTrainerMap.get(ptEvaluationAssignment.trainer_staff_profile_id) || null : null;
  const evaluationDays = ptEvaluationMembership?.end_date ? daysBetween(today, dateOnly(ptEvaluationMembership.end_date)) : null;
  const ptReportMembership = ptMemberships.find((row) => {
    const start = dateOnly(row.start_date);
    const end = dateOnly(row.end_date);
    return !!start && !!end && start <= today && today <= end && ptAssignmentMap.has(row.id);
  }) || null;
  const ptReportAssignment = ptReportMembership ? ptAssignmentMap.get(ptReportMembership.id) || null : null;
  const ptReportCoach = ptReportAssignment ? ptTrainerMap.get(ptReportAssignment.trainer_staff_profile_id) || null : null;
  const activeFeedbackMembership = membershipHistory.find((row) => {
    const start = dateOnly(row.start_date);
    const end = dateOnly(row.end_date);
    return row.payment_status === "paid" && !!start && !!end && start <= today && today <= end;
  }) || null;
  const isActive = Boolean(startDate && expiryDate && startDate <= today && today <= expiryDate);
  const hasActiveGymMembership = membershipHistory.some((row) =>
    row.payment_status === "paid" && row.start_date && row.end_date &&
    row.start_date <= today && row.end_date >= today &&
    row.plan_name !== "Personal Training Only"
  );
  const hasActivePtMembership = ptMemberships.some((row) => {
    const start = dateOnly(row.start_date);
    const end = dateOnly(row.end_date);
    return row.payment_status === "paid" && row.status === "active" &&
      !!start && !!end && start <= today && today <= end;
  });
  const dashboardPlans = hasActiveGymMembership
    ? [...membershipPlans, { id: "personal-training-only", name: "Personal Training Only", price: 30000, duration: "30 days · coaching only; uses your existing gym membership" }]
    : membershipPlans;
  const daysRemaining = isActive ? Math.max(0, daysBetween(today, expiryDate) ?? 0) : 0;
  const totalDays = daysBetween(startDate, expiryDate);
  const elapsedDays = daysBetween(startDate, today);
  const membershipProgress = isActive && totalDays !== null && totalDays > 0 && elapsedDays !== null
    ? Math.max(0, Math.min(100, Math.round((elapsedDays / totalDays) * 100))) : 0;
  const expirySoon = isActive && daysRemaining <= 7;
  const isPtMember = /personal|pt\b/i.test(planName) || ptMemberships.some((row) => {
    const start = dateOnly(row.start_date);
    const end = dateOnly(row.end_date);
    return !!start && !!end && start <= today && today <= end;
  });

  useEffect(() => {
    if (selectedPlan !== "personal-training" && selectedPlan !== "personal-training-only") {
      if (selectedTrainerId) setSelectedTrainerId("");
      return;
    }
    if (!selectedTrainerId && latestPtAssignment?.trainer_staff_profile_id) {
      setSelectedTrainerId(latestPtAssignment.trainer_staff_profile_id);
    }
  }, [selectedPlan, selectedTrainerId, latestPtAssignment?.trainer_staff_profile_id]);

  async function submitPtEvaluation() {
    if (readOnly || !member || !ptEvaluationMembership || !ptEvaluationAssignment) return;
    if (ptOverall < 1 || ptOverall > 5) { setPtEvaluationError("Choose an overall rating from 1 to 5."); return; }
    if (!ptChoice) { setPtEvaluationError("Choose whether you want to continue, change trainer or finish PT."); return; }
    if (ptChoice === "change" && !ptRequestedTrainerId) { setPtEvaluationError("Choose the trainer you would like to change to."); return; }
    setPtEvaluationSaving(true);
    setPtEvaluationError("");
    setPtEvaluationMessage("");
    const payload = {
      membership_id: ptEvaluationMembership.id,
      member_id: member.id,
      trainer_staff_profile_id: ptEvaluationAssignment.trainer_staff_profile_id,
      overall_rating: ptOverall,
      professionalism_rating: ptProfessionalism,
      punctuality_rating: ptPunctuality,
      communication_rating: ptCommunication,
      coaching_quality_rating: ptCoaching,
      motivation_rating: ptMotivation,
      program_consistency: ptConsistent,
      comments: ptComments.trim() || null,
      continuation_choice: ptChoice,
      requested_trainer_staff_profile_id: ptChoice === "change" ? ptRequestedTrainerId : null,
      change_reason: ptChoice === "change" ? (ptChangeReason.trim() || null) : null,
    };
    const { data, error: submitError } = await supabase.from("pt_evaluations").insert(payload).select("membership_id,member_id,trainer_staff_profile_id,overall_rating,professionalism_rating,punctuality_rating,communication_rating,coaching_quality_rating,motivation_rating,program_consistency,comments,continuation_choice,requested_trainer_staff_profile_id,change_reason,management_status,submitted_at").single();
    if (submitError) {
      setPtEvaluationError(submitError.message);
    } else {
      setPtEvaluations((previous) => [data as PtEvaluation, ...previous]);
      setPtEvaluationMessage(ptChoice === "continue" ? "Thanks. Your feedback and request to continue with this trainer were sent to management." : ptChoice === "change" ? "Thanks. Your feedback and trainer-change request were sent to management." : "Thanks. Your PT feedback was sent to management.");
    }
    setPtEvaluationSaving(false);
  }

  async function submitPtCoachReport() {
    if (readOnly || !member || !ptReportMembership || !ptReportAssignment) return;
    const details = ptReportDetails.trim();
    if (details.length < 10) {
      setPtReportError("Please describe what happened in at least 10 characters.");
      return;
    }
    setPtReportSaving(true);
    setPtReportError("");
    setPtReportMessage("");
    const { error: reportError } = await supabase.from("pt_coach_reports").insert({
      membership_id: ptReportMembership.id,
      member_id: member.id,
      coach_staff_profile_id: ptReportAssignment.trainer_staff_profile_id,
      category: ptReportCategory,
      details,
      incident_date: ptReportIncidentDate || null,
    });
    if (reportError) {
      setPtReportError(reportError.message);
    } else {
      setPtReportMessage("Your confidential report has been sent to Super Plus management.");
      setPtReportDetails("");
      setPtReportIncidentDate("");
      setPtReportCategory("training_quality");
      setPtReportOpen(false);
    }
    setPtReportSaving(false);
  }

  async function submitMemberFeedback() {
    if (readOnly || !member || !activeFeedbackMembership) return;
    const details = memberFeedbackDetails.trim();
    if (details.length < 10) {
      setMemberFeedbackError("Please add a little more detail so management can understand your submission.");
      return;
    }

    setMemberFeedbackSaving(true);
    setMemberFeedbackError("");
    setMemberFeedbackMessage("");
    const { error: submitError } = await supabase.from("member_feedback_submissions").insert({
      member_id: member.id,
      membership_id: activeFeedbackMembership.id,
      submission_type: memberFeedbackType,
      category: memberFeedbackCategory,
      subject: memberFeedbackSubject.trim() || null,
      details,
    });

    if (submitError) {
      setMemberFeedbackError(submitError.message);
    } else {
      setMemberFeedbackMessage(
        memberFeedbackType === "suggestion"
          ? "Your confidential suggestion has been sent to Super Plus management."
          : "Your confidential issue report has been sent to Super Plus management.",
      );
      setMemberFeedbackSubject("");
      setMemberFeedbackDetails("");
      setMemberFeedbackCategory("service");
      setMemberFeedbackOpen(false);
    }
    setMemberFeedbackSaving(false);
  }

  const stats = useMemo(() => {
    const currentWeekStart = startOfWeek(today);
    const currentWeekEnd = addDays(currentWeekStart, 6);
    const weekly = visits.filter((visit) => {
      const key = toLagosKey(visit.checked_in_at);
      return key >= currentWeekStart && key <= currentWeekEnd;
    });
    const currentMonth = visits.filter((visit) => toLagosKey(visit.checked_in_at).slice(0, 7) === today.slice(0, 7));
    const thisMonthCount = monthlyVisits ?? currentMonth.length;

    const thisMonthStart = today.slice(0, 7) + "-01";
    const prevMonthEnd = addDays(thisMonthStart, -1);
    const prevMonthKey = prevMonthEnd.slice(0, 7);
    const previousMonthCount = visits.filter((visit) => toLagosKey(visit.checked_in_at).slice(0, 7) === prevMonthKey).length;

    const weekdayCounts = new Array(7).fill(0) as number[];
    const timeCounts = [0, 0, 0, 0];
    visits.forEach((visit) => {
      const d = new Date(visit.checked_in_at);
      const weekday = Number(new Intl.DateTimeFormat("en-US", { timeZone: LAGOS, weekday: "short" }).formatToParts(d).find((item) => item.type === "weekday")?.value ? d.getTime() : d.getTime());
      void weekday;
      const label = new Intl.DateTimeFormat("en-US", { timeZone: LAGOS, weekday: "short" }).format(d);
      const index = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(label);
      if (index >= 0) weekdayCounts[index] = (weekdayCounts[index] ?? 0) + 1;
      const hour = lagosHour(visit.checked_in_at);
      if (hour < 10) timeCounts[0] = (timeCounts[0] ?? 0) + 1;
      else if (hour < 14) timeCounts[1] = (timeCounts[1] ?? 0) + 1;
      else if (hour < 18) timeCounts[2] = (timeCounts[2] ?? 0) + 1;
      else timeCounts[3] = (timeCounts[3] ?? 0) + 1;
    });
    const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const bestDayIndex = weekdayCounts.indexOf(Math.max(...weekdayCounts));
    const timeLabels = ["Early morning", "Late morning", "Afternoon", "Evening"];
    const bestTimeIndex = timeCounts.indexOf(Math.max(...timeCounts));

    const weekCounts: number[] = [];
    for (let i = 0; i < 12; i++) {
      const start = addDays(currentWeekStart, -7 * i);
      const end = addDays(start, 6);
      weekCounts.push(visits.filter((visit) => {
        const key = toLagosKey(visit.checked_in_at);
        return key >= start && key <= end;
      }).length);
    }
    let streak = 0;
    let startIndex = weekCounts[0]! >= weeklyGoal ? 0 : 1;
    for (let i = startIndex; i < weekCounts.length; i++) {
      if ((weekCounts[i] ?? 0) >= weeklyGoal) streak += 1;
      else break;
    }

    const recentEight = weekCounts.slice(0, 8).reduce((sum, count) => sum + count, 0);
    const average = Math.round((recentEight / 8) * 10) / 10;
    return {
      weeklyVisits: weekly.length,
      thisMonthCount,
      previousMonthCount,
      streak,
      favoriteDay: visits.length ? weekdayNames[bestDayIndex] : "Not enough data",
      commonTime: visits.length ? timeLabels[bestTimeIndex] : "Not enough data",
      average,
    };
  }, [visits, monthlyVisits, today, weeklyGoal]);

  const challengeTarget = 12;
  const challengeProgress = Math.min(100, Math.round((stats.thisMonthCount / challengeTarget) * 100));
  const weeklyProgress = Math.min(100, Math.round((stats.weeklyVisits / weeklyGoal) * 100));

  const achievements = [
    { key: "first", label: "First Step", detail: "Completed your first recorded visit", icon: Star, unlocked: (totalVisits ?? 0) >= 1 },
    { key: "weekly", label: "On Fire", detail: "Hit your weekly attendance goal", icon: Flame, unlocked: stats.weeklyVisits >= weeklyGoal },
    { key: "monthly10", label: "Consistent", detail: "10 visits in one month", icon: Medal, unlocked: stats.thisMonthCount >= 10 },
    { key: "club25", label: "25 Visit Club", detail: "25 total recorded visits", icon: Award, unlocked: (totalVisits ?? 0) >= 25 },
    { key: "club50", label: "50 Club", detail: "50 total recorded visits", icon: Trophy, unlocked: (totalVisits ?? 0) >= 50 },
    { key: "century", label: "Century Club", detail: "100 total recorded visits", icon: Trophy, unlocked: (totalVisits ?? 0) >= 100 },
    { key: "warrior", label: "Monthly Warrior", detail: "4 consecutive goal-hitting weeks", icon: Sparkles, unlocked: stats.streak >= 4 },
  ];

  useEffect(() => {
    if (readOnly || !member?.id || attendanceLoading) return;
    const unlocked = achievements.filter((item) => item.unlocked).map((item) => item.key);
    try {
      const storageKey = "spf-achievements:" + member.id;
      const seen = JSON.parse(window.localStorage.getItem(storageKey) || "[]") as string[];
      const fresh = achievements.find((item) => item.unlocked && !seen.includes(item.key));
      window.localStorage.setItem(storageKey, JSON.stringify(Array.from(new Set([...seen, ...unlocked]))));
      if (fresh) setCelebration(fresh.label);
    } catch { /* storage unavailable */ }
  }, [member?.id, attendanceLoading, totalVisits, stats.thisMonthCount, stats.weeklyVisits, stats.streak, weeklyGoal, readOnly]);

  const nextMilestone = [25, 50, 100, 200, 300].find((value) => (totalVisits ?? 0) < value);
  const milestoneRemaining = nextMilestone ? nextMilestone - (totalVisits ?? 0) : 0;

  const calendar = useMemo(() => {
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const mondayOffset = first === 0 ? 6 : first - 1;
    const visitDays = new Set(visits.filter((visit) => toLagosKey(visit.checked_in_at).slice(0, 7) === today.slice(0, 7)).map((visit) => Number(toLagosKey(visit.checked_in_at).slice(8, 10))));
    return { days, mondayOffset, visitDays };
  }, [visits, today]);

  if (loading) return <main className="min-h-[75vh] bg-[var(--portal-canvas)] py-20"><div className="section-shell flex min-h-[50vh] items-center justify-center gap-3 text-sm font-bold uppercase"><Loader2 className="size-5 animate-spin"/> {previewMode ? "Loading member preview..." : "Loading your account..."}</div></main>;
  if (error || !member) return <main className="min-h-[75vh] bg-muted py-16 sm:py-24"><div className="section-shell"><div className="mx-auto max-w-2xl rounded-2xl border border-border bg-background p-8 shadow-sm sm:p-12"><AlertCircle className="size-10 text-destructive"/><h1 className="display-title mt-6 text-4xl sm:text-5xl">{previewMode ? "Preview Issue" : "Account Issue"}</h1><p className="mt-5 text-sm leading-7 text-muted-foreground">{error || (previewMode ? "Unable to load this member dashboard preview." : "Unable to load your account.")}</p><div className="mt-8 flex flex-wrap gap-3">{previewMode ? <Button asChild><Link to="/admin-members">Back to Members</Link></Button> : <><Button asChild><Link to="/login">Back to Login</Link></Button><Button variant="outline" onClick={handleLogout}>Log Out</Button></>}</div></div></div></main>;

  const tabButton = (tab: DashboardTab, label: string, Icon: typeof Home) => (
    <button type="button" onClick={() => { setActiveTab(tab); window.scrollTo({ top: 0, behavior: "smooth" }); }}
      className={(activeTab === tab ? "text-[color:var(--portal-accent)]" : "text-[color:var(--portal-muted)]") + " flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-black"}>
      <Icon className="size-5"/><span className="truncate">{label}</span>
    </button>
  );

  return <main className="min-h-[100dvh] bg-[var(--portal-canvas)] pb-28 text-[color:var(--portal-ink)]">
    {celebration && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/60 px-4" role="dialog" aria-modal="true" aria-label="Achievement unlocked">
      <div className="w-full max-w-sm rounded-[28px] bg-white p-7 text-center shadow-2xl">
        <div className="mx-auto grid size-20 place-items-center rounded-full bg-[var(--portal-surface)]"><Trophy className="size-10 text-[color:var(--portal-accent)]"/></div>
        <p className="mt-5 text-xs font-black uppercase tracking-[.18em] text-[color:var(--portal-accent)]">Achievement unlocked</p>
        <h2 className="mt-2 font-display text-4xl font-black uppercase">{celebration}</h2>
        <p className="mt-3 text-sm leading-6 text-[color:var(--portal-muted)]">Another Super Plus milestone added to your profile.</p>
        <Button className="mt-6 w-full rounded-xl" onClick={() => setCelebration(null)}>Nice!</Button>
      </div>
    </div>}

    <div className={"mx-auto max-w-6xl px-4 py-5 sm:px-7 sm:py-9" + (readOnly ? " pointer-events-none" : "")}>
      <div className="spf-member-brand mb-5 flex items-center gap-3">
        <img src="/footer-logo-circular.webp" alt="Super Plus Fitness" className="size-11 shrink-0 rounded-full bg-white object-contain" />
        <div><p className="text-xs font-black tracking-wider">SUPER PLUS</p><p className="spf-gradient-text text-xs font-black tracking-[.2em]">FITNESS</p></div>
      </div>
      <header className="relative flex items-start justify-between gap-3">
        {activeTab === "home" ? <MemberCompanionWelcome firstName={firstName}/> : <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[.18em] text-[color:var(--portal-accent)]">Super Plus member</p>
          <h1 className="mt-1 truncate font-display text-3xl font-black uppercase sm:text-5xl">Hi, {firstName} 👋</h1>
        </div>}
        <Link to="/my-qr" className={(activeTab === "home" ? "absolute right-0 top-0 " : "") + "grid size-12 shrink-0 place-items-center rounded-2xl bg-[var(--portal-ink)] text-white shadow-md"} aria-label="Open gym QR code"><QrCode className="size-6"/></Link>
      </header>

      {activeTab === "home" && <div className="mt-5 space-y-4">
        <section id="member-membership" className="spf-membership-card scroll-mt-24 overflow-hidden rounded-[26px] bg-[var(--portal-ink)] p-5 text-white shadow-lg sm:p-7">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-[10px] font-black uppercase tracking-[.18em] text-[color:var(--portal-highlight)]">Membership</p><h2 className="mt-1 font-display text-2xl font-black uppercase sm:text-3xl">{planName}</h2></div>
            <span className={(isActive ? "bg-[var(--portal-surface)] text-[color:var(--portal-accent)]" : "bg-[#fff0e9] text-[#a73b27]") + " inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-black"}>{isActive ? <CheckCircle2 className="size-4"/> : <AlertCircle className="size-4"/>}{isActive ? "ACTIVE" : "EXPIRED"}</span>
          </div>
          <div className="mt-5 flex items-end justify-between gap-4">
            <div><p className="text-xs text-white/65">Time remaining</p><p className="mt-1 text-2xl font-black">{isActive ? (daysRemaining === 0 ? "Expires today" : daysRemaining + " days") : "Renew to reactivate"}</p></div>
            <p className="text-right text-[11px] leading-5 text-white/65">{formatDate(expiryDate)}</p>
          </div>
          {isActive && totalDays !== null && totalDays > 0 && <div className="mt-4"><div className="h-2 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-[var(--portal-highlight)]" style={{ width: membershipProgress + "%" }}/></div></div>}
          {(expirySoon || !isActive) && <p className="mt-4 rounded-xl border border-[var(--portal-highlight)]/30 bg-white/10 p-3 text-xs leading-5">{expirySoon ? "Your plan is close to expiry. Renew early to keep your access continuous." : "Your membership is not currently active."}</p>}
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button asChild className="h-12 rounded-xl bg-[var(--portal-highlight)] text-[color:var(--portal-ink)] hover:bg-[var(--portal-highlight)]"><Link to="/my-qr"><QrCode className="size-5"/> Open QR</Link></Button>
            <Button variant="outline" className="h-12 rounded-xl border-white/40 bg-transparent text-white hover:bg-white hover:text-[color:var(--portal-ink)]" onClick={() => setShowPlans((value) => !value)}><RefreshCw className="size-4"/> Renew</Button>
          </div>
          {hasActiveGymMembership && !hasActivePtMembership && <Button variant="outline" className="mt-2 h-12 w-full rounded-xl border-white/40 bg-transparent text-white hover:bg-white hover:text-[color:var(--portal-ink)]" onClick={() => { setShowPlans(true); setSelectedPlan("personal-training-only"); setPaymentError(""); }}><Dumbbell className="size-4"/> Add Personal Training Only · {formatNaira(30000)}</Button>}
          {showPlans && <div className="mt-5 rounded-2xl bg-white p-4 text-[color:var(--portal-ink)]">
            <div className="grid gap-2 sm:grid-cols-2">{dashboardPlans.map((plan) => <button key={plan.id} type="button" onClick={() => { setSelectedPlan(plan.id); setPaymentError(""); }}
              className={(selectedPlan === plan.id ? "border-[var(--portal-accent)] bg-[var(--portal-surface)]" : "border-[var(--portal-border)]") + " rounded-xl border p-3 text-left"}>
              <span className="flex items-start justify-between gap-2"><span className="font-display text-base font-black uppercase">{plan.name}</span><span className="text-sm font-black">{formatNaira(plan.price)}</span></span>
              <span className="mt-1 block text-[11px] text-[color:var(--portal-muted)]">{plan.duration}</span>
            </button>)}</div>
            {(selectedPlan === "personal-training" || selectedPlan === "personal-training-only") && <label className="mt-3 block text-xs font-black">Personal trainer<select value={selectedTrainerId} onChange={(event) => { setSelectedTrainerId(event.target.value); setPaymentError(""); }} className="mt-1.5 w-full rounded-xl border border-[var(--portal-border)] bg-white px-3 py-3 text-sm font-bold"><option value="">Assign later</option>{ptTrainers.map((trainer) => <option key={trainer.staff_profile_id} value={trainer.staff_profile_id}>{trainer.display_name}</option>)}</select><span className="mt-1.5 block font-normal text-[color:var(--portal-muted)]">Your most recent PT coach is preselected when available. You can change the coach or choose “Assign later”; management can assign one from PT Management.</span></label>}
            <label className="mt-3 block text-xs font-black">Coupon code (optional)<input value={coupon} onChange={(event) => { setCoupon(event.target.value); setPaymentError(""); }} className="mt-1.5 w-full rounded-xl border border-[var(--portal-border)] px-3 py-3 text-sm" placeholder="Enter coupon code"/></label>
            {paymentError && <p className="mt-3 rounded-xl bg-red-50 p-3 text-xs text-red-700">{paymentError}</p>}
            <Button className="mt-3 w-full rounded-xl" disabled={!selectedPlan || paymentLoading} onClick={handlePayment}>{paymentLoading ? <><Loader2 className="size-4 animate-spin"/> Preparing...</> : <>Continue to Paystack <CreditCard className="size-4"/></>}</Button>
          </div>}
        </section>

        {ptEvaluationMembership && ptEvaluationAssignment && ptEvaluationCoach && <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">Personal training review</p><h2 className="mt-1 font-display text-2xl font-black uppercase">How was training with {ptEvaluationCoach.display_name}?</h2><p className="mt-2 text-xs leading-5 text-[color:var(--portal-muted)]">{evaluationDays !== null && evaluationDays >= 0 ? (evaluationDays === 0 ? "Your PT cycle expires today." : `Your PT cycle expires in ${evaluationDays} day${evaluationDays === 1 ? "" : "s"}.`) : `Your PT cycle ended ${Math.abs(evaluationDays || 0)} day${Math.abs(evaluationDays || 0) === 1 ? "" : "s"} ago.`} One evaluation is allowed for this PT cycle.</p></div><Star className="size-7 shrink-0 text-[#b58a2e]"/></div>
          {!ptEvaluationMessage && <div className="mt-4 flex items-start gap-3 rounded-2xl border border-[var(--portal-border)] bg-[var(--portal-canvas)] p-4">
            <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--portal-ink)] text-white"><ShieldCheck className="size-4"/></span>
            <div>
              <p className="text-xs font-black text-[color:var(--portal-ink)]">Your feedback is private</p>
              <p className="mt-1 text-xs leading-5 text-[color:var(--portal-muted)]">Your trainer will not see your individual ratings, comments, or trainer-change request. This feedback is only available to Super Plus management and is used to improve our Personal Training service.</p>
            </div>
          </div>}
          {ptEvaluationMessage ? <div className="mt-5 rounded-2xl bg-[var(--portal-surface)] p-4 text-sm font-semibold text-[color:var(--portal-accent)]">{ptEvaluationMessage}</div> : <>
            <div className="mt-5"><p className="text-xs font-black">Overall rating</p><div className="mt-2 flex gap-2">{[1,2,3,4,5].map((rating) => <button key={rating} type="button" aria-label={`Rate ${rating} out of 5`} onClick={() => { setPtOverall(rating); setPtEvaluationError(""); }} className={(ptOverall >= rating ? "bg-[#fff4c9] text-[#a97918] border-[#e4c46f]" : "bg-white text-[color:var(--portal-muted)] border-[var(--portal-border)]") + " grid size-10 place-items-center rounded-xl border"}><Star className="size-5" fill={ptOverall >= rating ? "currentColor" : "none"}/></button>)}</div></div>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">{[
              ["Professionalism", ptProfessionalism, setPtProfessionalism],
              ["Punctuality", ptPunctuality, setPtPunctuality],
              ["Communication", ptCommunication, setPtCommunication],
              ["Coaching", ptCoaching, setPtCoaching],
              ["Motivation", ptMotivation, setPtMotivation],
            ].map(([label, value, setter]) => <label key={String(label)} className="text-[10px] font-black uppercase text-[color:var(--portal-muted)]">{String(label)}<select value={Number(value)} onChange={(event) => (setter as (value:number)=>void)(Number(event.target.value))} className="mt-1.5 w-full rounded-xl border border-[var(--portal-border)] bg-white px-2 py-2.5 text-sm font-black">{[5,4,3,2,1].map((rating) => <option key={rating} value={rating}>{rating}/5</option>)}</select></label>)}</div>
            <label className="mt-4 flex items-start gap-3 rounded-xl bg-[var(--portal-canvas)] p-4 text-xs leading-5"><input type="checkbox" checked={ptConsistent} onChange={(event) => setPtConsistent(event.target.checked)} className="mt-0.5 size-4"/><span><strong>Programme consistency:</strong> the trainer followed the agreed training programme consistently.</span></label>
            <label className="mt-4 block text-xs font-black">Comments (optional)<textarea rows={3} maxLength={2000} value={ptComments} onChange={(event) => setPtComments(event.target.value)} placeholder="What went well, or what could be improved?" className="mt-1.5 w-full rounded-xl border border-[var(--portal-border)] p-3 text-sm font-normal outline-none"/></label>
            <div className="mt-5"><p className="text-xs font-black">What would you like to do next?</p><div className="mt-2 grid gap-2 sm:grid-cols-3">{[
              ["continue","Continue with " + ptEvaluationCoach.display_name],
              ["change","Change trainer"],
              ["finish","Finish PT"],
            ].map(([value,label]) => <button key={value} type="button" onClick={() => { setPtChoice(value as "continue"|"change"|"finish"); setPtRequestedTrainerId(""); setPtEvaluationError(""); }} className={(ptChoice === value ? "border-[var(--portal-accent)] bg-[var(--portal-surface)] text-[color:var(--portal-accent)]" : "border-[var(--portal-border)] bg-white") + " rounded-xl border px-3 py-3 text-xs font-black"}>{label}</button>)}</div></div>
            {ptChoice === "change" && <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs font-black">Preferred trainer<select value={ptRequestedTrainerId} onChange={(event) => setPtRequestedTrainerId(event.target.value)} className="mt-1.5 w-full rounded-xl border border-[var(--portal-border)] bg-white px-3 py-3 text-sm"><option value="">Choose another coach</option>{ptTrainers.filter((trainer) => trainer.staff_profile_id !== ptEvaluationAssignment.trainer_staff_profile_id).map((trainer) => <option key={trainer.staff_profile_id} value={trainer.staff_profile_id}>{trainer.display_name}</option>)}</select></label><label className="text-xs font-black">Reason (optional)<input maxLength={1000} value={ptChangeReason} onChange={(event) => setPtChangeReason(event.target.value)} placeholder="Schedule, training style, progress..." className="mt-1.5 w-full rounded-xl border border-[var(--portal-border)] px-3 py-3 text-sm font-normal"/></label></div>}
            {ptEvaluationError && <p className="mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{ptEvaluationError}</p>}
            <div className="mt-5 flex items-center justify-center gap-1.5 text-[11px] font-semibold text-[color:var(--portal-muted)]"><ShieldCheck className="size-3.5"/> Confidential — visible to management only.</div>
            <Button className="mt-2.5 w-full rounded-xl" disabled={ptEvaluationSaving} onClick={() => void submitPtEvaluation()}>{ptEvaluationSaving ? <><Loader2 className="size-4 animate-spin"/> Sending feedback...</> : "Submit PT evaluation"}</Button>
          </>}
        </section>}

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "This week", value: stats.weeklyVisits + " / " + weeklyGoal, icon: Target, note: "visit goal" },
            { label: "This month", value: String(stats.thisMonthCount), icon: CalendarDays, note: "recorded visits" },
            { label: "Goal streak", value: stats.streak + (stats.streak === 1 ? " week" : " weeks"), icon: Flame, note: "consecutive" },
            { label: "All-time visits", value: totalVisits === null ? "—" : String(totalVisits), icon: Trophy, note: "QR records" },
          ].map(({ label, value, icon: Icon, note }) => <div key={label} className="rounded-2xl border border-[var(--portal-border)] bg-white p-4"><div className="flex items-center justify-between gap-2"><p className="text-[10px] font-black uppercase tracking-wide text-[color:var(--portal-muted)]">{label}</p><Icon className="size-4 text-[color:var(--portal-accent)]"/></div><p className="mt-3 text-2xl font-black tabular-nums">{value}</p><p className="mt-1 text-[10px] text-[color:var(--portal-muted)]">{note}</p></div>)}
        </section>

        <section className="grid gap-3 md:grid-cols-2">
          <div className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
            <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">Weekly goal</p><h2 className="mt-1 font-display text-2xl font-black uppercase">{stats.weeklyVisits} of {weeklyGoal} visits</h2></div><Target className="size-6 text-[color:var(--portal-accent)]"/></div>
            <div className="mt-5 h-3 overflow-hidden rounded-full bg-[var(--portal-surface)]"><div className="h-full rounded-full bg-[var(--portal-accent)]" style={{ width: weeklyProgress + "%" }}/></div>
            <p className="mt-3 text-xs leading-5 text-[color:var(--portal-muted)]">{stats.weeklyVisits >= weeklyGoal ? "Goal complete. Keep the momentum going." : (weeklyGoal - stats.weeklyVisits) + " more " + (weeklyGoal - stats.weeklyVisits === 1 ? "visit" : "visits") + " to hit your goal this week."}</p>
          </div>
          <div className="rounded-[24px] border border-[#eadfc7] bg-[#fffaf0] p-5">
            <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[#9a6c1e]">{monthLabel(today)} challenge</p><h2 className="mt-1 font-display text-2xl font-black uppercase">12-Visit Challenge</h2></div><Award className="size-6 text-[#a97826]"/></div>
            <div className="mt-5 h-3 overflow-hidden rounded-full bg-white"><div className="h-full rounded-full bg-[#b68a3a]" style={{ width: challengeProgress + "%" }}/></div>
            <p className="mt-3 text-xs leading-5 text-[#786a52]">{stats.thisMonthCount >= challengeTarget ? "Challenge complete — badge earned." : stats.thisMonthCount + " / " + challengeTarget + " complete · " + (challengeTarget - stats.thisMonthCount) + " to go."}</p>
          </div>
        </section>

        {nextMilestone && <section className="rounded-[24px] border border-[var(--portal-border)] bg-[var(--portal-surface)] p-5">
          <div className="flex items-center gap-4"><div className="grid size-12 place-items-center rounded-2xl bg-white"><Trophy className="size-6 text-[color:var(--portal-accent)]"/></div><div className="min-w-0 flex-1"><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-muted)]">Next milestone</p><h2 className="mt-1 font-display text-xl font-black uppercase">{nextMilestone} Visit Club</h2><p className="mt-1 text-xs text-[color:var(--portal-muted)]">{milestoneRemaining} more recorded {milestoneRemaining === 1 ? "visit" : "visits"} to unlock it.</p></div></div>
        </section>}

        <section>
          <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-xl font-black uppercase">Quick actions</h2><span className="text-[10px] text-[color:var(--portal-muted)]">Tap and go</span></div>
          <div className="grid grid-cols-4 gap-2">
            <Link to="/my-qr" className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--portal-border)] bg-white p-2 text-center text-[10px] font-black"><QrCode className="size-6 text-[color:var(--portal-accent)]"/>QR</Link>
            <button type="button" onClick={() => setActiveTab("activity")} className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--portal-border)] bg-white p-2 text-[10px] font-black"><BarChart3 className="size-6 text-[color:var(--portal-accent)]"/>Activity</button>
            <a href={whatsappGroup} target="_blank" rel="noopener noreferrer" className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--portal-border)] bg-white p-2 text-center text-[10px] font-black"><MessageCircle className="size-6 text-[color:var(--portal-accent)]"/>Updates</a>
            <button type="button" onClick={() => setActiveTab("community")} className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--portal-border)] bg-white p-2 text-[10px] font-black"><Users className="size-6 text-[color:var(--portal-accent)]"/>Community</button>
          </div>
        </section>

        {isActive && activeFeedbackMembership && (
          <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">Your voice</p>
                <h2 className="mt-1 font-display text-2xl font-black uppercase">Suggestions & Issues</h2>
                <p className="mt-2 text-xs leading-5 text-[color:var(--portal-muted)]">
                  Share an idea or report anything concerning a coach, staff member, equipment, facilities, cleanliness, payments, safety or any other part of the gym.
                </p>
              </div>
              <MessageSquareWarning className="size-6 shrink-0 text-[color:var(--portal-accent)]" />
            </div>

            <div className="mt-4 flex items-start gap-3 rounded-2xl border border-[var(--portal-border)] bg-[var(--portal-canvas)] p-4">
              <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--portal-ink)] text-white">
                <ShieldCheck className="size-4" />
              </span>
              <div>
                <p className="text-xs font-black text-[color:var(--portal-ink)]">Confidential to management</p>
                <p className="mt-1 text-xs leading-5 text-[color:var(--portal-muted)]">
                  Only authorised Super Plus management accounts can access your submission. Coaches, staff and reception cannot see it through their dashboards. Management may contact you privately if follow-up is needed.
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setMemberFeedbackType("suggestion");
                  setMemberFeedbackCategory("service");
                  setMemberFeedbackOpen(true);
                  setMemberFeedbackError("");
                  setMemberFeedbackMessage("");
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--portal-accent)] px-4 py-3 text-xs font-black text-white"
              >
                <Lightbulb className="size-4" /> Make a suggestion
              </button>
              <button
                type="button"
                onClick={() => {
                  setMemberFeedbackType("issue");
                  setMemberFeedbackCategory("other");
                  setMemberFeedbackOpen(true);
                  setMemberFeedbackError("");
                  setMemberFeedbackMessage("");
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#e4c9c4] bg-[#fff7f4] px-4 py-3 text-xs font-black text-[#8c3833]"
              >
                <AlertCircle className="size-4" /> Report an issue
              </button>
            </div>

            {!!memberFeedbackMessage && (
              <p className="mt-4 rounded-xl border border-green-200 bg-green-50 p-3 text-xs font-semibold text-green-800">
                {memberFeedbackMessage}
              </p>
            )}

            {memberFeedbackOpen && (
              <div className="mt-4 rounded-2xl border border-[var(--portal-border)] bg-[var(--portal-canvas)] p-4">
                <div className="flex flex-wrap gap-2">
                  {[
                    { value: "suggestion" as const, label: "Suggestion", icon: Lightbulb },
                    { value: "issue" as const, label: "Report issue", icon: AlertCircle },
                  ].map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setMemberFeedbackType(value)}
                      className={
                        "inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-black " +
                        (memberFeedbackType === value
                          ? "bg-[var(--portal-ink)] text-white"
                          : "border border-[var(--portal-border)] bg-white text-[color:var(--portal-muted)]")
                      }
                    >
                      <Icon className="size-3.5" /> {label}
                    </button>
                  ))}
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-black">
                    What does it concern?
                    <select
                      value={memberFeedbackCategory}
                      onChange={(event) => setMemberFeedbackCategory(event.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-[var(--portal-border)] bg-white px-3 py-3 text-sm font-semibold"
                    >
                      <option value="coach">Coach</option>
                      <option value="staff">Staff member</option>
                      <option value="equipment">Equipment</option>
                      <option value="facilities">Facilities</option>
                      <option value="cleanliness">Cleanliness</option>
                      <option value="payment">Payment / billing</option>
                      <option value="safety">Safety</option>
                      <option value="service">Gym service / experience</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  <label className="text-xs font-black">
                    Subject <span className="font-normal text-[color:var(--portal-muted)]">(optional)</span>
                    <input
                      type="text"
                      maxLength={160}
                      value={memberFeedbackSubject}
                      onChange={(event) => setMemberFeedbackSubject(event.target.value)}
                      placeholder={memberFeedbackType === "suggestion" ? "Short title for your idea" : "Short title for the issue"}
                      className="mt-1.5 w-full rounded-xl border border-[var(--portal-border)] bg-white px-3 py-3 text-sm font-normal"
                    />
                  </label>
                </div>

                <label className="mt-3 block text-xs font-black">
                  {memberFeedbackType === "suggestion" ? "Tell management your suggestion" : "Tell management what happened"}
                  <textarea
                    value={memberFeedbackDetails}
                    onChange={(event) => {
                      setMemberFeedbackDetails(event.target.value);
                      setMemberFeedbackError("");
                    }}
                    maxLength={3000}
                    rows={5}
                    placeholder={
                      memberFeedbackType === "suggestion"
                        ? "Explain your idea and how it could improve Super Plus..."
                        : "Describe the issue clearly and include anything management should know..."
                    }
                    className="mt-1.5 w-full resize-y rounded-xl border border-[var(--portal-border)] bg-white p-3 text-sm font-normal leading-6"
                  />
                </label>
                <div className="mt-1 text-right text-[10px] text-[#7b837e]">{memberFeedbackDetails.length}/3000</div>

                {!!memberFeedbackError && (
                  <p className="mt-3 rounded-xl bg-red-100 p-3 text-xs font-semibold text-red-800">
                    {memberFeedbackError}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    disabled={memberFeedbackSaving}
                    onClick={() => void submitMemberFeedback()}
                    className="rounded-xl bg-[var(--portal-ink)]"
                  >
                    {memberFeedbackSaving ? (
                      <><Loader2 className="size-4 animate-spin" /> Sending...</>
                    ) : (
                      <><ShieldCheck className="size-4" /> Send confidentially</>
                    )}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={memberFeedbackSaving}
                    onClick={() => {
                      setMemberFeedbackOpen(false);
                      setMemberFeedbackError("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </section>
        )}

        <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
          <div className="flex items-end justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">For you</p><h2 className="mt-1 font-display text-2xl font-black uppercase">Fitness journal</h2></div><Link to="/blog" className="text-xs font-black text-[color:var(--portal-accent)]">View all →</Link></div>
          {blogLoading ? <p className="mt-4 text-xs text-[color:var(--portal-muted)]">Loading articles...</p> : blogUnavailable ? <p className="mt-4 text-xs text-[color:var(--portal-muted)]">Articles are unavailable right now. Please try the Fitness Journal again later.</p> : posts.length === 0 ? <CompanionEmptyState title="The journal is getting ready" action="Explore personal training" href="/personal-training">New fitness and recovery articles will appear here when they are published. In the meantime, explore coaching options for your goals.</CompanionEmptyState> : <div className="mt-4 flex snap-x gap-3 overflow-x-auto pb-2">{posts.slice(0, 3).map((post) => <a key={post.id} href={"/blog/article?slug=" + encodeURIComponent(post.slug)} className="min-w-[78%] snap-start overflow-hidden rounded-2xl border border-[var(--portal-border)] bg-[var(--portal-canvas)] sm:min-w-[42%]">{post.featured_image && <img src={post.featured_image} alt="" className="aspect-[16/7] w-full object-cover"/>}<div className="p-4"><p className="text-[10px] font-black uppercase text-[color:var(--portal-accent)]">{post.category}</p><h3 className="mt-1 font-display text-lg font-black uppercase leading-tight">{post.title}</h3></div></a>)}</div>}
        </section>
      </div>}

      {activeTab === "activity" && <div className="mt-5 space-y-4">
        <section className="rounded-[26px] bg-[var(--portal-ink)] p-5 text-white">
          <p className="text-[10px] font-black uppercase tracking-[.18em] text-[color:var(--portal-highlight)]">Your activity</p>
          <div className="mt-2 flex items-end justify-between gap-3"><div><h2 className="font-display text-3xl font-black uppercase">Build consistency</h2><p className="mt-1 text-xs text-white/70">Your QR check-ins power these stats.</p></div><Activity className="size-8 text-[color:var(--portal-highlight)]"/></div>
        </section>

        {attendanceLoading ? <div className="rounded-2xl bg-white p-6 text-sm"><Loader2 className="mr-2 inline size-4 animate-spin"/>Loading activity...</div> : attendanceError ? <div className="rounded-2xl bg-white p-6 text-sm">{attendanceError}</div> : <>
          <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">Weekly target</p><h2 className="mt-1 font-display text-2xl font-black uppercase">{stats.weeklyVisits} / {weeklyGoal} visits</h2></div><Flame className="size-7 text-[#d86b2f]"/></div>
            <div className="mt-4 h-3 overflow-hidden rounded-full bg-[var(--portal-surface)]"><div className="h-full rounded-full bg-[var(--portal-accent)]" style={{ width: weeklyProgress + "%" }}/></div>
            <div className="mt-4 grid grid-cols-5 gap-2">{[2, 3, 4, 5, 6].map((goal) => <button key={goal} onClick={() => setWeeklyGoal(goal)} className={(weeklyGoal === goal ? "bg-[var(--portal-accent)] text-white" : "bg-[var(--portal-canvas)] text-[color:var(--portal-muted)]") + " rounded-xl px-2 py-3 text-xs font-black"}>{goal}x</button>)}</div>
            <p className="mt-3 text-[11px] leading-5 text-[color:var(--portal-muted)]">Choose how many gym visits you want to hit each week. This preference is stored only on your device.</p>
          </section>

          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Current streak", value: stats.streak + " wk", icon: Flame },
              { label: "8-week average", value: stats.average + "/wk", icon: BarChart3 },
              { label: "Favourite day", value: stats.favoriteDay, icon: CalendarDays },
              { label: "Usual time", value: stats.commonTime, icon: Clock3 },
            ].map(({ label, value, icon: Icon }) => <div key={label} className="rounded-2xl border border-[var(--portal-border)] bg-white p-4"><Icon className="size-5 text-[color:var(--portal-accent)]"/><p className="mt-3 text-[10px] font-black uppercase text-[color:var(--portal-muted)]">{label}</p><p className="mt-1 text-sm font-black">{value}</p></div>)}
          </section>

          <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
            <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">Visit calendar</p><h2 className="mt-1 font-display text-2xl font-black uppercase">{monthLabel(today)}</h2></div><CalendarDays className="size-6 text-[color:var(--portal-accent)]"/></div>
            <div className="mt-5 grid grid-cols-7 gap-1 text-center text-[9px] font-black uppercase text-[color:var(--portal-muted)]">{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((day) => <span key={day}>{day}</span>)}</div>
            <div className="mt-2 grid grid-cols-7 gap-1">{Array.from({ length: calendar.mondayOffset }).map((_, index) => <span key={"blank-" + index}/>)}
              {Array.from({ length: calendar.days }, (_, index) => index + 1).map((day) => {
                const key = today.slice(0, 8) + String(day).padStart(2, "0");
                const visited = calendar.visitDays.has(day);
                const current = key === today;
                return <div key={day} className={(visited ? "bg-[var(--portal-accent)] text-white" : current ? "border-2 border-[var(--portal-accent)] bg-[var(--portal-canvas)]" : "bg-[var(--portal-canvas)]") + " grid aspect-square place-items-center rounded-lg text-[11px] font-black"}>{day}</div>;
              })}
            </div>
            <p className="mt-3 text-[11px] text-[color:var(--portal-muted)]">Green days are recorded QR visits. Missing scans can make activity look lower than your actual attendance.</p>
          </section>

          <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
            <div className="flex items-center justify-between"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">Achievements</p><h2 className="mt-1 font-display text-2xl font-black uppercase">Your badge cabinet</h2></div><Award className="size-6 text-[#b8872f]"/></div>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">{achievements.map(({ key, label, detail, icon: Icon, unlocked }) => <div key={key} className={(unlocked ? "border-[var(--portal-border)] bg-[var(--portal-canvas)]" : "border-[var(--portal-surface)] bg-[var(--portal-canvas)] opacity-55") + " rounded-2xl border p-4"}><div className={(unlocked ? "bg-white text-[color:var(--portal-accent)]" : "bg-[var(--portal-surface)] text-[color:var(--portal-muted)]") + " grid size-10 place-items-center rounded-xl"}><Icon className="size-5"/></div><p className="mt-3 text-sm font-black">{label}</p><p className="mt-1 text-[10px] leading-4 text-[color:var(--portal-muted)]">{detail}</p></div>)}</div>
          </section>

          <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
            <div className="flex items-end justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">History</p><h2 className="mt-1 font-display text-2xl font-black uppercase">Recent visits</h2></div><span className="text-xs font-black">{stats.thisMonthCount} this month</span></div>
            {visits.length === 0 && <CompanionEmptyState title="No recent check-ins" action="Open my QR" href="/my-qr">Your recent gym visits will appear here after reception scans your membership QR. If you think a visit is missing, ask reception to check.</CompanionEmptyState>}
            <div className="mt-4 divide-y divide-[var(--portal-surface)]">{visits.slice(0, 12).map((visit) => <div key={visit.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-black">{formatVisit(visit.checked_in_at)}</p><p className="mt-1 text-[10px] text-[color:var(--portal-muted)]">{visit.checked_out_at ? "Checked out " + formatVisit(visit.checked_out_at) : "No checkout recorded"}</p></div><CheckCircle2 className="size-5 shrink-0 text-[color:var(--portal-accent)]"/></div>)}</div>
          </section>
        </>}
      </div>}

      {activeTab === "community" && <div className="mt-5 space-y-4">
        <section className="rounded-[26px] bg-[var(--portal-ink)] p-5 text-white"><p className="text-[10px] font-black uppercase tracking-[.18em] text-[color:var(--portal-highlight)]">Community</p><div className="mt-2 flex items-end justify-between gap-3"><div><h2 className="font-display text-3xl font-black uppercase">What's happening</h2><p className="mt-1 text-xs text-white/70">Announcements, challenges, classes and gym updates.</p></div><Users className="size-8 text-[color:var(--portal-highlight)]"/></div></section>

        <div className="-mx-4 overflow-hidden sm:mx-0 sm:rounded-[24px] sm:border sm:border-[var(--portal-border)]"><AnnouncementSurface placement="dashboard"/></div>

        <section className="rounded-[24px] border border-[#eadfc7] bg-[#fffaf0] p-5">
          <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[#9a6c1e]">Monthly challenge</p><h2 className="mt-1 font-display text-2xl font-black uppercase">12 visits in {monthLabel(today).split(" ")[0]}</h2></div><Trophy className="size-6 text-[#a97826]"/></div>
          <p className="mt-4 text-3xl font-black">{stats.thisMonthCount} <span className="text-base text-[#8b7a5e]">/ {challengeTarget}</span></p>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-white"><div className="h-full rounded-full bg-[#b68a3a]" style={{ width: challengeProgress + "%" }}/></div>
          <p className="mt-3 text-xs text-[#786a52]">{stats.thisMonthCount >= challengeTarget ? "Completed. Your Monthly Challenge badge is secured." : "Keep checking in with your member QR — every recorded visit counts automatically."}</p>
        </section>

        <section className="grid gap-3 md:grid-cols-2">
          <div className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
            <div className="flex items-center justify-between"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">Group classes</p><h2 className="mt-1 font-display text-2xl font-black uppercase">Find your next session</h2></div><Users className="size-6 text-[color:var(--portal-accent)]"/></div>
            <p className="mt-3 text-xs leading-5 text-[color:var(--portal-muted)]">A live timetable is not published in the system yet, so the dashboard will not invent class times or availability.</p>
            <a href={"https://wa.me/" + receptionPhone + "?text=" + encodeURIComponent(classMessage)} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--portal-accent)] px-4 py-3 text-xs font-black text-white"><MessageCircle className="size-4"/> Ask for timetable</a>
          </div>
          <div className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
            <div className="flex items-center justify-between"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">Personal training</p><h2 className="mt-1 font-display text-2xl font-black uppercase">{isPtMember ? "Your PT access" : "Train with a coach"}</h2></div><Dumbbell className="size-6 text-[color:var(--portal-accent)]"/></div>
            <p className="mt-3 text-xs leading-5 text-[color:var(--portal-muted)]">{isPtMember ? "Your current plan includes personal training. Request the next available session from the team." : "Personal training can add structured coaching, form guidance and accountability."}</p>
            {ptReportCoach && <p className="mt-3 rounded-xl bg-[var(--portal-canvas)] px-3 py-2 text-xs font-semibold text-[color:var(--portal-muted)]">Assigned coach: <strong>{ptReportCoach.display_name}</strong></p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <a href={"https://wa.me/" + receptionPhone + "?text=" + encodeURIComponent(ptMessage)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--portal-accent)] px-4 py-3 text-xs font-black text-white"><MessageCircle className="size-4"/> Request session</a>
              <Link to="/personal-training" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--portal-border)] px-4 py-3 text-xs font-black">Learn more <ArrowRight className="size-4"/></Link>
              {ptReportMembership && ptReportAssignment && ptReportCoach && (
                <button type="button" onClick={() => { setPtReportOpen((open) => !open); setPtReportError(""); setPtReportMessage(""); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-black text-red-700">
                  <AlertCircle className="size-4"/> Report coach
                </button>
              )}
            </div>

            {!!ptReportMessage && <div className="mt-4 rounded-xl border border-green-200 bg-green-50 p-3 text-xs font-semibold text-green-800">{ptReportMessage}</div>}

            {ptReportOpen && ptReportMembership && ptReportAssignment && ptReportCoach && (
              <div className="mt-4 rounded-2xl border border-red-100 bg-[#fff9f7] p-4">
                <div className="flex items-start gap-3 rounded-xl border border-[#ead9d4] bg-white p-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--portal-ink)] text-white"><ShieldCheck className="size-4"/></span>
                  <div>
                    <p className="text-xs font-black text-[color:var(--portal-ink)]">Confidential report to management</p>
                    <p className="mt-1 text-xs leading-5 text-[color:var(--portal-muted)]">Your coach cannot see this report, your written response, or who submitted it through the coach dashboard. Only Super Plus management can access the report and may contact you privately if follow-up is needed.</p>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-5 text-[color:var(--portal-muted)]">You can report any concern during your active PT membership, including conduct, safety, lateness, communication or training issues.</p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-black">What is this about?
                    <select value={ptReportCategory} onChange={(event) => setPtReportCategory(event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#decfcb] bg-white px-3 py-3 text-sm font-semibold">
                      <option value="training_quality">Training quality</option>
                      <option value="punctuality">Punctuality / attendance</option>
                      <option value="communication">Communication</option>
                      <option value="conduct">Coach conduct</option>
                      <option value="safety">Safety concern</option>
                      <option value="inappropriate_behaviour">Inappropriate behaviour</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  <label className="text-xs font-black">Incident date <span className="font-normal text-[color:var(--portal-muted)]">(optional)</span>
                    <input type="date" max={today} value={ptReportIncidentDate} onChange={(event) => setPtReportIncidentDate(event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#decfcb] bg-white px-3 py-3 text-sm font-semibold"/>
                  </label>
                </div>
                <label className="mt-3 block text-xs font-black">Tell management what happened
                  <textarea value={ptReportDetails} onChange={(event) => { setPtReportDetails(event.target.value); setPtReportError(""); }} maxLength={3000} rows={5} placeholder="Describe the issue clearly. Include anything management should know..." className="mt-1.5 w-full resize-y rounded-xl border border-[#decfcb] bg-white p-3 text-sm font-normal leading-6"/>
                </label>
                <div className="mt-1 text-right text-[10px] text-[#7b837e]">{ptReportDetails.length}/3000</div>
                {!!ptReportError && <p className="mt-3 rounded-xl bg-red-100 p-3 text-xs font-semibold text-red-800">{ptReportError}</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button disabled={ptReportSaving} onClick={() => void submitPtCoachReport()} className="rounded-xl bg-[#8f2f2f] hover:bg-[#7b2828]">
                    {ptReportSaving ? <><Loader2 className="size-4 animate-spin"/> Sending report...</> : <><ShieldCheck className="size-4"/> Send confidential report</>}
                  </Button>
                  <Button variant="outline" disabled={ptReportSaving} onClick={() => { setPtReportOpen(false); setPtReportError(""); }}>Cancel</Button>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="rounded-[24px] border border-[var(--portal-border)] bg-[var(--portal-canvas)] p-5">
          <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-xl bg-[var(--portal-accent)] text-white"><MessageCircle className="size-5"/></span><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">Gym community</p><h2 className="font-display text-xl font-black uppercase">Join the WhatsApp group</h2></div></div>
          <p className="mt-3 text-xs leading-5 text-[color:var(--portal-muted)]">Announcements, events and quick updates from the Super Plus team.</p>
          <a href={whatsappGroup} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--portal-accent)] px-4 py-3 text-xs font-black text-white">Join group <ExternalLink className="size-4"/></a>
        </section>

        <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
          <div className="flex items-end justify-between"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-[color:var(--portal-accent)]">Learn & recover</p><h2 className="mt-1 font-display text-2xl font-black uppercase">Latest from the blog</h2></div><BookOpen className="size-6 text-[color:var(--portal-accent)]"/></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">{posts.slice(0, 4).map((post) => <a key={post.id} href={"/blog/article?slug=" + encodeURIComponent(post.slug)} className="rounded-2xl border border-[var(--portal-border)] p-4"><p className="text-[10px] font-black uppercase text-[color:var(--portal-accent)]">{post.category}</p><h3 className="mt-1 font-display text-lg font-black uppercase leading-tight">{post.title}</h3><span className="mt-3 inline-flex items-center gap-1 text-[10px] font-black text-[color:var(--portal-accent)]">Read article <ArrowRight className="size-3"/></span></a>)}</div>
        </section>
      </div>}

      {activeTab === "profile" && <div className="mt-5 space-y-4">
        <section className="rounded-[26px] bg-[var(--portal-ink)] p-5 text-white">
          <div className="flex items-center gap-4"><div className="grid size-16 shrink-0 place-items-center rounded-full bg-[var(--portal-highlight)] font-display text-2xl font-black text-[color:var(--portal-ink)]">{fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</div><div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-[.18em] text-[color:var(--portal-highlight)]">Member profile</p><h2 className="mt-1 truncate font-display text-3xl font-black uppercase">{fullName}</h2><p className="mt-1 text-xs text-white/70">{planName}</p></div></div>
        </section>

        <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
          <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase"><UserRound className="size-5 text-[color:var(--portal-accent)]"/> Your details</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2"><div><p className="text-[10px] font-black uppercase text-[color:var(--portal-muted)]">Email</p><p className="mt-1 break-all text-sm font-bold">{member.email || "Not available"}</p></div><div><p className="text-[10px] font-black uppercase text-[color:var(--portal-muted)]">Phone</p><p className="mt-1 text-sm font-bold">{member.phone || "Not available"}</p></div></div>
          <a href={"https://wa.me/" + receptionPhone + "?text=" + encodeURIComponent(supportMessage)} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--portal-subtle)] bg-[var(--portal-canvas)] px-4 py-3 text-xs font-black text-[color:var(--portal-accent)]"><PencilLine className="size-4"/> Request correction <ExternalLink className="size-4"/></a>
        </section>

        <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
          <h2 className="font-display text-2xl font-black uppercase">Membership details</h2>
          <div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-2xl bg-[var(--portal-canvas)] p-4"><p className="text-[10px] font-black uppercase text-[color:var(--portal-muted)]">Started</p><p className="mt-2 text-sm font-black">{formatDate(startDate)}</p></div><div className="rounded-2xl bg-[var(--portal-canvas)] p-4"><p className="text-[10px] font-black uppercase text-[color:var(--portal-muted)]">Expires</p><p className="mt-2 text-sm font-black">{formatDate(expiryDate)}</p></div></div>
          <div className="mt-3 rounded-2xl bg-[var(--portal-canvas)] p-4"><p className="text-[10px] font-black uppercase text-[color:var(--portal-muted)]">Recorded visits</p><p className="mt-2 text-3xl font-black">{totalVisits ?? "—"}</p></div>
        </section>

        <section className="rounded-[24px] border border-[var(--portal-border)] bg-white p-5">
          <h2 className="font-display text-xl font-black uppercase">Account actions</h2>
          <div className="mt-4 grid gap-2 sm:grid-cols-2"><button type="button" onClick={() => { setActiveTab("home"); setShowPlans(true); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[var(--portal-border)] px-4 text-sm font-black"><RefreshCw className="size-4"/> Renew membership</button><button type="button" onClick={handleLogout} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-black text-red-700"><LogOut className="size-4"/> Log out</button></div>
        </section>
      </div>}
    </div>

    <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-[var(--portal-border)] bg-white/95 px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-1 shadow-[0_-8px_28px_rgba(26,55,36,0.08)] backdrop-blur">
      <div className="mx-auto flex max-w-lg items-end">
        {tabButton("home", "Home", Home)}
        {tabButton("activity", "Activity", Activity)}
        {readOnly ? <span className="-mt-5 flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] font-black text-[color:var(--portal-ink)]"><span className="grid size-14 place-items-center rounded-full border-4 border-white bg-[var(--portal-border)] shadow-lg"><QrCode className="size-6"/></span><span>QR</span></span> : <Link to="/my-qr" className="-mt-5 flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] font-black text-[color:var(--portal-ink)]"><span className="grid size-14 place-items-center rounded-full border-4 border-white bg-[var(--portal-highlight)] shadow-lg"><QrCode className="size-6"/></span><span>QR</span></Link>}
        {tabButton("community", "Community", Megaphone)}
        {tabButton("profile", "Profile", UserRound)}
      </div>
    </nav>
  </main>;
}
