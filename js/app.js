import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, onAuthStateChanged, deleteUser, updateEmail, updatePassword, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, set, get, push, update, remove, onValue, off } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { auth, db, secondaryAuth, BILLING_CONFIG, CURRENCIES } from "./firebase.js";
import { createT, createFormatMoney } from "./i18n.js";
import { PERMISSION_KEYS, buildPermissionsPreset, normalizeMemberPermissions, createPermissionHelpers } from "./permissions.js";
import { createTasksLeaveModule, getLeaveInfo, normalizeLeaveConfig, getCurrentYearlyPeriodKey, getCurrentMonthlyPeriodKey } from "./tasks-leave.js";
import { createInventoryModule } from "./inventory.js";
import { createAttendanceModule, formatTimeAMPM, formatHM, getDateKeyFromTs, groupEntriesByDate, computeDaySummary, computeTimesheetSummary, evaluatePunctuality } from "./attendance.js";

const FALLBACK_SUPPORT_CATEGORIES = [
  { id: "bug", labelAr: "عطل أو خطأ في النظام", labelEn: "Bug / System Error" },
  { id: "billing", labelAr: "الاشتراكات والفوترة", labelEn: "Billing & Subscriptions" },
  { id: "permissions", labelAr: "الصلاحيات والدخول", labelEn: "Access & Permissions" },
  { id: "feature", labelAr: "اقتراح ميزة", labelEn: "Feature Request" },
  { id: "other", labelAr: "استفسار عام", labelEn: "General Inquiry" },
];

const PLAN_CATALOG_FALLBACK = [
  {
    id: "starter",
    nameAr: "فريق صغير",
    nameEn: "Starter",
    badgeAr: "أساسي",
    badgeEn: "Starter",
    monthlyUsd: 19,
    annualUsd: 190,
    staffLimit: 5,
    branchLimit: 1,
    featuresAr: ["فرع واحد", "حضور وانصراف وتايم شيت", "إجازات ومهام", "مخزون كامل وباركود"],
    featuresEn: ["1 branch", "Attendance & timesheets", "Leave & tasks", "Full inventory & barcode"],
  },
  {
    id: "growth",
    nameAr: "فريق متوسط",
    nameEn: "Growth",
    badgeAr: "الأكثر شيوعاً",
    badgeEn: "Popular",
    monthlyUsd: 49,
    annualUsd: 490,
    staffLimit: 15,
    branchLimit: 3,
    featuresAr: ["حتى 3 فروع ومديرو فروع", "حساب الرواتب وتصدير CSV", "تقييد الموقع (GPS)", "سجل حركات كامل"],
    featuresEn: ["Up to 3 branches & managers", "Payroll & CSV export", "GPS geofencing", "Full activity logs"],
  },
  {
    id: "scale",
    nameAr: "فريق كبير",
    nameEn: "Scale",
    badgeAr: "مؤسسات",
    badgeEn: "Enterprise",
    monthlyUsd: 99,
    annualUsd: 990,
    staffLimit: 9999,
    branchLimit: 9999,
    featuresAr: ["موظفون وفروع غير محدودة", "صلاحيات متقدمة", "سجل تدقيق ونسخ احتياطي", "دعم أولوية"],
    featuresEn: ["Unlimited staff & branches", "Advanced RBAC", "Audit log & backups", "Priority support"],
  },
];

const OFF_DAY_NAMES_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const OFF_DAY_NAMES_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const BRANCH_FILTER_STORAGE_KEY = "almudeer_branch_filter";

const state = {
  lang: localStorage.getItem("almudeer_lang") || "ar", user: null, storeId: localStorage.getItem("almudeer_store_id") || "",
  profile: null, meta: null, branches: {}, inventory: {}, logs: {}, auditLogs: {}, members: {}, attendance: {}, tasks: {}, leaveRequests: {},
  activeTab: "overview", selectedBranchFilter: localStorage.getItem(BRANCH_FILTER_STORAGE_KEY) || "all",
  billingCycle: "monthly",
  selectedShiftDate: new Date().toISOString().slice(0, 10), timesheetViewMode: "daily",
  timesheetSearch: "", timesheetMonth: new Date().toISOString().slice(0, 7), searchQuery: "", expandedInventoryId: null, listeners: [], unsubscribers: []
};
window.state = state;
window.auth = auth;

const t = createT(() => state.lang);
const formatMoney = createFormatMoney(() => state, t);
const isArLang = () => state.lang === "ar";
const ui = (ar, en) => (isArLang() ? ar : en);
const { isStoreOwner, hasManagerAccess, can, isOwner, hasInventoryAccess } = createPermissionHelpers(() => state);
window.isOwner = isOwner;

function escapeSupportHtml(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeOffDaysList(val) {
  if (!Array.isArray(val)) return [];
  return [...new Set(val.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))];
}

function formatStoreOffDaysLabel(weeklyOffDays, isAr = true) {
  const days = normalizeOffDaysList(weeklyOffDays);
  if (!days.length) return isAr ? "لا يوجد أيام عطلة محددة للإدارة" : "No store off days set";
  const names = isAr ? OFF_DAY_NAMES_AR : OFF_DAY_NAMES_EN;
  return days.map(d => names[d]).join("، ");
}

function computeShiftDurationHours(shiftStart = "09:00", shiftEnd = "17:00") {
  const parseMin = (hhmm) => {
    const [h, m] = String(hhmm || "").split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
  };
  const s = parseMin(shiftStart);
  const e = parseMin(shiftEnd);
  if (s === null || e === null) return 8;
  let diff = e - s;
  if (diff <= 0) diff += 24 * 60;
  return Math.max(0.5, Number((diff / 60).toFixed(2)));
}

function renderStaffShiftInputs(prefix = "staff", offPrefix = "staff", member = null, isAr = true) {
  const startId = `${prefix}-shift-start`;
  const endId = `${prefix}-shift-end`;
  const graceId = `${prefix}-grace-min`;
  const startVal = member?.shiftStart || "09:00";
  const endVal = member?.shiftEnd || "17:00";
  const graceVal = Number(member?.graceMinutes ?? 10);
  const shiftHours = computeShiftDurationHours(startVal, endVal);
  const syncCall = `syncStaffShiftPolicyLabel('${prefix}', '${offPrefix}')`;

  return `
    <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs overflow-hidden">
      <div class="flex items-center justify-between gap-2">
        <span class="font-extrabold text-slate-800">${isAr ? "مواعيد الدوام والسماح" : "Shift & Grace Period"}</span>
        <span id="${prefix}-shift-hours-badge" class="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full shrink-0" dir="ltr">${shiftHours}h</span>
      </div>
      <div class="space-y-2">
        <div class="min-w-0">
          <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "بداية الدوام" : "Shift start"}</label>
          <input type="time" id="${startId}" value="${startVal}" oninput="${syncCall}" onchange="${syncCall}" onblur="${syncCall}" class="block w-full max-w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-sm appearance-none" dir="ltr" />
        </div>
        <div class="min-w-0">
          <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "نهاية الدوام" : "Shift end"}</label>
          <input type="time" id="${endId}" value="${endVal}" oninput="${syncCall}" onchange="${syncCall}" onblur="${syncCall}" class="block w-full max-w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-sm appearance-none" dir="ltr" />
        </div>
      </div>
      <div class="min-w-0">
        <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "سماح التأخير (دقيقة)" : "Grace period (min)"}</label>
        <input type="number" min="0" max="120" id="${graceId}" value="${graceVal}" class="block w-full max-w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-sm" dir="ltr" />
      </div>
    </div>
  `;
}

function renderStaffOffDaysControls(prefix = "staff", member = null, isAr = true) {
  const mode = member?.offDayMode || "inherit";
  const selectedDays = new Set(normalizeOffDaysList(member?.weeklyOffDays));
  const payOff = member?.payOffDays !== false;
  const earlyLeavePolicy = member?.earlyLeavePolicy === "half_day" ? "half_day" : "proportional";
  const shiftHours = computeShiftDurationHours(member?.shiftStart || "09:00", member?.shiftEnd || "17:00");
  const cfg = normalizeLeaveConfig(member || {}, state.meta || {});
  const leave = getLeaveInfo(member || {}, state.meta || {});
  const monthlyAllow = Number(cfg.monthlyAllowance ?? 0);
  const annualAllow = Number(cfg.annualAllowance ?? 0);
  const usedDays = Number(leave.used ?? 0);
  const dayNames = isAr ? OFF_DAY_NAMES_AR : OFF_DAY_NAMES_EN;
  const storeOffDays = normalizeOffDaysList(state.meta?.weeklyOffDays ?? [5]);
  const storeOffLabel = formatStoreOffDaysLabel(storeOffDays, isAr);

  return `
    <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
      <div class="flex items-center justify-between">
        <span class="font-extrabold text-slate-800">${isAr ? "تفاصيل العطل والإجازات" : "Off Days & Leave"}</span>
        <span class="text-[10px] text-slate-500">${isAr ? "أسبوعية • شهرية • سنوية" : "Weekly • Monthly • Annual"}</span>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "نظام العطلة الأسبوعية" : "Weekly off-day rule"}</label>
          <select id="${prefix}-off-mode" onchange="toggleStaffOffDaysBox('${prefix}')" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">
            <option value="inherit" ${mode === "inherit" ? "selected" : ""}>${isAr ? "يتبع عطلة الإدارة" : "Inherit store off days"}</option>
            <option value="none" ${mode === "none" ? "selected" : ""}>${isAr ? "بدون عطل أسبوعية" : "No weekly off days"}</option>
            <option value="custom" ${mode === "custom" ? "selected" : ""}>${isAr ? "أيام عطلة خاصة" : "Custom off days"}</option>
          </select>
        </div>
        <div>
          <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "أجر العطلة" : "Off-day pay"}</label>
          <select id="${prefix}-pay-off" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">
            <option value="1" ${payOff ? "selected" : ""}>${isAr ? "أجر العطلة: مدفوع" : "Off days: Paid"}</option>
            <option value="0" ${!payOff ? "selected" : ""}>${isAr ? "أجر العطلة: غير مدفوع" : "Off days: Unpaid"}</option>
          </select>
        </div>
      </div>
      <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-indigo-50/70 border border-indigo-100 text-[11px]">
        <span class="text-slate-700">${isAr ? "عطلة الإدارة الحالية:" : "Current admin off days:"} <b class="text-indigo-900">${escapeSupportHtml(storeOffLabel)}</b></span>
        ${can("canManageSettings") ? `<button type="button" onclick="openStoreOffDaysModal('${prefix}')" class="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 font-bold shrink-0">${isAr ? "تعديل" : "Edit"}</button>` : ""}
      </div>
      <div class="space-y-1">
        <label class="block text-[10px] font-bold text-slate-600">${isAr ? "خصم المغادرة المبكرة (من الرصيد السنوي)" : "Early leave deduction (annual)"}</label>
        <select id="${prefix}-early-leave-policy" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">
          <option value="proportional" ${earlyLeavePolicy === "proportional" ? "selected" : ""}>${isAr ? `نسبة وتناسب (حسب الساعات الناقصة من ${shiftHours}h)` : `Proportional (${shiftHours}h shift)`}</option>
          <option value="half_day" ${earlyLeavePolicy === "half_day" ? "selected" : ""}>${isAr ? "نصف يوم ثابت (0.5 يوم)" : "Fixed half day (0.5)"}</option>
        </select>
      </div>
      <div id="${prefix}-off-days-box" class="${mode === "custom" ? "" : "hidden"} space-y-1.5 pt-1">
        <span class="block text-[11px] font-bold text-slate-600">${isAr ? "اختر أيام العطلة الخاصة بالموظف:" : "Select custom off days:"}</span>
        <div class="grid grid-cols-4 gap-1.5">
          ${dayNames.map((label, idx) => `
            <label class="flex items-center gap-1.5 p-1.5 rounded-lg bg-white border border-slate-200 font-bold cursor-pointer">
              <input type="checkbox" class="${prefix}-off-day-cb w-3.5 h-3.5 accent-indigo-600" value="${idx}" ${selectedDays.has(idx) ? "checked" : ""} />
              <span>${label}</span>
            </label>
          `).join("")}
        </div>
      </div>
      <div class="grid grid-cols-3 gap-2 pt-1 border-t border-slate-200/80">
        <div>
          <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "إجازات شهرية" : "Monthly"}</label>
          <input type="number" step="0.5" min="0" id="${prefix}-leave-monthly" value="${monthlyAllow}" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-mono" dir="ltr" />
        </div>
        <div>
          <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "إجازات سنوية" : "Annual"}</label>
          <input type="number" step="0.5" min="0" id="${prefix}-leave-annual" value="${annualAllow}" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-mono" dir="ltr" />
        </div>
        <div>
          <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "المستخدم (تلقائي)" : "Used (auto)"}</label>
          <div id="${prefix}-leave-used-display" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 font-mono text-xs" dir="ltr">${Number(usedDays).toFixed(2)}</div>
        </div>
      </div>
      <div class="p-2.5 rounded-xl bg-white border border-slate-200 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-bold text-slate-800">${isAr ? "تجديد وترحيل المتبقي" : "Renewal & Rollover"}</span>
          <span class="text-[10px] font-mono text-indigo-700">${isAr ? "مرحّل" : "Carried"}: ${cfg.yearlyCarriedOver}س / ${cfg.monthlyCarriedOver}ش</span>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "تاريخ التعيين (تلقائي/قابل للتعديل)" : "Hire date (editable)"}</label>
            <input type="date" id="${prefix}-hire-date" value="${escapeSupportHtml(cfg.hireDate)}" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-[11px]" dir="ltr" />
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "مرجع التجديد السنوي" : "Annual anchor"}</label>
            <select id="${prefix}-renewal-anchor" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-bold text-[11px]">
              <option value="hire_date" ${cfg.renewalAnchor === "hire_date" ? "selected" : ""}>${isAr ? "من تاريخ التعيين" : "From hire date"}</option>
              <option value="calendar_year" ${cfg.renewalAnchor === "calendar_year" ? "selected" : ""}>${isAr ? "بداية السنة" : "Calendar year"}</option>
            </select>
          </div>
        </div>
        <div class="grid grid-cols-3 gap-2">
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "مرجع الشهري" : "Monthly anchor"}</label>
            <select id="${prefix}-monthly-anchor" class="w-full px-2 py-1.5 rounded-xl border border-slate-200 bg-white font-bold text-[11px]">
              <option value="calendar_month" ${cfg.monthlyAnchorMode === "calendar_month" ? "selected" : ""}>${isAr ? "شهري" : "Monthly"}</option>
              <option value="hire_day" ${cfg.monthlyAnchorMode === "hire_day" ? "selected" : ""}>${isAr ? "يوم التعيين" : "Hire day"}</option>
            </select>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "حد ترحيل السنوي" : "Yearly cap"}</label>
            <input type="number" step="0.5" min="0" id="${prefix}-yearly-cap" value="${cfg.yearlyRolloverCap ?? ""}" placeholder="∞" class="w-full px-2 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-[11px]" dir="ltr" />
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "حد ترحيل الشهري" : "Monthly cap"}</label>
            <input type="number" step="0.5" min="0" id="${prefix}-monthly-cap" value="${cfg.monthlyRolloverCap ?? ""}" placeholder="∞" class="w-full px-2 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-[11px]" dir="ltr" />
          </div>
        </div>
        <label class="flex items-center gap-2 pt-0.5 cursor-pointer text-[11px] font-bold text-indigo-900">
          <input type="checkbox" id="${prefix}-apply-rollover-now" class="w-3.5 h-3.5 accent-indigo-600 rounded" />
          <span>${isAr ? "ترحيل المتبقي وتجديد الفترة الآن عند الحفظ" : "Apply rollover & reset period on save"}</span>
        </label>
      </div>
    </div>
  `;
}

