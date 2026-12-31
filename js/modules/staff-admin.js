import { ref, set, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { createUserWithEmailAndPassword, sendPasswordResetEmail, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { normalizeOffDaysList, formatStoreOffDaysLabel } from "./branches.js";
import { policyMeta } from "../tasks-leave.js";
import { getDateKeyFromTs, getStoreTimeZone } from "../attendance.js";

const OFF_DAY_NAMES_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const OFF_DAY_NAMES_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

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

function wrapAccordionSection(id, title, subtitle, bodyHtml, openByDefault = false) {
  return `
    <div class="rounded-2xl bg-slate-50 border border-slate-200 overflow-hidden">
      <button type="button" onclick="toggleStaffAccordion('${id}')" class="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-start hover:bg-slate-100/70 transition">
        <div class="min-w-0">
          <p class="text-xs font-extrabold text-slate-900">${title}</p>
          ${subtitle ? `<p class="text-[10px] text-slate-500 truncate">${subtitle}</p>` : ""}
        </div>
        <span id="${id}-arrow" class="text-xs font-mono font-bold text-slate-500 shrink-0">${openByDefault ? "−" : "+"}</span>
      </button>
      <div id="${id}-body" class="${openByDefault ? "" : "hidden"} px-3 pb-3 pt-1 border-t border-slate-200/70 space-y-2.5 text-xs">
        ${bodyHtml}
      </div>
    </div>
  `;
}

export function createStaffAdminModule(ctx) {
  const {
    db, secondaryAuth, state, t, ui, isArLang, isStoreOwner, isBranchManager,
    can, escapeSupportHtml, getBranchName, getBranchOptionsHtml, getMyBranchId,
    getStaffLimitByPlan, getStaffCount, permissionKeys, buildPermissionsPreset,
    normalizeMemberPermissions, normalizeLeaveConfig, getLeaveInfo,
    withTimeout, formatErr, setLoading, showToast, writeAuditLog, openModal, closeModal
  } = ctx;

  function getCurrentUid() {
    return state.authUser?.uid || state.currentUser?.uid || ctx.auth?.currentUser?.uid || "";
  }

  function isSelfAccount(uid) {
    const cur = getCurrentUid();
    return Boolean(cur && uid && String(cur) === String(uid));
  }

  function canAssignFullManager() {
    return Boolean(isStoreOwner());
  }

  function renderStaffShiftInputs(prefix = "staff", offPrefix = "staff", member = null, isAr = true) {
    const startId = `${prefix}-shift-start`;
    const endId = `${prefix}-shift-end`;
    const startVal = member?.shiftStart || "09:00";
    const endVal = member?.shiftEnd || "17:00";
    const shiftHours = computeShiftDurationHours(startVal, endVal);
    const syncCall = `syncStaffShiftPolicyLabel('${prefix}', '${offPrefix}')`;

    return `
      <div class="space-y-2.5 text-xs overflow-hidden">
        <div class="flex items-center justify-between gap-2">
          <span class="font-extrabold text-slate-800">${isAr ? "مواعيد الدوام" : "Shift hours"}</span>
          <span id="${prefix}-shift-hours-badge" class="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full shrink-0" dir="ltr">${shiftHours}h</span>
        </div>
        <div class="space-y-2">
          <div class="min-w-0"><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "بداية الدوام" : "Shift start"}</label><input type="time" id="${startId}" value="${startVal}" oninput="${syncCall}" onchange="${syncCall}" onblur="${syncCall}" class="block w-full max-w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-sm appearance-none" dir="ltr" /></div>
          <div class="min-w-0"><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "نهاية الدوام" : "Shift end"}</label><input type="time" id="${endId}" value="${endVal}" oninput="${syncCall}" onchange="${syncCall}" onblur="${syncCall}" class="block w-full max-w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-sm appearance-none" dir="ltr" /></div>
        </div>
      </div>
    `;
  }

  function renderOffDaysOnlyHtml(prefix = "staff", member = null, isAr = true) {
    const mode = member?.offDayMode || "inherit";
    const selectedDays = new Set(normalizeOffDaysList(member?.weeklyOffDays));
    const payOff = member?.payOffDays !== false;
    const dayNames = isAr ? OFF_DAY_NAMES_AR : OFF_DAY_NAMES_EN;
    const storeOffLabel = formatStoreOffDaysLabel(state.meta?.weeklyOffDays ?? [5], isAr);

    return `
      <div class="space-y-2.5 text-xs">
        <div class="grid grid-cols-2 gap-2">
          <div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "نظام العطلة الأسبوعية" : "Weekly off-day rule"}</label><select id="${prefix}-off-mode" onchange="toggleStaffOffDaysBox('${prefix}')" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="inherit" ${mode === "inherit" ? "selected" : ""}>${isAr ? "يتبع عطلة الإدارة" : "Inherit store off days"}</option><option value="none" ${mode === "none" ? "selected" : ""}>${isAr ? "بدون عطل أسبوعية" : "No weekly off days"}</option><option value="custom" ${mode === "custom" ? "selected" : ""}>${isAr ? "أيام عطلة خاصة" : "Custom off days"}</option></select></div>
          <div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "أجر العطلة" : "Off-day pay"}</label><select id="${prefix}-pay-off" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="1" ${payOff ? "selected" : ""}>${isAr ? "أجر العطلة: مدفوع" : "Off days: Paid"}</option><option value="0" ${!payOff ? "selected" : ""}>${isAr ? "أجر العطلة: غير مدفوع" : "Off days: Unpaid"}</option></select></div>
        </div>
        <p class="text-[10px] leading-relaxed text-slate-500">${isAr ? "مدفوعة: العطلة بتنحسب بأجرها. غير مدفوعة: بتنخصم من رصيد الإجازات، وإذا خلص الرصيد بتكون بدون أجر." : "Paid: off days are paid. Unpaid: they use the leave balance, then go unpaid."}</p>
        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-indigo-50/70 border border-indigo-100 text-[11px]">
          <span class="text-slate-700">${isAr ? "عطلة الإدارة الحالية:" : "Current admin off days:"} <b class="text-indigo-900">${escapeSupportHtml(storeOffLabel)}</b></span>
          ${isStoreOwner() && can("canManageSettings") ? `<button type="button" onclick="openStoreOffDaysModal('${prefix}')" class="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 font-bold shrink-0">${isAr ? "تعديل" : "Edit"}</button>` : ""}
        </div>
        <div id="${prefix}-off-days-box" class="${mode === "custom" ? "" : "hidden"} space-y-1.5 pt-1">
          <span class="block text-[11px] font-bold text-slate-600">${isAr ? "اختر أيام العطلة الخاصة بالموظف:" : "Select custom off days:"}</span>
          <div class="grid grid-cols-4 gap-1.5">${dayNames.map((label, idx) => `<label class="flex items-center gap-1.5 p-1.5 rounded-lg bg-white border border-slate-200 font-bold cursor-pointer"><input type="checkbox" class="${prefix}-off-day-cb w-3.5 h-3.5 accent-indigo-600" value="${idx}" ${selectedDays.has(idx) ? "checked" : ""} /><span>${label}</span></label>`).join("")}</div>
        </div>
      </div>
    `;
  }

  // خصم التأخير الخاص بالموظف
  function renderLateHtml(prefix = "staff", member = null, isAr = true) {
    const cfg = (member?.lateDeduction || state.meta?.lateDeduction) || {};
    const grace = Number(member?.lateDeduction ? member.graceMinutes ?? 10 : (cfg.enabled ? cfg.graceMinutes : member?.graceMinutes) ?? 10);
    const label = "block text-[10px] font-bold text-slate-600 mb-1", field = "w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-bold";
    const select = (name, title, value, options, extra = "") => `<div ${extra}><label class="${label}">${title}</label><select id="${prefix}-late-${name}" onchange="syncLateForm('${prefix}')" class="${field}">${options.map(([v, text]) => `<option value="${v}" ${String(value) === String(v) ? "selected" : ""}>${text}</option>`).join("")}</select></div>`;
    const source = cfg.source || "salary", method = cfg.method || "actual";
    const hide = show => (show ? "" : 'class="hidden"');
    const graceHtml = `<div><label class="${label}">${isAr ? "سماح التأخير (دقيقة)" : "Grace period (min)"}</label><input type="number" min="0" max="180" id="${prefix}-grace-min" value="${grace}" class="${field} font-mono" dir="ltr" /></div>`;
    if (!isStoreOwner()) return `<div class="space-y-2.5 text-xs">${graceHtml}</div>`;
    return `
      <div class="space-y-2.5 text-xs">
        ${graceHtml}
        <label class="flex items-center justify-between p-3 rounded-xl bg-white border border-slate-200 font-bold"><span>${isAr ? "خصم على التأخير" : "Deduct for lateness"}</span><input type="checkbox" id="${prefix}-late-enabled" ${cfg.enabled ? "checked" : ""} onchange="syncLateForm('${prefix}')" class="w-5 h-5 accent-indigo-600" /></label>
        <div id="${prefix}-late-options" class="space-y-2.5 ${cfg.enabled ? "" : "hidden"}">
          ${select("source", isAr ? "من وين ينخصم" : "Deduct from", source, [["salary", isAr ? "الراتب" : "Salary"], ["annual", isAr ? "الإجازة السنوية" : "Annual leave"], ["monthly", isAr ? "الإجازة الشهرية" : "Monthly leave"], ["balance", isAr ? "رصيد الموظف (حسب نوعه)" : "Employee's own leave type"]])}
          ${select("fallback", isAr ? "إذا خلص الرصيد (وما كان مسموح بالسالب)" : "When balance runs out", cfg.fallback || "salary", [["salary", isAr ? "الباقي من الراتب" : "Take the rest from salary"], ["none", isAr ? "ما ينخصم إشي" : "No deduction"]], `data-late="leave" ${hide(source !== "salary")}`)}
          ${select("method", isAr ? "كيف تنحسب المدة" : "How much", method, [["actual", isAr ? "دقايق التأخير بالزبط" : "Exact minutes late"], ["round", isAr ? "تقريب لأعلى" : "Round up"], ["fixed", isAr ? "قيمة ثابتة لكل مرة" : "Fixed per lateness"]])}
          ${select("round", isAr ? "التقريب لأقرب" : "Round up to", cfg.roundMinutes || 30, [[15, isAr ? "ربع ساعة" : "15 min"], [30, isAr ? "نص ساعة" : "30 min"], [60, isAr ? "ساعة" : "1 hour"]], `data-late="round" ${hide(method === "round")}`)}
          ${select("fixed", isAr ? "كل تأخير بيساوي" : "Each lateness counts as", cfg.fixedDays || 0.25, [[0.25, isAr ? "ربع يوم" : "Quarter day"], [0.5, isAr ? "نص يوم" : "Half day"], [1, isAr ? "يوم كامل" : "Full day"]], `data-late="fixed" ${hide(method === "fixed")}`)}
          ${select("multiplier", isAr ? "مضاعفة الخصم" : "Multiplier", cfg.multiplier || 1, [[1, isAr ? "بدون مضاعفة" : "None"], [1.5, "×1.5"], [2, "×2"]])}
          <div><label class="${label}">${isAr ? "مرات تأخير بالشهر بدون خصم" : "Free late arrivals per month"}</label><input type="number" id="${prefix}-late-free" min="0" max="31" value="${cfg.freePerMonth || 0}" class="${field} font-mono" dir="ltr" /></div>
          <p class="p-2.5 rounded-xl bg-amber-50 text-amber-900 text-[10px] leading-relaxed">${isAr ? "إذا تعدّى السماح بتنحسب الدقايق من بداية الدوام. بينحسب من يوم التشغيل وطالع، وصاحب الأجر بالساعة ما عليه خصم إضافي." : "Past the grace period, minutes count from shift start. Applies from the day you turn it on; hourly employees get no extra deduction."}${cfg.enabled && cfg.since ? ` <span dir="ltr">(${cfg.since})</span>` : ""}</p>
        </div>
      </div>
    `;
  }

  // يقرأ إعدادات الخصم (للمالك فقط)
  function readDeductionsFromForm(prefix, prevMember = null) {
    const toggle = document.getElementById(`${prefix}-late-enabled`);
    if (!isStoreOwner() || !toggle) return {};
    const val = name => document.getElementById(`${prefix}-late-${name}`)?.value;
    const old = (prevMember?.lateDeduction || state.meta?.lateDeduction) || {}, enabled = toggle.checked;
    const clamp = (n, max) => (Number.isFinite(n) ? Math.min(max, Math.max(0, Math.round(n))) : 0);
    const lateDeduction = {
      enabled, since: enabled ? (old.enabled && old.since ? old.since : getDateKeyFromTs(Date.now(), getStoreTimeZone(state.meta))) : null,
      graceMinutes: clamp(parseFloat(document.getElementById(`${prefix}-grace-min`)?.value ?? 10), 180), freePerMonth: clamp(parseFloat(val("free")), 31),
      source: val("source"), fallback: val("fallback"), method: val("method"),
      roundMinutes: Number(val("round")), fixedDays: Number(val("fixed")), multiplier: Number(val("multiplier"))
    };
    return { lateDeduction, leaveOverdraft: document.getElementById(`${prefix}-overdraft`)?.value === "negative" };
  }

  function lateSummary(member, isAr) {
    const cfg = (member?.lateDeduction || state.meta?.lateDeduction) || {};
    if (!cfg.enabled) return isAr ? "متوقف" : "Off";
    const from = { salary: isAr ? "الراتب" : "salary", annual: isAr ? "الإجازة السنوية" : "annual leave", monthly: isAr ? "الإجازة الشهرية" : "monthly leave", balance: isAr ? "رصيد الإجازات" : "leave balance" }[cfg.source || "salary"];
    return isAr ? `شغّال • من ${from}` : `On • from ${from}`;
  }

  function renderLeavesBalanceHtml(prefix = "staff", member = null, isAr = true) {
    const cfg = normalizeLeaveConfig(member || {}, state.meta || {});
    const leave = getLeaveInfo(member || {}, state.meta || {});
    const overdraft = Boolean(policyMeta(member || {}, state.meta).leaveOverdraft);
    const early = member?.earlyLeavePolicy === "half_day" ? "half_day" : "proportional";
    const shiftHours = computeShiftDurationHours(member?.shiftStart || "09:00", member?.shiftEnd || "17:00");
    const label = "block text-[10px] font-bold text-slate-600 mb-1", field = "w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-bold";
    return `
      <div class="space-y-2.5 text-xs">
        <div class="grid grid-cols-3 gap-2">
          <div><label class="${label}">${isAr ? "رصيد شهري (يوم)" : "Monthly days"}</label><input type="number" step="0.5" min="0" id="${prefix}-leave-monthly" value="${cfg.monthlyAllowance}" class="${field} font-mono" dir="ltr" /></div>
          <div><label class="${label}">${isAr ? "رصيد سنوي (يوم)" : "Annual days"}</label><input type="number" step="0.5" min="0" id="${prefix}-leave-annual" value="${cfg.annualAllowance}" class="${field} font-mono" dir="ltr" /></div>
          <div><label class="${label}">${isAr ? "المستخدم (تلقائي)" : "Used (auto)"}</label><div id="${prefix}-leave-used-display" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 font-mono" dir="ltr">${Number(leave.used ?? 0).toFixed(2)}</div></div>
        </div>
        ${isStoreOwner() ? `<div><label class="${label}">${isAr ? "لما يخلص الرصيد" : "When balance runs out"}</label><select id="${prefix}-overdraft" class="${field}"><option value="salary" ${overdraft ? "" : "selected"}>${isAr ? "يخصم من الراتب" : "Deduct from salary"}</option><option value="negative" ${overdraft ? "selected" : ""}>${isAr ? "الرصيد ينزل للسالب" : "Balance goes negative"}</option></select></div>` : ""}
        <div><label class="${label}">${isAr ? "المغادرة المبكرة بتنحسب" : "Early leave counts as"}</label><select id="${prefix}-early-leave-policy" class="${field}"><option value="proportional" ${early === "proportional" ? "selected" : ""}>${isAr ? `نسبة وتناسب (حسب الساعات الناقصة من ${shiftHours}h)` : `Proportional (${shiftHours}h shift)`}</option><option value="half_day" ${early === "half_day" ? "selected" : ""}>${isAr ? "نصف يوم ثابت (0.5 يوم)" : "Fixed half day (0.5)"}</option></select></div>
        <p class="text-[10px] leading-relaxed text-slate-500">${isAr ? "الإجازة المقبولة والمغادرة المبكرة بينخصموا من الرصيد أول." : "Approved leave and early leave use the balance first."}</p>
      </div>
    `;
  }

  function renderRolloverHtml(prefix = "staff", member = null, isAr = true) {
    const cfg = normalizeLeaveConfig(member || {}, state.meta || {});
    const showHireDate = cfg.renewalAnchor === "hire_date" || cfg.monthlyAnchorMode === "hire_day";
    const syncCall = `syncHireDateVisibility('${prefix}')`;

    return `
      <div class="space-y-2.5 text-xs">
        <div class="grid grid-cols-2 gap-2">
          <div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "مرجع التجديد السنوي" : "Annual renewal"}</label><select id="${prefix}-renewal-anchor" onchange="${syncCall}" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-bold text-[11px]"><option value="calendar_year" ${cfg.renewalAnchor === "calendar_year" ? "selected" : ""}>${isAr ? "بداية السنة" : "Calendar year"}</option><option value="hire_date" ${cfg.renewalAnchor === "hire_date" ? "selected" : ""}>${isAr ? "من تاريخ التعيين" : "From hire date"}</option></select></div>
          <div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "مرجع التجديد الشهري" : "Monthly renewal"}</label><select id="${prefix}-monthly-anchor" onchange="${syncCall}" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-bold text-[11px]"><option value="calendar_month" ${cfg.monthlyAnchorMode === "calendar_month" ? "selected" : ""}>${isAr ? "بداية كل شهر" : "Monthly"}</option><option value="hire_day" ${cfg.monthlyAnchorMode === "hire_day" ? "selected" : ""}>${isAr ? "حسب يوم التعيين" : "Hire day"}</option></select></div>
        </div>

        <div id="${prefix}-hire-date-box" class="${showHireDate ? "" : "hidden"}">
          <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "تاريخ التعيين" : "Hire date"}</label>
          <input type="date" id="${prefix}-hire-date" value="${escapeSupportHtml(cfg.hireDate)}" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-[11px]" dir="ltr" />
        </div>

        <div class="p-2.5 rounded-xl bg-white border border-slate-200 space-y-2">
          <p class="text-[10px] font-extrabold text-slate-800">${isAr ? "الترحيل التلقائي للرصيد المتبقي" : "Automatic Carryover / Rollover"}</p>
          <div class="grid grid-cols-2 gap-2">
            <label class="flex items-center justify-between gap-1.5 p-1.5 rounded-lg bg-slate-50 border border-slate-200 font-bold cursor-pointer">
              <span class="text-[10px]">${isAr ? "ترحيل السنوي" : "Rollover yearly"}</span>
              <input type="checkbox" id="${prefix}-rollover-yearly" ${cfg.rolloverYearly !== false ? "checked" : ""} class="w-3.5 h-3.5 accent-indigo-600" />
            </label>
            <label class="flex items-center justify-between gap-1.5 p-1.5 rounded-lg bg-slate-50 border border-slate-200 font-bold cursor-pointer">
              <span class="text-[10px]">${isAr ? "ترحيل الشهري" : "Rollover monthly"}</span>
              <input type="checkbox" id="${prefix}-rollover-monthly" ${cfg.rolloverMonthly !== false ? "checked" : ""} class="w-3.5 h-3.5 accent-indigo-600" />
            </label>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "سقف ترحيل سنوي (اختياري)" : "Yearly cap (optional)"}</label>
              <input type="number" step="0.5" min="0" id="${prefix}-yearly-cap" value="${cfg.yearlyRolloverCap ?? ""}" placeholder="∞" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-[11px]" dir="ltr" />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "سقف ترحيل شهري (اختياري)" : "Monthly cap (optional)"}</label>
              <input type="number" step="0.5" min="0" id="${prefix}-monthly-cap" value="${cfg.monthlyRolloverCap ?? ""}" placeholder="∞" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-[11px]" dir="ltr" />
            </div>
          </div>
          ${member ? `
            <div class="flex items-center justify-between gap-2 pt-1 text-[10px] text-slate-500 font-mono">
              <span>${isAr ? `مرحّل سنوي: ${Number(cfg.yearlyCarriedOver || 0).toFixed(2)} • شهري: ${Number(cfg.monthlyCarriedOver || 0).toFixed(2)}` : `Carried Y: ${Number(cfg.yearlyCarriedOver || 0).toFixed(2)} • M: ${Number(cfg.monthlyCarriedOver || 0).toFixed(2)}`}</span>
              <label class="flex items-center gap-1.5 text-indigo-700 font-sans font-bold cursor-pointer">
                <input type="checkbox" id="${prefix}-apply-rollover-now" class="w-3.5 h-3.5 accent-indigo-600" />
                <span>${isAr ? "ترحيل الآن" : "Rollover now"}</span>
              </label>
            </div>
          ` : ""}
        </div>
      </div>
    `;
  }

  function parseOptionalCap(val) {
    if (val === "" || val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : null;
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
    const renewalAnchor = document.getElementById(`${prefix}-renewal-anchor`)?.value === "hire_date" ? "hire_date" : "calendar_year";
    const monthlyAnchorMode = document.getElementById(`${prefix}-monthly-anchor`)?.value === "hire_day" ? "hire_day" : "calendar_month";
    const rolloverYearly = document.getElementById(`${prefix}-rollover-yearly`)?.checked ?? true;
    const rolloverMonthly = document.getElementById(`${prefix}-rollover-monthly`)?.checked ?? true;
    const yearlyRolloverCap = parseOptionalCap(document.getElementById(`${prefix}-yearly-cap`)?.value);
    const monthlyRolloverCap = parseOptionalCap(document.getElementById(`${prefix}-monthly-cap`)?.value);
    const applyRolloverNow = Boolean(document.getElementById(`${prefix}-apply-rollover-now`)?.checked);
    const mode = annualAllowance > 0 && monthlyAllowance === 0 ? "annual" : "monthly";

    const leaveConfig = {
      ...prevCfg,
      mode,
      hireDate,
      renewalAnchor,
      monthlyAnchorMode,
      monthlyAllowance,
      annualAllowance,
      rolloverYearly,
      rolloverMonthly,
      yearlyRolloverCap,
      monthlyRolloverCap,
    };

    return { offDayMode, weeklyOffDays, payOffDays, earlyLeavePolicy, hireDate, leaveConfig, applyRolloverNow };
  }

  // الراتب للمالك والمدير العام والمحاسب فقط
  const canSeePay = () => isStoreOwner() || can("canViewPayroll");

  function renderPermissionsEditorHtml(prefix = "staff", currentPerms = {}) {
    if (!isStoreOwner()) return "";
    const isAr = isArLang(), p = currentPerms || {};
    const access = p.fullManagerView ? "general" : p._role === "branch_manager" ? "branch" : p.canViewPayroll ? "accountant" : "staff";
    const options = [["staff", isAr ? "موظف" : "Staff"], ["branch", isAr ? "مدير فرع" : "Branch Manager"], ["accountant", isAr ? "محاسب" : "Accountant"], ["general", isAr ? "مدير عام" : "General Manager"]];
    // شرح كل دور: true = بقدر، false = ما بقدر
    const info = {
      staff: [
        [true, "يبدأ وينهي دوامه ويشوف رزنامته", "Clocks in/out and sees own calendar"],
        [true, "يطلب إجازة ويشوف المهام", "Requests leave and sees tasks"],
        [true, "المخزون حسب مفتاح «يفتح المخزون»", "Inventory depends on the switch"],
        [false, "ما بشوف دوام أو رواتب غيره", "Cannot see others' time or pay"]
      ],
      branch: [
        [true, "يشوف موظفين فرعه ودوامهم ويعدل الدوام", "Sees and edits own branch attendance"],
        [true, "يضيف ويعدل موظفين فرعه", "Adds and edits branch staff"],
        [true, "يوافق على إجازات فرعه، والمهام، والمخزون", "Branch leave approval, tasks, inventory"],
        [false, "ما بشوف الرواتب ولا سجل الحركات", "No pay or activity logs"]
      ],
      accountant: [
        [true, "يشوف الدوام والرواتب ويصدّر CSV", "Sees timesheets and payroll, exports CSV"],
        [true, "يوافق على الإجازات ويدير المهام", "Approves leave and manages tasks"],
        [true, "المخزون حسب مفتاح «يفتح المخزون»", "Inventory depends on the switch"],
        [false, "ما بعدل أوقات الدوام ولا بيانات الموظفين", "Cannot edit attendance or staff"]
      ],
      general: [
        [true, "يشوف كل الفروع: الدوام والرواتب وسجل الحركات", "All branches: time, pay, logs"],
        [true, "يعدل الدوام ويضيف ويعدل الموظفين", "Edits attendance, adds and edits staff"],
        [true, "المخزون والمهام والإجازات", "Inventory, tasks, leave"],
        [false, "ما بغير الأدوار ولا الفروع ولا الاشتراك", "Cannot change roles, branches or subscription"]
      ]
    };
    const infoHtml = `<div id="${prefix}-role-info" class="p-3 rounded-xl border border-indigo-100 bg-indigo-50 text-[11px] font-bold leading-relaxed">${Object.entries(info).map(([v, rows]) => `<div data-r="${v}" class="space-y-1 ${v === access ? "" : "hidden"}">${rows.map(([ok, ar, en]) => `<p class="${ok ? "text-slate-700" : "text-rose-600"}">${ok ? "✓" : "✕"} ${isAr ? ar : en}</p>`).join("")}</div>`).join("")}</div>`;
    return `<div class="space-y-2.5 text-xs"><label class="block font-extrabold text-slate-800">${isAr ? "الدور" : "Role"}</label><select id="${prefix}-access" onchange="document.getElementById('${prefix}-inv-row').classList.toggle('hidden', this.value === 'general' || this.value === 'branch'); document.querySelectorAll('#${prefix}-role-info > div').forEach(d => d.classList.toggle('hidden', d.dataset.r !== this.value))" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">${options.map(([v, label]) => `<option value="${v}" ${v === access ? "selected" : ""}>${label}</option>`).join("")}</select><label id="${prefix}-inv-row" class="${access === "general" || access === "branch" ? "hidden " : ""}flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white font-bold"><span>${isAr ? "يفتح المخزون" : "Inventory access"}</span><input type="checkbox" id="${prefix}-inv" class="w-5 h-5" ${p.canManageInventory ? "checked" : ""} /></label>${infoHtml}</div>`;
  }

  function readPermissionsFromEditor(prefix = "staff") {
    const access = document.getElementById(`${prefix}-access`)?.value || "staff";
    const inventory = Boolean(document.getElementById(`${prefix}-inv`)?.checked);
    if (access === "general") return buildPermissionsPreset("full_manager", true);
    const perms = buildPermissionsPreset("basic", inventory);
    if (access === "branch") Object.assign(perms, { canViewTimesheets: true, canEditAttendance: true, canManageStaff: true, canManageInventory: true });
    if (access === "accountant") Object.assign(perms, { canViewTimesheets: true, canViewPayroll: true });
    return perms;
  }

  function registerWindowHandlers() {
    window.toggleStaffAccordion = function(id) {
      const body = document.getElementById(`${id}-body`);
      const arrow = document.getElementById(`${id}-arrow`);
      if (!body) return;
      const isHidden = body.classList.contains("hidden");
      body.classList.toggle("hidden", !isHidden);
      if (arrow) arrow.textContent = isHidden ? "−" : "+";
    };

    window.syncHireDateVisibility = function(prefix = "staff") {
      const yearlyAnchor = document.getElementById(`${prefix}-renewal-anchor`)?.value;
      const monthlyAnchor = document.getElementById(`${prefix}-monthly-anchor`)?.value;
      const box = document.getElementById(`${prefix}-hire-date-box`);
      if (!box) return;
      const shouldShow = yearlyAnchor === "hire_date" || monthlyAnchor === "hire_day";
      box.classList.toggle("hidden", !shouldShow);
    };

    window.syncLateForm = function(prefix = "staff") {
      const val = name => document.getElementById(`${prefix}-late-${name}`)?.value;
      const show = { leave: val("source") !== "salary", round: val("method") === "round", fixed: val("method") === "fixed" };
      const box = document.getElementById(`${prefix}-late-options`); if (!box) return;
      box.classList.toggle("hidden", !document.getElementById(`${prefix}-late-enabled`)?.checked);
      box.querySelectorAll("[data-late]").forEach(el => el.classList.toggle("hidden", !show[el.dataset.late]));
    };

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
      const propOpt = sel?.querySelector('option[value="proportional"]');
      if (propOpt) propOpt.textContent = isAr ? `نسبة وتناسب (حسب الساعات الناقصة من ${shiftHours}h)` : `Proportional (${shiftHours}h shift)`;
    };

    window.applyPermPreset = (prefix, preset) => {
      const effectivePreset = (preset === "full_manager" && !canAssignFullManager()) ? "supervisor" : preset;
      const p = buildPermissionsPreset(effectivePreset, effectivePreset !== "basic");
      if (!canAssignFullManager()) p.fullManagerView = false;
      permissionKeys.forEach(k => { const el = document.getElementById(`${prefix}-perm-${k}`); if (el) el.checked = Boolean(p[k]); });
    };
    window.onPermCheckboxChange = (prefix, key) => {
      if (key === "fullManagerView" && canAssignFullManager() && document.getElementById(`${prefix}-perm-fullManagerView`)?.checked) {
        window.applyPermPreset(prefix, "full_manager");
      }
    };

    window.openAddStaffModal = () => {
      if (!can("canManageStaff")) return showToast(t("noPermission"), "error");
      if (getStaffCount() >= getStaffLimitByPlan(state.meta || {})) return showToast(ui("تم الوصول للحد الأقصى للموظفين", "Staff limit reached"), "error");
      const isAr = isArLang();
      const jobTitlePh = t("jobTitleLabel");
      const defaultBranchId = isStoreOwner() && state.selectedBranchFilter && state.selectedBranchFilter !== "all" ? state.selectedBranchFilter : getMyBranchId();
      const branchSelectHtml = isStoreOwner()
        ? `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الفرع" : "Branch"}</label><select id="staff-branch-id" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">${getBranchOptionsHtml(defaultBranchId, false, isAr)}</select></div>`
        : `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الفرع" : "Branch"}</label><div class="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-700">${escapeSupportHtml(getBranchName(getMyBranchId()))}</div></div>`;
      const roleSelectHtml = isStoreOwner()
        ? `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الدور" : "Role"}</label><select id="staff-role" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="staff">${isAr ? "موظف" : "Staff"}</option><option value="branch_manager">${isAr ? "مدير فرع" : "Branch Manager"}</option></select></div>`
        : `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الدور" : "Role"}</label><div class="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-700">${isAr ? "موظف" : "Staff"}</div></div>`;
      openModal(t("addStaff"), `<form onsubmit="createStaffAccount(event)" class="space-y-3 text-xs"><input type="text" id="staff-name" required placeholder="${t("staffNameLabel")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><input type="text" id="staff-job-title" placeholder="${escapeSupportHtml(jobTitlePh)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><div class="grid grid-cols-2 gap-2.5">${branchSelectHtml}${isStoreOwner() ? "" : roleSelectHtml}</div><input type="email" id="staff-email" required placeholder="staff@store.com" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><input type="password" id="staff-password" required minlength="6" placeholder="${t("passwordLabel")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />${canSeePay() ? `<div class="grid grid-cols-2 gap-2.5"><select id="staff-pay-type" class="px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="fixed">${t("payFixed")}</option><option value="hourly">${t("payHourly")}</option></select><input type="number" step="0.01" id="staff-pay-rate" value="0" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>` : ""}<div class="p-3 rounded-2xl bg-slate-50 border border-slate-200">${renderStaffShiftInputs("staff", "add-staff", null, isAr)}</div>${wrapAccordionSection("add-late", isAr ? "التأخير وخصمه" : "Lateness", "", renderLateHtml("staff", null, isAr))}${wrapAccordionSection("add-off", isAr ? "العطل الأسبوعية" : "Weekly off days", "", renderOffDaysOnlyHtml("add-staff", null, isAr))}${wrapAccordionSection("add-leaves", isAr ? "رصيد الإجازات وخصمه" : "Leave balance", "", renderLeavesBalanceHtml("add-staff", null, isAr))}${wrapAccordionSection("add-rollover", isAr ? "تجديد وترحيل الرصيد" : "Renewal & rollover", "", renderRolloverHtml("add-staff", null, isAr))}<div class="p-3 rounded-2xl bg-slate-50 border border-slate-200">${renderPermissionsEditorHtml("staff", buildPermissionsPreset("basic", false))}</div><button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">${t("saveBtn")}</button></form>`);
    };

    window.createStaffAccount = async e => {
      e.preventDefault(); if (!can("canManageStaff")) return;
      const name = document.getElementById("staff-name").value.trim(), jobTitle = document.getElementById("staff-job-title").value.trim() || t("staffRole"), email = document.getElementById("staff-email").value.trim(), permissions = isStoreOwner() ? readPermissionsFromEditor("staff", null) : buildPermissionsPreset("basic", false);
      const branchId = isStoreOwner() ? (document.getElementById("staff-branch-id")?.value || "") : getMyBranchId();
      const role = isStoreOwner() && document.getElementById("staff-access")?.value === "branch" ? "branch_manager" : "staff";
      const finalPerms = permissions;
      if (!isStoreOwner()) finalPerms.fullManagerView = false;
      const shiftStart = document.getElementById("staff-shift-start")?.value || "09:00";
      const shiftEnd = document.getElementById("staff-shift-end")?.value || "17:00";
      const { offDayMode, weeklyOffDays, payOffDays, earlyLeavePolicy, hireDate, leaveConfig } = readStaffOffDaysFromForm("add-staff", null);
      const newDeductions = readDeductionsFromForm("staff", null);
      if (newDeductions.lateDeduction) newDeductions.leaveOverdraft = document.getElementById("add-staff-overdraft")?.value === "negative";
      const now = Date.now();
      setLoading(true, ui("جاري إنشاء حساب الموظف...", "Creating account..."));
      try {
        const cred = await withTimeout(createUserWithEmailAndPassword(secondaryAuth, email, document.getElementById("staff-password").value), 25000);
        await withTimeout(set(ref(db, `commercial_stores/${state.storeId}/members/${cred.user.uid}`), { uid: cred.user.uid, name, jobTitle, email, role, branchId, hireDate, status: "active", canAccessInventory: Boolean(finalPerms.canManageInventory), permissions: finalPerms, payType: document.getElementById("staff-pay-type")?.value === "hourly" ? "hourly" : "fixed", payRate: Number(document.getElementById("staff-pay-rate")?.value || 0), shiftStart, shiftEnd, graceMinutes: Math.max(0, Number(document.getElementById("staff-grace-min")?.value ?? 10)), offDayMode, weeklyOffDays, payOffDays, earlyLeavePolicy, leaveConfig, ...newDeductions, createdAt: now }), 25000);
        await signOut(secondaryAuth); await writeAuditLog("staff_add", name, `${role} • ${getBranchName(branchId)}`); closeModal({ forceAll: true }); showToast(t("savedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.sendStaffPasswordReset = async uid => {
      if (!can("canManageStaff")) return showToast(t("noPermission"), "error");
      if (isSelfAccount(uid) && !isStoreOwner()) {
        return showToast(ui("لا يمكنك تعديل كلمة سر حسابك بنفسك", "You cannot change your own password"), "error");
      }
      const m = state.members?.[uid]; if (!m) return;
      const email = (document.getElementById("edit-staff-email")?.value || m.email || "").trim();
      if (!email) return showToast(ui("اكتب البريد الإلكتروني للموظف أولاً", "Enter the employee email first"), "error");
      setLoading(true, ui("جاري إرسال رابط تغيير كلمة السر...", "Sending reset link..."));
      try {
        const targetAuth = secondaryAuth || ctx.auth;
        if (!targetAuth) throw new Error(ui("خدمة المصادقة غير متاحة", "Auth service unavailable"));
        await withTimeout(sendPasswordResetEmail(targetAuth, email), 25000);
        await writeAuditLog("staff_password_reset_sent", m.name || uid, email);
        showToast(ui(`تم إرسال رابط تغيير كلمة السر إلى ${email}`, `Reset link sent to ${email}`), "success");
      } catch (err) {
        showToast(formatErr(err), "error");
      } finally {
        setLoading(false);
      }
    };

    window.openEditStaffModal = uid => {
      if (!can("canManageStaff")) return showToast(t("noPermission"), "error");
      if (isSelfAccount(uid) && !isStoreOwner()) {
        return showToast(ui("لا يمكنك تعديل حسابك أو صلاحياتك بنفسك", "You cannot edit your own account or permissions"), "error");
      }
      const m = state.members?.[uid]; if (!m || m.role === "owner") return;
      if (!isStoreOwner() && m.role !== "staff") return showToast(t("noPermission"), "error");
      if (isBranchManager() && (m.branchId || "") !== getMyBranchId()) return showToast(t("noPermission"), "error");
      const perms = normalizeMemberPermissions(m), isAr = isArLang();
      const jobTitlePh = t("jobTitleLabel");
      const cfg = normalizeLeaveConfig(m, state.meta || {});
      const storeOffLabel = formatStoreOffDaysLabel(state.meta?.weeklyOffDays ?? [5], isAr);
      const branchSelectHtml = isStoreOwner()
        ? `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الفرع" : "Branch"}</label><select id="edit-staff-branch-id" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">${getBranchOptionsHtml(m.branchId || "", false, isAr)}</select></div>`
        : `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الفرع" : "Branch"}</label><div class="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-700">${escapeSupportHtml(getBranchName(m.branchId || getMyBranchId()))}</div></div>`;
      const roleSelectHtml = isStoreOwner()
        ? `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الدور" : "Role"}</label><select id="edit-staff-role" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="staff" ${m.role !== "branch_manager" ? "selected" : ""}>${isAr ? "موظف" : "Staff"}</option><option value="branch_manager" ${m.role === "branch_manager" ? "selected" : ""}>${isAr ? "مدير فرع" : "Branch Manager"}</option></select></div>`
        : `<div><label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "الدور" : "Role"}</label><div class="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-700">${m.role === "branch_manager" ? (isAr ? "مدير فرع" : "Branch Manager") : (isAr ? "موظف" : "Staff")}</div></div>`;

      const basicBody = `
        <input type="text" id="edit-staff-name" value="${escapeSupportHtml(m.name || "")}" required placeholder="${isAr ? "اسم الموظف" : "Employee name"}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm" />
        <div>
          <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "المسمى الوظيفي" : "Job title"}</label>
          <input type="text" id="edit-staff-job-title" value="${escapeSupportHtml(m.jobTitle || "")}" placeholder="${escapeSupportHtml(jobTitlePh)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm" />
        </div>
        <div>
          <label class="block text-[10px] font-bold text-slate-600 mb-1">${isAr ? "البريد الإلكتروني" : "Email address"}</label>
          <input type="email" id="edit-staff-email" value="${escapeSupportHtml(m.email || "")}" dir="ltr" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-mono text-xs" />
        </div>
        <div class="p-2.5 rounded-xl bg-white border border-slate-200/80 space-y-2">
          <label class="block text-[10px] font-bold text-slate-600">${isAr ? "كلمة السر" : "Password"}</label>
          <input type="password" id="edit-staff-password" minlength="6" autocomplete="new-password" placeholder="${isAr ? "لا يمكن عرض كلمة السر الحالية" : "Current password is hidden"}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs" />
          <button type="button" onclick="sendStaffPasswordReset('${uid}')" class="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs">
            ${isAr ? "تغيير كلمة السر (إرسال رابط)" : "Change Password (Send Link)"}
          </button>
          <p class="text-[10px] text-slate-500">${isAr ? "حفظ النافذة يحدّث البريد في سجل المتجر؛ تغيير كلمة السر الفعلية يتم عبر الرابط المرسل إلى البريد." : "Saving updates the store email; password changes are completed via the reset link."}</p>
        </div>
        <div class="grid grid-cols-2 gap-2.5">${branchSelectHtml}${isStoreOwner() ? "" : roleSelectHtml}</div>
        ${canSeePay() ? `<div class="grid grid-cols-2 gap-2.5">
          <select id="edit-staff-pay-type" class="px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">
            <option value="fixed" ${m.payType !== "hourly" ? "selected" : ""}>${t("payFixed")}</option>
            <option value="hourly" ${m.payType === "hourly" ? "selected" : ""}>${t("payHourly")}</option>
          </select>
          <input type="number" step="0.01" id="edit-staff-pay-rate" value="${Number(m.payRate || 0)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white" />
        </div>` : ""}
      `;

      openModal(`${t("editTask")} — ${m.name}`, `<form onsubmit="saveStaffEdit(event, '${uid}')" class="space-y-2.5 text-xs">
        ${wrapAccordionSection("acc-basic", canSeePay() ? (isAr ? "البيانات والراتب" : "Profile & Salary") : (isAr ? "البيانات" : "Profile"), canSeePay() ? `${getBranchName(m.branchId)} • ${Number(m.payRate || 0)}` : getBranchName(m.branchId), basicBody, false)}
        ${wrapAccordionSection("acc-shift", isAr ? "مواعيد الدوام" : "Shift hours", `<span dir="ltr">${m.shiftStart || "09:00"} - ${m.shiftEnd || "17:00"}</span>`, renderStaffShiftInputs("edit-staff", "edit-staff", m, isAr), false)}
        ${wrapAccordionSection("acc-late", isStoreOwner() ? (isAr ? "التأخير وخصمه" : "Lateness") : (isAr ? "سماح التأخير" : "Grace period"), isStoreOwner() ? lateSummary(m, isAr) : "", renderLateHtml("edit-staff", m, isAr), false)}
        ${wrapAccordionSection("acc-off-days", isAr ? "العطل الأسبوعية" : "Weekly off days", `${m.offDayMode === "none" ? (isAr ? "بدون عطل" : "None") : m.offDayMode === "custom" ? formatStoreOffDaysLabel(m.weeklyOffDays || [], isAr) : `${isAr ? "حسب المتجر" : "Store"}: ${storeOffLabel}`} • ${m.payOffDays === false ? (isAr ? "غير مدفوعة" : "Unpaid") : (isAr ? "مدفوعة" : "Paid")}`, renderOffDaysOnlyHtml("edit-staff", m, isAr), false)}
        ${wrapAccordionSection("acc-leaves", isAr ? "رصيد الإجازات وخصمه" : "Leave balance", `${isAr ? `شهري ${cfg.monthlyAllowance} • سنوي ${cfg.annualAllowance} • بعد الرصيد: ${policyMeta(m, state.meta).leaveOverdraft ? "بالسالب" : "من الراتب"}` : `M ${cfg.monthlyAllowance} • Y ${cfg.annualAllowance} • then ${policyMeta(m, state.meta).leaveOverdraft ? "negative" : "salary"}`}`, renderLeavesBalanceHtml("edit-staff", m, isAr), false)}
        ${wrapAccordionSection("acc-rollover", isAr ? "تجديد وترحيل الرصيد" : "Renewal & rollover", cfg.renewalAnchor === "hire_date" ? (isAr ? "بيتجدد من تاريخ التعيين" : "Renews on hire date") : (isAr ? "بيتجدد بداية السنة" : "Renews each year"), renderRolloverHtml("edit-staff", m, isAr), false)}
        ${isStoreOwner() ? wrapAccordionSection("acc-perms", isAr ? "الصلاحيات" : "Permissions", isAr ? "اضغط لعرض أو تعديل الصلاحيات" : "Tap to view or edit permissions", renderPermissionsEditorHtml("edit-staff", { ...perms, _role: m.role }), false) : ""}
        <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">${t("saveBtn")}</button>
        ${isStoreOwner() ? `<button type="button" onclick="deleteStaffMember('${uid}')" class="w-full py-3 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 font-bold text-sm">${isAr ? "حذف الموظف" : "Delete employee"}</button>` : ""}
      </form>`);
    };

    window.deleteStaffMember = async uid => {
      const m = state.members?.[uid]; if (!isStoreOwner() || !m || m.role === "owner") return;
      if (!confirm(ui(`متأكد بدك تحذف ${m.name}؟ ما بيقدر يدخل على المتجر بعدها، ولا بتقدر ترجعه.`, `Delete ${m.name}? They will lose access to the store. This cannot be undone.`))) return;
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), { status: "deleted", deletedAt: Date.now(), role: "staff", permissions: null, canAccessInventory: false }), 25000);
        await writeAuditLog("staff_delete", m.name || uid, "");
        closeModal({ forceAll: true }); showToast(t("savedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.saveStaffEdit = async (e, uid) => {
      e.preventDefault(); if (!can("canManageStaff")) return;
      if (isSelfAccount(uid) && !isStoreOwner()) {
        return showToast(ui("لا يمكنك تعديل حسابك أو صلاحياتك بنفسك", "You cannot edit your own account or permissions"), "error");
      }
      const m = state.members?.[uid]; if (!m || m.role === "owner") return;
      if (!isStoreOwner() && m.role !== "staff") return showToast(t("noPermission"), "error");
      if (isBranchManager() && (m.branchId || "") !== getMyBranchId()) return showToast(t("noPermission"), "error");
      const name = document.getElementById("edit-staff-name").value.trim(), jobTitle = document.getElementById("edit-staff-job-title").value.trim(), email = (document.getElementById("edit-staff-email")?.value ?? m.email ?? "").trim(), permissions = isStoreOwner() ? readPermissionsFromEditor("edit-staff", m.permissions || null) : normalizeMemberPermissions(m);
      const branchId = isStoreOwner() ? (document.getElementById("edit-staff-branch-id")?.value || "") : (m.branchId || getMyBranchId());
      const role = isStoreOwner() && document.getElementById("edit-staff-access")?.value === "branch" ? "branch_manager" : "staff";
      const shiftStart = document.getElementById("edit-staff-shift-start")?.value || "09:00";
      const shiftEnd = document.getElementById("edit-staff-shift-end")?.value || "17:00";
      const { offDayMode, weeklyOffDays, payOffDays, earlyLeavePolicy, hireDate, leaveConfig, applyRolloverNow } = readStaffOffDaysFromForm("edit-staff", m);

      const deductions = readDeductionsFromForm("edit-staff", m);
      const finalLeaveConfig = { ...leaveConfig };
      if (applyRolloverNow) {
        const info = getLeaveInfo({ ...m, ...deductions, leaveConfig }, state.meta || {});
        if (leaveConfig.rolloverYearly !== false) {
          const remY = Number(info.annualRemaining || 0);
          const capY = leaveConfig.yearlyRolloverCap;
          finalLeaveConfig.yearlyCarriedOver = capY != null ? Math.min(remY, capY) : remY;
          finalLeaveConfig.yearlyUsed = 0;
          finalLeaveConfig.annualUsed = 0;
          finalLeaveConfig.lastYearlyPeriodKey = info.yearlyPeriodKey || finalLeaveConfig.lastYearlyPeriodKey;
        }
        if (leaveConfig.rolloverMonthly !== false) {
          const remM = Number(info.monthlyRemaining || 0);
          const capM = leaveConfig.monthlyRolloverCap;
          finalLeaveConfig.monthlyCarriedOver = capM != null ? Math.min(remM, capM) : remM;
          finalLeaveConfig.monthlyUsed = 0;
          finalLeaveConfig.lastMonthlyPeriodKey = info.monthlyPeriodKey || finalLeaveConfig.lastMonthlyPeriodKey;
        }
      }

      setLoading(true);
      try {
        const changes = { name, jobTitle, email, role, branchId, hireDate, payType: document.getElementById("edit-staff-pay-type")?.value === "hourly" ? "hourly" : "fixed", payRate: Number(document.getElementById("edit-staff-pay-rate")?.value || 0), canAccessInventory: Boolean(permissions.canManageInventory), permissions, shiftStart, shiftEnd, graceMinutes: Math.max(0, Number(document.getElementById("edit-staff-grace-min")?.value ?? 10)), offDayMode, weeklyOffDays, payOffDays, earlyLeavePolicy, leaveConfig: finalLeaveConfig, ...deductions };
        if (!isStoreOwner()) { delete changes.role; delete changes.branchId; delete changes.permissions; delete changes.canAccessInventory; }
        if (!can("canViewPayroll")) delete changes.leaveConfig;
        if (!canSeePay()) { delete changes.payType; delete changes.payRate; }
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), changes), 25000);
        if (deductions.lateDeduction) window.applyLateLedger?.();
        await writeAuditLog("staff_edit", name, `${role} • ${getBranchName(branchId)}${applyRolloverNow ? " • rollover" : ""}`); closeModal({ forceAll: true }); showToast(t("savedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
  }

  return { registerWindowHandlers };
}