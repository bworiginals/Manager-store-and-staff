import { ref, push, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db, serverNow } from "./firebase.js";
import { notify } from "./push.js";

function parseYMD(str) {
  if (!str || typeof str !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  return isNaN(d.getTime()) ? null : d;
}

function toYMD(dateObj) {
  const d = dateObj instanceof Date ? dateObj : new Date(Number(dateObj || Date.now()));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function normalizeCap(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : null;
}

export function normalizeLeaveConfig(member = {}, storeMeta = {}) {
  const lc = member.leaveConfig || {};
  const fallbackHire =
    lc.hireDate ||
    member.hireDate ||
    (member.createdAt ? toYMD(new Date(Number(member.createdAt))) : "") ||
    toYMD(new Date());

  const mode = lc.mode === "monthly" ? "monthly" : "annual";
  const monthlyAllowance = Math.max(0, Number(lc.monthlyAllowance ?? 0));
  const monthlyUsed = Math.max(0, Number(lc.monthlyUsed ?? 0));
  const annualAllowance = Math.max(0, Number(lc.annualAllowance ?? lc.yearlyAllowance ?? 0));
  const annualUsed = Math.max(0, Number(lc.annualUsed ?? lc.yearlyUsed ?? 0));

  const yearlyCarriedOver = Number(lc.yearlyCarriedOver ?? 0) || 0 /* سالب = دين من السنة الماضية */;
  const monthlyCarriedOver = Number(lc.monthlyCarriedOver ?? 0) || 0;

  return {
    mode,
    hireDate: parseYMD(fallbackHire) ? fallbackHire : toYMD(new Date()),
    renewalAnchor: lc.renewalAnchor === "calendar_year" ? "calendar_year" : "hire_date",
    monthlyAnchorMode: lc.monthlyAnchorMode === "hire_day" ? "hire_day" : "calendar_month",
    fiscalYearStart: lc.fiscalYearStart || storeMeta?.fiscalYearStart || "01-01",

    monthlyAllowance,
    monthlyUsed,
    monthlyCarriedOver,
    monthlyRolloverCap: normalizeCap(lc.monthlyRolloverCap),
    lastMonthlyPeriodKey: lc.lastMonthlyPeriodKey || "",

    annualAllowance,
    annualUsed,
    yearlyCarriedOver,
    yearlyPending: Number(lc.yearlyPending || 0),
    absenceDays: lc.absenceDays || {},
    shortDays: lc.shortDays || {},
    monthlyPending: Number(lc.monthlyPending || 0),
    yearlyRolloverCap: normalizeCap(lc.yearlyRolloverCap),
    lastYearlyPeriodKey: lc.lastYearlyPeriodKey || "",
  };
}

export function getCurrentYearlyPeriodKey(cfgOrMember, storeMeta = {}, refDate = new Date()) {
  const cfg = cfgOrMember?.leaveConfig || cfgOrMember?.hireDate !== undefined
    ? normalizeLeaveConfig(cfgOrMember?.hireDate !== undefined ? { leaveConfig: cfgOrMember } : cfgOrMember, storeMeta)
    : normalizeLeaveConfig({}, storeMeta);

  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 12, 0, 0, 0);

  if (cfg.renewalAnchor === "calendar_year") {
    const parts = String(cfg.fiscalYearStart || "01-01").split("-").map(Number);
    const mm = Math.min(12, Math.max(1, parts[0] || 1));
    const dd = Math.min(28, Math.max(1, parts[1] || 1));
    let year = today.getFullYear();
    const candidate = new Date(year, mm - 1, dd, 12, 0, 0, 0);
    if (today < candidate) year -= 1;
    return `${year}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  }

  const hire = parseYMD(cfg.hireDate) || today;
  let annYear = today.getFullYear();
  let start = new Date(annYear, hire.getMonth(), hire.getDate(), 12, 0, 0, 0);
  if (today < start) {
    annYear -= 1;
    start = new Date(annYear, hire.getMonth(), hire.getDate(), 12, 0, 0, 0);
  }
  return toYMD(start);
}

export function getCurrentMonthlyPeriodKey(cfgOrMember, storeMeta = {}, refDate = new Date()) {
  const cfg = cfgOrMember?.leaveConfig || cfgOrMember?.hireDate !== undefined
    ? normalizeLeaveConfig(cfgOrMember?.hireDate !== undefined ? { leaveConfig: cfgOrMember } : cfgOrMember, storeMeta)
    : normalizeLeaveConfig({}, storeMeta);

  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 12, 0, 0, 0);

  if (cfg.monthlyAnchorMode === "hire_day") {
    const hire = parseYMD(cfg.hireDate) || today;
    const day = Math.min(28, Math.max(1, hire.getDate()));
    let y = today.getFullYear();
    let m = today.getMonth();
    const candidate = new Date(y, m, day, 12, 0, 0, 0);
    if (today < candidate) {
      m -= 1;
      if (m < 0) { m = 11; y -= 1; }
    }
    return `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
}

export function computeLeaveRollover(member = {}, storeMeta = {}, refDate = new Date()) {
  const cfg = normalizeLeaveConfig(member, storeMeta);
  const currentYearKey = getCurrentYearlyPeriodKey(cfg, storeMeta, refDate);
  const currentMonthKey = getCurrentMonthlyPeriodKey(cfg, storeMeta, refDate);

  const nextCfg = { ...cfg };
  const events = [];
  let changed = false;

  if (cfg.lastYearlyPeriodKey && cfg.lastYearlyPeriodKey !== currentYearKey) {
    const rawY = cfg.yearlyCarriedOver + cfg.annualAllowance - cfg.annualUsed, prevRem = policyMeta(member, storeMeta).leaveOverdraft ? rawY : Math.max(0, rawY);
    // الترحيل يدوي: الباقي بنعرضه للمدير، والدين (رصيد سالب) بس هو اللي بيترحل لحاله
    nextCfg.yearlyPending = Number(Math.max(0, prevRem).toFixed(2));
    nextCfg.yearlyCarriedOver = Number(Math.min(0, prevRem).toFixed(2));
    nextCfg.annualUsed = 0;
    nextCfg.lastYearlyPeriodKey = currentYearKey;
    changed = true;
    events.push({ type: "yearly_rollover", from: cfg.lastYearlyPeriodKey, to: currentYearKey, carried: nextCfg.yearlyCarriedOver });
  } else if (!cfg.lastYearlyPeriodKey) {
    nextCfg.lastYearlyPeriodKey = currentYearKey;
    changed = true;
  }

  const hasMonthlyActivity = cfg.monthlyAllowance > 0 || cfg.monthlyCarriedOver !== 0 || cfg.monthlyUsed > 0;
  if (hasMonthlyActivity) {
    if (cfg.lastMonthlyPeriodKey && cfg.lastMonthlyPeriodKey !== currentMonthKey) {
      const rawM = cfg.monthlyCarriedOver + cfg.monthlyAllowance - cfg.monthlyUsed, prevRem = policyMeta(member, storeMeta).leaveOverdraft ? rawM : Math.max(0, rawM);
      nextCfg.monthlyPending = Number(Math.max(0, prevRem).toFixed(2));
      nextCfg.monthlyCarriedOver = Number(Math.min(0, prevRem).toFixed(2));
      nextCfg.monthlyUsed = 0;
      nextCfg.lastMonthlyPeriodKey = currentMonthKey;
      changed = true;
      events.push({ type: "monthly_rollover", from: cfg.lastMonthlyPeriodKey, to: currentMonthKey, carried: nextCfg.monthlyCarriedOver });
    } else if (!cfg.lastMonthlyPeriodKey) {
      nextCfg.lastMonthlyPeriodKey = currentMonthKey;
      changed = true;
    }
  }

  return { changed, events, leaveConfig: nextCfg };
}

// إعدادات الخصم تبعت الموظف نفسه (من تعديل الموظف)، وإذا ما انحفظت بنرجع لإعداد المتجر القديم
export function policyMeta(member = {}, meta = {}) {
  const out = { ...(meta || {}) };
  if (member?.lateDeduction) out.lateDeduction = member.lateDeduction;
  if (typeof member?.leaveOverdraft === "boolean") out.leaveOverdraft = member.leaveOverdraft;
  return out;
}

export function getLeaveInfo(member = {}, storeMeta = {}) {
  // إذا المالك سمح بالرصيد السالب، المتبقي ممكن ينزل تحت الصفر
  const floor = v => (policyMeta(member, storeMeta).leaveOverdraft ? v : Math.max(0, v));
  const lc = normalizeLeaveConfig(member, storeMeta);
  const mode = lc.mode;

  const monthlyTotal = Number((lc.monthlyAllowance + lc.monthlyCarriedOver).toFixed(2));
  const annualTotal = Number((lc.annualAllowance + lc.yearlyCarriedOver).toFixed(2));

  const allowance = mode === "annual" ? annualTotal : monthlyTotal;
  const used = mode === "annual" ? lc.annualUsed : lc.monthlyUsed;

  return {
    mode,
    hireDate: lc.hireDate,
    renewalAnchor: lc.renewalAnchor,
    monthlyAnchorMode: lc.monthlyAnchorMode,
    monthlyAllowance: lc.monthlyAllowance,
    monthlyCarriedOver: lc.monthlyCarriedOver,
    monthlyRolloverCap: lc.monthlyRolloverCap,
    monthlyTotal,
    monthlyUsed: lc.monthlyUsed,
    monthlyRemaining: floor(Number((monthlyTotal - lc.monthlyUsed).toFixed(2))),

    annualAllowance: lc.annualAllowance,
    yearlyCarriedOver: lc.yearlyCarriedOver,
    yearlyRolloverCap: lc.yearlyRolloverCap,
    annualTotal,
    annualUsed: lc.annualUsed,
    annualRemaining: floor(Number((annualTotal - lc.annualUsed).toFixed(2))),

    allowance,
    used,
    remaining: floor(Number((allowance - used).toFixed(2)))
  };
}

function parseTimeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== "string") return null;
  const parts = hhmm.split(":");
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function getShiftDurationHours(shiftStart = "09:00", shiftEnd = "17:00") {
  const startMin = parseTimeToMinutes(shiftStart);
  const endMin = parseTimeToMinutes(shiftEnd);
  if (startMin === null || endMin === null) return 8;
  let diffMin = endMin - startMin;
  if (diffMin <= 0) diffMin += 24 * 60;
  return Math.max(0.5, Number((diffMin / 60).toFixed(2)));
}

const FALLBACK = {
  leaveRequests: { ar: "طلبات العطل والمغادرات", en: "Leave & Early Exit Requests" },
  leaveApproved: { ar: "مقبولة", en: "Approved" },
  leaveRejected: { ar: "مرفوضة", en: "Rejected" },
  leavePending: { ar: "قيد الانتظار", en: "Pending" },
  leaveCancelled: { ar: "ملغية", en: "Cancelled" },
  annualShort: { ar: "سنوية", en: "Annual" },
  monthlyShort: { ar: "شهرية", en: "Monthly" },
  dayUnit: { ar: "يوم", en: "d" },
  leaveBalance: { ar: "رصيد العطل", en: "Leave Balance" },
  fromBalance: { ar: "من الرصيد", en: "From balance" },
  fromSalary: { ar: "من الراتب", en: "From salary" },
  remaining: { ar: "المتبقي", en: "Remaining" },
  used: { ar: "مستخدم", en: "Used" },
  carriedShort: { ar: "مرحّل", en: "Carried" },
  requestLeave: { ar: "طلب عطلة", en: "Request Leave" },
  requestEarlyLeave: { ar: "طلب مغادرة مبكرة", en: "Early Leave Request" },
  earlyLeaveBadge: { ar: "مغادرة مبكرة", en: "Early Leave" },
  exitDateLabel: { ar: "يوم الخروج", en: "Exit Date" },
  exitTimeLabel: { ar: "وقت الخروج", en: "Exit Time" },
  shiftEndLabel: { ar: "نهاية الدوام", en: "Shift End" },
  pendingReview: { ar: "بانتظار المراجعة", en: "pending" },
  noLeaveRequests: { ar: "لا توجد طلبات عطل أو مغادرات حالياً", en: "No requests" },
  approveDeduct: { ar: "اعتماد وخصم الرصيد", en: "Approve & Deduct" },
  reject: { ar: "رفض", en: "Reject" },
  dailyRepeat: { ar: "يومي", en: "Daily" },
  weeklyRepeat: { ar: "أسبوعي", en: "Weekly" },
  onceRepeat: { ar: "مرة واحدة", en: "Once" },
  dueLabel: { ar: "استحقاق", en: "Due" },
  fromDate: { ar: "من تاريخ", en: "From" },
  toDate: { ar: "إلى تاريخ", en: "To" },
  daysCount: { ar: "عدد الأيام", en: "Days" },
  reason: { ar: "السبب", en: "Reason" },
  reasonOptional: { ar: "سبب اختياري...", en: "Optional reason..." },
  submitRequest: { ar: "إرسال الطلب", en: "Submit Request" },
  leaveSubmitted: { ar: "تم إرسال الطلب للإدارة", en: "Request submitted" },
  leaveApprovedToast: { ar: "تم اعتماد الطلب وتحديث الرصيد", en: "Request approved" },
  leaveRejectedToast: { ar: "تم رفض الطلب", en: "Request rejected" },
  confirmTaskDone: { ar: "تأكيد إنجاز المهمة", en: "Complete Task" },
  proofNoteOptional: { ar: "ملاحظة إثبات (اختياري)", en: "Proof note (optional)" },
  assignTo: { ar: "إسناد إلى", en: "Assign to" },
  repeatLabel: { ar: "التكرار", en: "Repeat" },
  dueDateLabel: { ar: "موعد التسليم", en: "Due date" },
  taskTitlePlaceholder: { ar: "عنوان المهمة...", en: "Task title..." },
  taskLabel: { ar: "المهمة", en: "Task" },
  taskCompletedToast: { ar: "تم تسجيل إنجاز المهمة", en: "Task completed" },
  taskReopenedToast: { ar: "تمت إعادة فتح المهمة", en: "Task reopened" },
  invalidDateRange: { ar: "تاريخ النهاية يجب أن يكون بعد أو مساوياً لتاريخ البداية", en: "Invalid date range" },
  invalidDaysCount: { ar: "أدخل عدد أيام صحيح أكبر من 0", en: "Invalid days count" },
  invalidExitDate: { ar: "لا يمكن اختيار يوم مغادرة في الماضي", en: "Exit date cannot be in the past" },
  exitAfterShiftEnd: { ar: "وقت الخروج يجب أن يكون قبل نهاية الدوام المحددة", en: "Exit time must be before shift end" },
  exitAlreadyPassed: { ar: "وقت الخروج المختار قد فات بالفعل", en: "Exit time has already passed" },
  rolloverSettingsTitle: { ar: "تجديد وترحيل الإجازات", en: "Leave Renewal & Rollover" },
  hireDateLabel: { ar: "تاريخ التعيين (قابل للتعديل)", en: "Hire Date (Editable)" },
  renewalAnchorLabel: { ar: "مرجع التجديد السنوي", en: "Annual Renewal Anchor" },
  anchorHireDate: { ar: "من تاريخ تعيين الموظف", en: "From Hire Date" },
  anchorCalendarYear: { ar: "بداية السنة (1 يناير)", en: "Calendar Year (Jan 1)" },
  monthlyAnchorLabel: { ar: "مرجع التجديد الشهري", en: "Monthly Renewal Anchor" },
  monthlyCalendar: { ar: "بداية الشهر الميلادي", en: "Calendar Month" },
  monthlyHireDay: { ar: "حسب يوم التعيين", en: "Hire Day of Month" },
  yearlyCapLabel: { ar: "حد ترحيل السنوي (فارغ = الكل)", en: "Yearly Rollover Cap (blank = all)" },
  monthlyCapLabel: { ar: "حد ترحيل الشهري (فارغ = الكل)", en: "Monthly Rollover Cap (blank = all)" },
  applyRolloverNow: { ar: "تطبيق الترحيل الآن", en: "Apply Rollover Now" },
  rolloverAppliedToast: { ar: "تم تطبيق التجديد والترحيل", en: "Rollover applied" },
};

export function createTasksLeaveModule(ctx) {
  const { state, t, formatTimeAMPM, formatErr, withTimeout, setLoading, showToast, writeAuditLog, openModal, closeModal, hasManagerAccess, can } = ctx;
  const checkedMembersInSession = new Set();

  const canReviewLeave = () =>
    Boolean(can("canViewTimesheets") || can("canEditAttendance") || can("canManageStaff"));

  const canReviewRequestForMember = (reqObj) => {
    if (!canReviewLeave()) return false;
    if (state.profile?.role === "owner") return true;
    const perms = state.profile?.permissions || {};
    if (perms.fullManagerView) return true;
    const myBranch = state.profile?.branchId || "";
    const reqBranch = reqObj?.branchId || state.members?.[reqObj?.uid]?.branchId || "";
    return !myBranch || myBranch === reqBranch;
  };

  const tr = (key) => {
    const val = t(key);
    if (val && val !== key) return val;
    const lang = state.lang || "en";
    return FALLBACK[key]?.[lang] || FALLBACK[key]?.en || key;
  };

  // تاريخ ووقت المتجر (من ساعة السيرفر)
  const storeNow = () => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: state.meta?.timezone || "Asia/Amman", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(serverNow()).map(p => [p.type, p.value]));
  const getLocalDateKey = () => { const p = storeNow(); return `${p.year}-${p.month}-${p.day}`; };
  const getLocalTimeHHMM = () => { const p = storeNow(); return `${p.hour}:${p.minute}`; };

  // أيام الإجازة بتنحسب لحالها من التاريخين، بدون أيام عطلة الموظف
  function countLeaveDays(from, to) {
    const me = state.profile || {}, mode = me.offDayMode || "inherit";
    const off = new Set((mode === "none" ? [] : mode === "custom" ? [].concat(me.weeklyOffDays || []) : [].concat(state.meta?.weeklyOffDays || [])).map(Number));
    let n = 0;
    for (let ms = Date.parse(`${from}T12:00:00Z`), i = 0; ms <= Date.parse(`${to}T12:00:00Z`) && i < 366; ms += 86400000, i += 1) if (!off.has(new Date(ms).getUTCDay())) n += 1;
    return n;
  }

  const escapeAttr = v => String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;");

  async function runLeaveRolloverForStore(forceAll = false) {
    if (!state.storeId || !state.members) return;
    const storeMeta = state.meta || {};
    const entries = Object.values(state.members);

    for (const m of entries) {
      if (!m?.uid || m.role === "owner") continue;
      const sessionKey = `${state.storeId}:${m.uid}`;
      if (!forceAll && checkedMembersInSession.has(sessionKey)) continue;
      checkedMembersInSession.add(sessionKey);

      const res = computeLeaveRollover(m, storeMeta, new Date());
      if (!res.changed) continue;

      const nextConfig = res.leaveConfig;
      state.members[m.uid] = { ...m, leaveConfig: nextConfig };

      if (can("canViewPayroll")) {
        try {
          await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${m.uid}`), { leaveConfig: nextConfig }));
          for (const ev of res.events) {
            const note = `${ev.from} → ${ev.to} • ${tr("carriedShort")}: ${ev.carried}`;
            await push(ref(db, `commercial_stores/${state.storeId}/logs`), {
              type: ev.type,
              itemName: m.name || m.uid,
              user: state.profile?.name || "system",
              note,
              ts: Date.now()
            });
            try { await writeAuditLog(ev.type, m.name || m.uid, note); } catch (_) {}
          }
        } catch (_) {}
      }
    }
  }

  function renderStatusBadge(status) {
    if (status === "cancelled") return `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">${escapeAttr(tr("leaveCancelled"))}</span>`;
    if (status === "approved") {
      return `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">${escapeAttr(tr("leaveApproved"))}</span>`;
    }
    if (status === "rejected") {
      return `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">${escapeAttr(tr("leaveRejected"))}</span>`;
    }
    return `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${escapeAttr(tr("leavePending"))}</span>`;
  }

  function renderEmployeeLeaveCard(member = {}) {
    const info = getLeaveInfo(member, state.meta || {});
    const modeLabel = info.mode === "annual" ? tr("annualShort") : tr("monthlyShort");
    const carried = info.mode === "annual" ? info.yearlyCarriedOver : info.monthlyCarriedOver;
    const myReqs = Object.entries(state.leaveRequests || {})
      .map(([id, v]) => ({ id, ...v }))
      .filter(r => r.uid === member.uid)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    return `
      <div class="bg-white rounded-3xl p-4 border border-slate-100 shadow-sm space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 class="text-xs font-extrabold text-slate-900">${escapeAttr(tr("leaveBalance"))} (${escapeAttr(modeLabel)})</h3>
            <p class="text-[11px] text-slate-500 mt-0.5">${escapeAttr(tr("remaining"))}: <b class="text-indigo-700">${info.remaining}</b> / <b>${info.allowance}</b> (${escapeAttr(tr("used"))}: ${info.used}${carried > 0 ? ` • ${escapeAttr(tr("carriedShort"))}: ${carried}` : ""})</p>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" onclick="openEarlyLeaveRequestModal()" class="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shrink-0">${escapeAttr(tr("requestEarlyLeave"))}</button>
            <button type="button" onclick="openLeaveRequestModal()" class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0">${escapeAttr(tr("requestLeave"))}</button>
          </div>
        </div>
        ${myReqs.length > 0 ? `
          <div class="space-y-1.5 pt-2 border-t border-slate-100">
            ${myReqs.slice(0, 6).map(r => {
              const isEarly = r.type === "early_leave";
              return `
                <div class="p-2.5 rounded-xl bg-slate-50 flex items-center justify-between gap-2 text-[11px]">
                  <div class="min-w-0">
                    ${isEarly
                      ? `<span class="font-bold text-amber-800">${escapeAttr(tr("earlyLeaveBadge"))}</span> • <span class="font-mono font-bold text-slate-800" dir="ltr">${escapeAttr(r.exitDate || r.fromDate)} • ${escapeAttr(r.requestedExitTime || "")}</span>`
                      : `<span class="font-mono font-bold text-slate-800" dir="ltr">${escapeAttr(r.fromDate)} → ${escapeAttr(r.toDate)}</span><span class="text-slate-500 ms-1">(${escapeAttr(r.days)} ${escapeAttr(tr("dayUnit"))})</span>`
                    }
                    ${r.reason ? `<p class="text-[10px] text-slate-400 truncate">${escapeAttr(r.reason)}</p>` : ""}
                    ${r.type === "early_leave" && r.status === "approved" && r.salaryDays !== undefined && r.settledDays === undefined ? `<p class="text-[10px] font-bold text-slate-500 mt-0.5">${tr("fromBalance")}: ${Number(r.deductedDays || 0)} • ${tr("fromSalary")}: ${Number(r.salaryDays || 0)} ${tr("dayUnit")}</p>` : ""}
                  </div>
                  <div class="flex flex-col items-end gap-1 shrink-0">${renderStatusBadge(r.status)}${r.status === "pending" ? `<button type="button" onclick="cancelLeaveRequest('${escapeAttr(r.id)}')" class="text-[10px] font-bold text-rose-600 underline">${state.lang === "ar" ? "إلغاء الطلب" : "Cancel"}</button>` : ""}</div>
                </div>
              `;
            }).join("")}
          </div>
        ` : ""}
      </div>
    `;
  }

  function renderOwnerLeaveRequestsSection() {
    const reqs = Object.entries(state.leaveRequests || {})
      .map(([id, v]) => ({ id, ...v }))
      .filter(r => canReviewRequestForMember(r))
      .filter(r => ctx.viewBranch() === "all" || (r.branchId || state.members?.[r.uid]?.branchId || "") === ctx.viewBranch())
      .sort((a, b) => (a.status === "pending" ? -1 : 1) - (b.status === "pending" ? -1 : 1) || (b.createdAt || 0) - (a.createdAt || 0));
    const pendingCount = reqs.filter(r => r.status === "pending").length;

    return `
      <div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <h3 class="font-extrabold text-xs text-slate-800">${escapeAttr(tr("leaveRequests"))} (${reqs.length})</h3>
            ${pendingCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${pendingCount} ${escapeAttr(tr("pendingReview"))}</span>` : ""}
          </div>
        </div>
        ${reqs.length === 0 ? `<p class="text-xs text-slate-400 text-center py-3">${escapeAttr(tr("noLeaveRequests"))}</p>` : reqs.map(r => {
          const name = r.memberName || state.members?.[r.uid]?.name || t("staffRole");
          const isEarly = r.type === "early_leave";
          const modeLabel = r.mode === "annual" ? tr("annualShort") : tr("monthlyShort");
          const memberShiftStart = r.shiftStart || state.members?.[r.uid]?.shiftStart || "09:00";
          const memberShiftEnd = r.shiftEnd || state.members?.[r.uid]?.shiftEnd || "17:00";
          return `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-2 text-xs">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-bold text-slate-900">
                    ${escapeAttr(name)}
                    ${isEarly
                      ? `<span class="ms-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${escapeAttr(tr("earlyLeaveBadge"))}</span>`
                      : `<span class="text-[10px] font-normal text-slate-500">• ${escapeAttr(r.days)} ${escapeAttr(tr("dayUnit"))} (${escapeAttr(modeLabel)})</span>`
                    }
                  </p>
                  ${isEarly
                    ? `<p class="text-[11px] font-mono text-slate-600 mt-0.5" dir="ltr">${escapeAttr(r.exitDate || r.fromDate)} • ${escapeAttr(tr("exitTimeLabel"))}: ${escapeAttr(r.requestedExitTime || "")} (${escapeAttr(memberShiftStart)} → ${escapeAttr(memberShiftEnd)})</p>`
                    : `<p class="text-[11px] font-mono text-slate-500 mt-0.5" dir="ltr">${escapeAttr(r.fromDate)} → ${escapeAttr(r.toDate)}</p>`
                  }
                  ${r.reason ? `<p class="text-[11px] text-slate-600 mt-0.5">${escapeAttr(r.reason)}</p>` : ""}
                  ${r.type === "early_leave" && r.status === "approved" && r.salaryDays !== undefined && r.settledDays === undefined ? `<p class="text-[10px] font-bold text-slate-500 mt-0.5">${tr("fromBalance")}: ${Number(r.deductedDays || 0)} • ${tr("fromSalary")}: ${Number(r.salaryDays || 0)} ${tr("dayUnit")}</p>` : ""}
                </div>
                ${renderStatusBadge(r.status)}
              </div>
              ${r.status === "pending" ? `
                <div class="flex gap-2 pt-1">
                  <button type="button" onclick="reviewLeaveRequest('${escapeAttr(r.id)}', true)" class="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]">${escapeAttr(tr("approveDeduct"))}</button>
                  <button type="button" onclick="reviewLeaveRequest('${escapeAttr(r.id)}', false)" class="px-4 py-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 font-bold text-[11px]">${escapeAttr(tr("reject"))}</button>
                </div>
              ` : ""}
              ${r.status === "approved" && !(isEarly && state.attendance?.[r.uid]?.entries?.[`el_${r.id}`]) ? `<button type="button" onclick="revokeLeaveRequest('${escapeAttr(r.id)}')" class="w-full py-2 rounded-xl bg-white border border-slate-200 text-rose-600 font-bold text-[11px]">${state.lang === "ar" ? "تراجع عن الموافقة" : "Undo approval"}</button>` : ""}
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function renderTasksSection(mgrMode) {
    const myUid = state.profile?.uid;
    const tasks = Object.entries(state.tasks || {})
      .map(([id, v]) => ({ id, ...v }))
      .filter(tk => mgrMode || !tk.assignedTo || tk.assignedTo === "all" || tk.assignedTo === myUid)
      .sort((a, b) => Number(a.done) - Number(b.done) || (b.createdAt || 0) - (a.createdAt || 0));
    const openCount = tasks.filter(tk => !tk.done).length;
    const headingLabel = mgrMode ? t("staffTasksHeading") : t("navTasks");

    return `
      <div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h3 class="font-extrabold text-xs">${escapeAttr(headingLabel)} (${tasks.length})</h3>
            <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${openCount} ${escapeAttr(t("notDoneBadge"))}</span>
          </div>
          ${mgrMode ? `<button type="button" onclick="openAssignTaskModal()" class="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold">+ ${escapeAttr(t("assignTask"))}</button>` : ""}
        </div>
        ${tasks.length === 0 ? `<p class="text-xs text-slate-400 text-center py-4">${escapeAttr(t("noData"))}</p>` : tasks.map(tk => {
          const memberName = tk.assignedTo && tk.assignedTo !== "all"
            ? (state.members?.[tk.assignedTo]?.name || (tk.assignedTo === myUid ? state.profile?.name : t("staffRole")))
            : t("assignedToAll");
          const assigneeLabel = `${t("assignedToPrefix")} ${memberName}`;
          const statusBadge = tk.done
            ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">${escapeAttr(t("doneBadge"))}</span>`
            : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${escapeAttr(t("notDoneBadge"))}</span>`;
          const repeatBadge = tk.repeat && tk.repeat !== "none"
            ? `<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">${escapeAttr(tk.repeat === "daily" ? tr("dailyRepeat") : tr("weeklyRepeat"))}</span>`
            : "";
          const completedInfo = tk.done && tk.completedByName
            ? `<span class="text-[10px] text-emerald-700 font-bold block mt-0.5">${escapeAttr(t("completedByLabel"))}: ${escapeAttr(tk.completedByName)} • ${escapeAttr(formatTimeAMPM(tk.completedAt))}${tk.proofNote ? " — " + escapeAttr(tk.proofNote) : ""}</span>`
            : "";

          return `
            <div class="p-3.5 rounded-2xl border ${tk.done ? "border-emerald-200/70 bg-emerald-50/30" : "border-amber-200/70 bg-amber-50/20"} flex flex-col gap-2.5">
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <p class="text-xs font-extrabold ${tk.done ? "line-through text-slate-400" : "text-slate-900"}">${escapeAttr(tk.title)}</p>
                    ${statusBadge}
                    ${repeatBadge}
                  </div>
                  <p class="text-[10px] text-slate-500 mt-0.5">${escapeAttr(assigneeLabel)}${tk.dueDate ? ` • ${escapeAttr(tr("dueLabel"))}: <span class="font-mono">${escapeAttr(tk.dueDate)}</span>` : ""}</p>
                  ${completedInfo}
                </div>
                <button type="button" onclick="${tk.done ? `toggleTask('${escapeAttr(tk.id)}', false)` : `openTaskCompleteModal('${escapeAttr(tk.id)}')`}" class="px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0 transition ${tk.done ? "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100" : "bg-white border border-emerald-600 text-emerald-700 hover:bg-emerald-50"}">
                  ${escapeAttr(tk.done ? t("undoDone") : t("markDone"))}
                </button>
              </div>
              ${mgrMode ? `
                <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/60">
                  <button type="button" onclick="openEditTaskModal('${escapeAttr(tk.id)}')" class="px-3 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-bold hover:bg-slate-50">${escapeAttr(t("editTask"))}</button>
                  <button type="button" onclick="deleteTask('${escapeAttr(tk.id)}')" class="px-3 py-1 rounded-lg bg-rose-50 text-rose-600 text-[11px] font-bold hover:bg-rose-100">${escapeAttr(t("deleteTask"))}</button>
                </div>
              ` : ""}
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function registerWindowHandlers() {
    window.openLeaveRolloverModal = function(uid) {
      if (!can("canViewPayroll")) return;
      const member = state.members?.[uid];
      if (!member) return;
      const cfg = normalizeLeaveConfig(member, state.meta || {});
      const info = getLeaveInfo(member, state.meta || {});

      openModal(`${escapeAttr(tr("rolloverSettingsTitle"))} — ${escapeAttr(member.name || uid)}`, `
        <form onsubmit="saveLeaveRolloverConfig(event, '${escapeAttr(uid)}')" class="space-y-3 text-xs">
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="block font-bold mb-1">${escapeAttr(tr("hireDateLabel"))}</label>
              <input type="date" id="lr-hire-date" value="${escapeAttr(cfg.hireDate)}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" />
            </div>
            <div>
              <label class="block font-bold mb-1">${escapeAttr(tr("renewalAnchorLabel"))}</label>
              <select id="lr-year-anchor" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">
                <option value="hire_date" ${cfg.renewalAnchor === "hire_date" ? "selected" : ""}>${escapeAttr(tr("anchorHireDate"))}</option>
                <option value="calendar_year" ${cfg.renewalAnchor === "calendar_year" ? "selected" : ""}>${escapeAttr(tr("anchorCalendarYear"))}</option>
              </select>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="block font-bold mb-1">${escapeAttr(tr("monthlyAnchorLabel"))}</label>
              <select id="lr-month-anchor" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">
                <option value="calendar_month" ${cfg.monthlyAnchorMode === "calendar_month" ? "selected" : ""}>${escapeAttr(tr("monthlyCalendar"))}</option>
                <option value="hire_day" ${cfg.monthlyAnchorMode === "hire_day" ? "selected" : ""}>${escapeAttr(tr("monthlyHireDay"))}</option>
              </select>
            </div>
            <div>
              <label class="block font-bold mb-1">${escapeAttr(tr("carriedShort"))} ${state.lang === "ar" ? "(سنوي / شهري)" : "(annual / monthly)"}</label>
              <div class="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 font-mono font-bold">${info.yearlyCarriedOver} / ${info.monthlyCarriedOver}</div>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="block font-bold mb-1">${escapeAttr(tr("yearlyCapLabel"))}</label>
              <input type="number" step="0.5" min="0" id="lr-year-cap" value="${cfg.yearlyRolloverCap ?? ""}" placeholder="∞" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" />
            </div>
            <div>
              <label class="block font-bold mb-1">${escapeAttr(tr("monthlyCapLabel"))}</label>
              <input type="number" step="0.5" min="0" id="lr-month-cap" value="${cfg.monthlyRolloverCap ?? ""}" placeholder="∞" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" />
            </div>
          </div>
          <label class="flex items-center gap-2 p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-100 font-bold text-indigo-900 cursor-pointer">
            <input type="checkbox" id="lr-apply-now" class="w-4 h-4 accent-indigo-600 rounded" />
            <span>${escapeAttr(tr("applyRolloverNow"))}</span>
          </label>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">${escapeAttr(t("saveBtn"))}</button>
        </form>
      `);
    };

    window.saveLeaveRolloverConfig = async function(e, uid) {
      e.preventDefault();
      if (!can("canViewPayroll")) return;
      const member = state.members?.[uid];
      if (!member) return;

      const base = normalizeLeaveConfig(member, state.meta || {});
      const hireDate = document.getElementById("lr-hire-date")?.value || base.hireDate;
      const renewalAnchor = document.getElementById("lr-year-anchor")?.value === "calendar_year" ? "calendar_year" : "hire_date";
      const monthlyAnchorMode = document.getElementById("lr-month-anchor")?.value === "hire_day" ? "hire_day" : "calendar_month";
      const yearlyRolloverCap = normalizeCap(document.getElementById("lr-year-cap")?.value);
      const monthlyRolloverCap = normalizeCap(document.getElementById("lr-month-cap")?.value);
      const applyNow = Boolean(document.getElementById("lr-apply-now")?.checked);

      let nextConfig = {
        ...base,
        hireDate,
        renewalAnchor,
        monthlyAnchorMode,
        yearlyRolloverCap,
        monthlyRolloverCap,
      };

      if (applyNow) {
        const currentYearKey = getCurrentYearlyPeriodKey(nextConfig, state.meta || {}, new Date());
        const currentMonthKey = getCurrentMonthlyPeriodKey(nextConfig, state.meta || {}, new Date());

        const rawY = nextConfig.yearlyCarriedOver + nextConfig.annualAllowance - nextConfig.annualUsed, prevYearRem = policyMeta(member, state.meta).leaveOverdraft ? rawY : Math.max(0, rawY);
        nextConfig.yearlyCarriedOver = Number((yearlyRolloverCap === null ? prevYearRem : Math.min(prevYearRem, yearlyRolloverCap)).toFixed(2));
        nextConfig.annualUsed = 0;
        nextConfig.lastYearlyPeriodKey = currentYearKey;

        if (nextConfig.monthlyAllowance > 0 || nextConfig.monthlyCarriedOver > 0 || nextConfig.monthlyUsed > 0) {
          const rawM = nextConfig.monthlyCarriedOver + nextConfig.monthlyAllowance - nextConfig.monthlyUsed, prevMonthRem = policyMeta(member, state.meta).leaveOverdraft ? rawM : Math.max(0, rawM);
          nextConfig.monthlyCarriedOver = Number((monthlyRolloverCap === null ? prevMonthRem : Math.min(prevMonthRem, monthlyRolloverCap)).toFixed(2));
          nextConfig.monthlyUsed = 0;
          nextConfig.lastMonthlyPeriodKey = currentMonthKey;
        }
      }

      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), { leaveConfig: nextConfig }));
        state.members[uid] = { ...member, leaveConfig: nextConfig };
        checkedMembersInSession.add(`${state.storeId}:${uid}`);
        try { await writeAuditLog("leave_rollover_config", member.name || uid, `${renewalAnchor} • ${hireDate}`); } catch (_) {}
        closeModal();
        showToast(applyNow ? tr("rolloverAppliedToast") : t("savedToast"), "success");
        ctx.renderApp?.();
      } catch (err) {
        showToast(formatErr(err), "error");
      } finally {
        setLoading(false);
      }
    };

    window.openEarlyLeaveRequestModal = function() {
      const member = state.profile || {};
      const today = getLocalDateKey();
      const shiftStart = member.shiftStart || "09:00";
      const shiftEnd = member.shiftEnd || "17:00";
      const defaultTime = getLocalTimeHHMM();
      openModal(tr("requestEarlyLeave"), `
        <form onsubmit="submitEarlyLeaveRequest(event)" class="space-y-3 text-xs">
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between text-[11px]">
            <span class="text-slate-600 font-bold">${escapeAttr(tr("shiftEndLabel"))}:</span>
            <b class="font-mono text-slate-900" dir="ltr">${escapeAttr(shiftStart)} → ${escapeAttr(shiftEnd)}</b>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <div class="min-w-0">
              <label class="block font-bold mb-1">${escapeAttr(tr("exitDateLabel"))}</label>
              <input type="date" id="early-leave-date" min="${today}" value="${today}" required class="block min-w-0 h-11 appearance-none bg-white w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" />
            </div>
            <div class="min-w-0">
              <label class="block font-bold mb-1">${escapeAttr(tr("exitTimeLabel"))}</label>
              <input type="time" id="early-leave-time" value="${escapeAttr(defaultTime)}" required class="block min-w-0 h-11 appearance-none bg-white w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" />
            </div>
          </div>
          <div>
            <label class="block font-bold mb-1">${escapeAttr(tr("reason"))}</label>
            <input type="text" id="early-leave-reason" placeholder="${escapeAttr(tr("reasonOptional"))}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" />
          </div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-sm">${escapeAttr(tr("submitRequest"))}</button>
        </form>
      `);
    };

    window.submitEarlyLeaveRequest = async function(e) {
      e.preventDefault();
      const uid = state.profile?.uid;
      if (!uid) return;
      const exitDate = document.getElementById("early-leave-date")?.value || "";
      const exitTime = document.getElementById("early-leave-time")?.value || "";
      const reason = document.getElementById("early-leave-reason")?.value?.trim() || "";
      const shiftStart = state.profile?.shiftStart || "09:00";
      const shiftEnd = state.profile?.shiftEnd || "17:00";

      const today = getLocalDateKey();
      if (!exitDate || exitDate < today) {
        return showToast(tr("invalidExitDate"), "error");
      }
      const exitMin = parseTimeToMinutes(exitTime);
      const endMin = parseTimeToMinutes(shiftEnd);
      if (exitMin === null) {
        return showToast(tr("exitAfterShiftEnd"), "error");
      }
      if (endMin !== null && exitMin >= endMin) {
        return showToast(tr("exitAfterShiftEnd"), "error");
      }
      if (exitDate === today) {
        const nowMin = parseTimeToMinutes(getLocalTimeHHMM());
        if (nowMin !== null && exitMin < nowMin) {
          return showToast(tr("exitAlreadyPassed"), "error");
        }
      }

      setLoading(true);
      try {
        await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/leaveRequests`), {
          uid,
          memberName: state.profile.name || "",
          branchId: state.profile.branchId || "",
          type: "early_leave",
          exitDate,
          fromDate: exitDate,
          toDate: exitDate,
          requestedExitTime: exitTime,
          shiftStart,
          shiftEnd,
          earlyLeavePolicy: state.profile.earlyLeavePolicy === "half_day" ? "half_day" : "proportional",
          mode: "annual",
          days: 0,
          reason,
          status: "pending",
          createdAt: Date.now()
        }));
        notify("early_request");
        closeModal();
        showToast(tr("leaveSubmitted"), "success");
        ctx.renderApp?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openLeaveRequestModal = function() {
      const today = getLocalDateKey();
      openModal(tr("requestLeave"), `
        <form onsubmit="submitLeaveRequest(event)" class="space-y-3 text-xs">
          <div class="grid grid-cols-2 gap-2.5">
            <div><label class="block font-bold mb-1">${escapeAttr(tr("fromDate"))}</label><input type="date" id="leave-from" value="${today}" onchange="updateLeaveDays()" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
            <div><label class="block font-bold mb-1">${escapeAttr(tr("toDate"))}</label><input type="date" id="leave-to" value="${today}" onchange="updateLeaveDays()" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
          </div>
          <div><label class="block font-bold mb-1">${escapeAttr(tr("daysCount"))}</label><input type="number" step="0.5" min="0.5" id="leave-days" value="1" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /><p class="text-[10px] text-slate-500 mt-1">${state.lang === "ar" ? "بتنحسب لحالها بدون أيام العطلة. لنص يوم اختار يوم واحد واكتب 0.5" : "Counted automatically, without off days. For half a day pick one day and type 0.5"}</p></div>
          <div><label class="block font-bold mb-1">${escapeAttr(tr("reason"))}</label><input type="text" id="leave-reason" placeholder="${escapeAttr(tr("reasonOptional"))}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-extrabold text-sm">${escapeAttr(tr("submitRequest"))}</button>
        </form>
      `);
      window.updateLeaveDays();
    };

    window.updateLeaveDays = function() {
      const from = document.getElementById("leave-from")?.value, to = document.getElementById("leave-to")?.value, box = document.getElementById("leave-days");
      if (!box || !from || !to) return;
      box.value = countLeaveDays(from, to);
      box.readOnly = from !== to; // أكتر من يوم: العدد ثابت
    };

    window.cancelLeaveRequest = async function(reqId) {
      const r = state.leaveRequests?.[reqId];
      if (!r || r.uid !== state.profile?.uid || r.status !== "pending") return;
      if (!confirm(state.lang === "ar" ? "تلغي الطلب؟" : "Cancel this request?")) return;
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/leaveRequests/${reqId}`), { status: "cancelled" }));
        r.status = "cancelled";
        showToast(t("savedToast"), "success"); ctx.renderApp?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.revokeLeaveRequest = async function(reqId) {
      const r = state.leaveRequests?.[reqId];
      if (!r || r.status !== "approved" || !canReviewRequestForMember(r)) return;
      if (!confirm(state.lang === "ar" ? "تتراجع عن الموافقة ويرجع الرصيد؟" : "Undo this approval and return the days?")) return;
      const member = state.members?.[r.uid], changes = { [`leaveRequests/${reqId}/status`]: "cancelled" };
      let nextConfig = null;
      const days = Number(r.deductedDays || 0);
      if (member && days > 0) {
        const cfg = normalizeLeaveConfig(member, state.meta || {});
        const annual = (r.balanceMode || (r.type === "leave" ? r.mode : getLeaveInfo(member, state.meta || {}).mode)) === "annual";
        const usedKey = annual ? "annualUsed" : "monthlyUsed", carryKey = annual ? "yearlyCarriedOver" : "monthlyCarriedOver";
        const periodKey = annual ? getCurrentYearlyPeriodKey : getCurrentMonthlyPeriodKey;
        const last = annual ? cfg.lastYearlyPeriodKey : cfg.lastMonthlyPeriodKey;
        // إذا الفترة تجددت بعد الموافقة، بيرجع الرصيد على المرحّل
        const samePeriod = !last || periodKey(cfg, state.meta || {}, new Date(r.reviewedAt || Date.now())) === last;
        const back = samePeriod ? Math.min(cfg[usedKey], days) : 0;
        nextConfig = { ...cfg, [usedKey]: Number((cfg[usedKey] - back).toFixed(4)), [carryKey]: Number((cfg[carryKey] + days - back).toFixed(4)) };
        changes[`members/${r.uid}/leaveConfig`] = nextConfig;
      }
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}`), changes));
        r.status = "cancelled";
        if (nextConfig) member.leaveConfig = nextConfig;
        await writeAuditLog("leave_revoked", r.memberName || r.uid, `${days}${tr("dayUnit")}`);
        showToast(t("savedToast"), "success"); ctx.renderApp?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.submitLeaveRequest = async function(e) {
      e.preventDefault();
      const uid = state.profile?.uid;
      if (!uid) return;
      const fromDate = document.getElementById("leave-from")?.value || "";
      const toDate = document.getElementById("leave-to")?.value || "";
      const counted = fromDate && toDate ? countLeaveDays(fromDate, toDate) : 0;
      // يوم واحد ممكن يكون نص يوم، وأكتر من يوم بينحسب من التاريخين
      const typed = Number(document.getElementById("leave-days")?.value || 0);
      const days = fromDate === toDate ? Math.min(counted, typed <= 0.5 ? 0.5 : 1) : counted;
      if (fromDate && toDate && toDate < fromDate) {
        return showToast(tr("invalidDateRange"), "error");
      }
      if (!Number.isFinite(days) || days <= 0) {
        return showToast(tr("invalidDaysCount"), "error");
      }
      if (Object.values(state.leaveRequests || {}).some(r => r.uid === uid && r.type === "leave" && ["pending", "approved"].includes(r.status) && r.fromDate <= toDate && fromDate <= r.toDate)) {
        return showToast(state.lang === "ar" ? "عندك طلب إجازة على نفس الأيام" : "You already have a request for these days", "error");
      }
      const info = getLeaveInfo(state.profile, state.meta || {});
      setLoading(true);
      try {
        await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/leaveRequests`), {
          uid,
          memberName: state.profile.name || "",
          branchId: state.profile.branchId || "",
          type: "leave",
          mode: info.mode,
          days,
          fromDate,
          toDate,
          reason: document.getElementById("leave-reason")?.value?.trim() || "",
          status: "pending",
          createdAt: Date.now()
        }));
        notify("leave_request");
        closeModal();
        showToast(tr("leaveSubmitted"), "success");
        ctx.renderApp?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.reviewLeaveRequest = async function(reqId, approve) {
      const reqObj = state.leaveRequests?.[reqId];
      if (!reqObj || reqObj.status !== "pending") return;
      if (!canReviewRequestForMember(reqObj)) return showToast(t("noPermission"), "error");
      const member = state.members?.[reqObj.uid] || {};
      const cfg = normalizeLeaveConfig(member, state.meta || {});
      let days = Math.max(0, Number(reqObj.days || 0));
      const isEarly = reqObj.type === "early_leave";

      if (isEarly && approve) {
        const policy = reqObj.earlyLeavePolicy || member.earlyLeavePolicy || "proportional";
        if (policy === "half_day") {
          days = 0.5;
        } else {
          const exitMin = parseTimeToMinutes(reqObj.requestedExitTime);
          const shiftStart = reqObj.shiftStart || member.shiftStart || "09:00";
          const shiftEnd = reqObj.shiftEnd || member.shiftEnd || "17:00";
          const startMin = parseTimeToMinutes(shiftStart);
          const endMin = parseTimeToMinutes(shiftEnd);
          const shiftHours = getShiftDurationHours(shiftStart, shiftEnd);

          let missingMinutes = 0;
          if (exitMin !== null && startMin !== null && endMin !== null) {
            if (endMin > startMin) {
              missingMinutes = Math.max(0, endMin - Math.max(startMin, exitMin));
            } else {
              const adjustedEnd = endMin + 24 * 60;
              const adjustedExit = exitMin < startMin ? exitMin + 24 * 60 : exitMin;
              missingMinutes = Math.max(0, adjustedEnd - adjustedExit);
            }
          }
          const diffHours = missingMinutes / 60;
          days = Number(Math.min(1, Math.max(0, diffHours / shiftHours)).toFixed(2));
        }
      }

      // المغادرة المبكرة: من الرصيد بقدر المتبقي (شهري أو سنوي حسب الموظف)، والباقي من الراتب
      const info = getLeaveInfo(member, state.meta || {});
      let salaryDays = 0;
      if (approve) {
        const covered = policyMeta(member, state.meta).leaveOverdraft ? days : Number(Math.min(days, info.remaining).toFixed(2));
        salaryDays = Number((days - covered).toFixed(2));
        days = covered;
      }

      setLoading(true);
      try {
        const decision = {
          status: approve ? "approved" : "rejected",
          deductedDays: approve ? days : 0,
          ...(approve ? { salaryDays } : {}),
          reviewedBy: state.profile.name,
        ...(approve ? { balanceMode: (isEarly ? info.mode : reqObj.mode) === "annual" ? "annual" : "monthly" } : {}),
          reviewedAt: Date.now()
        };
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/leaveRequests/${reqId}`), decision));
        Object.assign(reqObj, decision);
        notify(approve ? "leave_approved" : "leave_rejected", { target: reqObj.uid });
        if (approve && days > 0) {
          const deductFromAnnual = isEarly ? info.mode === "annual" : reqObj.mode === "annual";
          const nextConfig = {
            ...cfg,
            monthlyUsed: !deductFromAnnual ? Number((cfg.monthlyUsed + days).toFixed(2)) : cfg.monthlyUsed,
            annualUsed: deductFromAnnual ? Number((cfg.annualUsed + days).toFixed(2)) : cfg.annualUsed
          };
          await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${reqObj.uid}`), { leaveConfig: nextConfig }));
          if (state.members?.[reqObj.uid]) state.members[reqObj.uid].leaveConfig = nextConfig;
        }
        try { await writeAuditLog(approve ? (isEarly ? "early_leave_approved" : "leave_approved") : "leave_rejected", reqObj.memberName || reqObj.uid, `${days}${tr("dayUnit")}`); } catch (_) {}
        showToast(approve ? tr("leaveApprovedToast") : tr("leaveRejectedToast"), "success");
        ctx.renderApp?.();
        if (isEarly && approve) window.applyEarlyLeaves?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openTaskCompleteModal = function(taskId) {
      const tk = state.tasks?.[taskId]; if (!tk) return;
      openModal(tr("confirmTaskDone"), `
        <form onsubmit="submitTaskComplete(event, '${escapeAttr(taskId)}')" class="space-y-3 text-xs">
          <p class="font-bold text-slate-800">${escapeAttr(tk.title)}</p>
          <div><label class="block font-bold mb-1">${escapeAttr(tr("proofNoteOptional"))}</label><input type="text" id="task-proof-note" placeholder="${escapeAttr(t("notePlaceholder"))}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm">${escapeAttr(t("markDone"))}</button>
        </form>
      `);
    };

    window.submitTaskComplete = async function(e, taskId) {
      e.preventDefault();
      const proofNote = document.getElementById("task-proof-note")?.value?.trim() || "";
      closeModal();
      await window.toggleTask(taskId, true, proofNote);
    };

    window.openAssignTaskModal = function() {
      const staffOptions = Object.values(state.members || {}).filter(m => m.role !== "owner" && (ctx.viewBranch() === "all" || (m.branchId || "") === ctx.viewBranch())).map(m => `<option value="${escapeAttr(m.uid)}">${escapeAttr(m.name)}${m.jobTitle ? " (" + escapeAttr(m.jobTitle) + ")" : ""}</option>`).join("");
      const today = getLocalDateKey();
      openModal(t("assignTask"), `
        <form onsubmit="createTask(event)" class="space-y-3 text-xs">
          <input type="text" id="task-title" required placeholder="${escapeAttr(tr("taskTitlePlaceholder"))}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <div class="grid grid-cols-2 gap-2.5">
            <div><label class="block font-bold text-slate-700 mb-1">${escapeAttr(tr("assignTo"))}</label><select id="task-assignee" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="all">${escapeAttr(t("assignedToAll"))}</option>${staffOptions}</select></div>
            <div><label class="block font-bold text-slate-700 mb-1">${escapeAttr(tr("repeatLabel"))}</label><select id="task-repeat" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="none">${escapeAttr(tr("onceRepeat"))}</option><option value="daily">${escapeAttr(tr("dailyRepeat"))}</option><option value="weekly">${escapeAttr(tr("weeklyRepeat"))}</option></select></div>
          </div>
          <div><label class="block font-bold text-slate-700 mb-1">${escapeAttr(tr("dueDateLabel"))}</label><input type="date" id="task-due" value="${today}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" /></div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-slate-900 text-white font-bold text-sm">${escapeAttr(t("saveBtn"))}</button>
        </form>
      `);
    };

    window.createTask = async function(e) {
      e.preventDefault();
      setLoading(true);
      try {
        await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/tasks`), {
          title: document.getElementById("task-title").value.trim(),
          assignedTo: document.getElementById("task-assignee")?.value || "all",
          repeat: document.getElementById("task-repeat")?.value || "none",
          dueDate: document.getElementById("task-due")?.value || "",
          done: false,
          ...(ctx.viewBranch() === "all" ? {} : { branchId: ctx.viewBranch() }),
          createdBy: state.profile?.uid || "",
          createdAt: Date.now()
        }));
        notify("task", { target: document.getElementById("task-assignee")?.value || "all", title: document.getElementById("task-title").value.trim() });
        closeModal();
        showToast(t("savedToast"), "success");
        ctx.syncTasksSectionUI?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openEditTaskModal = function(taskId) {
      if (!hasManagerAccess()) return;
      const tk = state.tasks?.[taskId]; if (!tk) return;
      const staffOptions = Object.values(state.members || {}).filter(m => m.role !== "owner").map(m => `<option value="${escapeAttr(m.uid)}" ${tk.assignedTo === m.uid ? "selected" : ""}>${escapeAttr(m.name)}${m.jobTitle ? " (" + escapeAttr(m.jobTitle) + ")" : ""}</option>`).join("");
      openModal(`${t("editTask")} — ${tr("taskLabel")}`, `
        <form onsubmit="saveTaskEdit(event, '${escapeAttr(taskId)}')" class="space-y-3 text-xs">
          <input type="text" id="edit-task-title" value="${escapeAttr(tk.title || "")}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <div class="grid grid-cols-2 gap-2.5">
            <select id="edit-task-assignee" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="all" ${!tk.assignedTo || tk.assignedTo === "all" ? "selected" : ""}>${escapeAttr(t("assignedToAll"))}</option>${staffOptions}</select>
            <select id="edit-task-repeat" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="none" ${(tk.repeat || "none") === "none" ? "selected" : ""}>${escapeAttr(tr("onceRepeat"))}</option><option value="daily" ${tk.repeat === "daily" ? "selected" : ""}>${escapeAttr(tr("dailyRepeat"))}</option><option value="weekly" ${tk.repeat === "weekly" ? "selected" : ""}>${escapeAttr(tr("weeklyRepeat"))}</option></select>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <input type="date" id="edit-task-due" value="${escapeAttr(tk.dueDate || "")}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" />
            <select id="edit-task-status" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="open" ${!tk.done ? "selected" : ""}>${escapeAttr(t("notDoneBadge"))}</option><option value="done" ${tk.done ? "selected" : ""}>${escapeAttr(t("doneBadge"))}</option></select>
          </div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">${escapeAttr(t("saveBtn"))}</button>
        </form>
      `);
    };

    window.saveTaskEdit = async function(e, taskId) {
      e.preventDefault();
      if (!hasManagerAccess()) return;
      const tk = state.tasks?.[taskId] || {};
      const title = document.getElementById("edit-task-title").value.trim();
      const assignedTo = document.getElementById("edit-task-assignee")?.value || "all";
      const repeat = document.getElementById("edit-task-repeat")?.value || "none";
      const dueDate = document.getElementById("edit-task-due")?.value || "";
      const done = document.getElementById("edit-task-status")?.value === "done";
      const now = Date.now();
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/tasks/${taskId}`), done
          ? { title, assignedTo, repeat, dueDate, done: true, completedBy: tk.completedBy || state.profile?.uid || "", completedByName: tk.completedByName || state.profile?.name || "", completedAt: tk.completedAt || now }
          : { title, assignedTo, repeat, dueDate, done: false, completedBy: null, completedByName: null, completedAt: null }
        ));
        closeModal();
        showToast(t("savedToast"), "success");
        ctx.syncTasksSectionUI?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.deleteTask = async function(taskId) {
      if (!hasManagerAccess()) return;
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/tasks`), { [taskId]: null }));
        state.tasks = state.tasks || {};
        delete state.tasks[taskId];
        showToast(t("deletedToast"), "info");
        ctx.syncTasksSectionUI?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.toggleTask = async function(taskId, done, proofNote = "") {
      const now = Date.now();
      const tk = state.tasks?.[taskId] || {};
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/tasks/${taskId}`), done
          ? { done: true, proofNote, completedBy: state.profile?.uid || "", completedByName: state.profile?.name || "", completedAt: now }
          : { done: false, proofNote: null, completedBy: null, completedByName: null, completedAt: null }
        ));
        if (done && (tk.repeat === "daily" || tk.repeat === "weekly")) {
          const baseDate = tk.dueDate ? new Date(`${tk.dueDate}T12:00:00`) : new Date(now);
          baseDate.setDate(baseDate.getDate() + (tk.repeat === "daily" ? 1 : 7));
          await push(ref(db, `commercial_stores/${state.storeId}/tasks`), {
            title: tk.title,
            assignedTo: tk.assignedTo || "all",
            ...(tk.branchId === undefined ? {} : { branchId: tk.branchId }),
            repeat: tk.repeat,
            dueDate: baseDate.toISOString().slice(0, 10),
            done: false,
            createdBy: state.profile?.uid || "",
            createdAt: now
          });
        }
        showToast(done ? tr("taskCompletedToast") : tr("taskReopenedToast"), "success");
        ctx.syncTasksSectionUI?.();
      } catch (err) { showToast(formatErr(err), "error"); }
    };
  }

  return {
    normalizeLeaveConfig,
    getCurrentYearlyPeriodKey,
    getCurrentMonthlyPeriodKey,
    computeLeaveRollover,
    runLeaveRolloverForStore,
    renderEmployeeLeaveCard,
    renderOwnerLeaveRequestsSection,
    renderTasksSection,
    registerWindowHandlers
  };
}