window.toggleStaffOffDaysBox = function(prefix = "staff") {
  const mode = document.getElementById(`${prefix}-off-mode`)?.value;
  const box = document.getElementById(`${prefix}-off-days-box`);
  if (box) box.classList.toggle("hidden", mode !== "custom");
};

window.syncStaffShiftPolicyLabel = function(prefix = "staff", offPrefix = "") {
  const isAr = isArLang();
  const startVal = document.getElementById(`${prefix}-shift-start`)?.value || "09:00";
  const endVal = document.getElementById(`${prefix}-shift-end`)?.value || "17:00";
  const shiftHours = computeShiftDurationHours(startVal, endVal);

  const badge = document.getElementById(`${prefix}-shift-hours-badge`);
  if (badge) badge.textContent = `${shiftHours}h`;

  const resolvedOffPrefix = offPrefix || (prefix === "staff" ? "add-staff" : prefix);
  const sel = document.getElementById(`${resolvedOffPrefix}-early-leave-policy`);
  if (!sel) return;
  const propOpt = sel.querySelector('option[value="proportional"]');
  if (propOpt) {
    propOpt.textContent = isAr
      ? `نسبة وتناسب (حسب الساعات الناقصة من ${shiftHours}h)`
      : `Proportional (${shiftHours}h shift)`;
  }
};

window.openStoreOffDaysModal = function() {
  if (!can("canManageSettings")) return showToast(t("noPermission"), "error");
  const isAr = isArLang();
  const names = isAr ? OFF_DAY_NAMES_AR : OFF_DAY_NAMES_EN;
  const current = new Set(normalizeOffDaysList(state.meta?.weeklyOffDays ?? [5]));
  openModal(isAr ? "أيام عطلة الإدارة" : "Admin Off Days", `
    <form onsubmit="saveStoreOffDays(event)" class="space-y-3 text-xs">
      <p class="text-slate-600">${isAr ? "تُطبّق هذه الأيام على الموظفين المختارين لخيار «يتبع عطلة الإدارة»." : "Applied to staff set to inherit admin off days."}</p>
      <div class="grid grid-cols-2 gap-2">
        ${names.map((label, idx) => `
          <label class="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 font-bold cursor-pointer">
            <input type="checkbox" class="store-off-day-cb w-4 h-4 accent-indigo-600" value="${idx}" ${current.has(idx) ? "checked" : ""} />
            <span>${label}</span>
          </label>
        `).join("")}
      </div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-extrabold text-sm">${t("saveBtn")}</button>
    </form>
  `);
};

window.saveStoreOffDays = async function(e) {
  e.preventDefault();
  if (!can("canManageSettings")) return;
  const weeklyOffDays = normalizeOffDaysList(Array.from(document.querySelectorAll(".store-off-day-cb:checked")).map(cb => cb.value));
  setLoading(true);
  try {
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), { weeklyOffDays, updatedAt: Date.now() }));
    state.meta = { ...(state.meta || {}), weeklyOffDays };
    await writeAuditLog("store_off_days", state.storeId, weeklyOffDays.join(","));
    closeModal({ forceAll: true });
    showToast(t("savedToast"), "success");
    window.renderApp();
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

function parseCapOrNull(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : null;
}

function readStaffOffDaysFromForm(prefix = "staff", prevMember = null) {
  const rawMode = document.getElementById(`${prefix}-off-mode`)?.value;
  const offDayMode = rawMode === "custom" || rawMode === "none" ? rawMode : "inherit";
  const payOffDays = document.getElementById(`${prefix}-pay-off`)?.value !== "0";
  const earlyLeavePolicy = document.getElementById(`${prefix}-early-leave-policy`)?.value === "half_day" ? "half_day" : "proportional";
  const weeklyOffDays = offDayMode === "custom"
    ? normalizeOffDaysList(Array.from(document.querySelectorAll(`.${prefix}-off-day-cb:checked`)).map(cb => cb.value))
    : [];

  const prevCfg = normalizeLeaveConfig(prevMember || {}, state.meta || {});
  const monthlyAllowance = Math.max(0, Number(document.getElementById(`${prefix}-leave-monthly`)?.value ?? prevCfg.monthlyAllowance));
  const annualAllowance = Math.max(0, Number(document.getElementById(`${prefix}-leave-annual`)?.value ?? prevCfg.annualAllowance));
  const hireDate = document.getElementById(`${prefix}-hire-date`)?.value || prevCfg.hireDate;
  const renewalAnchor = document.getElementById(`${prefix}-renewal-anchor`)?.value === "calendar_year" ? "calendar_year" : "hire_date";
  const monthlyAnchorMode = document.getElementById(`${prefix}-monthly-anchor`)?.value === "hire_day" ? "hire_day" : "calendar_month";
  const yearlyRolloverCap = parseCapOrNull(document.getElementById(`${prefix}-yearly-cap`)?.value);
  const monthlyRolloverCap = parseCapOrNull(document.getElementById(`${prefix}-monthly-cap`)?.value);
  const applyRolloverNow = Boolean(document.getElementById(`${prefix}-apply-rollover-now`)?.checked);

  let yearlyCarriedOver = prevCfg.yearlyCarriedOver;
  let monthlyCarriedOver = prevCfg.monthlyCarriedOver;
  let annualUsed = prevCfg.annualUsed;
  let monthlyUsed = prevCfg.monthlyUsed;
  let lastYearlyPeriodKey = prevCfg.lastYearlyPeriodKey;
  let lastMonthlyPeriodKey = prevCfg.lastMonthlyPeriodKey;

  const mode = annualAllowance > 0 && monthlyAllowance === 0 ? "annual" : "monthly";

  let leaveConfig = {
    ...prevCfg,
    mode,
    hireDate,
    renewalAnchor,
    monthlyAnchorMode,
    monthlyAllowance,
    annualAllowance,
    monthlyUsed,
    annualUsed,
    yearlyCarriedOver,
    monthlyCarriedOver,
    yearlyRolloverCap,
    monthlyRolloverCap,
    lastYearlyPeriodKey,
    lastMonthlyPeriodKey,
  };

  if (applyRolloverNow) {
    const now = new Date();
    const yearKey = getCurrentYearlyPeriodKey(leaveConfig, state.meta || {}, now);
    const monthKey = getCurrentMonthlyPeriodKey(leaveConfig, state.meta || {}, now);

    const prevYearRem = Math.max(0, yearlyCarriedOver + annualAllowance - annualUsed);
    yearlyCarriedOver = Number((yearlyRolloverCap === null ? prevYearRem : Math.min(prevYearRem, yearlyRolloverCap)).toFixed(2));
    annualUsed = 0;
    lastYearlyPeriodKey = yearKey;

    if (monthlyAllowance > 0 || monthlyCarriedOver > 0 || monthlyUsed > 0) {
      const prevMonthRem = Math.max(0, monthlyCarriedOver + monthlyAllowance - monthlyUsed);
      monthlyCarriedOver = Number((monthlyRolloverCap === null ? prevMonthRem : Math.min(prevMonthRem, monthlyRolloverCap)).toFixed(2));
      monthlyUsed = 0;
      lastMonthlyPeriodKey = monthKey;
    }

    leaveConfig = {
      ...leaveConfig,
      yearlyCarriedOver,
      monthlyCarriedOver,
      annualUsed,
      monthlyUsed,
      lastYearlyPeriodKey,
      lastMonthlyPeriodKey,
    };
  }

  return { offDayMode, weeklyOffDays, payOffDays, earlyLeavePolicy, hireDate, leaveConfig, applyRolloverNow };
}

let supportModuleCache = null;
async function loadSupportModule() {
  if (supportModuleCache) return supportModuleCache;
  try {
    supportModuleCache = await import("./modules/support.js");
    return supportModuleCache;
  } catch (_) {
    return null;
  }
}

let shiftStripScrollLeft = 0, shiftUserInteractingUntil = 0, drawerCloseTimer = null;
let barcodeStream = null, barcodeScanTimer = null, zxingReader = null, isStoppingBarcode = false;

function stopBarcodeScanner() {
  if (isStoppingBarcode) return;
  isStoppingBarcode = true;
  try {
    if (barcodeScanTimer) { clearInterval(barcodeScanTimer); barcodeScanTimer = null; }
    if (zxingReader) { try { zxingReader.reset(); } catch (_) {} zxingReader = null; }
    if (barcodeStream) { barcodeStream.getTracks().forEach(tr => { try { tr.stop(); } catch (_) {} }); barcodeStream = null; }
  } finally { isStoppingBarcode = false; }
}
window.__appStopBarcode = stopBarcodeScanner;
window.__setShiftStrip = (left, holdMs) => { shiftStripScrollLeft = left; if (holdMs) shiftUserInteractingUntil = Date.now() + holdMs; };

function getMyBranchId() { return state.profile?.branchId || ""; }
function isBranchManager() { return !isStoreOwner() && state.profile?.role === "branch_manager"; }
function getMainBranchName() {
  const custom = (state.meta?.mainBranchName || "").trim();
  return custom || ui("الفرع الرئيسي / غير محدد", "Main / Unassigned");
}
function getBranchName(branchId) {
  if (!branchId) return getMainBranchName();
  return state.branches?.[branchId]?.name || branchId;
}
function getBranchOptionsHtml(selectedId = "", includeAll = false, isAr = isArLang()) {
  const list = Object.entries(state.branches || {}).map(([id, b]) => ({ id, name: b?.name || id }));
  const allOpt = includeAll ? `<option value="all" ${selectedId === "all" ? "selected" : ""}>${isAr ? "كل الفروع" : "All branches"}</option>` : "";
  const emptyOpt = `<option value="" ${selectedId === "" ? "selected" : ""}>${escapeSupportHtml(getMainBranchName())}</option>`;
  return allOpt + emptyOpt + list.map(b => `<option value="${b.id}" ${selectedId === b.id ? "selected" : ""}>${escapeSupportHtml(b.name)}</option>`).join("");
}
function getScopedMembers() {
  const all = Object.values(state.members || {}).filter(m => m.role !== "owner");
  if (isStoreOwner()) {
    if (state.selectedBranchFilter && state.selectedBranchFilter !== "all") {
      return all.filter(m => (m.branchId || "") === state.selectedBranchFilter);
    }
    return all;
  }
  if (isBranchManager()) {
    const myBranch = getMyBranchId();
    return all.filter(m => (m.branchId || "") === myBranch);
  }
  return all.filter(m => m.uid === state.profile?.uid);
}

window.setBranchFilter = function(val) {
  const normalized = val === undefined || val === null ? "all" : String(val);
  state.selectedBranchFilter = normalized;
  try { localStorage.setItem(BRANCH_FILTER_STORAGE_KEY, normalized); } catch (_) {}
  if (typeof window.renderApp === "function") window.renderApp();
};

const getStaffLimitByPlan = (meta = {}) => {
  if (typeof meta.staffLimit === "number") return meta.staffLimit;
  const plan = String(meta.plan || "trial").toLowerCase();
  if (plan === "scale" || plan === "enterprise") return 9999;
  if (plan === "growth" || plan === "pro") return 15;
  if (plan === "starter") return 5;
  return 5;
};
const getStaffCount = () => Object.values(state.members || {}).filter(m => m.role !== "owner").length;
const withTimeout = (promise, ms = 25000) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(t("timeoutError"))), ms))]);
const formatErr = (err, fallback = "") => `${err?.code ? `[${err.code}] ` : ""}${err?.message || fallback || ui("حدث خطأ", "Error")}`;

function showToast(msg, type = "info") {
  const el = document.createElement("div");
  const colors = { success: "bg-emerald-600 text-white", error: "bg-rose-600 text-white", info: "bg-slate-900 text-white" };
  el.className = `${colors[type] || colors.info} px-4 py-3 rounded-2xl shadow-xl text-xs font-bold max-w-sm w-full text-center pointer-events-auto transition-all`;
  el.textContent = msg;
  document.getElementById("toast-container").appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 300); }, 3600);
}
window.showToast = showToast;

function maybeNotify(title, body) {
  if (state.meta?.notificationsEnabled && "Notification" in window && Notification.permission === "granted") { try { new Notification(title, { body }); } catch (_) {} }
}
async function writeAuditLog(action, target, details = "") {
  if (!state.storeId) return;
  try { await push(ref(db, `commercial_stores/${state.storeId}/auditLogs`), { action, target, details, byUid: state.profile?.uid || "", byName: state.profile?.name || "", ts: Date.now() }); } catch (_) {}
}
function setLoading(show, text = "") {
  const overlay = document.getElementById("loading-overlay");
  if (text) document.getElementById("loading-text").textContent = text;
  overlay.classList.toggle("hidden", !show); overlay.classList.toggle("flex", show);
}
window.setLoading = setLoading;

function applyDrawerPosition(drawer, isOpen) {
  drawer.style.left = "0";
  drawer.style.right = "auto";
  drawer.style.transform = isOpen ? "translateX(0)" : "translateX(-100%)";
}
function syncDrawerPermissions() {
  const ownerStore = isStoreOwner(), logsBtn = document.getElementById("drawer-logs-btn"), subsBtn = document.getElementById("drawer-subs-btn"), settingsBtn = document.getElementById("drawer-settings-btn");
  if (logsBtn) logsBtn.classList.toggle("hidden", !can("canViewLogs"));
  if (subsBtn) subsBtn.classList.toggle("hidden", !ownerStore);
  if (settingsBtn) { settingsBtn.classList.remove("hidden"); settingsBtn.classList.toggle("is-locked", !can("canManageSettings")); settingsBtn.classList.toggle("bg-indigo-50", state.activeTab === "settings"); settingsBtn.classList.toggle("text-indigo-700", state.activeTab === "settings"); }
}

window.openDrawer = function() {
  clearTimeout(drawerCloseTimer);
  const backdrop = document.getElementById("drawer-backdrop"), drawer = document.getElementById("side-drawer");
  if (!backdrop || !drawer) return;
  syncDrawerPermissions();
  const branchTag = isBranchManager() ? ` • ${getBranchName(getMyBranchId())}` : "";
  const roleLabel = isStoreOwner() ? t("ownerRole") : (hasManagerAccess() ? t("managerAccessRole") : t("staffRole"));
  document.getElementById("drawer-store-name").textContent = state.meta?.storeName || state.storeId;
  document.getElementById("drawer-user-info").textContent = `${state.profile?.name || ""} • ${roleLabel}${branchTag}${state.profile?.jobTitle ? ` • ${state.profile.jobTitle}` : ""}`;
  backdrop.classList.remove("hidden"); drawer.classList.remove("hidden");
  applyDrawerPosition(drawer, false); requestAnimationFrame(() => applyDrawerPosition(drawer, true));
  lucide.createIcons();
};
window.closeDrawer = function() {
  const backdrop = document.getElementById("drawer-backdrop"), drawer = document.getElementById("side-drawer");
  if (!backdrop || !drawer) return;
  applyDrawerPosition(drawer, false); backdrop.classList.add("hidden");
  clearTimeout(drawerCloseTimer);
  drawerCloseTimer = setTimeout(() => { if (backdrop.classList.contains("hidden")) drawer.classList.add("hidden"); }, 210);
};

// LIFO Modal Stack
const modalStack = [];
let currentModalState = null;
let isRestoringModal = false;

window.openModal = function(title, htmlContent, { resetStack = false } = {}) {
  stopBarcodeScanner();
  const backdrop = document.getElementById("modal-backdrop");
  const isAlreadyOpen = backdrop && !backdrop.classList.contains("hidden");

  if (resetStack) {
    modalStack.length = 0;
  } else if (!isRestoringModal && isAlreadyOpen && currentModalState) {
    modalStack.push(currentModalState);
  }

  currentModalState = { title, htmlContent };
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = htmlContent;
  if (backdrop) {
    backdrop.classList.remove("hidden");
    backdrop.classList.add("flex");
  }
  lucide.createIcons();
};

window.closeModal = function({ forceAll = false } = {}) {
  stopBarcodeScanner();
  const backdrop = document.getElementById("modal-backdrop");

  if (!forceAll && modalStack.length > 0) {
    const prev = modalStack.pop();
    isRestoringModal = true;
    currentModalState = prev;
    document.getElementById("modal-title").textContent = prev.title;
    document.getElementById("modal-body").innerHTML = prev.htmlContent;
    if (backdrop) {
      backdrop.classList.remove("hidden");
      backdrop.classList.add("flex");
    }
    lucide.createIcons();
    isRestoringModal = false;
    return;
  }

  modalStack.length = 0;
  currentModalState = null;
  if (backdrop) {
    backdrop.classList.add("hidden");
    backdrop.classList.remove("flex");
  }
};

window.openLegalModal = type => {
  const isPrivacy = type === "privacy";
  const url = isPrivacy ? "privacy.html" : "terms.html";
  openModal(
    isPrivacy ? t("privacyPolicy") : t("termsOfUse"),
    `<div class="space-y-3 text-xs leading-6 text-slate-600">
      <p>${isPrivacy
        ? ui("نجمع بيانات الحساب والتشغيل (الحضور، العطل، المهام، المخزون، وإعدادات الأجور) لعزل بيانات كل متجر عبر Firebase، ولا نبيع البيانات لأطراف ثالثة لأغراض إعلانية. الأذونات الاختيارية (الموقع، الكاميرا، الإشعارات) تُستخدم فقط عند تفعيلها.", "We collect account and operational data (attendance, leave, tasks, inventory, and payroll settings) to isolate each store workspace in Firebase, without selling data to third parties. Optional permissions (location, camera, notifications) are used only when enabled.")
        : ui("تُدار الحسابات والصلاحيات بمسؤولية الإدارة، ويُحظر إساءة الاستخدام أو التلاعب بالسجلات. تخضع الباقات للخطة المعتمدة، وعند تفعيل الشراء داخل التطبيق على iOS تُدار الفوترة عبر Apple ID. تقارير الرواتب أداة مساعدة تتطلب مراجعة محاسبية.", "Accounts and permissions are managed by store admins; abuse or record tampering is prohibited. Plans follow the active subscription, and iOS In-App Purchases are billed via Apple ID. Payroll reports are assistive and require accounting review.")}</p>
      <div class="grid grid-cols-2 gap-2 pt-1">
        <a href="${url}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center justify-center py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold">${ui("فتح الصفحة الكاملة", "Open Full Page")}</a>
        <button type="button" onclick="closeModal({ forceAll: true }); openContactModal();" class="inline-flex items-center justify-center py-2.5 px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold">${t("contactUs")}</button>
      </div>
    </div>`
  );
};

window.openContactModal = async function() {
  const user = auth.currentUser || state.user;
  if (!user) return showToast(ui("سجّل الدخول أولاً لإرسال طلب الدعم.", "Please sign in to send a support ticket."), "error");

  const mod = await loadSupportModule();
  const categories = mod?.SUPPORT_CATEGORIES || FALLBACK_SUPPORT_CATEGORIES;
  const categoryOptions = categories
    .map(c => `<option value="${escapeSupportHtml(c.id)}">${escapeSupportHtml(isArLang() ? c.labelAr : c.labelEn)}</option>`)
    .join("");

  openModal(`${t("contactUs")} — ${ui("دعم المشتركين", "Support")}`, `
    <form onsubmit="submitPlatformSupportTicket(event)" class="space-y-3 text-xs">
      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1 text-[11px] text-slate-600">
        <div>${ui("المتجر", "Store")}: <b class="text-slate-900">${escapeSupportHtml(state.meta?.storeName || state.storeId || "—")}</b></div>
        <div>${ui("الحساب", "Account")}: <b class="text-slate-900">${escapeSupportHtml(user.email || user.uid)}</b></div>
      </div>
      <div>
        <label class="block font-bold text-slate-700 mb-1">${ui("نوع المشكلة", "Category")}</label>
        <select id="ticket-category" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm">
          ${categoryOptions}
        </select>
      </div>
      <div>
        <label class="block font-bold text-slate-700 mb-1">${ui("عنوان المشكلة", "Subject")}</label>
        <input type="text" id="ticket-subject" maxlength="140" required placeholder="${ui("ملخص قصير للمشكلة...", "Short summary...")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </div>
      <div>
        <label class="block font-bold text-slate-700 mb-1">${ui("تفاصيل المشكلة", "Details")}</label>
        <textarea id="ticket-message" rows="4" maxlength="2000" required placeholder="${ui("اشرح شو صار بالضبط أو اكتب نص الخطأ...", "Describe the issue or paste the error...")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"></textarea>
      </div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">
        ${ui("إرسال التذكرة", "Submit Ticket")}
      </button>
    </form>
  `);
};

window.submitPlatformSupportTicket = async function(e) {
  e.preventDefault();
  const user = auth.currentUser || state.user;
  if (!user) return showToast(ui("سجّل الدخول أولاً لإرسال طلب الدعم.", "Please sign in first."), "error");

  const category = document.getElementById("ticket-category")?.value || "bug";
  const subject = (document.getElementById("ticket-subject")?.value || "").trim();
  const message = (document.getElementById("ticket-message")?.value || "").trim();
  if (!subject || !message) return showToast(ui("أدخل عنوان المشكلة والتفاصيل.", "Please enter subject and details."), "error");

  setLoading(true, ui("جاري إرسال طلب الدعم...", "Sending ticket..."));
  try {
    const mod = await loadSupportModule();
    if (mod?.submitSupportTicket) {
      const ok = await mod.submitSupportTicket({ category, subject, message, user });
      if (ok) closeModal({ forceAll: true });
      return;
    }
    const ticketRef = push(ref(db, "platform_support_tickets"));
    await set(ticketRef, {
      ticketId: ticketRef.key,
      uid: user.uid,
      email: user.email || "",
      displayName: state.profile?.name || user.displayName || "",
      storeId: state.storeId || "",
      storeName: state.meta?.storeName || state.storeId || "",
      category,
      subject,
      message,
      status: "open",
      adminReply: "",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    showToast(ui("تم إرسال تذكرة الدعم بنجاح.", "Support ticket submitted."), "success");
    closeModal({ forceAll: true });
  } catch (err) {
    showToast(formatErr(err, ui("تعذر إرسال التذكرة.", "Failed to send ticket.")), "error");
  } finally {
    setLoading(false);
  }
};

const tasksLeaveMod = createTasksLeaveModule({ state, t, formatTimeAMPM, formatErr, withTimeout, setLoading, showToast, writeAuditLog, openModal, closeModal, hasManagerAccess, can, syncTasksSectionUI: () => { const host = document.getElementById("tasks-host"); if (host && state.profile) { host.innerHTML = tasksLeaveMod.renderTasksSection(hasManagerAccess()); lucide.createIcons(); } } });
const inventoryMod = createInventoryModule({ state, t, formatMoney, formatErr, withTimeout, setLoading, showToast, writeAuditLog, openModal, closeModal, renderApp: () => window.renderApp(), can, stopBarcodeScanner, setBarcodeScannerRefs: ({ stream, timer, reader }) => { if (stream) barcodeStream = stream; if (timer) barcodeScanTimer = timer; if (reader) zxingReader = reader; } });
const attendanceMod = createAttendanceModule({ state, t, formatMoney, formatErr, withTimeout, setLoading, showToast, maybeNotify, writeAuditLog, openModal, closeModal, renderApp: () => window.renderApp(), isStoreOwner, can, getLeaveInfo, renderEmployeeLeaveCard: tasksLeaveMod.renderEmployeeLeaveCard, renderOwnerLeaveRequestsSection: tasksLeaveMod.renderOwnerLeaveRequestsSection, renderTasksSection: tasksLeaveMod.renderTasksSection, setShiftStripScrollLeft: v => { shiftStripScrollLeft = v; } });

tasksLeaveMod.registerWindowHandlers();
inventoryMod.registerWindowHandlers();
attendanceMod.registerWindowHandlers();

function syncLeaveSectionUI() {
  if (!state.profile) return;
  const ownerHost = document.getElementById("owner-leave-host"); if (ownerHost && can("canViewTimesheets")) { ownerHost.innerHTML = tasksLeaveMod.renderOwnerLeaveRequestsSection(); lucide.createIcons(); }
  const empHost = document.getElementById("employee-leave-host"); if (empHost && !hasManagerAccess()) { empHost.innerHTML = tasksLeaveMod.renderEmployeeLeaveCard(state.profile); lucide.createIcons(); }
}

window.openMyInfoModal = function() {
  const canEditStore = can("canManageSettings"), curr = state.meta?.currency || "JOD", displayEmail = auth.currentUser?.email || state.profile?.email || "";
  openModal(t("myInfo"), `<form onsubmit="saveMyInfo(event)" class="space-y-3 text-xs">${canEditStore ? `<div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5"><p class="font-extrabold text-slate-800">${ui("بيانات الشركة / المتجر", "Store Details")}</p><input type="text" id="my-store-name" value="${(state.meta?.storeName || "").replace(/"/g, "&quot;")}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" /><select id="my-store-currency" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">${CURRENCIES.map(c => `<option value="${c.code}" ${curr === c.code ? "selected" : ""}>${c.name}</option>`).join("")}</select></div>` : `<div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-[11px]"><div class="flex justify-between"><span class="text-slate-500">${t("storeNameLabel")}:</span><b class="text-slate-900">${state.meta?.storeName || state.storeId}</b></div><div class="flex justify-between"><span class="text-slate-500">${t("ownerNameLabel")}:</span><b class="text-slate-900">${state.profile?.name || ""}</b></div></div>`}<div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">${canEditStore ? `<div class="grid grid-cols-2 gap-2"><input type="text" id="my-name" value="${(state.profile?.name || "").replace(/"/g, "&quot;")}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" /><input type="text" id="my-job-title" value="${(state.profile?.jobTitle || "").replace(/"/g, "&quot;")}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" /></div>` : ""}<input type="email" id="my-email" value="${displayEmail.replace(/"/g, "&quot;")}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" dir="ltr" /></div><div class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2.5"><input type="password" id="my-current-pass" placeholder="${ui("كلمة السر الحالية", "Current password")}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" /><input type="password" id="my-new-pass" minlength="6" placeholder="${ui("كلمة السر الجديدة (6 أحرف+)", "New password (6+ chars)")}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" /></div><button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">${t("saveBtn")}</button></form>`);
};
window.saveMyInfo = async function(e) {
  e.preventDefault(); const user = auth.currentUser, uid = state.profile?.uid; if (!user || !uid) return;
  const canEditStore = can("canManageSettings"), newEmail = document.getElementById("my-email").value.trim(), currentPass = document.getElementById("my-current-pass").value, newPass = document.getElementById("my-new-pass").value;
  if ((newEmail !== (user.email || "") || Boolean(newPass)) && !currentPass) return showToast(ui("أدخل كلمة السر الحالية لتغيير البريد أو كلمة السر", "Enter current password first"), "error");
  setLoading(true, ui("جاري حفظ المعلومات...", "Saving..."));
  try {
    if (newEmail !== (user.email || "") || Boolean(newPass)) { await withTimeout(reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPass))); if (newEmail !== (user.email || "")) await withTimeout(updateEmail(user, newEmail)); if (newPass) await withTimeout(updatePassword(user, newPass)); }
    const memberUpdates = { email: newEmail };
    if (canEditStore) { await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), { storeName: document.getElementById("my-store-name").value.trim(), currency: document.getElementById("my-store-currency").value, updatedAt: Date.now() })); memberUpdates.name = document.getElementById("my-name").value.trim(); memberUpdates.jobTitle = document.getElementById("my-job-title").value.trim(); }
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), memberUpdates));
    await writeAuditLog("profile_update", state.profile?.name || uid, "profile");
    closeModal({ forceAll: true }); showToast(t("savedToast"), "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.setLanguage = function(lang) {
  state.lang = lang; localStorage.setItem("almudeer_lang", lang); const isAr = lang === "ar";
  document.documentElement.lang = lang; document.documentElement.dir = isAr ? "rtl" : "ltr";
  document.body.classList.toggle("font-ar", isAr); document.body.classList.toggle("font-en", !isAr);
  shiftStripScrollLeft = 0;
  const drawer = document.getElementById("side-drawer"); if (drawer) applyDrawerPosition(drawer, !document.getElementById("drawer-backdrop").classList.contains("hidden"));
  document.getElementById("page-title").textContent = t("appName"); document.getElementById("apple-app-title").setAttribute("content", t("appName"));
  document.getElementById("brand-name-auth").textContent = t("appName"); document.getElementById("brand-sub-auth").textContent = t("appSub");
  document.getElementById("brand-badge-auth").textContent = t("iconChar"); document.getElementById("brand-badge-app").textContent = t("iconChar");
  document.getElementById("lang-select-auth").value = lang; document.getElementById("lang-select-app").value = lang;
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const key = el.getAttribute("data-i18n");
    const val = t(key);
    if (val && val !== key) el.textContent = val;
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach(el => {
    const key = el.getAttribute("data-i18n-placeholder");
    const val = t(key);
    if (val && val !== key) el.setAttribute("placeholder", val);
  });
  if (state.profile) window.renderApp();
};
window.switchAuthTab = tab => { const isLogin = tab === "login"; document.getElementById("login-form").classList.toggle("hidden", !isLogin); document.getElementById("register-form").classList.toggle("hidden", isLogin); document.getElementById("tab-login-btn").className = isLogin ? "py-2.5 text-xs font-bold rounded-xl bg-white text-indigo-600 shadow-sm transition" : "py-2.5 text-xs font-bold rounded-xl text-slate-600 transition"; document.getElementById("tab-register-btn").className = !isLogin ? "py-2.5 text-xs font-bold rounded-xl bg-white text-indigo-600 shadow-sm transition" : "py-2.5 text-xs font-bold rounded-xl text-slate-600 transition"; };
function populateCurrencies() { document.getElementById("reg-currency").innerHTML = CURRENCIES.map(c => `<option value="${c.code}">${c.code} (${c.symbol})</option>`).join(""); }
function generateStoreId() { const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let code = ""; for (let i = 0; i < 6; i++) code += chars.charAt(Math.floor(Math.random() * chars.length)); return `ST-${code}`; }

window.handleCreateStore = async function(e) {
  e.preventDefault(); setLoading(true, ui("جاري إنشاء المتجر...", "Creating store..."));
  try {
    const cred = await withTimeout(createUserWithEmailAndPassword(auth, document.getElementById("reg-email").value.trim(), document.getElementById("reg-password").value), 25000);
    const uid = cred.user.uid, storeId = generateStoreId(), now = Date.now(), storeName = document.getElementById("reg-store-name").value.trim(), ownerName = document.getElementById("reg-owner-name").value.trim(), currency = document.getElementById("reg-currency").value;
    await withTimeout(set(ref(db, `commercial_stores/${storeId}/members/${uid}`), { uid, name: ownerName, jobTitle: t("ownerRole"), email: cred.user.email, role: "owner", branchId: "", status: "active", canAccessInventory: true, permissions: buildPermissionsPreset("full_manager", true), shiftStart: "09:00", shiftEnd: "17:00", graceMinutes: 10, createdAt: now }), 25000);
    await withTimeout(set(ref(db, `commercial_stores/${storeId}/meta`), { storeId, storeName, currency, ownerUid: uid, plan: "trial", staffLimit: 5, branchLimit: 1, billingStatus: "trialing", trialEndsAt: now + 14 * 86400000, weeklyOffDays: [5], createdAt: now }), 25000);
    localStorage.setItem("almudeer_store_id", storeId); state.storeId = storeId; state.user = cred.user; await bootWorkspace(uid, storeId);
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};
window.handleLogin = async function(e) {
  e.preventDefault(); const storeId = document.getElementById("login-store-id").value.trim().toUpperCase(); setLoading(true, ui("جاري التحقق من الحساب...", "Signing in..."));
  try {
    const cred = await withTimeout(signInWithEmailAndPassword(auth, document.getElementById("login-email").value.trim(), document.getElementById("login-password").value.trim()), 25000);
    localStorage.setItem("almudeer_store_id", storeId); state.storeId = storeId; state.user = cred.user; setLoading(true, ui("جاري تحميل بيانات المتجر...", "Loading workspace...")); await bootWorkspace(cred.user.uid, storeId);
  } catch (err) { showToast(formatErr(err, ui("فشل الدخول", "Login failed")), "error"); } finally { setLoading(false); }
};

function detachListeners() {
  state.listeners.forEach(r => off(r)); state.listeners = [];
  if (Array.isArray(state.unsubscribers)) { state.unsubscribers.forEach(fn => { try { fn(); } catch (_) {} }); state.unsubscribers = []; }
}

async function bootWorkspace(uid, storeId) {
  detachListeners();
  const memberSnap = await withTimeout(get(ref(db, `commercial_stores/${storeId}/members/${uid}`)), 25000);
  if (!memberSnap.exists()) { await signOut(auth); throw new Error(ui("هذا الحساب غير مسجل في هذا المتجر", "Account not registered in this store")); }
  const metaSnap = await withTimeout(get(ref(db, `commercial_stores/${storeId}/meta`)), 25000);
  state.profile = memberSnap.val(); state.meta = metaSnap.val() || { storeName: storeId, currency: "USD", plan: "trial", staffLimit: 5 };
  const savedBranch = localStorage.getItem(BRANCH_FILTER_STORAGE_KEY);
  state.selectedBranchFilter = isStoreOwner() ? (savedBranch || "all") : (state.profile?.branchId || "");
  state.activeTab = hasManagerAccess() ? "overview" : "shift";

  const branchesRef = ref(db, `commercial_stores/${storeId}/branches`);
  onValue(branchesRef, snap => { state.branches = snap.val() || {}; window.renderApp(); });
  state.listeners.push(branchesRef);

  const fullRenderPaths = ["inventory"]; if (can("canViewLogs")) fullRenderPaths.push("logs", "auditLogs");
  fullRenderPaths.forEach(p => { const r = ref(db, `commercial_stores/${storeId}/${p}`); onValue(r, snap => { state[p] = snap.val() || {}; window.renderApp(); }); state.listeners.push(r); });

  const taskRef = ref(db, `commercial_stores/${storeId}/tasks`);
  onValue(taskRef, snap => { state.tasks = snap.val() || {}; const host = document.getElementById("tasks-host"); if (!host) window.renderApp(); else { host.innerHTML = tasksLeaveMod.renderTasksSection(hasManagerAccess()); lucide.createIcons(); } });
  state.listeners.push(taskRef);

  const leaveRef = ref(db, `commercial_stores/${storeId}/leaveRequests`);
  onValue(leaveRef, snap => { state.leaveRequests = snap.val() || {}; if (!(can("canViewTimesheets") ? document.getElementById("owner-leave-host") : document.getElementById("employee-leave-host"))) window.renderApp(); else syncLeaveSectionUI(); });
  state.listeners.push(leaveRef);

  const metaRef = ref(db, `commercial_stores/${storeId}/meta`);
  onValue(metaRef, snap => { if (snap.exists()) { state.meta = { ...(state.meta || {}), ...snap.val() }; window.renderApp(); } });
  state.listeners.push(metaRef);

  const selfRef = ref(db, `commercial_stores/${storeId}/members/${uid}`);
  onValue(selfRef, snap => { if (snap.exists()) { state.profile = snap.val(); window.renderApp(); syncLeaveSectionUI(); } });
  state.listeners.push(selfRef);

  if (can("canManageStaff") || can("canViewTimesheets") || can("canViewPayroll")) {
    const membersRef = ref(db, `commercial_stores/${storeId}/members`);
    onValue(membersRef, snap => {
      state.members = snap.val() || {};
      tasksLeaveMod.runLeaveRolloverForStore(false).catch(() => {});
      window.renderApp();
    });
    state.listeners.push(membersRef);
  }
  if (can("canViewTimesheets") || can("canViewPayroll")) { const attRef = ref(db, `commercial_stores/${storeId}/attendance`); onValue(attRef, snap => { state.attendance = snap.val() || {}; window.renderApp(); }); state.listeners.push(attRef); }
  else {
    const myAttRef = ref(db, `commercial_stores/${storeId}/attendance/${uid}`);
    onValue(myAttRef, snap => {
      const prev = state.attendance?.[uid] || {};
      const nextVal = snap.val() || {};
      const mergedEntries = nextVal.entries || prev.entries || {};
      const nextAtt = { ...prev, ...nextVal, entries: mergedEntries };
      const statusChanged = prev.status !== nextAtt.status;
      const countChanged = Object.keys(prev.entries || {}).length !== Object.keys(mergedEntries).length;

      state.attendance = { ...state.attendance, [uid]: nextAtt };

      if (state.activeTab === "shift" && document.getElementById("shift-live-timer") && !statusChanged && !countChanged) {
        attendanceMod.syncShiftTimerOnly();
      } else {
        window.renderApp();
      }
    });
    state.listeners.push(myAttRef);
  }

  document.getElementById("auth-screen").classList.add("hidden"); document.getElementById("app-shell").classList.remove("hidden"); window.renderApp();
}

window.handleLogout = async function() { stopBarcodeScanner(); detachListeners(); await signOut(auth); state.user = null; state.profile = null; document.getElementById("app-shell").classList.add("hidden"); document.getElementById("auth-screen").classList.remove("hidden"); };
window.copyStoreId = function() { navigator.clipboard?.writeText(state.storeId); showToast(`${state.storeId} — ${t("copiedStoreId")}`, "success"); };
window.switchTab = function(tab) {
  if ((tab === "shift" || tab === "leaves") && isStoreOwner()) { state.activeTab = "overview"; return window.renderApp(); }
  if (tab === "subscriptions" && !isStoreOwner()) return showToast(t("noPermission"), "error");
  if (tab === "logs" && !can("canViewLogs")) return showToast(t("noPermission"), "error");
  if (tab === "timesheets" && !can("canViewTimesheets")) return showToast(t("noPermission"), "error");
  if (tab === "staff" && !can("canManageStaff") && !can("canViewPayroll")) return showToast(t("noPermission"), "error");
  if (tab === "inventory" && !hasInventoryAccess()) return showToast(t("noPermission"), "error");
  state.activeTab = tab; window.renderApp();
};

function renderPermissionsEditorHtml(prefix = "staff", currentPerms = {}) {
  const p = { ...buildPermissionsPreset("basic", false), ...(currentPerms || {}) };
  const isAr = isArLang();
  const labels = [
    { key: "fullManagerView", title: isAr ? "وصول كامل مثل المدير" : "Full Manager Access", desc: isAr ? "يرى كل شيء يراه المدير" : "Same visibility as owner" },
    { key: "canViewTimesheets", title: isAr ? "عرض التايم شيت وطلبات العطل" : "View Timesheets & Leave", desc: isAr ? "مراجعة دوام الموظفين والرزنامة الشهرية" : "Review shifts and calendars" },
    { key: "canEditAttendance", title: isAr ? "تعديل وإضافة حركات الدوام" : "Edit Attendance", desc: isAr ? "إضافة/تعديل/حذف أوقات الدخول والبريك والخروج" : "Add, edit, or delete punches" },
    { key: "canManageStaff", title: isAr ? "إدارة الموظفين وصلاحياتهم" : "Manage Staff", desc: isAr ? "إضافة موظف وتعديل بياناته" : "Add and edit staff accounts" },
    { key: "canViewPayroll", title: isAr ? "حساب وتصدير الرواتب" : "Payroll & Export", desc: isAr ? "عرض الأجور وحساب الراتب وتصدير CSV" : "Calculate payroll and export CSV" },
    { key: "canViewLogs", title: isAr ? "عرض الحركات وسجل التدقيق" : "View Logs & Audit", desc: isAr ? "الاطلاع على سجل المخزون والعمليات" : "View inventory and audit logs" },
    { key: "canManageSettings", title: isAr ? "إدارة إعدادات المتجر وGPS" : "Manage Settings & GPS", desc: isAr ? "تعديل اسم المتجر والعملة والنسخ الاحتياطي" : "Edit store info, GPS, and backups" },
    { key: "canManageInventory", title: isAr ? "إدارة وتعديل المخزون" : "Manage Inventory", desc: isAr ? "إضافة/تعديل/حذف الأصناف والجرد" : "Add, edit, and delete products" }
  ];
  return `<div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs"><div class="flex items-center justify-between gap-2 flex-wrap"><p class="font-extrabold text-slate-800">${isAr ? "مستوى الصلاحيات" : "Permissions"}</p><div class="flex items-center gap-1"><button type="button" onclick="applyPermPreset('${prefix}', 'basic')" class="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold">${isAr ? "صلاحيات أقل" : "Basic"}</button><button type="button" onclick="applyPermPreset('${prefix}', 'supervisor')" class="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-bold">${isAr ? "مشرف" : "Supervisor"}</button><button type="button" onclick="applyPermPreset('${prefix}', 'full_manager')" class="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold">${isAr ? "كامل مثل المدير" : "Full"}</button></div></div><div class="space-y-1.5">${labels.map(item => `<label class="flex items-start justify-between gap-2.5 p-2 rounded-xl bg-white border border-slate-200/80 cursor-pointer"><div class="min-w-0"><p class="font-bold text-slate-900">${item.title}</p><p class="text-[10px] text-slate-500">${item.desc}</p></div><input type="checkbox" id="${prefix}-perm-${item.key}" ${p[item.key] ? "checked" : ""} onchange="onPermCheckboxChange('${prefix}', '${item.key}')" class="w-4 h-4 accent-indigo-600 mt-0.5 shrink-0" /></label>`).join("")}</div></div>`;
}
window.applyPermPreset = (prefix, preset) => { const p = buildPermissionsPreset(preset, preset !== "basic"); PERMISSION_KEYS.forEach(k => { const el = document.getElementById(`${prefix}-perm-${k}`); if (el) el.checked = Boolean(p[k]); }); };
window.onPermCheckboxChange = (prefix, key) => { if (key === "fullManagerView" && document.getElementById(`${prefix}-perm-fullManagerView`)?.checked) window.applyPermPreset(prefix, "full_manager"); };
function readPermissionsFromEditor(prefix = "staff") { const perms = {}; PERMISSION_KEYS.forEach(k => { perms[k] = Boolean(document.getElementById(`${prefix}-perm-${k}`)?.checked); }); if (perms.fullManagerView) PERMISSION_KEYS.forEach(k => { perms[k] = true; }); return perms; }

function renderOwnerOverview() {
  const items = Object.values(state.inventory), totalValue = items.reduce((s, i) => s + (Number(i.qty || 0) * Number(i.cost || 0)), 0), lowStockItems = items.filter(i => Number(i.qty || 0) <= Number(i.minStock || 5));
  const membersList = getScopedMembers(), activeStaffCount = membersList.filter(m => state.attendance?.[m.uid]?.status === "working").length, pendingTasksCount = Object.values(state.tasks).filter(tk => !tk.done).length, todayKey = getDateKeyFromTs(Date.now());
  const punctAlerts = membersList.map(m => { const p = evaluatePunctuality(m, computeDaySummary(groupEntriesByDate(state.attendance[m.uid] || {})[todayKey] || []).firstIn, todayKey, t); return (p.status === "late" || p.status === "early") ? { name: m.name, ...p } : null; }).filter(Boolean);
  const branchFilterHtml = isStoreOwner()
    ? `<div class="flex items-center justify-between gap-2 bg-white px-3.5 py-2.5 rounded-2xl border border-slate-100 shadow-sm"><span class="text-xs font-extrabold text-slate-700">${ui("فلتر الفرع", "Branch Filter")}</span><select onchange="window.setBranchFilter(this.value)" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold">${getBranchOptionsHtml(state.selectedBranchFilter, true, isArLang())}</select></div>`
    : (isBranchManager() ? `<div class="px-3.5 py-2 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-800 text-xs font-extrabold">${ui("مدير فرع", "Branch Manager")}: ${escapeSupportHtml(getBranchName(getMyBranchId()))}</div>` : "");
  return `<div class="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-5 shadow-xl"><div class="flex items-start justify-between gap-3"><div><span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-amber-300 text-[11px] font-bold"><i data-lucide="crown" class="w-3.5 h-3.5"></i>${t("trialActive")}</span><h2 class="text-lg font-extrabold mt-2">${state.meta.storeName}</h2><p class="text-xs text-slate-300 mt-0.5">${state.profile.name}${isBranchManager() ? " • " + getBranchName(getMyBranchId()) : ""}${state.profile.jobTitle ? " • " + state.profile.jobTitle : ""} • ${state.meta.currency}</p></div><button type="button" onclick="copyStoreId()" class="bg-white/10 hover:bg-white/20 px-3 py-2 rounded-2xl text-right transition"><span class="block text-[10px] text-slate-300">${t("storeIdLabel")}</span><span class="font-mono font-extrabold text-sm tracking-wider text-amber-300">${state.storeId}</span></button></div></div>${branchFilterHtml}<div class="grid grid-cols-2 gap-3"><button type="button" onclick="switchTab('inventory')" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start"><div class="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-2"><i data-lucide="boxes" class="w-5 h-5"></i></div><p class="text-xs text-slate-500">${t("totalSkus")}</p><p class="text-xl font-extrabold text-slate-900 mt-0.5">${items.length}</p></button><button type="button" onclick="openStockValueModal()" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start"><div class="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2"><i data-lucide="wallet" class="w-5 h-5"></i></div><p class="text-xs text-slate-500">${t("stockValue")}</p><p class="text-lg font-extrabold text-slate-900 mt-0.5 truncate">${formatMoney(totalValue)}</p></button><button type="button" onclick="openActiveStaffModal()" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start"><div class="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center mb-2"><i data-lucide="user-check" class="w-5 h-5"></i></div><p class="text-xs text-slate-500">${t("activeStaff")}</p><p class="text-xl font-extrabold text-slate-900 mt-0.5" dir="ltr">${activeStaffCount} / ${membersList.length}</p></button><button type="button" onclick="openPendingTasksModal()" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start"><div class="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mb-2"><i data-lucide="list-todo" class="w-5 h-5"></i></div><p class="text-xs text-slate-500">${t("pendingTasks")}</p><p class="text-xl font-extrabold text-slate-900 mt-0.5">${pendingTasksCount}</p></button></div>${punctAlerts.length > 0 ? `<div class="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-1.5"><p class="text-xs font-extrabold text-slate-800">${t("attendanceAlerts", { count: punctAlerts.length })}</p><div class="flex flex-wrap gap-1.5">${punctAlerts.map(a => `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${a.status === "late" ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700"}">${a.name}: ${a.label}</span>`).join("")}</div></div>` : ""}${lowStockItems.length > 0 ? `<div class="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2"><div class="flex items-center justify-between"><span class="text-amber-800 font-bold text-xs">${t("lowStock")} (${lowStockItems.length})</span><button type="button" onclick="openRestockListModal()" class="text-[11px] font-extrabold text-amber-900 underline">${ui("قائمة التوريد", "Restock")}</button></div>${lowStockItems.slice(0, 4).map(item => `<div class="flex items-center justify-between bg-white/80 px-3 py-2 rounded-xl text-xs"><span class="font-bold text-slate-800">${item.name}</span><span class="font-mono font-bold text-rose-600">${item.qty} pcs</span></div>`).join("")}</div>` : ""}<div class="grid grid-cols-2 gap-3">${can("canManageInventory") ? `<button type="button" onclick="openProductModal()" class="p-3.5 rounded-2xl bg-indigo-600 text-white font-bold text-xs">+ ${t("addItem")}</button>` : ""}${can("canManageStaff") ? `<button type="button" onclick="openAddStaffModal()" class="${can("canManageInventory") ? "" : "col-span-2"} p-3.5 rounded-2xl bg-slate-900 text-white font-bold text-xs">+ ${t("addStaff")}</button>` : ""}</div>`;
}
window.openStockValueModal = () => { const items = Object.values(state.inventory || {}); openModal(t("stockValue"), `<div class="space-y-3 text-xs"><div class="grid grid-cols-2 gap-2.5"><div class="p-3 rounded-2xl bg-slate-50"><span class="text-slate-400 block">${ui("قيمة التكلفة", "Cost Value")}</span><b>${formatMoney(items.reduce((s, i) => s + (Number(i.qty || 0) * Number(i.cost || 0)), 0))}</b></div><div class="p-3 rounded-2xl bg-emerald-50"><span class="text-emerald-700 block">${ui("قيمة البيع", "Retail Value")}</span><b>${formatMoney(items.reduce((s, i) => s + (Number(i.qty || 0) * Number(i.sellPrice || i.cost || 0)), 0))}</b></div></div><button type="button" onclick="closeModal({ forceAll: true }); switchTab('inventory');" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold">${t("navInventory")}</button></div>`); };
window.openActiveStaffModal = () => { const members = getScopedMembers(); openModal(t("activeStaff"), `<div class="space-y-2 text-xs">${members.map(m => `<div class="flex items-center justify-between p-3 rounded-2xl bg-slate-50"><span class="font-bold">${m.name}</span><span class="font-bold">${state.attendance?.[m.uid]?.status === "working" ? t("onShift") : state.attendance?.[m.uid]?.status === "break" ? t("onBreak") : t("offShift")}</span></div>`).join("")}</div>`); };
window.openPendingTasksModal = () => { const tasks = Object.entries(state.tasks || {}).map(([id, v]) => ({ id, ...v })).filter(tk => !tk.done); openModal(`${t("pendingTasks")} (${tasks.length})`, `<div class="space-y-2 text-xs">${tasks.map(tk => `<div class="p-3 rounded-2xl bg-slate-50 flex items-center justify-between gap-2"><span class="font-bold">${tk.title}</span><button type="button" onclick="toggleTask('${tk.id}', true).then(() => openPendingTasksModal());" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white font-bold">${t("markDone")}</button></div>`).join("")}</div>`); };

function getMergedSubscriptionPlans() {
  const rawPlans = Array.isArray(BILLING_CONFIG?.plans) && BILLING_CONFIG.plans.length
    ? BILLING_CONFIG.plans
    : PLAN_CATALOG_FALLBACK;
  return rawPlans.map(p => {
    const fallback = PLAN_CATALOG_FALLBACK.find(f => f.id === p.id) || {};
    return {
      ...fallback,
      ...p,
      staffLimit: typeof p.staffLimit === "number" ? p.staffLimit : (fallback.staffLimit ?? 5),
      branchLimit: typeof p.branchLimit === "number" ? p.branchLimit : (fallback.branchLimit ?? 1),
    };
  });
}

function getPlanPriceLabel(planObj, cycle = "monthly", isAr = true) {
  const discountMonths = Number(BILLING_CONFIG?.annualDiscountMonths ?? 2);
  if (cycle === "annual") {
    if (planObj.priceAnnualLabel) return planObj.priceAnnualLabel;
    if (typeof planObj.annualUsd === "number") {
      const perMonth = Math.round(planObj.annualUsd / 12);
      return isAr
        ? `$${planObj.annualUsd} / سنة (~$${perMonth}/شهر)`
        : `$${planObj.annualUsd}/yr (~$${perMonth}/mo)`;
    }
    return isAr ? `${Math.max(1, 12 - discountMonths)} أشهر بدل 12` : `${Math.max(1, 12 - discountMonths)}m for 12`;
  }
  if (planObj.priceMonthlyLabel || planObj.priceLabel) return planObj.priceMonthlyLabel || planObj.priceLabel;
  if (typeof planObj.monthlyUsd === "number") {
    return isAr ? `$${planObj.monthlyUsd} / شهر` : `$${planObj.monthlyUsd}/mo`;
  }
  return isAr ? "يُحدّد عند التفعيل" : "Set at checkout";
}

window.setBillingCycle = function(cycle) {
  state.billingCycle = cycle === "annual" ? "annual" : "monthly";
  window.renderApp();
};

function renderSubscriptionsSection() {
  if (!isStoreOwner()) return `<div class="bg-white rounded-3xl p-8 text-center text-xs text-rose-600 font-bold">${t("noPermission")}</div>`;
  const isAr = isArLang();
  const currentPlan = state.meta?.plan || "trial";
  const pendingPlan = state.meta?.pendingPlan || "";
  const pendingCycle = state.meta?.pendingBillingCycle || "";
  const pendingMethod = state.meta?.pendingPaymentMethod || "";
  const cycle = state.billingCycle === "annual" ? "annual" : "monthly";
  const discountMonths = Number(BILLING_CONFIG?.annualDiscountMonths ?? 2);
  const staffLimit = getStaffLimitByPlan(state.meta || {});
  const staffCount = getStaffCount();
  const branchCount = Object.keys(state.branches || {}).length + 1;
  const plans = getMergedSubscriptionPlans();

  return `
    <div class="bg-white rounded-3xl border border-slate-100 p-5 shadow-sm space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">${t("navSubscriptions")}</h3>
          <p class="text-[11px] text-slate-500 mt-0.5">${t("storeIdLabel")}: <span class="font-mono">${escapeSupportHtml(state.storeId)}</span> • ${t("navStaff")}: <span class="font-mono">${staffLimit >= 9999 ? "∞" : `${staffCount} / ${staffLimit}`}</span> • ${isAr ? "الفروع" : "Branches"}: <span class="font-mono">${branchCount}</span></p>
        </div>
        <span class="px-3 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 uppercase shrink-0">${escapeSupportHtml(currentPlan)}</span>
      </div>

      <div class="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100">
        <button type="button" onclick="window.setBillingCycle('monthly')" class="py-2 rounded-xl text-xs font-extrabold transition ${cycle === "monthly" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}">
          ${isAr ? "شهري" : "Monthly"}
        </button>
        <button type="button" onclick="window.setBillingCycle('annual')" class="py-2 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1.5 ${cycle === "annual" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600"}">
          <span>${isAr ? "سنوي" : "Annual"}</span>
          <span class="px-1.5 py-0.5 rounded-full text-[9px] font-bold ${cycle === "annual" ? "bg-amber-300 text-slate-900" : "bg-emerald-100 text-emerald-700"}">${isAr ? `وفّر ${discountMonths} شهر` : `Save ${discountMonths}m`}</span>
        </button>
      </div>

      ${pendingPlan ? `<div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-bold">${isAr ? `الباقة المحددة حالياً: ${pendingPlan} (${pendingCycle === "annual" ? "سنوي" : "شهري"}${pendingMethod ? ` • ${pendingMethod}` : ""}) — بانتظار التفعيل` : `Selected: ${pendingPlan} (${pendingCycle || "monthly"}${pendingMethod ? ` • ${pendingMethod}` : ""}) — pending activation`}</div>` : ""}

      <div class="grid grid-cols-1 gap-3">
        ${plans.map(p => {
          const name = (isAr ? p.nameAr : p.nameEn) || p.id;
          const badge = (isAr ? p.badgeAr : p.badgeEn) || "";
          const features = (isAr ? p.featuresAr : p.featuresEn) || [];
          const staffText = (p.staffLimit >= 9999 || !p.staffLimit)
            ? (isAr ? "موظفون غير محدودين" : "Unlimited staff")
            : (isAr ? `حتى ${p.staffLimit} موظفين` : `Up to ${p.staffLimit} staff`);
          const branchText = (p.branchLimit >= 9999 || !p.branchLimit)
            ? (isAr ? "فروع غير محدودة" : "Unlimited branches")
            : (isAr ? `حتى ${p.branchLimit} ${p.branchLimit === 1 ? "فرع" : "فروع"}` : `Up to ${p.branchLimit} ${p.branchLimit === 1 ? "branch" : "branches"}`);
          const priceText = getPlanPriceLabel(p, cycle, isAr);
          const isCurrent = currentPlan === p.id;
          const isPending = pendingPlan === p.id && (!pendingCycle || pendingCycle === cycle);

          return `
            <div class="p-4 rounded-2xl border ${isCurrent ? "border-indigo-500 bg-indigo-50/40" : "border-slate-200 bg-slate-50/60"} space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div class="space-y-1">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <p class="text-sm font-extrabold text-slate-900">${escapeSupportHtml(name)}</p>
                    ${badge ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 text-slate-700">${escapeSupportHtml(badge)}</span>` : ""}
                    ${isCurrent ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-600 text-white">${isAr ? "الباقة الحالية" : "Current"}</span>` : ""}
                    ${isPending && !isCurrent ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">${isAr ? "محددة" : "Selected"}</span>` : ""}
                  </div>
                  <p class="text-[11px] font-mono text-slate-600">${escapeSupportHtml(staffText)} • ${escapeSupportHtml(branchText)}</p>
                </div>
                <div class="text-end shrink-0">
                  <span class="block text-xs font-extrabold text-indigo-700">${escapeSupportHtml(priceText)}</span>
                  ${cycle === "annual" ? `<span class="block text-[10px] font-bold text-emerald-600">${isAr ? `خصم ${discountMonths} شهر` : `${discountMonths}m free`}</span>` : ""}
                </div>
              </div>

              ${features.length ? `
                <ul class="space-y-1 text-[11px] text-slate-700">
                  ${features.map(f => `<li class="flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0"></span><span>${escapeSupportHtml(f)}</span></li>`).join("")}
                </ul>
              ` : ""}

              <button type="button" onclick="prepareSubscriptionPlan('${escapeSupportHtml(p.id)}')" class="w-full py-2.5 rounded-xl ${isCurrent ? "bg-slate-800 text-white" : "bg-indigo-600 hover:bg-indigo-700 text-white"} text-xs font-extrabold transition">
                ${isCurrent ? (isAr ? "الباقة مفعّلة" : "Active Plan") : (isAr ? (cycle === "annual" ? "اختيار الباقة والدفع (سنوي)" : "اختيار الباقة والدفع (شهري)") : (cycle === "annual" ? "Select & Pay (Annual)" : "Select & Pay (Monthly)"))}
              </button>
            </div>
          `;
        }).join("")}
      </div>

      <div class="pt-2 border-t border-slate-100 flex items-center justify-center gap-4 text-[11px] font-bold text-slate-600">
        <a href="privacy.html" target="_blank" rel="noopener noreferrer" class="underline hover:text-indigo-700">${isAr ? "سياسة الخصوصية" : "Privacy Policy"}</a>
        <a href="terms.html" target="_blank" rel="noopener noreferrer" class="underline hover:text-indigo-700">${isAr ? "شروط الاستخدام" : "Terms of Use"}</a>
        <button type="button" onclick="openContactModal()" class="underline hover:text-indigo-700">${t("contactUs")}</button>
      </div>
    </div>
  `;
}

window.prepareSubscriptionPlan = planId => {
  if (!isStoreOwner()) return;
  const planObj = getMergedSubscriptionPlans().find(p => p.id === planId);
  if (!planObj) return;
  const isAr = isArLang();
  const cycle = state.billingCycle === "annual" ? "annual" : "monthly";
  const planName = (isAr ? planObj.nameAr : planObj.nameEn) || planObj.id;
  const priceText = getPlanPriceLabel(planObj, cycle, isAr);
  const features = (isAr ? planObj.featuresAr : planObj.featuresEn) || [];
  const defaultMethod = state.meta?.pendingPaymentMethod || "apple_iap";

  openModal(
    isAr ? `تفاصيل الباقة والدفع — ${planName}` : `Plan Details & Payment — ${planName}`,
    `
      <form onsubmit="confirmSubscriptionCheckout(event, '${escapeSupportHtml(planObj.id)}')" class="space-y-3 text-xs">
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="font-extrabold text-slate-900 text-sm">${escapeSupportHtml(planName)}</span>
            <span class="font-extrabold text-indigo-700">${escapeSupportHtml(priceText)}</span>
          </div>
          <p class="text-[11px] text-slate-500">
            ${isAr ? "الفوترة" : "Billing"}: <b>${cycle === "annual" ? (isAr ? "سنوي" : "Annual") : (isAr ? "شهري" : "Monthly")}</b> •
            ${isAr ? "رمز المتجر" : "Store"}: <span class="font-mono">${escapeSupportHtml(state.storeId)}</span>
          </p>
          ${features.length ? `<ul class="pt-1 space-y-1 text-[11px] text-slate-700">${features.map(f => `<li>• ${escapeSupportHtml(f)}</li>`).join("")}</ul>` : ""}
        </div>

        <div class="space-y-1.5">
          <label class="block font-extrabold text-slate-800">${isAr ? "اختر طريقة الدفع" : "Payment Method"}</label>
          <div class="space-y-1.5">
            ${[
              { id: "apple_iap", ar: "Apple App Store (شراء داخل التطبيق)", en: "Apple App Store (IAP)" },
              { id: "google_play", ar: "Google Play Billing", en: "Google Play Billing" },
              { id: "card_transfer", ar: "بطاقة / تحويل بنكي أو Reflect / CliQ", en: "Card / Bank Transfer" },
              { id: "invoice_support", ar: "طلب تفعيل وفاتورة عبر الدعم", en: "Invoice via Support" },
            ].map(m => `
              <label class="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-white cursor-pointer">
                <input type="radio" name="sub-payment-method" value="${m.id}" ${defaultMethod === m.id ? "checked" : ""} class="accent-indigo-600" />
                <span class="font-bold text-slate-800">${isAr ? m.ar : m.en}</span>
              </label>
            `).join("")}
          </div>
        </div>

        <div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2">
          <p class="font-extrabold text-amber-900">${isAr ? "تفاصيل إضافية وسياسات الخصوصية" : "Details & Privacy"}</p>
          <p class="text-[11px] text-slate-700 leading-5">
            ${isAr
              ? "يتجدد الاشتراك تلقائياً حسب الدورة المختارة ما لم يُلغَ قبل الموعد. تُعالج المدفوعات عبر مزود المتجر أو البوابة ولا نُخزّن أرقام البطاقات."
              : "Subscriptions auto-renew unless canceled beforehand. Payments are processed by the store/gateway; card numbers are not stored."}
          </p>
          <div class="flex items-center gap-3 text-[11px] font-bold">
            <a href="privacy.html" target="_blank" rel="noopener noreferrer" class="text-indigo-700 underline">${isAr ? "سياسة الخصوصية" : "Privacy Policy"}</a>
            <a href="terms.html" target="_blank" rel="noopener noreferrer" class="text-indigo-700 underline">${isAr ? "شروط الاستخدام" : "Terms of Use"}</a>
            <button type="button" onclick="closeModal({ forceAll: true }); openContactModal();" class="text-slate-700 underline">${t("contactUs")}</button>
          </div>
          <label class="flex items-center gap-2 pt-1 cursor-pointer">
            <input type="checkbox" id="sub-accept-policy" required class="w-4 h-4 accent-indigo-600" />
            <span class="font-bold text-slate-800">${isAr ? "أوافق على سياسة الخصوصية وشروط الاشتراك" : "I agree to the Privacy Policy & Terms"}</span>
          </label>
        </div>

        <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">
          ${isAr ? "تأكيد ومتابعة الطلب" : "Confirm & Continue"}
        </button>
      </form>
    `
  );
};

window.confirmSubscriptionCheckout = async (e, planId) => {
  e.preventDefault();
  if (!isStoreOwner()) return;
  const planObj = getMergedSubscriptionPlans().find(p => p.id === planId);
  if (!planObj) return;
  const cycle = state.billingCycle === "annual" ? "annual" : "monthly";
  const paymentMethod = document.querySelector('input[name="sub-payment-method"]:checked')?.value || "apple_iap";
  const productIdIos = cycle === "annual" ? (planObj.productIdIosAnnual || planObj.productIdIos || "") : (planObj.productIdIos || "");
  const productIdAndroid = cycle === "annual" ? (planObj.productIdAndroidAnnual || planObj.productIdAndroid || "") : (planObj.productIdAndroid || "");

  setLoading(true);
  try {
    const updates = {
      pendingPlan: planObj.id,
      pendingBillingCycle: cycle,
      pendingPaymentMethod: paymentMethod,
      pendingProductIdIos: productIdIos,
      pendingProductIdAndroid: productIdAndroid,
      pendingStaffLimit: planObj.staffLimit ?? 9999,
      pendingBranchLimit: planObj.branchLimit ?? 9999,
      billingProvider: paymentMethod,
      updatedAt: Date.now(),
    };
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), updates));
    state.meta = { ...(state.meta || {}), ...updates };
    await writeAuditLog("plan_select", planObj.id, `cycle:${cycle},method:${paymentMethod}`);
    closeModal({ forceAll: true });
    showToast(isArLang() ? `تم حفظ طلب باقة ${planObj.nameAr} (${paymentMethod})` : `Saved ${planObj.nameEn} request`, "success");
    window.renderApp();
  } catch (err) {
    showToast(formatErr(err), "error");
  } finally {
    setLoading(false);
  }
};

function renderLogsSection() {
  if (!can("canViewLogs")) return `<div class="bg-white rounded-3xl p-8 text-center text-xs text-rose-600 font-bold">${t("noPermission")}</div>`;
  const list = Object.values(state.logs).sort((a, b) => (b.ts || 0) - (a.ts || 0)), audits = Object.values(state.auditLogs || {}).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 15);
  return `<div class="space-y-2">${list.map(l => `<div class="bg-white rounded-2xl p-3.5 border border-slate-100 flex justify-between text-xs"><span><b>${l.itemName || ""}</b> • ${l.note || ""}</span><span class="text-slate-400 font-mono">${formatTimeAMPM(l.ts)}</span></div>`).join("")}</div>${audits.length ? `<div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-2"><h3 class="text-xs font-extrabold">${ui("سجل التدقيق", "Audit Log")}</h3>${audits.map(a => `<div class="p-2.5 rounded-xl bg-slate-50 flex justify-between text-[11px]"><span><b>${a.byName || ""}</b> • ${a.action}</span><span class="text-slate-400 font-mono">${formatTimeAMPM(a.ts)}</span></div>`).join("")}</div>` : ""}`;
}

function renderStaffAndTasksOwner() {
  const members = getScopedMembers(), staffLimit = getStaffLimitByPlan(state.meta || {}), staffCount = getStaffCount();
  const branchFilter = isStoreOwner()
    ? `<select onchange="window.setBranchFilter(this.value)" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold">${getBranchOptionsHtml(state.selectedBranchFilter, true, isArLang())}</select>`
    : "";
  return `<div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-3"><div class="flex items-center justify-between gap-2 flex-wrap"><div><h3 class="font-extrabold text-xs">${t("navStaff")} (${members.length})</h3><p class="text-[10px] text-slate-500">${ui("حد الموظفين", "Staff limit")}: ${staffLimit >= 9999 ? "∞" : `${staffCount} / ${staffLimit}`}${isBranchManager() ? ` • ${getBranchName(getMyBranchId())}` : ""}</p></div><div class="flex items-center gap-1.5 flex-wrap">${branchFilter}${can("canManageSettings") ? `<button type="button" onclick="openBranchesModal()" class="px-3 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-bold">${ui("الفروع", "Branches")}</button><button type="button" onclick="openGeoFenceModal()" class="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold">GPS</button>` : ""}${can("canViewPayroll") ? `<button type="button" onclick="openExportPayrollModal()" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold">CSV</button>` : ""}${can("canManageStaff") ? `<button type="button" onclick="openAddStaffModal()" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold">+ ${t("addStaff")}</button>` : ""}</div></div><div class="space-y-2">${members.map(m => { const isOwnerRow = m.role === "owner", sum = computeTimesheetSummary(state.attendance[m.uid] || {}), safeName = (m.name || "").replace(/'/g, "\\'"), roleBadge = m.role === "branch_manager" ? ` • ${ui("مدير فرع", "Branch Mgr")}` : ""; return `<div class="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2"><div class="min-w-0"><p class="font-bold text-xs text-slate-900 truncate">${m.name}<span class="text-indigo-600">${roleBadge}</span></p><p class="text-[11px] text-slate-500 font-mono">${getBranchName(m.branchId)} • ${isOwnerRow ? t("ownerRole") : `${t("totalLabel")}: ${formatHM(sum.netWorkedSec)}`}</p></div><div class="flex items-center gap-1.5 flex-wrap justify-end">${!isOwnerRow && can("canViewPayroll") ? `<button type="button" onclick="openStaffSalaryCalcModal('${m.uid}', '${safeName}')" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold">${t("salaryBtn")}</button>` : ""}${!isOwnerRow && can("canViewTimesheets") ? `<button type="button" onclick="openTimesheetModal('${m.uid}', '${safeName}')" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-[11px] font-bold">${t("navTimesheets")}</button>` : ""}${!isOwnerRow && can("canManageStaff") ? `<button type="button" onclick="openLeaveRolloverModal('${m.uid}')" class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">${ui("ترحيل", "Rollover")}</button><button type="button" onclick="openEditStaffModal('${m.uid}')" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-bold">${t("editTask")}</button>` : ""}</div></div>`; }).join("")}</div></div>`;
}

function renderSettingsSection(canManageCfg) {
  const ownerStore = isStoreOwner();
  return `<div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-2.5 text-xs"><h3 class="font-extrabold text-sm">${t("navSettings")}</h3><p><b>${t("ownerNameLabel")}:</b> ${state.profile?.name}</p><p><b>${t("storeIdLabel")}:</b> <span class="font-mono">${state.storeId}</span></p>${canManageCfg ? `<div class="grid grid-cols-2 gap-2"><button type="button" onclick="openBranchesModal()" class="py-2.5 rounded-2xl bg-amber-500 text-white font-bold">${ui("الفروع", "Branches")}</button><button type="button" onclick="openGeoFenceModal()" class="py-2.5 rounded-2xl bg-slate-900 text-white font-bold">GPS</button><button type="button" onclick="enableBrowserNotifications()" class="py-2.5 rounded-2xl bg-indigo-600 text-white font-bold">${ui("الإشعارات", "Notifications")}</button><button type="button" onclick="exportStoreBackupJson()" class="py-2.5 rounded-2xl bg-emerald-50 text-emerald-700 font-bold">${ui("نسخة JSON", "Export JSON")}</button><label class="col-span-2 py-2.5 rounded-2xl bg-amber-50 text-amber-800 font-bold text-center cursor-pointer">${ui("استعادة JSON", "Import JSON")}<input type="file" accept=".json,application/json" onchange="importStoreBackupJson(this.files[0]); this.value='';" class="hidden" /></label></div>` : ""}<button type="button" onclick="openMyInfoModal()" class="w-full py-3 rounded-2xl bg-indigo-50 text-indigo-700 font-bold">${t("myInfo")}</button><button type="button" onclick="handleLogout()" class="w-full py-3 rounded-2xl bg-slate-100 text-slate-700 font-bold">${t("logoutBtn")}</button>${ownerStore ? `<button type="button" onclick="confirmDeleteAccount()" class="w-full py-3 rounded-2xl bg-rose-50 text-rose-600 font-bold">${t("deleteAccount")}</button>` : ""}</div>`;
}

window.openBranchesModal = function() {
  if (!can("canManageSettings")) return showToast(t("noPermission"), "error");
  const list = Object.entries(state.branches || {});
  const allMembers = Object.values(state.members || {}).filter(m => m.role !== "owner");
  const mainCount = allMembers.filter(m => !(m.branchId || "")).length;
  const mainName = getMainBranchName();
  const encodedMainName = encodeURIComponent(mainName);

  openModal(ui("إدارة الفروع", "Branches"), `
    <div class="space-y-3 text-xs">
      <form onsubmit="addBranch(event)" class="flex gap-2">
        <input type="text" id="new-branch-name" required placeholder="${ui("اسم الفرع (مثلاً: فرع إربد)", "Branch name...")}" class="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-sm" />
        <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold">${ui("إضافة", "Add")}</button>
      </form>
      <div class="space-y-2 max-h-80 overflow-y-auto">
        <div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 flex items-center justify-between gap-2 cursor-pointer" onclick="openBranchStaff('')">
          <div class="min-w-0">
            <p class="font-extrabold text-slate-900 truncate">${escapeSupportHtml(mainName)}</p>
            <p class="text-[10px] text-slate-600 font-mono">${ui("عدد الموظفين", "Staff")}: ${mainCount} • MAIN</p>
          </div>
          <button type="button" onclick="event.stopPropagation(); renameMainBranch('${encodedMainName}')" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-bold shrink-0">${ui("تعديل", "Edit")}</button>
        </div>
        ${list.map(([id, b]) => {
          const count = allMembers.filter(m => (m.branchId || "") === id).length;
          const encodedName = encodeURIComponent(b.name || id);
          return `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-100/80 transition" onclick="openBranchStaff('${id}')">
              <div class="min-w-0">
                <p class="font-extrabold text-slate-900 truncate">${escapeSupportHtml(b.name || id)}</p>
                <p class="text-[10px] text-slate-500 font-mono">${ui("عدد الموظفين", "Staff")}: ${count} • ${id}</p>
              </div>
              <div class="flex items-center gap-1.5 shrink-0" onclick="event.stopPropagation()">
                <button type="button" onclick="renameBranch('${id}', '${encodedName}')" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-bold">${ui("تعديل", "Edit")}</button>
                <button type="button" onclick="deleteBranch('${id}', '${encodedName}')" class="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 text-[11px] font-bold">${ui("حذف", "Delete")}</button>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `);
};

window.renameMainBranch = async function(encodedOldName = "") {
  if (!can("canManageSettings")) return showToast(t("noPermission"), "error");
  const oldName = decodeURIComponent(encodedOldName || "");
  const newName = (prompt(ui("أدخل الاسم الجديد للفرع الرئيسي:", "Enter new main branch name:"), oldName) || "").trim();
  if (!newName || newName === oldName) return;
  setLoading(true);
  try {
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), { mainBranchName: newName, updatedAt: Date.now() }));
    state.meta = { ...(state.meta || {}), mainBranchName: newName };
    await writeAuditLog("main_branch_rename", newName, `${oldName} -> ${newName}`);
    showToast(t("savedToast"), "success");
    window.openBranchesModal();
    window.renderApp();
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.addBranch = async function(e) {
  e.preventDefault();
  if (!can("canManageSettings")) return;
  const name = (document.getElementById("new-branch-name")?.value || "").trim();
  if (!name) return;
  setLoading(true);
  try {
    const newRef = push(ref(db, `commercial_stores/${state.storeId}/branches`));
    const branchObj = { id: newRef.key, name, createdAt: Date.now() };
    await withTimeout(set(newRef, branchObj));
    state.branches = { ...(state.branches || {}), [newRef.key]: branchObj };
    await writeAuditLog("branch_add", name, newRef.key);
    showToast(t("savedToast"), "success");
    window.openBranchesModal();
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.openBranchStaff = function(branchId) {
  window.setBranchFilter(branchId || "");
  state.activeTab = "staff";
  closeModal({ forceAll: true });
  window.renderApp();
};

window.renameBranch = async function(branchId, encodedOldName = "") {
  if (!can("canManageSettings")) return showToast(t("noPermission"), "error");
  const oldName = decodeURIComponent(encodedOldName || "");
  const newName = (prompt(ui("أدخل الاسم الجديد للفرع:", "Enter new branch name:"), oldName) || "").trim();
  if (!newName || newName === oldName) return;
  setLoading(true);
  try {
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/branches/${branchId}`), { name: newName, updatedAt: Date.now() }));
    if (state.branches?.[branchId]) state.branches[branchId] = { ...state.branches[branchId], name: newName };
    await writeAuditLog("branch_rename", newName, `${oldName} -> ${newName}`);
    showToast(t("savedToast"), "success");
    window.openBranchesModal();
    window.renderApp();
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.deleteBranch = async function(branchId, encodedBranchName = "") {
  if (!can("canManageSettings")) return showToast(t("noPermission"), "error");
  const branchName = decodeURIComponent(encodedBranchName || branchId);
  if (!confirm(ui(`هل تريد حذف "${branchName}"؟ سيتم نقل موظفي هذا الفرع إلى (${getMainBranchName()}).`, `Delete "${branchName}"? Staff will move to main branch.`))) return;
  setLoading(true);
  try {
    const memberOps = Object.values(state.members || {})
      .filter(m => (m.branchId || "") === branchId)
      .map(m => update(ref(db, `commercial_stores/${state.storeId}/members/${m.uid}`), { branchId: "" }));
    await withTimeout(Promise.all([
      ...memberOps,
      remove(ref(db, `commercial_stores/${state.storeId}/branches/${branchId}`))
    ]));
    const nextBranches = { ...(state.branches || {}) };
    delete nextBranches[branchId];
    state.branches = nextBranches;
    if (state.selectedBranchFilter === branchId) window.setBranchFilter("all");
    await writeAuditLog("branch_delete", branchName, branchId);
    showToast(t("deletedToast"), "info");
    window.openBranchesModal();
    window.renderApp();
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.exportStoreBackupJson = () => { if (!can("canManageSettings")) return; const url = URL.createObjectURL(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), storeId: state.storeId, meta: state.meta, branches: state.branches, inventory: state.inventory, tasks: state.tasks, leaveRequests: state.leaveRequests, logs: state.logs, auditLogs: state.auditLogs }, null, 2)], { type: "application/json" })); const a = document.createElement("a"); a.href = url; a.download = `backup_${state.storeId}.json`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url); showToast(t("savedToast"), "success"); };
window.importStoreBackupJson = async file => { if (!can("canManageSettings") || !file) return; try { const parsed = JSON.parse(await file.text()); setLoading(true, ui("جاري استعادة النسخة الاحتياطية...", "Restoring backup...")); if (parsed.inventory) await set(ref(db, `commercial_stores/${state.storeId}/inventory`), parsed.inventory); if (parsed.tasks) await set(ref(db, `commercial_stores/${state.storeId}/tasks`), parsed.tasks); await writeAuditLog("backup_restore", state.storeId, file.name); showToast(t("savedToast"), "success"); } catch (err) { showToast(formatErr(err, ui("ملف JSON غير صالح", "Invalid JSON")), "error"); } finally { setLoading(false); } };
window.enableBrowserNotifications = async () => { if (!("Notification" in window)) return showToast(ui("المتصفح لا يدعم الإشعارات", "Notifications not supported"), "error"); if ((await Notification.requestPermission()) !== "granted") return showToast(t("noPermission"), "error"); await update(ref(db, `commercial_stores/${state.storeId}/meta`), { notificationsEnabled: true }); showToast(t("savedToast"), "success"); window.renderApp(); };

window.openAddStaffModal = () => {
  if (!can("canManageStaff")) return showToast(t("noPermission"), "error");
  if (getStaffCount() >= getStaffLimitByPlan(state.meta || {})) return showToast(ui("تم الوصول للحد الأقصى للموظفين", "Staff limit reached"), "error");
  const isAr = isArLang();
  const defaultBranchId = isStoreOwner() && state.selectedBranchFilter && state.selectedBranchFilter !== "all"
    ? state.selectedBranchFilter
    : getMyBranchId();
  const branchSelectHtml = isStoreOwner()
    ? `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الفرع" : "Branch"}</label><select id="staff-branch-id" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">${getBranchOptionsHtml(defaultBranchId, false, isAr)}</select></div>`
    : `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الفرع" : "Branch"}</label><div class="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-700">${escapeSupportHtml(getBranchName(getMyBranchId()))}</div></div>`;
  const roleSelectHtml = isStoreOwner()
    ? `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الدور" : "Role"}</label><select id="staff-role" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="staff">${isAr ? "موظف" : "Staff"}</option><option value="branch_manager">${isAr ? "مدير فرع" : "Branch Manager"}</option></select></div>`
    : `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الدور" : "Role"}</label><div class="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-700">${isAr ? "موظف" : "Staff"}</div></div>`;
  openModal(t("addStaff"), `<form onsubmit="createStaffAccount(event)" class="space-y-3 text-xs"><input type="text" id="staff-name" required placeholder="${t("ownerNameLabel")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><input type="text" id="staff-job-title" placeholder="${t("jobTitlePlaceholder")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><div class="grid grid-cols-2 gap-2.5">${branchSelectHtml}${roleSelectHtml}</div><input type="email" id="staff-email" required placeholder="staff@store.com" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><input type="password" id="staff-password" required minlength="6" placeholder="${t("passwordLabel")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><div class="grid grid-cols-2 gap-2.5"><select id="staff-pay-type" class="px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="fixed">${t("payFixed")}</option><option value="hourly">${t("payHourly")}</option></select><input type="number" step="0.01" id="staff-pay-rate" value="0" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>${renderStaffShiftInputs("staff", "add-staff", null, isAr)}${renderStaffOffDaysControls("add-staff", null, isAr)}${renderPermissionsEditorHtml("staff", buildPermissionsPreset("basic", false))}<button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">${t("saveBtn")}</button></form>`);
};
window.createStaffAccount = async e => {
  e.preventDefault(); if (!can("canManageStaff")) return;
  const name = document.getElementById("staff-name").value.trim(), jobTitle = document.getElementById("staff-job-title").value.trim() || t("staffRole"), email = document.getElementById("staff-email").value.trim(), permissions = readPermissionsFromEditor("staff");
  const branchId = isStoreOwner() ? (document.getElementById("staff-branch-id")?.value || "") : getMyBranchId();
  const role = isStoreOwner() && document.getElementById("staff-role")?.value === "branch_manager" ? "branch_manager" : "staff";
  const finalPerms = role === "branch_manager" ? buildPermissionsPreset("supervisor", false) : permissions;
  const shiftStart = document.getElementById("staff-shift-start")?.value || "09:00";
  const shiftEnd = document.getElementById("staff-shift-end")?.value || "17:00";
  const { offDayMode, weeklyOffDays, payOffDays, earlyLeavePolicy, hireDate, leaveConfig } = readStaffOffDaysFromForm("add-staff", null);
  const now = Date.now();
  setLoading(true, ui("جاري إنشاء حساب الموظف...", "Creating account..."));
  try {
    const cred = await withTimeout(createUserWithEmailAndPassword(secondaryAuth, email, document.getElementById("staff-password").value), 25000);
    await withTimeout(set(ref(db, `commercial_stores/${state.storeId}/members/${cred.user.uid}`), { uid: cred.user.uid, name, jobTitle, email, role, branchId, hireDate, status: "active", canAccessInventory: Boolean(finalPerms.canManageInventory), permissions: finalPerms, payType: document.getElementById("staff-pay-type").value === "hourly" ? "hourly" : "fixed", payRate: Number(document.getElementById("staff-pay-rate").value || 0), shiftStart, shiftEnd, graceMinutes: Math.max(0, Number(document.getElementById("staff-grace-min")?.value ?? 10)), offDayMode, weeklyOffDays, payOffDays, earlyLeavePolicy, leaveConfig, createdAt: now }), 25000);
    await signOut(secondaryAuth); await writeAuditLog("staff_add", name, `${role} • ${getBranchName(branchId)}`); closeModal({ forceAll: true }); showToast(t("savedToast"), "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};
window.openEditStaffModal = uid => {
  if (!can("canManageStaff")) return showToast(t("noPermission"), "error");
  const m = state.members?.[uid]; if (!m || m.role === "owner") return;
  if (isBranchManager() && (m.branchId || "") !== getMyBranchId()) return showToast(t("noPermission"), "error");
  const perms = normalizeMemberPermissions(m), isAr = isArLang();
  const branchSelectHtml = isStoreOwner()
    ? `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الفرع" : "Branch"}</label><select id="edit-staff-branch-id" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">${getBranchOptionsHtml(m.branchId || "", false, isAr)}</select></div>`
    : `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الفرع" : "Branch"}</label><div class="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-700">${escapeSupportHtml(getBranchName(m.branchId || getMyBranchId()))}</div></div>`;
  const roleSelectHtml = isStoreOwner()
    ? `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الدور" : "Role"}</label><select id="edit-staff-role" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="staff" ${m.role !== "branch_manager" ? "selected" : ""}>${isAr ? "موظف" : "Staff"}</option><option value="branch_manager" ${m.role === "branch_manager" ? "selected" : ""}>${isAr ? "مدير فرع" : "Branch Manager"}</option></select></div>`
    : `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الدور" : "Role"}</label><div class="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-700">${m.role === "branch_manager" ? (isAr ? "مدير فرع" : "Branch Manager") : (isAr ? "موظف" : "Staff")}</div></div>`;
  openModal(`${t("editTask")} — ${m.name}`, `<form onsubmit="saveStaffEdit(event, '${uid}')" class="space-y-3 text-xs"><input type="text" id="edit-staff-name" value="${(m.name || "").replace(/"/g, "&quot;")}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><input type="text" id="edit-staff-job-title" value="${(m.jobTitle || "").replace(/"/g, "&quot;")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><div class="grid grid-cols-2 gap-2.5">${branchSelectHtml}${roleSelectHtml}</div><div class="grid grid-cols-2 gap-2.5"><select id="edit-staff-pay-type" class="px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="fixed" ${m.payType !== "hourly" ? "selected" : ""}>${t("payFixed")}</option><option value="hourly" ${m.payType === "hourly" ? "selected" : ""}>${t("payHourly")}</option></select><input type="number" step="0.01" id="edit-staff-pay-rate" value="${Number(m.payRate || 0)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>${renderStaffShiftInputs("edit-staff", "edit-staff", m, isAr)}${renderStaffOffDaysControls("edit-staff", m, isAr)}${renderPermissionsEditorHtml("edit-staff", perms)}<button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">${t("saveBtn")}</button></form>`);
};
window.saveStaffEdit = async (e, uid) => {
  e.preventDefault(); if (!can("canManageStaff")) return;
  const m = state.members?.[uid]; if (!m || m.role === "owner") return;
  if (isBranchManager() && (m.branchId || "") !== getMyBranchId()) return showToast(t("noPermission"), "error");
  const name = document.getElementById("edit-staff-name").value.trim(), jobTitle = document.getElementById("edit-staff-job-title").value.trim(), permissions = readPermissionsFromEditor("edit-staff");
  const branchId = isStoreOwner() ? (document.getElementById("edit-staff-branch-id")?.value || "") : (m.branchId || getMyBranchId());
  const role = isStoreOwner() && document.getElementById("edit-staff-role")?.value === "branch_manager" ? "branch_manager" : "staff";
  const shiftStart = document.getElementById("edit-staff-shift-start")?.value || "09:00";
  const shiftEnd = document.getElementById("edit-staff-shift-end")?.value || "17:00";
  const { offDayMode, weeklyOffDays, payOffDays, earlyLeavePolicy, hireDate, leaveConfig, applyRolloverNow } = readStaffOffDaysFromForm("edit-staff", m);
  setLoading(true);
  try {
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), { name, jobTitle, role, branchId, hireDate, payType: document.getElementById("edit-staff-pay-type").value === "hourly" ? "hourly" : "fixed", payRate: Number(document.getElementById("edit-staff-pay-rate").value || 0), canAccessInventory: Boolean(permissions.canManageInventory), permissions, shiftStart, shiftEnd, graceMinutes: Math.max(0, Number(document.getElementById("edit-staff-grace-min")?.value ?? 10)), offDayMode, weeklyOffDays, payOffDays, earlyLeavePolicy, leaveConfig }));
    if (applyRolloverNow) {
      await push(ref(db, `commercial_stores/${state.storeId}/logs`), {
        type: "leave_rollover_manual",
        itemName: name,
        user: state.profile?.name || "",
        note: `${leaveConfig.renewalAnchor} • ${hireDate} • carried: ${leaveConfig.yearlyCarriedOver}y / ${leaveConfig.monthlyCarriedOver}m`,
        ts: Date.now()
      });
    }
    await writeAuditLog("staff_edit", name, `${role} • ${getBranchName(branchId)}`); closeModal({ forceAll: true }); showToast(applyRolloverNow ? ui("تم حفظ التعديلات وتطبيق الترحيل", "Saved & rollover applied") : t("savedToast"), "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};
window.confirmDeleteAccount = () => { if (!isStoreOwner()) return; openModal(t("deleteAccount"), `<div class="space-y-4"><p class="text-xs text-rose-700 font-bold">${ui("سيتم حذف الحساب والبيانات نهائياً.", "Account and store data will be permanently deleted.")}</p><button type="button" onclick="executeDeleteAccount()" class="w-full py-3 rounded-2xl bg-rose-600 text-white font-bold text-sm">${t("deleteAccount")}</button></div>`); };
window.executeDeleteAccount = async () => { if (!isStoreOwner()) return; const user = auth.currentUser; if (!user) return; setLoading(true); try { detachListeners(); await withTimeout(remove(ref(db, `commercial_stores/${state.storeId}`)), 25000); await withTimeout(deleteUser(user), 25000); localStorage.removeItem("almudeer_store_id"); closeModal({ forceAll: true }); document.getElementById("app-shell").classList.add("hidden"); document.getElementById("auth-screen").classList.remove("hidden"); showToast(t("deletedToast"), "info"); } catch (err) { showToast(formatErr(err, ui("أعد تسجيل الدخول ثم حاول", "Please re-authenticate and retry")), "error"); } finally { setLoading(false); } };

function renderApp() {
  const ownerStore = isStoreOwner(), mgrMode = hasManagerAccess(), canManageInv = can("canManageInventory"), canViewInv = hasInventoryAccess(), canViewTimesheets = can("canViewTimesheets"), canManageStaff = can("canManageStaff"), canViewPayroll = can("canViewPayroll"), canViewLogs = can("canViewLogs"), canManageCfg = can("canManageSettings");
  document.getElementById("header-store-name").textContent = state.meta?.storeName || state.storeId;
  document.getElementById("header-store-id").textContent = state.storeId;
  document.getElementById("header-role-badge").textContent = ownerStore ? t("ownerRole") : (isBranchManager() ? `${ui("مدير فرع", "Branch Mgr")} • ${getBranchName(getMyBranchId())}` : (mgrMode ? t("managerAccessRole") : t("staffRole")));
  syncDrawerPermissions();
  const navItems = mgrMode
    ? [{ id: "overview", label: t("navOverview"), icon: "layout-dashboard" }, ...(canViewInv ? [{ id: "inventory", label: t("navInventory"), icon: "boxes" }] : []), ...(canViewTimesheets ? [{ id: "timesheets", label: t("navTimesheets"), icon: "clock" }] : []), ...(canManageStaff || canViewPayroll ? [{ id: "staff", label: t("navStaff"), icon: "users" }] : [])]
    : [{ id: "shift", label: t("navShift"), icon: "clock" }, ...(canViewInv ? [{ id: "inventory", label: t("navInventory"), icon: "boxes" }] : []), { id: "leaves", label: ui("إجازاتي", "Leaves"), icon: "calendar-off" }, { id: "tasks", label: t("navTasks"), icon: "check-square" }];
  document.getElementById("bottom-nav-items").innerHTML = navItems.map(n => `<button type="button" onclick="switchTab('${n.id}')" class="flex flex-col items-center gap-0.5 py-1.5 px-3 rounded-2xl text-[11px] font-bold transition ${state.activeTab === n.id ? "text-indigo-600 bg-indigo-50" : "text-slate-500"}"><i data-lucide="${n.icon}" class="w-4 h-4"></i><span>${n.label}</span></button>`).join("");
  const main = document.getElementById("main-content");
  if (state.activeTab === "overview") main.innerHTML = mgrMode ? renderOwnerOverview() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "inventory") main.innerHTML = canViewInv ? inventoryMod.renderInventorySection(canManageInv) : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "timesheets") main.innerHTML = canViewTimesheets ? attendanceMod.renderTimesheetsTabOwner() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "staff") main.innerHTML = (canManageStaff || canViewPayroll) ? renderStaffAndTasksOwner() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "logs") main.innerHTML = canViewLogs ? renderLogsSection() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "subscriptions") main.innerHTML = ownerStore ? renderSubscriptionsSection() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "settings") main.innerHTML = renderSettingsSection(canManageCfg);
  else if (state.activeTab === "shift") main.innerHTML = ownerStore ? renderOwnerOverview() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "leaves") main.innerHTML = ownerStore ? renderOwnerOverview() : attendanceMod.renderEmployeeLeavesTab();
  else if (state.activeTab === "tasks") main.innerHTML = `<div id="tasks-host">${tasksLeaveMod.renderTasksSection(mgrMode)}</div>`;
  const strip = document.getElementById("last-7-days-strip"); if (strip && shiftStripScrollLeft > 0) strip.scrollLeft = shiftStripScrollLeft;
  lucide.createIcons();
}
window.renderApp = renderApp;

setInterval(() => { if (!state.profile || isStoreOwner()) return; if (state.activeTab === "shift" && Date.now() > shiftUserInteractingUntil) attendanceMod.syncShiftTimerOnly(); }, 1000);
populateCurrencies(); setLanguage(state.lang);
onAuthStateChanged(auth, async user => {
  state.user = user || null;
  if (user && state.storeId) {
    try { await bootWorkspace(user.uid, state.storeId); }
    catch (err) {
      document.getElementById("auth-screen")?.classList.remove("hidden");
      showToast(formatErr(err), "error");
    }
  }
});
