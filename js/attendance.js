import { ref, push, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db } from "./firebase.js";

export function formatTimeAMPM(ms) {
  if (!ms) return "—";
  const d = new Date(Number(ms));
  return isNaN(d.getTime()) ? "—" : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase();
}
export function formatTime24(ms) {
  if (!ms) return "—";
  const d = new Date(Number(ms));
  if (isNaN(d.getTime())) return "—";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
export function formatHM(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}
export function formatHMS(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
export function toDatetimeLocalValue(ms) {
  const d = new Date(Number(ms || Date.now()));
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function getDateKeyFromTs(ms) {
  const d = new Date(Number(ms || Date.now()));
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function getLastNDaysKeys(days = 7) {
  const out = [], base = new Date();
  base.setHours(12, 0, 0, 0);
  for (let i = 0; i < days; i++) {
    const d = new Date(base); d.setDate(base.getDate() - i);
    const p = n => String(n).padStart(2, "0");
    out.push(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
  }
  return out;
}
export function getMonthCalendarCells(yearMonth) {
  const [yStr, mStr] = String(yearMonth || "").split("-");
  const year = Number(yStr) || new Date().getFullYear();
  const monthIdx = (Number(mStr) || (new Date().getMonth() + 1)) - 1;
  const startOffset = new Date(year, monthIdx, 1).getDay();
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const p = n => String(n).padStart(2, "0");
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push({ day, key: `${year}-${p(monthIdx + 1)}-${p(day)}` });
  return cells;
}
export function getWeekDaysForDate(dateStr) {
  const base = new Date(`${dateStr}T12:00:00`);
  const day = base.getDay();
  const monday = new Date(base);
  monday.setDate(base.getDate() + (day === 0 ? -6 : 1 - day));
  const labels = ["M", "T", "W", "T", "F", "S", "S"];
  return labels.map((lbl, idx) => {
    const d = new Date(monday); d.setDate(monday.getDate() + idx);
    const p = n => String(n).padStart(2, "0");
    return { key: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, label: lbl, dayNum: d.getDate() };
  });
}
export function groupEntriesByDate(att = {}) {
  const entries = Object.entries(att.entries || {}).map(([id, v]) => ({ id, ...v, ts: Number(v.ts || 0) })).filter(e => e.ts > 0).sort((a, b) => a.ts - b.ts);
  const grouped = {};
  for (const e of entries) { const k = getDateKeyFromTs(e.ts); (grouped[k] ||= []).push(e); }
  return grouped;
}
export function computeDaySummary(entries = []) {
  const sorted = [...entries].sort((a, b) => Number(a.ts) - Number(b.ts));
  let grossWorkedSec = 0, breakSec = 0, workStart = null, breakStart = null, status = "off";
  const breaksList = [];
  for (const e of sorted) {
    if (e.type === "in") {
      if (breakStart !== null) { breakSec += Math.max(0, Math.floor((e.ts - breakStart) / 1000)); breaksList[breaksList.length - 1].end = e.ts; breakStart = null; }
      workStart = e.ts; status = "working";
    } else if (e.type === "break") {
      if (workStart !== null) { grossWorkedSec += Math.max(0, Math.floor((e.ts - workStart) / 1000)); workStart = null; }
      breakStart = e.ts; breaksList.push({ start: e.ts, end: null }); status = "break";
    } else if (e.type === "out") {
      if (workStart !== null) { grossWorkedSec += Math.max(0, Math.floor((e.ts - workStart) / 1000)); workStart = null; }
      if (breakStart !== null) { breakSec += Math.max(0, Math.floor((e.ts - breakStart) / 1000)); breaksList[breaksList.length - 1].end = e.ts; breakStart = null; }
      status = "off";
    }
  }
  const now = Date.now();
  if ((sorted[0] ? getDateKeyFromTs(sorted[0].ts) : getDateKeyFromTs(now)) === getDateKeyFromTs(now)) {
    if (workStart !== null && now > workStart) grossWorkedSec += Math.floor((now - workStart) / 1000);
    if (breakStart !== null && now > breakStart) breakSec += Math.floor((now - breakStart) / 1000);
  }
  const firstInEntry = sorted.find(e => e.type === "in") || sorted[0] || null;
  const outEntries = sorted.filter(e => e.type === "out");
  const lastOutEntry = outEntries.length ? outEntries[outEntries.length - 1] : null;
  return { entries: sorted, firstIn: firstInEntry?.ts || null, lastOut: lastOutEntry?.ts || null, grossWorkedSec, breakSec, netWorkedSec: grossWorkedSec, workedSec: grossWorkedSec, breaksList, status, breakStart };
}
export function computeTimesheetSummary(att = {}) {
  const entries = Object.entries(att.entries || {}).map(([id, v]) => ({ id, ...v, ts: Number(v.ts || 0) })).sort((a, b) => a.ts - b.ts);
  let grossWorkedSec = 0, breakSec = 0, workStart = null, breakStart = null, status = "off";
  for (const e of entries) {
    if (e.type === "in") { if (breakStart !== null) { breakSec += Math.max(0, Math.floor((e.ts - breakStart) / 1000)); breakStart = null; } workStart = e.ts; status = "working"; }
    else if (e.type === "break") { if (workStart !== null) { grossWorkedSec += Math.max(0, Math.floor((e.ts - workStart) / 1000)); workStart = null; } breakStart = e.ts; status = "break"; }
    else if (e.type === "out") { if (workStart !== null) { grossWorkedSec += Math.max(0, Math.floor((e.ts - workStart) / 1000)); workStart = null; } if (breakStart !== null) { breakSec += Math.max(0, Math.floor((e.ts - breakStart) / 1000)); breakStart = null; } status = "off"; }
  }
  const now = Date.now();
  if (workStart !== null && now > workStart) grossWorkedSec += Math.floor((now - workStart) / 1000);
  if (breakStart !== null && now > breakStart) breakSec += Math.floor((now - breakStart) / 1000);
  const firstInEntry = entries.find(e => e.type === "in") || entries[0] || null;
  const outEntries = entries.filter(e => e.type === "out");
  const lastOutEntry = outEntries.length ? outEntries[outEntries.length - 1] : null;
  return { entries, firstInEntry, lastOutEntry, firstIn: firstInEntry?.ts || att.checkInTime || null, lastOut: lastOutEntry?.ts || att.checkOutTime || null, grossWorkedSec, breakSec, netWorkedSec: grossWorkedSec, workedSec: grossWorkedSec, regularSec: Math.min(grossWorkedSec, 8 * 3600), overtimeSec: Math.max(0, grossWorkedSec - 8 * 3600), status, workStart, breakStart };
}
export function evaluatePunctuality(member, firstInTs, dateKey) {
  if (!firstInTs) return { status: "none", diffMin: 0, label: "" };
  const [hh, mm] = String(member?.shiftStart || "09:00").split(":").map(Number);
  if (isNaN(hh) || isNaN(mm)) return { status: "none", diffMin: 0, label: "" };
  const [y, m, d] = String(dateKey).split("-").map(Number);
  const diffMin = Math.round((firstInTs - new Date(y, (m || 1) - 1, d || 1, hh, mm, 0, 0).getTime()) / 60000);
  const graceMin = Number(member?.graceMinutes ?? 10);
  if (diffMin > graceMin) return { status: "late", diffMin, label: `متأخر ${diffMin} د` };
  if (diffMin < -graceMin) return { status: "early", diffMin: Math.abs(diffMin), label: `مبكر ${Math.abs(diffMin)} د` };
  return { status: "ontime", diffMin, label: "بالوقت" };
}
export function getDefaultPayrollRange() {
  const now = new Date();
  const p = n => String(n).padStart(2, "0");
  const start = `${now.getFullYear()}-${p(now.getMonth() + 1)}-01`;
  const end = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  return { start, end };
}
export function normalizePayType(payType) {
  return payType === "hourly" ? "hourly" : "fixed";
}
export function normalizeOvertimeMode(mode) {
  if (mode === "attended_days" || mode === "period_days") return mode;
  return "daily";
}
export function normalizeEarlyLeavePolicy(policy) {
  return policy === "half_day" ? "half_day" : "proportional";
}
export function normalizeOffDays(days) {
  if (!Array.isArray(days)) return [];
  return [...new Set(days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))];
}
export function getEffectiveOffDays(member = {}, storeMeta = {}) {
  const mode = member?.offDayMode || "inherit";
  if (mode === "none") return [];
  if (mode === "custom") return normalizeOffDays(member?.weeklyOffDays);
  return normalizeOffDays(storeMeta?.weeklyOffDays);
}
function parseLocalDateStart(val) {
  if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    const [y, m, d] = val.trim().split("-").map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }
  const d = new Date(Number(val || Date.now()));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}
function countDaysBreakdown(startMs, endMs, offDaysSet) {
  const startDay = parseLocalDateStart(startMs);
  const endDay = parseLocalDateStart(endMs);
  if (endDay.getTime() < startDay.getTime()) {
    return { totalDays: 1, offDaysCount: 0, workingDaysCount: 1 };
  }
  const cur = new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate(), 12, 0, 0, 0);
  const endNoon = new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate(), 12, 0, 0, 0);
  let totalDays = 0, offDaysCount = 0, workingDaysCount = 0;
  while (cur.getTime() <= endNoon.getTime()) {
    totalDays += 1;
    if (offDaysSet.has(cur.getDay())) offDaysCount += 1;
    else workingDaysCount += 1;
    cur.setDate(cur.getDate() + 1);
  }
  return { totalDays: Math.max(1, totalDays), offDaysCount, workingDaysCount: Math.max(0, workingDaysCount) };
}
export function calcMemberPayrollForRange(member, att = {}, startMs, endMs, overtimeMult = 1.5, options = {}) {
  const rangeStart = Number.isFinite(Number(startMs)) ? Number(startMs) : parseLocalDateStart(startMs).getTime();
  const rangeEnd = Number.isFinite(Number(endMs)) ? Number(endMs) : (parseLocalDateStart(endMs).getTime() + 86399999);
  const entries = Object.values(att.entries || {}).filter(e => Number(e?.ts || 0) >= rangeStart && Number(e?.ts || 0) <= rangeEnd);
  let grossSec = 0, breakSec = 0;
  const byDay = {};
  if (entries.length > 0) {
    const sorted = [...entries].sort((a, b) => Number(a.ts) - Number(b.ts));
    for (const e of sorted) {
      const dk = getDateKeyFromTs(Number(e.ts || 0));
      (byDay[dk] ||= []).push(e);
    }
    let workStart = null, breakStart = null;
    for (const e of sorted) {
      const ts = Number(e.ts || 0);
      if (e.type === "in") { if (breakStart !== null) { breakSec += Math.max(0, Math.floor((ts - breakStart) / 1000)); breakStart = null; } workStart = ts; }
      else if (e.type === "break") { if (workStart !== null) { grossSec += Math.max(0, Math.floor((ts - workStart) / 1000)); workStart = null; } breakStart = ts; }
      else if (e.type === "out") { if (workStart !== null) { grossSec += Math.max(0, Math.floor((ts - workStart) / 1000)); workStart = null; } if (breakStart !== null) { breakSec += Math.max(0, Math.floor((ts - breakStart) / 1000)); breakStart = null; } }
    }
    const capNow = Math.min(Date.now(), rangeEnd);
    if (workStart !== null && capNow > workStart) grossSec += Math.floor((capNow - workStart) / 1000);
    if (breakStart !== null && capNow > breakStart) breakSec += Math.floor((capNow - breakStart) / 1000);
  }
  const workedHours = grossSec / 3600;
  const offDaysSet = new Set(getEffectiveOffDays(member, options.storeMeta || {}));
  const stats = countDaysBreakdown(rangeStart, rangeEnd, offDaysSet);
  const payOffDays = typeof options.payOffDays === "boolean" ? options.payOffDays : (member?.payOffDays !== false);
  const overtimeMode = normalizeOvertimeMode(options.overtimeMode || options.storeMeta?.overtimeMode || member?.overtimeMode);
  const dailyCapHours = Math.max(1, Number(options.dailyStandardHours ?? options.storeMeta?.dailyStandardHours ?? 8));

  const attendedDays = Object.keys(byDay).filter(dk => computeDaySummary(byDay[dk]).grossWorkedSec > 0).length;
  let regularHours = 0, overtimeHours = 0;
  if (workedHours > 0) {
    if (overtimeMode === "daily") {
      for (const dk of Object.keys(byDay)) {
        const daySec = computeDaySummary(byDay[dk]).grossWorkedSec;
        const dayH = daySec / 3600;
        regularHours += Math.min(dayH, dailyCapHours);
        overtimeHours += Math.max(0, dayH - dailyCapHours);
      }
    } else if (overtimeMode === "attended_days") {
      const standardHours = Math.max(1, attendedDays) * dailyCapHours;
      regularHours = Math.min(workedHours, standardHours);
      overtimeHours = Math.max(0, workedHours - standardHours);
    } else {
      const effectiveDays = payOffDays ? stats.totalDays : stats.workingDaysCount;
      const standardHours = Math.max(1, effectiveDays) * dailyCapHours;
      regularHours = Math.min(workedHours, standardHours);
      overtimeHours = Math.max(0, workedHours - standardHours);
    }
  }

  const payRate = Number(member.payRate || 0);
  const payType = normalizePayType(member.payType);
  const effectiveDays = payOffDays ? stats.totalDays : stats.workingDaysCount;

  let basePay = 0, overtimePay = 0;
  if (payType === "hourly") {
    basePay = regularHours * payRate;
    overtimePay = overtimeHours * payRate * overtimeMult;
  } else if (workedHours > 0) {
    const denom = payOffDays ? 30 : Math.max(1, stats.workingDaysCount);
    const ratio = payOffDays && stats.totalDays >= 28 ? 1 : Math.min(1, effectiveDays / denom);
    basePay = payRate * ratio;
  }
  return { payType, overtimeMode, attendedDays, payOffDays, offDaysCount: stats.offDaysCount, workingDaysCount: stats.workingDaysCount, grossHours: (grossSec / 3600).toFixed(2), breakHours: (breakSec / 3600).toFixed(2), workedHours: workedHours.toFixed(2), regularHours: regularHours.toFixed(2), overtimeHours: overtimeHours.toFixed(2), basePay: basePay.toFixed(2), overtimePay: overtimePay.toFixed(2), totalPay: (basePay + overtimePay).toFixed(2) };
}
function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000, toRad = d => (d * Math.PI) / 180;
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function getCurrentCoords(timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("الجهاز لا يدعم GPS"));
    navigator.geolocation.getCurrentPosition(pos => resolve(pos.coords), () => reject(new Error("يرجى تفعيل صلاحية الموقع (GPS) لتسجيل الدخول")), { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 });
  });
}
function escapeCsvCell(v) { return `"${String(v ?? "").replace(/"/g, '""')}"`; }

export function createAttendanceModule(ctx) {
  const { state, t, formatMoney, formatErr, withTimeout, setLoading, showToast, maybeNotify, writeAuditLog, openModal, closeModal, renderApp, isStoreOwner, can, getLeaveInfo, renderEmployeeLeaveCard, renderOwnerLeaveRequestsSection, renderTasksSection, setShiftStripScrollLeft } = ctx;

  async function recomputeAndSaveAttendance(uid, entriesObj, extraFields = {}) {
    const sum = computeTimesheetSummary({ entries: entriesObj || {} });
    const payload = { entries: entriesObj || {}, status: sum.status, totalSeconds: sum.netWorkedSec, totalMinutes: Math.floor(sum.netWorkedSec / 60), grossSeconds: sum.grossWorkedSec, breakSeconds: sum.breakSec, checkInTime: sum.firstIn || null, checkOutTime: sum.lastOut || null, lastCheckIn: sum.workStart || null, currentBreakStart: sum.breakStart || null, updatedAt: Date.now(), ...extraFields };
    state.attendance[uid] = { ...(state.attendance[uid] || {}), ...payload };
    if (state.storeId) await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/attendance/${uid}`), payload));
  }

  function getShiftTimerSnapshot() {
    const uid = state.profile?.uid;
    if (!uid) return { text: "00:00:00", mode: "متوقف (00:00:00)", status: "off" };
    const att = state.attendance[uid] || {};
    const grouped = groupEntriesByDate(att);
    const now = Date.now(), todayKey = getDateKeyFromTs(now), activeDate = state.selectedShiftDate || todayKey;
    const dayEntries = grouped[activeDate] || [], daySum = computeDaySummary(dayEntries);
    let displayTimerSec = daySum.netWorkedSec, timerModeLabel = "إجمالي ساعات اليوم (بدون خصم بريك)";
    if (activeDate === todayKey) {
      if (att.status === "off") { displayTimerSec = 0; timerModeLabel = "متوقف (00:00:00)"; }
      else if (att.status === "break") { displayTimerSec = Math.max(0, Math.floor((now - Number(att.breakCycleResetAt || att.currentBreakStart || daySum.breakStart || now)) / 1000)); timerModeLabel = "عداد البريك الحالي"; }
      else { displayTimerSec = computeDaySummary(dayEntries.filter(e => e.ts >= Number(att.cycleResetAt || 0))).grossWorkedSec; timerModeLabel = "عداد جلسة العمل الحالية"; }
    }
    return { text: formatHMS(displayTimerSec), mode: timerModeLabel, status: att.status || "off" };
  }

  function syncShiftTimerOnly() {
    const timerEl = document.getElementById("shift-live-timer"), modeEl = document.getElementById("shift-timer-mode");
    if (!timerEl || !state.profile) return;
    const snap = getShiftTimerSnapshot();
    timerEl.textContent = snap.text;
    timerEl.className = `text-3xl font-extrabold font-mono ${snap.status === "break" ? "text-amber-600" : "text-slate-900"}`;
    if (modeEl) modeEl.textContent = snap.mode;
  }

  function renderEmployeeShiftTab() {
    const uid = state.profile?.uid; if (!uid || isStoreOwner()) return "";
    const att = state.attendance[uid] || {}, grouped = groupEntriesByDate(att);
    const now = Date.now(), todayKey = getDateKeyFromTs(now), lastWeekKeys = getLastNDaysKeys(7), activeDate = state.selectedShiftDate || todayKey;
    const dayEntries = grouped[activeDate] || [], daySum = computeDaySummary(dayEntries), timerSnap = getShiftTimerSnapshot();
    const punct = evaluatePunctuality(state.profile, daySum.firstIn, activeDate), list = [...dayEntries].reverse();
    return `
      <div class="bg-white rounded-3xl border border-slate-100 p-4 shadow-sm space-y-3">
        <div class="flex items-center justify-between gap-2"><span class="text-xs font-extrabold text-slate-800">Daily Timesheet${state.profile?.jobTitle ? " • " + state.profile.jobTitle : ""}</span><div class="flex items-center gap-1.5"><button type="button" onclick="openFullShiftCalendarModal('${activeDate.slice(0, 7)}', '${uid}')" class="px-2.5 py-1 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1"><i data-lucide="calendar-days" class="w-3.5 h-3.5"></i><span>رزنامة</span></button><span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full ${att.status === "working" ? "bg-emerald-50 text-emerald-700" : att.status === "break" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}">${att.status === "working" ? t("onShift") : att.status === "break" ? t("onBreak") : t("offShift")}</span></div></div>
        ${punct.status !== "none" ? `<div class="px-3 py-1.5 rounded-xl text-[11px] font-bold ${punct.status === "late" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}">وردية ${state.profile.shiftStart || "09:00"}: ${punct.label}</div>` : ""}
        <div id="last-7-days-strip" onscroll="window.__setShiftStrip(this.scrollLeft, 900)" ontouchstart="window.__setShiftStrip(this.scrollLeft, 1500)" ontouchend="window.__setShiftStrip(this.scrollLeft, 900)" class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          ${lastWeekKeys.map(dk => { const isSelected = dk === activeDate, dSum = computeDaySummary(grouped[dk] || []); return `<button type="button" onclick="window.__setShiftStrip(document.getElementById('last-7-days-strip')?.scrollLeft || 0, 0); selectShiftDate('${dk}');" class="px-3 py-2 rounded-2xl text-start shrink-0 border transition min-w-[84px] ${isSelected ? "bg-indigo-600 text-white border-indigo-600" : "bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300"}"><span class="block text-[10px] font-mono font-bold ${isSelected ? "text-indigo-100" : "text-slate-500"}">${dk === todayKey ? "اليوم" : dk.slice(5)}</span><span class="block text-[11px] font-mono font-extrabold mt-0.5 ${isSelected ? "text-white" : dSum.netWorkedSec > 0 ? "text-emerald-700" : "text-slate-400"}">${dSum.netWorkedSec > 0 ? formatHM(dSum.netWorkedSec) : "—"}</span></button>`; }).join("")}
        </div>
        <div class="text-center py-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-1">
          <div id="shift-timer-mode" class="text-[10px] font-bold text-slate-500">${timerSnap.mode}</div>
          <div id="shift-live-timer" class="text-3xl font-extrabold font-mono ${att.status === "break" ? "text-amber-600" : "text-slate-900"}" dir="ltr">${timerSnap.text}</div>
          <div class="grid grid-cols-3 gap-1.5 px-2 pt-2 text-[10px] font-mono"><div class="p-1.5 rounded-xl bg-white border border-slate-200"><span class="text-slate-400 block">Gross</span><b>${formatHM(daySum.grossWorkedSec)}</b></div><div class="p-1.5 rounded-xl bg-amber-50 border border-amber-200"><span class="text-amber-700 block">Breaks</span><b>${formatHM(daySum.breakSec)}</b></div><div class="p-1.5 rounded-xl bg-emerald-50 border border-emerald-200"><span class="text-emerald-700 block">Total</span><b>${formatHM(daySum.netWorkedSec)}</b></div></div>
          <div class="text-[11px] text-slate-400 pt-1">First in: ${formatTimeAMPM(daySum.firstIn)} • Last out: ${formatTimeAMPM(daySum.lastOut)}</div>
        </div>
        <div class="grid grid-cols-3 gap-2"><button type="button" onclick="setShiftAction('start_work')" class="py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-xs">بدء / استئناف</button><button type="button" onclick="setShiftAction('start_break')" class="py-3 rounded-2xl bg-amber-500 text-white font-extrabold text-xs">بريك</button><button type="button" onclick="setShiftAction('end_work')" class="py-3 rounded-2xl bg-rose-600 text-white font-extrabold text-xs">وقف العمل</button></div>
        ${att.status === "working" ? `<button type="button" onclick="openEarlyLeaveModal()" class="w-full py-2.5 rounded-2xl bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-extrabold text-xs flex items-center justify-center gap-1.5 transition"><i data-lucide="log-out" class="w-4 h-4"></i><span>مغادرة مبكرة (تُخصم من السنوية)</span></button>` : ""}
      </div>
      <div id="employee-leave-host">${renderEmployeeLeaveCard(state.profile)}</div>
      <div class="bg-white rounded-3xl border border-slate-100 p-4 shadow-sm space-y-2"><div class="flex items-center justify-between"><h3 class="text-xs font-extrabold text-slate-800">Time Entries (${list.length})</h3><button type="button" onclick="openShiftDateModal('${activeDate}')" class="text-[11px] font-bold text-indigo-600 hover:underline">ملخص ${activeDate}</button></div>${list.length === 0 ? `<p class="text-xs text-slate-400 text-center py-3">${t("noData")}</p>` : list.map(e => `<div class="w-full p-3 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-between text-start"><div><b class="text-xs font-mono text-slate-900">${formatTimeAMPM(e.ts)}</b><span class="ms-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-slate-200 text-slate-700">${e.type.toUpperCase()}${e.earlyLeave ? " • EARLY LEAVE" : ""}</span><p class="text-[11px] text-slate-500 mt-0.5">${e.location || ""} ${e.note ? "• " + e.note : ""}</p></div></div>`).join("")}</div>
    `;
  }

  function renderTimesheetsBoardOwner() {
    const activeDate = state.selectedShiftDate || new Date().toISOString().slice(0, 10), weekDays = getWeekDaysForDate(activeDate);
    const q = (state.timesheetSearch || "").trim().toLowerCase(), monthKey = state.timesheetMonth || activeDate.slice(0, 7);
    const members = Object.values(state.members || {}).filter(m => m.role !== "owner").filter(m => !q || (m.name || "").toLowerCase().includes(q) || (m.jobTitle || "").toLowerCase().includes(q));
    let totalGrossSec = 0, totalBreakSec = 0, totalNetSec = 0;
    const rowsHtml = members.map(m => {
      const att = state.attendance[m.uid] || {}, grouped = groupEntriesByDate(att);
      let sum, subLine = "Did not clock in", punctBadge = "";
      if (state.timesheetViewMode === "monthly") {
        const monthEntries = Object.entries(grouped).filter(([dk]) => dk.startsWith(monthKey)).flatMap(([, arr]) => arr);
        sum = computeDaySummary(monthEntries); subLine = monthEntries.length ? `${monthEntries.length} حركة في ${monthKey}` : "لا يوجد دوام في هذا الشهر";
      } else {
        const dayEntries = grouped[activeDate] || []; sum = computeDaySummary(dayEntries);
        if (dayEntries.length > 0) {
          subLine = `${formatTime24(sum.firstIn)} - ${att.status === "working" ? "Ongoing" : (sum.lastOut ? formatTime24(sum.lastOut) : "Ongoing")}`;
          const p = evaluatePunctuality(m, sum.firstIn, activeDate);
          if (p.status === "late") punctBadge = `<span class="ms-1.5 px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[9px] font-bold">${p.label}</span>`;
          else if (p.status === "early") punctBadge = `<span class="ms-1.5 px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700 text-[9px] font-bold">${p.label}</span>`;
        }
      }
      totalGrossSec += sum.grossWorkedSec; totalBreakSec += sum.breakSec; totalNetSec += sum.netWorkedSec;
      const safeName = (m.name || "").replace(/'/g, "\\'");
      const subColor = (subLine.includes("Did not") || subLine.includes("لا يوجد")) ? "text-slate-400" : subLine.includes("Ongoing") ? "text-emerald-600 font-bold" : "text-slate-500";
      return `<button type="button" onclick="openTimesheetModal('${m.uid}', '${safeName}')" class="w-full py-3 px-2 flex items-center justify-between gap-3 text-start hover:bg-slate-50 rounded-2xl transition border-b border-slate-100 last:border-b-0"><div class="flex items-center gap-3 min-w-0"><div class="w-10 h-10 rounded-full border border-slate-200 bg-slate-50 text-slate-500 font-bold text-sm flex items-center justify-center shrink-0">${(m.name || "?").trim().charAt(0).toUpperCase()}</div><div class="min-w-0"><p class="text-sm font-bold text-slate-900 truncate">${m.name}${punctBadge}</p><p class="text-[11px] ${subColor} font-mono truncate">${subLine}</p></div></div><div class="flex items-center gap-2 shrink-0"><div class="text-end font-mono"><span class="text-xs font-extrabold text-slate-800 block">${sum.netWorkedSec > 0 ? formatHM(sum.netWorkedSec) : ""}</span>${sum.breakSec > 0 ? `<span class="text-[10px] text-amber-600 block">B: ${formatHM(sum.breakSec)}</span>` : ""}</div><i data-lucide="chevron-left" class="w-4 h-4 text-slate-400"></i></div></button>`;
    }).join("");
    return `<div class="bg-white rounded-3xl border border-slate-100 p-4 shadow-sm space-y-3"><div class="flex items-center justify-between gap-2"><div><h3 class="text-base font-extrabold text-slate-900">Timesheets</h3><input type="month" value="${monthKey}" onchange="setTimesheetMonth(this.value)" class="mt-0.5 text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 font-mono" dir="ltr" /></div><div class="flex items-center gap-1.5"><button type="button" onclick="openFullShiftCalendarModal('${monthKey}', null)" class="px-2.5 py-2 rounded-2xl bg-slate-900 text-white hover:bg-slate-800 text-xs font-bold flex items-center gap-1"><i data-lucide="calendar-days" class="w-4 h-4"></i><span>رزنامة</span></button>${can("canViewPayroll") ? `<button type="button" onclick="openExportPayrollModal()" class="p-2.5 rounded-2xl bg-slate-100 text-slate-700 hover:bg-slate-200" title="تصدير CSV"><i data-lucide="download" class="w-4 h-4"></i></button>` : ""}</div></div><div class="grid grid-cols-2 rounded-xl border border-amber-500/70 overflow-hidden text-xs font-extrabold"><button type="button" onclick="setTimesheetViewMode('daily')" class="py-2 ${state.timesheetViewMode === "daily" ? "bg-amber-50/80 text-amber-700" : "bg-white text-slate-500"}">Daily</button><button type="button" onclick="setTimesheetViewMode('monthly')" class="py-2 border-s border-amber-500/70 ${state.timesheetViewMode === "monthly" ? "bg-amber-50/80 text-amber-700" : "bg-white text-slate-500"}">Monthly</button></div>${state.timesheetViewMode === "daily" ? `<div class="grid grid-cols-7 gap-1 text-center pt-1" dir="ltr">${weekDays.map(d => { const selected = d.key === activeDate, dayNetSec = Object.values(state.members || {}).filter(m => m.role !== "owner").reduce((acc, m) => acc + computeDaySummary(groupEntriesByDate(state.attendance[m.uid] || {})[d.key] || []).netWorkedSec, 0); return `<button type="button" onclick="selectShiftDate('${d.key}')" class="py-1.5 px-0.5 rounded-2xl flex flex-col items-center gap-0.5 transition ${selected ? "bg-slate-800 text-white" : "hover:bg-slate-100 text-slate-700"}"><span class="text-[10px] font-bold ${selected ? "text-slate-300" : "text-slate-400"}">${d.label}</span><span class="text-xs font-extrabold">${d.dayNum}</span><span class="text-[8px] font-mono ${selected ? "text-emerald-300" : dayNetSec > 0 ? "text-emerald-700" : "text-slate-300"}">${dayNetSec > 0 ? formatHM(dayNetSec) : "—"}</span></button>`; }).join("")}</div>` : ""}<div class="grid grid-cols-3 gap-2 text-center font-mono text-[11px]"><div class="p-2 rounded-2xl bg-indigo-50/70 border border-indigo-100"><span class="text-indigo-600 block text-[10px]">Gross</span><b>${formatHM(totalGrossSec)}</b></div><div class="p-2 rounded-2xl bg-amber-50/70 border border-amber-100"><span class="text-amber-700 block text-[10px]">Breaks</span><b>${formatHM(totalBreakSec)}</b></div><div class="p-2 rounded-2xl bg-emerald-50 border border-emerald-100"><span class="text-emerald-700 block text-[10px]">Total</span><b>${formatHM(totalNetSec)}</b></div></div><input type="text" value="${state.timesheetSearch}" oninput="setTimesheetSearch(this.value)" placeholder="Search for an organization member..." class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs" /><div class="divide-y divide-slate-100">${rowsHtml || `<p class="text-xs text-slate-400 text-center py-6">${t("noData")}</p>`}</div></div>`;
  }

  function renderTimesheetsTabOwner() {
    return `${renderTimesheetsBoardOwner()}<div id="owner-leave-host">${renderOwnerLeaveRequestsSection()}</div><div id="tasks-host">${renderTasksSection(true)}</div>`;
  }

  function registerWindowHandlers() {
    window.openGeoFenceModal = function() {
      if (!can("canManageSettings")) return showToast("لا تملك صلاحية تعديل موقع GPS", "error");
      const geo = state.meta?.geoFence || {};
      const storeOff = new Set(normalizeOffDays(state.meta?.weeklyOffDays));
      const earlyPolicy = normalizeEarlyLeavePolicy(state.meta?.earlyLeavePolicy);
      const dayNames = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
      openModal("تحديد موقع GPS والعطل الثابتة", `<form onsubmit="saveGeoFenceSettings(event)" class="space-y-3 text-xs"><label class="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 font-bold"><span>تفعيل شرط الموقع للـ Clock In</span><input type="checkbox" id="geo-enabled" ${geo.enabled ? "checked" : ""} class="w-4 h-4 accent-indigo-600" /></label><div class="grid grid-cols-2 gap-2.5"><div><label class="block font-bold mb-1">Latitude</label><input type="number" step="any" id="geo-lat" value="${geo.lat ?? ""}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><div><label class="block font-bold mb-1">Longitude</label><input type="number" step="any" id="geo-lng" value="${geo.lng ?? ""}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div></div><div><label class="block font-bold mb-1">نطاق السماح (بالمتر)</label><input type="number" min="10" max="2000" id="geo-radius" value="${geo.radiusMeters ?? 100}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2"><span class="block font-bold">أيام العطلة الثابتة للمتجر (اختياري)</span><div class="grid grid-cols-4 gap-1.5">${dayNames.map((lbl, idx) => `<label class="flex items-center gap-1.5 p-1.5 rounded-lg bg-white border border-slate-200 font-bold cursor-pointer"><input type="checkbox" class="store-off-day-cb w-3.5 h-3.5 accent-indigo-600" value="${idx}" ${storeOff.has(idx) ? "checked" : ""} /><span>${lbl}</span></label>`).join("")}</div></div><div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"><label class="block font-bold">سياسة خصم المغادرة المبكرة من الرصيد السنوي</label><select id="early-leave-policy" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="proportional" ${earlyPolicy === "proportional" ? "selected" : ""}>نسبة وتناسب (حسب الساعات الناقصة من 8h)</option><option value="half_day" ${earlyPolicy === "half_day" ? "selected" : ""}>نصف يوم ثابت (0.5 يوم)</option></select></div><button type="button" onclick="fillCurrentLocationToGeoModal()" class="w-full py-2.5 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold">التقاط موقعي الحالي الآن</button><button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">حفظ الموقع والعطل</button></form>`);
    };
    window.fillCurrentLocationToGeoModal = function() {
      if (!navigator.geolocation) return showToast("GPS غير مدعوم على هذا الجهاز", "error");
      navigator.geolocation.getCurrentPosition(pos => { document.getElementById("geo-lat").value = pos.coords.latitude.toFixed(6); document.getElementById("geo-lng").value = pos.coords.longitude.toFixed(6); showToast("تم التقاط الإحداثيات", "success"); }, () => showToast("تعذر قراءة الموقع، تأكد من صلاحية GPS", "error"), { enableHighAccuracy: true, timeout: 10000 });
    };
    window.saveGeoFenceSettings = async function(e) {
      e.preventDefault(); if (!can("canManageSettings")) return;
      const geoFence = { enabled: Boolean(document.getElementById("geo-enabled")?.checked), lat: Number(document.getElementById("geo-lat")?.value), lng: Number(document.getElementById("geo-lng")?.value), radiusMeters: Math.max(10, Number(document.getElementById("geo-radius")?.value || 100)) };
      const weeklyOffDays = Array.from(document.querySelectorAll(".store-off-day-cb:checked")).map(cb => Number(cb.value));
      const earlyLeavePolicy = normalizeEarlyLeavePolicy(document.getElementById("early-leave-policy")?.value);
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), { geoFence, weeklyOffDays, earlyLeavePolicy, updatedAt: Date.now() }));
        state.meta = { ...(state.meta || {}), geoFence, weeklyOffDays, earlyLeavePolicy };
        await writeAuditLog("geofence_update", state.storeId, `${geoFence.enabled ? `مفعّل (${geoFence.radiusMeters}m)` : "معطّل"} • مغادرة مبكرة: ${earlyLeavePolicy}`);
        closeModal();
        showToast("تم حفظ إعدادات GPS والعطل وسياسة المغادرة المبكرة", "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.openEarlyLeaveModal = function() {
      const uid = state.profile?.uid;
      if (!uid || isStoreOwner()) return;
      const att = state.attendance?.[uid] || {};
      if (att.status !== "working") return showToast("لا يمكنك طلب مغادرة مبكرة إلا وأنت على رأس العمل.", "error");
      const policy = normalizeEarlyLeavePolicy(state.meta?.earlyLeavePolicy);
      const leaveCfg = state.profile?.leaveConfig || {};
      const annualAllow = Number(leaveCfg.annualAllowance || 0);
      const annualUsed = Number(leaveCfg.annualUsed || 0);
      const remaining = Math.max(0, annualAllow - annualUsed);
      const policyText = policy === "half_day" ? "نصف يوم ثابت (0.5 يوم) من رصيدك السنوي." : "نسبة وتناسب حسب الساعات المتبقية من يوم العمل (8 ساعات).";
      openModal("مغادرة مبكرة", `<form onsubmit="submitEarlyLeave(event)" class="space-y-3 text-xs"><div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1"><p class="font-extrabold">سيتم تسجيل خروجك الآن وخصم: ${policyText}</p><p class="text-[11px]">رصيدك السنوي المتاح حالياً: <b class="font-mono">${remaining.toFixed(2)}</b> يوم من أصل <b class="font-mono">${annualAllow}</b></p></div><div><label class="block font-bold text-slate-700 mb-1">سبب المغادرة المبكرة (اختياري)</label><input type="text" id="early-leave-reason" maxlength="120" placeholder="مثلاً: ظرف شخصي، موعد طبي..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div><button type="submit" class="w-full py-3 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-sm">تأكيد المغادرة والخصم التلقائي</button></form>`);
    };
    window.submitEarlyLeave = async function(e) {
      e.preventDefault();
      const uid = state.profile?.uid, storeId = state.storeId;
      if (!uid || !storeId || isStoreOwner()) return;
      const reason = (document.getElementById("early-leave-reason")?.value || "").trim() || "مغادرة مبكرة";
      const now = Date.now(), todayKey = getDateKeyFromTs(now);
      const policy = normalizeEarlyLeavePolicy(state.meta?.earlyLeavePolicy);
      const userAtt = state.attendance?.[uid] || {};
      const todayEntries = groupEntriesByDate(userAtt)[todayKey] || [];
      const daySum = computeDaySummary([...todayEntries, { type: "out", ts: now, earlyLeave: true, note: reason }]);
      const workedHours = (daySum.netWorkedSec || 0) / 3600;
      const STANDARD_DAY_HOURS = 8;
      const missingHours = Math.max(0, STANDARD_DAY_HOURS - workedHours);
      const deductDays = policy === "half_day" ? 0.5 : Math.min(1, Number((missingHours / STANDARD_DAY_HOURS).toFixed(2)));
      setLoading(true, "جاري تسجيل المغادرة والخصم...");
      try {
        const leaveCfg = state.profile?.leaveConfig || {};
        const prevAnnualUsed = Number(leaveCfg.annualUsed || 0);
        const newAnnualUsed = Number((prevAnnualUsed + deductDays).toFixed(2));
        const entryId = `e_${now}_${Math.random().toString(36).slice(2, 6)}`;
        const entries = { ...(userAtt.entries || {}) };
        entries[entryId] = { id: entryId, type: "out", ts: now, source: "iPhone", location: state.meta?.storeName || "Jordan", earlyLeave: true, note: reason, deductedAnnualDays: deductDays };
        const history = { ...(userAtt.history || {}), [`h_${now}`]: { action: "early_leave", ts: now } };
        state.selectedShiftDate = todayKey;
        await recomputeAndSaveAttendance(uid, entries, { history, cycleResetAt: now });
        await withTimeout(update(ref(db, `commercial_stores/${storeId}/members/${uid}/leaveConfig`), { annualUsed: newAnnualUsed, mode: leaveCfg.mode || "annual" }));
        state.profile = { ...state.profile, leaveConfig: { ...leaveCfg, annualUsed: newAnnualUsed, mode: leaveCfg.mode || "annual" } };
        await writeAuditLog("early_leave", state.profile?.name || uid, `مغادرة مبكرة (${reason}) — خصم ${deductDays} يوم (${policy === "half_day" ? "نصف يوم ثابت" : "نسبة وتناسب"})`);
        closeModal();
        showToast(`تم تسجيل المغادرة وخصم ${deductDays} يوم من رصيدك السنوي.`, "success");
      } catch (err) { showToast(formatErr(err, "تعذر تسجيل المغادرة المبكرة"), "error"); } finally { setLoading(false); }
    };
    window.setShiftAction = async function(action) {
      const uid = state.profile?.uid; if (!uid || isStoreOwner()) return;
      if (action === "start_work") {
        const geo = state.meta?.geoFence;
        if (geo?.enabled && typeof geo.lat === "number" && typeof geo.lng === "number") {
          setLoading(true, "جاري التحقق من موقع GPS...");
          try { const coords = await getCurrentCoords(); const dist = distanceMeters(coords.latitude, coords.longitude, geo.lat, geo.lng); if (dist > Number(geo.radiusMeters || 100)) { setLoading(false); return showToast(`أنت خارج نطاق المتجر (${Math.round(dist)}m من ${geo.radiusMeters}m)`, "error"); } } catch (err) { setLoading(false); return showToast(formatErr(err), "error"); }
        }
      }
      const now = Date.now(), current = state.attendance[uid] || {}, entries = { ...(current.entries || {}) };
      const typeMap = { start_work: "in", start_break: "break", end_work: "out" }, id = `e_${now}_${Math.random().toString(36).slice(2, 6)}`;
      entries[id] = { id, type: typeMap[action] || "in", ts: now, source: "iPhone", location: state.meta?.storeName || "Jordan", note: action };
      const history = { ...(current.history || {}), [`h_${now}`]: { action, ts: now } };
      const cycleResetAt = (action === "end_work" || action === "start_work") ? now : (current.cycleResetAt || null);
      const breakCycleResetAt = action === "start_break" ? now : (current.breakCycleResetAt || null);
      const todayKey = getDateKeyFromTs(now); state.selectedShiftDate = todayKey;
      setLoading(true);
      try {
        await recomputeAndSaveAttendance(uid, entries, { history, cycleResetAt, breakCycleResetAt });
        if (action === "start_work" && evaluatePunctuality(state.profile, now, todayKey).status === "late") maybeNotify("تنبيه تأخير دوام", `${state.profile.name}: ${evaluatePunctuality(state.profile, now, todayKey).label}`);
        showToast(action === "start_break" ? "بدأ عدّ البريك من 00:00:00" : action === "end_work" ? "تم إيقاف العمل وتصفير العداد" : "تم بدء/استئناف العمل وتصفير عداد الدورة", action === "start_break" ? "info" : "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.selectShiftDate = function(dateKey, targetUid = null) {
      const strip = document.getElementById("last-7-days-strip"); if (strip) setShiftStripScrollLeft(strip.scrollLeft);
      state.selectedShiftDate = dateKey; state.timesheetMonth = dateKey.slice(0, 7);
      if (targetUid) { const safeName = (state.members?.[targetUid]?.name || "").replace(/'/g, "\\'"); renderApp(); window.openShiftDateModal(dateKey, targetUid, safeName); return; }
      renderApp();
    };
    window.openFullShiftCalendarModal = function(monthKey = null, targetUid = null) {
      const uid = targetUid || (isStoreOwner() ? null : state.profile?.uid), isTeamMode = !uid && can("canViewTimesheets");
      if (!uid && !isTeamMode) return;
      const now = Date.now(), todayKey = getDateKeyFromTs(now), activeMonth = monthKey || state.timesheetMonth || todayKey.slice(0, 7);
      state.timesheetMonth = activeMonth;
      const cells = getMonthCalendarCells(activeMonth), weekHeaders = ["أح", "إث", "ث", "أر", "خ", "ج", "س"], memberGrouped = uid ? groupEntriesByDate(state.attendance[uid] || {}) : null;
      const member = uid ? (state.members?.[uid] || state.profile || {}) : null;
      const offDaysSet = new Set(uid ? getEffectiveOffDays(member, state.meta || {}) : normalizeOffDays(state.meta?.weeklyOffDays));
      const getDayNetSec = (dk) => uid ? computeDaySummary(memberGrouped[dk] || []).netWorkedSec : Object.values(state.members || {}).filter(m => m.role !== "owner").reduce((sum, m) => sum + computeDaySummary(groupEntriesByDate(state.attendance[m.uid] || {})[dk] || []).netWorkedSec, 0);
      const monthTotalSec = cells.filter(Boolean).reduce((acc, cell) => acc + getDayNetSec(cell.key), 0);
      const staffFilterHtml = can("canViewTimesheets") ? `<select onchange="openFullShiftCalendarModal('${activeMonth}', this.value || null)" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"><option value="" ${!uid ? "selected" : ""}>كل الموظفين (مجموع الساعات الصافية)</option>${Object.values(state.members || {}).filter(m => m.role !== "owner").map(m => `<option value="${m.uid}" ${uid === m.uid ? "selected" : ""}>${m.name}</option>`).join("")}</select>` : "";
      openModal(uid ? `رزنامة ${state.members?.[uid]?.name || state.profile?.name || ""} — ${activeMonth}` : `رزنامة الفريق الكاملة — ${activeMonth}`, `<div class="space-y-3 text-xs">${staffFilterHtml}<div class="flex items-center justify-between gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-100"><input type="month" value="${activeMonth}" onchange="openFullShiftCalendarModal(this.value, ${uid ? `'${uid}'` : "null"})" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-mono font-bold" dir="ltr" /><div class="text-end font-mono"><span class="text-[10px] text-slate-500 block">مجموع الشهر الصافي</span><b class="text-emerald-700">${formatHM(monthTotalSec)}</b></div></div><div class="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">${weekHeaders.map(h => `<div class="py-1">${h}</div>`).join("")}</div><div class="grid grid-cols-7 gap-1.5">${cells.map(cell => { if (!cell) return `<div class="h-14 rounded-xl bg-slate-50/40"></div>`; const netSec = getDayNetSec(cell.key), hasWork = netSec > 0, isToday = cell.key === todayKey, isSelected = cell.key === state.selectedShiftDate, isOff = offDaysSet.has(new Date(`${cell.key}T12:00:00`).getDay()); return `<button type="button" onclick="closeModal(); selectShiftDate('${cell.key}', ${uid ? `'${uid}'` : "null"});" class="h-14 rounded-xl border p-1 flex flex-col items-center justify-between transition ${isSelected ? "bg-indigo-600 text-white border-indigo-600" : isToday ? "bg-indigo-50 text-indigo-900 border-indigo-300" : hasWork ? "bg-emerald-50/70 text-slate-900 border-emerald-200 hover:border-emerald-400" : isOff ? "bg-amber-50/80 text-amber-800 border-amber-200" : "bg-white text-slate-500 border-slate-100 hover:border-slate-300"}"><span class="text-[11px] font-extrabold font-mono">${cell.day}</span><span class="text-[9px] font-mono font-bold leading-tight ${isSelected ? "text-indigo-100" : hasWork ? "text-emerald-700" : isOff ? "text-amber-700" : "text-slate-300"}">${hasWork ? formatHM(netSec) : (isOff ? "عطلة" : "—")}</span></button>`; }).join("")}</div></div>`);
    };
    window.openShiftDateModal = function(dateKey, targetUid = null, memberName = "") {
      const uid = targetUid || state.profile?.uid; if (!uid) return;
      const member = state.members?.[uid] || state.profile || {}, displayName = memberName || member.name || "";
      const dayEntries = groupEntriesByDate(state.attendance[uid] || {})[dateKey] || [], daySum = computeDaySummary(dayEntries), punct = evaluatePunctuality(member, daySum.firstIn, dateKey);
      openModal(`تفاصيل دوام ${dateKey}${displayName ? " — " + displayName : ""}`, `<div class="space-y-3 text-xs">${punct.status !== "none" ? `<div class="p-2.5 rounded-xl ${punct.status === "late" ? "bg-rose-50 text-rose-700 border border-rose-200" : "bg-emerald-50 text-emerald-700 border border-emerald-200"} font-bold">الالتزام بالوردية (${member.shiftStart || "09:00"}): ${punct.label}</div>` : ""}<div class="grid grid-cols-2 gap-2.5 font-mono"><div class="p-3 rounded-2xl bg-slate-50 border border-slate-100"><span class="text-slate-400 block text-[11px]">أول دخول</span><b>${formatTimeAMPM(daySum.firstIn)}</b></div><div class="p-3 rounded-2xl bg-slate-50 border border-slate-100"><span class="text-slate-400 block text-[11px]">آخر خروج</span><b>${formatTimeAMPM(daySum.lastOut)}</b></div><div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-100"><span class="text-indigo-700 block text-[11px]">ساعات العمل (Gross)</span><b class="text-indigo-900">${formatHMS(daySum.grossWorkedSec)}</b></div><div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-100"><span class="text-amber-700 block text-[11px]">إجمالي البريكات (بدون خصم)</span><b class="text-amber-900">${formatHMS(daySum.breakSec)}</b></div><div class="col-span-2 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between"><span class="text-emerald-800 font-bold">توتال الساعات الصافي (بدون خصم بريك)</span><b class="text-emerald-900 text-sm">${formatHMS(daySum.netWorkedSec)}</b></div></div><div class="space-y-1.5"><p class="font-extrabold text-slate-800">فترات البريك</p>${daySum.breaksList.length === 0 ? `<p class="text-slate-400 text-[11px]">لا يوجد بريكات مسجلة في هذا اليوم</p>` : daySum.breaksList.map(b => `<div class="p-2.5 rounded-xl bg-amber-50/50 border border-amber-100 font-mono flex justify-between"><span>${formatTimeAMPM(b.start)}</span><span>→</span><span>${b.end ? formatTimeAMPM(b.end) : "مستمر"}</span></div>`).join("")}</div><div class="space-y-1.5"><p class="font-extrabold text-slate-800">حركات اليوم (${dayEntries.length})</p>${dayEntries.length === 0 ? `<p class="text-slate-400 text-[11px]">لا توجد حركات مسجلة في هذا اليوم</p>` : [...dayEntries].reverse().map(e => `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex justify-between items-center"><span class="font-mono font-bold">${formatTimeAMPM(e.ts)}</span><span class="px-2 py-0.5 rounded-full bg-white border text-[10px] font-bold">${e.type.toUpperCase()}${e.earlyLeave ? " • EARLY LEAVE" : ""}</span></div>`).join("")}</div></div>`);
    };
    window.openTimesheetModal = function(uid, memberName = "") {
      if (state.members?.[uid]?.role === "owner") return;
      const canEdit = can("canEditAttendance"), canPayroll = can("canViewPayroll"), sum = computeTimesheetSummary(state.attendance[uid] || {}), list = [...sum.entries].reverse(), safeName = (memberName || "").replace(/'/g, "\\'");
      openModal(`Daily Timesheet ${memberName ? "— " + memberName : ""}`, `<div class="space-y-4"><div class="flex items-center justify-between gap-2 bg-slate-50 rounded-2xl p-3 border border-slate-100"><div class="min-w-0"><p class="text-xs font-extrabold text-slate-900 truncate">${memberName || state.profile?.name || ""}</p><p class="text-[11px] text-slate-500 truncate">${state.members?.[uid]?.jobTitle ? state.members[uid].jobTitle + " • " : ""}${canEdit ? "إدارة وتعديل أوقات الدوام" : "عرض فقط"}</p></div><div class="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">${canPayroll ? `<button type="button" onclick="openStaffSalaryCalcModal('${uid}', '${safeName}')" class="px-2.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold">الراتب</button>` : ""}<button type="button" onclick="openFullShiftCalendarModal('${state.timesheetMonth}', '${uid}')" class="px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">رزنامة</button>${canPayroll ? `<button type="button" onclick="openExportSingleStaffPayrollModal('${uid}', '${safeName}')" class="px-2.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">CSV</button>` : ""}${canEdit ? `<button type="button" onclick="openAddEntryModal('${uid}', '${safeName}')" class="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold">+ إضافة حركة</button>` : ""}</div></div><div class="grid grid-cols-2 gap-2.5 text-xs font-mono"><button type="button" ${canEdit && sum.firstInEntry ? `onclick="openEditEntryModal('${uid}', '${sum.firstInEntry.id}', '${safeName}')"` : ""} class="p-3 rounded-2xl bg-slate-50 border border-slate-100 text-start"><span class="text-slate-400 block text-[11px]">First in ${canEdit ? "• تعديل" : ""}</span><b>${formatTimeAMPM(sum.firstIn)}</b></button><button type="button" ${canEdit && sum.lastOutEntry ? `onclick="openEditEntryModal('${uid}', '${sum.lastOutEntry.id}', '${safeName}')"` : ""} class="p-3 rounded-2xl bg-slate-50 border border-slate-100 text-start"><span class="text-slate-400 block text-[11px]">Last out ${canEdit ? "• تعديل" : ""}</span><b>${formatTimeAMPM(sum.lastOut)}</b></button><div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-100"><span class="text-indigo-700 block text-[11px]">Gross hours</span><b class="text-indigo-900">${formatHM(sum.grossWorkedSec)}</b></div><div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-100"><span class="text-amber-700 block text-[11px]">Breaks (no deduction)</span><b class="text-amber-900">${formatHM(sum.breakSec)}</b></div><div class="col-span-2 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between"><span class="text-emerald-800 font-bold">Total hours (no deduction)</span><b class="text-emerald-900">${formatHMS(sum.netWorkedSec)}</b></div></div><div class="space-y-2"><p class="text-xs font-extrabold text-slate-700">Time Entries ${canEdit ? "(اضغط للتعديل)" : ""}</p>${list.length === 0 ? `<p class="text-xs text-slate-400 text-center py-4">لا توجد حركات مسجلة بعد</p>` : list.map(e => `<button type="button" ${canEdit ? `onclick="openEditEntryModal('${uid}', '${e.id}', '${safeName}')"` : "disabled"} class="w-full p-3 rounded-2xl border border-slate-200 bg-white flex items-center justify-between text-start transition"><div><b class="text-xs font-mono text-slate-900">${formatTimeAMPM(e.ts)}</b><span class="ms-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">${e.type.toUpperCase()}${e.earlyLeave ? " • EARLY LEAVE" : ""}</span><p class="text-[11px] text-slate-500 mt-0.5">${e.location || "Jordan"} ${e.note ? "• " + e.note : ""}</p></div>${canEdit ? `<i data-lucide="pencil" class="w-4 h-4 text-slate-400"></i>` : ""}</button>`).join("")}</div><div class="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 text-xs font-mono"><div class="p-3 rounded-2xl bg-indigo-50/70"><span class="text-slate-500 block text-[11px]">Regular hours</span><b class="text-indigo-900">${formatHM(sum.regularSec)}</b></div><div class="p-3 rounded-2xl bg-amber-50/70"><span class="text-amber-500 block text-[11px]">Overtime hours</span><b class="text-amber-900">${formatHM(sum.overtimeSec)}</b></div></div></div>`);
    };
    window.nudgeEntryDt = function(inputId, deltaMinutes) {
      const el = document.getElementById(inputId); if (!el) return;
      const base = deltaMinutes === 0 && !el.value ? Date.now() : (new Date(el.value).getTime() || Date.now());
      el.value = toDatetimeLocalValue(deltaMinutes === 999999 ? Date.now() : base + deltaMinutes * 60000);
    };
    window.openAddEntryModal = function(uid, memberName = "") {
      if (!can("canEditAttendance")) return;
      const safeName = (memberName || "").replace(/'/g, "\\'");
      openModal("Add Time Entry", `<form onsubmit="saveNewEntry(event, '${uid}', '${safeName}')" class="space-y-3.5"><select id="new-entry-type" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"><option value="in">دخول / استئناف (Clock In)</option><option value="break">بريك / استراحة (Break)</option><option value="out">خروج / إنهاء دوام (Clock Out)</option></select><input type="datetime-local" id="new-entry-dt" value="${toDatetimeLocalValue(Date.now())}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" /><div class="flex gap-1.5"><button type="button" onclick="nudgeEntryDt('new-entry-dt', -15)" class="flex-1 py-1.5 rounded-lg bg-slate-100 text-[11px] font-bold">-15m</button><button type="button" onclick="nudgeEntryDt('new-entry-dt', 15)" class="flex-1 py-1.5 rounded-lg bg-slate-100 text-[11px] font-bold">+15m</button><button type="button" onclick="nudgeEntryDt('new-entry-dt', 999999)" class="flex-1 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-[11px] font-bold">Now</button></div><input type="text" id="new-entry-loc" value="${state.meta?.storeName || "Jordan"}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><input type="text" id="new-entry-note" placeholder="سبب الإضافة..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><button type="submit" class="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm">Confirm</button></form>`);
    };
    window.saveNewEntry = async function(e, uid, memberName = "") {
      e.preventDefault(); if (!can("canEditAttendance")) return;
      const ts = new Date(document.getElementById("new-entry-dt").value).getTime(); if (isNaN(ts)) return;
      const entries = { ...(state.attendance[uid]?.entries || {}) }, id = `e_${ts}_${Math.random().toString(36).slice(2, 6)}`;
      entries[id] = { id, type: document.getElementById("new-entry-type").value, ts, location: document.getElementById("new-entry-loc").value.trim(), note: document.getElementById("new-entry-note").value.trim(), editedBy: state.profile.name };
      setLoading(true);
      try { await recomputeAndSaveAttendance(uid, entries); await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "attendance_edit", itemName: memberName || state.members[uid]?.name || uid, user: state.profile.name, note: `+${entries[id].type} @ ${formatTimeAMPM(ts)}`, ts: Date.now() })); await writeAuditLog("attendance_add", memberName || uid, `+${entries[id].type} @ ${formatTimeAMPM(ts)}`); showToast("تمت إضافة الحركة وتحديث الدوام", "success"); window.openTimesheetModal(uid, memberName); } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.openEditEntryModal = function(uid, entryId, memberName = "") {
      if (!can("canEditAttendance")) return;
      const entry = state.attendance[uid]?.entries?.[entryId]; if (!entry) return;
      const safeName = (memberName || "").replace(/'/g, "\\'");
      openModal("Edit Time Entry", `<form onsubmit="saveEditedEntry(event, '${uid}', '${entryId}', '${safeName}')" class="space-y-3.5"><select id="edit-entry-type" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"><option value="in" ${entry.type === "in" ? "selected" : ""}>دخول / استئناف (Clock In)</option><option value="break" ${entry.type === "break" ? "selected" : ""}>بريك / استراحة (Break)</option><option value="out" ${entry.type === "out" ? "selected" : ""}>خروج / إنهاء دوام (Clock Out)</option></select><input type="datetime-local" id="edit-entry-dt" value="${toDatetimeLocalValue(entry.ts)}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" /><div class="flex gap-1.5"><button type="button" onclick="nudgeEntryDt('edit-entry-dt', -15)" class="flex-1 py-1.5 rounded-lg bg-slate-100 text-[11px] font-bold">-15m</button><button type="button" onclick="nudgeEntryDt('edit-entry-dt', 15)" class="flex-1 py-1.5 rounded-lg bg-slate-100 text-[11px] font-bold">+15m</button><button type="button" onclick="nudgeEntryDt('edit-entry-dt', 999999)" class="flex-1 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-[11px] font-bold">Now</button></div><input type="text" id="edit-entry-loc" value="${entry.location || state.meta?.storeName || "Jordan"}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><input type="text" id="edit-entry-note" value="${entry.note || ""}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><button type="button" onclick="deleteTimeEntry('${uid}', '${entryId}', '${safeName}')" class="w-full py-2.5 text-rose-600 font-bold text-xs hover:bg-rose-50 rounded-xl transition">Delete Time Entry</button><button type="submit" class="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm">Confirm</button></form>`);
    };
    window.saveEditedEntry = async function(e, uid, entryId, memberName = "") {
      e.preventDefault(); if (!can("canEditAttendance")) return;
      const ts = new Date(document.getElementById("edit-entry-dt").value).getTime(); if (isNaN(ts)) return;
      const entries = { ...(state.attendance[uid]?.entries || {}) }; if (!entries[entryId]) return;
      entries[entryId] = { ...entries[entryId], type: document.getElementById("edit-entry-type").value, ts, location: document.getElementById("edit-entry-loc").value.trim(), note: document.getElementById("edit-entry-note").value.trim(), editedBy: state.profile.name };
      setLoading(true);
      try { await recomputeAndSaveAttendance(uid, entries); await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "attendance_edit", itemName: memberName || state.members[uid]?.name || uid, user: state.profile.name, note: `Edit ${entries[entryId].type} -> ${formatTimeAMPM(ts)}`, ts: Date.now() })); await writeAuditLog("attendance_edit", memberName || uid, `${entries[entryId].type} -> ${formatTimeAMPM(ts)}`); showToast("تم تعديل الحركة وإعادة حساب الساعات", "success"); window.openTimesheetModal(uid, memberName); } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.deleteTimeEntry = async function(uid, entryId, memberName = "") {
      if (!can("canEditAttendance")) return;
      const entries = { ...(state.attendance[uid]?.entries || {}) }, removed = entries[entryId]; delete entries[entryId];
      setLoading(true);
      try { await recomputeAndSaveAttendance(uid, entries); await writeAuditLog("attendance_delete", memberName || uid, removed ? `${removed.type} @ ${formatTimeAMPM(removed.ts)}` : entryId); showToast("تم حذف الحركة", "info"); window.openTimesheetModal(uid, memberName); } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.setTimesheetViewMode = function(mode) { state.timesheetViewMode = mode; renderApp(); };
    window.setTimesheetSearch = function(val) { state.timesheetSearch = val; renderApp(); };
    window.setTimesheetMonth = function(val) { state.timesheetMonth = val; if (val && !state.selectedShiftDate.startsWith(val)) state.selectedShiftDate = `${val}-01`; renderApp(); };
    window.openStaffSalaryCalcModal = function(uid, memberName = "") {
      if (!can("canViewPayroll")) return showToast("لا تملك صلاحية حساب الرواتب", "error");
      const member = state.members?.[uid]; if (!member || member.role === "owner") return;
      const { start, end } = getDefaultPayrollRange(), displayName = memberName || member.name || uid, payType = normalizePayType(member.payType), offPaidDefault = member.payOffDays !== false;
      const otModeDefault = normalizeOvertimeMode(state.meta?.overtimeMode || member.overtimeMode);
      openModal(`حساب راتب — ${displayName}`, `<div class="space-y-3 text-xs"><div class="grid grid-cols-2 gap-2.5"><input type="date" id="sal-start" value="${start}" onchange="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /><input type="date" id="sal-end" value="${end}" onchange="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><div class="grid grid-cols-2 gap-2.5"><select id="sal-type" onchange="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="fixed" ${payType === "fixed" ? "selected" : ""}>راتب ثابت</option><option value="hourly" ${payType === "hourly" ? "selected" : ""}>حسب عدد الساعات</option></select><input type="number" step="0.01" id="sal-rate" value="${Number(member.payRate || 0)}" oninput="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><div class="grid grid-cols-2 gap-2.5"><select id="sal-mult" onchange="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="1">إضافي 1x</option><option value="1.25">إضافي 1.25x</option><option value="1.5" selected>إضافي 1.5x</option><option value="2">إضافي 2x</option></select><select id="sal-off-paid" onchange="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="1" ${offPaidDefault ? "selected" : ""}>العطلة: مدفوعة</option><option value="0" ${!offPaidDefault ? "selected" : ""}>العطلة: غير مدفوعة</option></select></div><div><label class="block font-bold text-slate-600 mb-1">سياسة حساب الإضافي (Overtime)</label><select id="sal-ot-mode" onchange="recalcStaffSalaryUI('${uid}')" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="daily" ${otModeDefault === "daily" ? "selected" : ""}>يومي (ما زاد عن 8h في اليوم)</option><option value="attended_days" ${otModeDefault === "attended_days" ? "selected" : ""}>حسب أيام الحضور الفعلي (أيام الحضور × 8h)</option><option value="period_days" ${otModeDefault === "period_days" ? "selected" : ""}>حسب أيام الفترة (أيام الفترة × 8h)</option></select></div><div id="sal-result-box" class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 font-mono space-y-1.5"></div><button type="button" onclick="saveStaffSalaryCalcLog('${uid}', '${displayName.replace(/'/g, "\\'")}')" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">اعتماد وتسجيل في السجل</button></div>`);
      window.recalcStaffSalaryUI(uid);
    };
    window.recalcStaffSalaryUI = function(uid) {
      const member = state.members?.[uid], box = document.getElementById("sal-result-box"); if (!member || !box) return;
      const startMs = parseLocalDateStart(document.getElementById("sal-start")?.value).getTime();
      const endMs = parseLocalDateStart(document.getElementById("sal-end")?.value).getTime() + 86399999;
      const mult = Number(document.getElementById("sal-mult")?.value || 1.5), payOffDays = document.getElementById("sal-off-paid")?.value !== "0";
      const overtimeMode = normalizeOvertimeMode(document.getElementById("sal-ot-mode")?.value || state.meta?.overtimeMode || member.overtimeMode);
      const calc = calcMemberPayrollForRange({ ...member, payType: normalizePayType(document.getElementById("sal-type")?.value || member.payType), payRate: Number(document.getElementById("sal-rate")?.value || 0), payOffDays }, state.attendance?.[uid] || {}, startMs, endMs, mult, { storeMeta: state.meta || {}, payOffDays, overtimeMode });
      box.innerHTML = `<div class="flex justify-between"><span>أيام الحضور / العطلة / العمل:</span><b>${calc.attendedDays} / ${calc.offDaysCount} / ${calc.workingDaysCount}</b></div><div class="flex justify-between"><span>ساعات العمل الصافية:</span><b>${calc.workedHours}h</b></div><div class="flex justify-between"><span>أساسي / إضافي:</span><b>${calc.regularHours}h / ${calc.overtimeHours}h</b></div><div class="flex justify-between"><span>الأجر الأساسي:</span><b>${formatMoney(calc.basePay)}</b></div><div class="flex justify-between"><span>أجر الإضافي (${mult}x):</span><b>${formatMoney(calc.overtimePay)}</b></div><div class="flex justify-between pt-1.5 border-t border-slate-200 text-emerald-700 text-sm"><span>الإجمالي:</span><b>${formatMoney(calc.totalPay)}</b></div>`;
    };
    window.saveStaffSalaryCalcLog = async function(uid, displayName) {
      const member = state.members?.[uid]; if (!member || member.role === "owner" || !can("canViewPayroll")) return;
      const s = document.getElementById("sal-start")?.value, e = document.getElementById("sal-end")?.value;
      const startMs = parseLocalDateStart(s).getTime(), endMs = parseLocalDateStart(e).getTime() + 86399999;
      const mult = Number(document.getElementById("sal-mult")?.value || 1.5), payType = normalizePayType(document.getElementById("sal-type")?.value || member.payType), payRate = Number(document.getElementById("sal-rate")?.value || 0), payOffDays = document.getElementById("sal-off-paid")?.value !== "0";
      const overtimeMode = normalizeOvertimeMode(document.getElementById("sal-ot-mode")?.value || state.meta?.overtimeMode || member.overtimeMode);
      const calc = calcMemberPayrollForRange({ ...member, payType, payRate, payOffDays }, state.attendance?.[uid] || {}, startMs, endMs, mult, { storeMeta: state.meta || {}, payOffDays, overtimeMode });
      setLoading(true);
      try {
        await update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), { payType, payRate, payOffDays, overtimeMode });
        if (can("canManageSettings")) await update(ref(db, `commercial_stores/${state.storeId}/meta`), { overtimeMode });
        await push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "salary_calc", itemName: displayName, user: state.profile?.name || "", note: `راتب (${s} → ${e}) • ${calc.totalPay} ${state.meta?.currency || ""} (${mult}x, ${overtimeMode})`, ts: Date.now() });
        await writeAuditLog("salary_calc", displayName, `${calc.totalPay} ${state.meta?.currency || ""}`);
        closeModal();
        showToast("تم اعتماد وحفظ حساب الراتب", "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.togglePayrollSelectAll = function(checked) { document.querySelectorAll(".payroll-staff-cb").forEach(cb => { cb.checked = Boolean(checked); }); window.updatePayrollSelectedCount(); };
    window.updatePayrollSelectedCount = function() {
      const all = document.querySelectorAll(".payroll-staff-cb"), selected = document.querySelectorAll(".payroll-staff-cb:checked"), countEl = document.getElementById("payroll-selected-count"), allBtn = document.getElementById("payroll-select-all-btn");
      if (countEl) countEl.textContent = `${selected.length} / ${all.length}`;
      if (allBtn) { const allChecked = all.length > 0 && selected.length === all.length; allBtn.textContent = allChecked ? "إلغاء تحديد الكل" : "تحديد الكل"; allBtn.dataset.checked = allChecked ? "1" : "0"; }
    };
    window.openExportPayrollModal = function() {
      if (!can("canViewPayroll")) return showToast("لا تملك صلاحية تصدير الرواتب", "error");
      const { start, end } = getDefaultPayrollRange(), members = Object.values(state.members || {}).filter(m => m.role !== "owner");
      const otModeDefault = normalizeOvertimeMode(state.meta?.overtimeMode);
      openModal("تصدير رواتب الموظفين (CSV)", `<form onsubmit="exportAllStaffPayrollCSV(event)" class="space-y-3.5 text-xs"><div class="grid grid-cols-2 gap-2.5"><input type="date" id="payroll-start" value="${start}" required class="px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /><input type="date" id="payroll-end" value="${end}" required class="px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><div class="grid grid-cols-2 gap-2.5"><select id="payroll-ot-mult" class="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="1">1x</option><option value="1.25">1.25x</option><option value="1.5" selected>1.5x</option><option value="2">2x</option></select><select id="payroll-ot-mode" class="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="daily" ${otModeDefault === "daily" ? "selected" : ""}>يومي (daily)</option><option value="attended_days" ${otModeDefault === "attended_days" ? "selected" : ""}>أيام الحضور</option><option value="period_days" ${otModeDefault === "period_days" ? "selected" : ""}>أيام الفترة</option></select></div><div class="space-y-2"><div class="flex items-center justify-between"><span class="font-bold">الموظفون (<span id="payroll-selected-count" class="font-mono text-emerald-700">${members.length} / ${members.length}</span>)</span><button type="button" id="payroll-select-all-btn" data-checked="1" onclick="togglePayrollSelectAll(this.dataset.checked !== '1')" class="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px]">إلغاء تحديد الكل</button></div><div class="max-h-52 overflow-y-auto space-y-1.5 p-2 rounded-2xl bg-slate-50 border border-slate-100">${members.map(m => `<label class="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer"><div class="flex items-center gap-2.5 min-w-0"><input type="checkbox" value="${m.uid}" checked onchange="updatePayrollSelectedCount()" class="payroll-staff-cb w-4 h-4 accent-emerald-600 rounded shrink-0" /><span class="font-bold text-slate-900 truncate">${m.name || m.uid}</span></div><span class="text-[10px] font-mono text-slate-500">${Number(m.payRate || 0).toFixed(2)}</span></label>`).join("")}</div></div><button type="submit" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">تنزيل ملف الرواتب CSV</button></form>`);
      window.updatePayrollSelectedCount();
    };
    window.exportAllStaffPayrollCSV = async function(e) {
      e.preventDefault(); if (!can("canViewPayroll")) return;
      const selectedUids = Array.from(document.querySelectorAll(".payroll-staff-cb:checked")).map(cb => cb.value).filter(uid => state.members?.[uid]?.role !== "owner");
      if (!selectedUids.length) return showToast("اختر موظفاً واحداً على الأقل للتصدير", "error");
      const startStr = document.getElementById("payroll-start")?.value, endStr = document.getElementById("payroll-end")?.value, overtimeMult = Number(document.getElementById("payroll-ot-mult")?.value || 1.5);
      const overtimeMode = normalizeOvertimeMode(document.getElementById("payroll-ot-mode")?.value || state.meta?.overtimeMode);
      const startMs = parseLocalDateStart(startStr).getTime(), endMs = parseLocalDateStart(endStr).getTime() + 86399999, currency = state.meta?.currency || "USD";
      const headers = ["Store ID", "Store Name", "From", "To", "Staff Name", "Role", "Job Title", "Pay Type", "Overtime Mode", "Pay Rate", "Off Days Paid", "Attended Days", "Off Days Count", "Working Days Count", "Gross Hours", "Break Hours", "Total Worked Hours", "Regular Hours", "Overtime Hours", "Base Pay", "Overtime Pay", "Total Pay", "Currency"];
      let grandTotal = 0;
      const rows = selectedUids.map(uid => state.members?.[uid]).filter(Boolean).map(m => { const calc = calcMemberPayrollForRange(m, state.attendance?.[m.uid] || {}, startMs, endMs, overtimeMult, { storeMeta: state.meta || {}, overtimeMode }); grandTotal += Number(calc.totalPay || 0); return [state.storeId, state.meta?.storeName || "", startStr, endStr, m.name || "", m.role || "staff", m.jobTitle || "", calc.payType, calc.overtimeMode, Number(m.payRate || 0).toFixed(2), calc.payOffDays ? "yes" : "no", calc.attendedDays, calc.offDaysCount, calc.workingDaysCount, calc.grossHours, calc.breakHours, calc.workedHours, calc.regularHours, calc.overtimeHours, calc.basePay, calc.overtimePay, calc.totalPay, currency].map(escapeCsvCell).join(","); });
      rows.push(["", "", "", "", "TOTAL", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", grandTotal.toFixed(2), currency].map(escapeCsvCell).join(","));
      const url = URL.createObjectURL(new Blob(["\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" }));
      const a = document.createElement("a"); a.href = url; a.download = `payroll_${state.storeId}_${startStr}_to_${endStr}.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      try { await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "payroll_export", itemName: `رواتب ${selectedUids.length} موظف`, user: state.profile?.name || "", note: `تصدير CSV (${startStr} → ${endStr}) • الإجمالي: ${grandTotal.toFixed(2)} ${currency}`, ts: Date.now() })); } catch (_) {}
      closeModal(); showToast(`تم تنزيل ملف رواتب (${selectedUids.length}) موظف`, "success");
    };
    window.openExportSingleStaffPayrollModal = function(uid, memberName = "") {
      if (!can("canViewPayroll")) return;
      const member = state.members?.[uid]; if (!member || member.role === "owner") return;
      const { start, end } = getDefaultPayrollRange(), displayName = memberName || member.name || uid;
      const otModeDefault = normalizeOvertimeMode(state.meta?.overtimeMode || member.overtimeMode);
      openModal(`تصدير راتب — ${displayName}`, `<form onsubmit="exportSingleStaffPayrollCSV(event, '${uid}', '${displayName.replace(/'/g, "\\'")}')" class="space-y-3.5 text-xs"><div class="grid grid-cols-2 gap-2.5"><input type="date" id="single-payroll-start" value="${start}" required class="px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /><input type="date" id="single-payroll-end" value="${end}" required class="px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><div class="grid grid-cols-2 gap-2.5"><select id="single-payroll-ot-mult" class="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="1">1x</option><option value="1.25">1.25x</option><option value="1.5" selected>1.5x</option><option value="2">2x</option></select><select id="single-payroll-ot-mode" class="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="daily" ${otModeDefault === "daily" ? "selected" : ""}>يومي (daily)</option><option value="attended_days" ${otModeDefault === "attended_days" ? "selected" : ""}>أيام الحضور</option><option value="period_days" ${otModeDefault === "period_days" ? "selected" : ""}>أيام الفترة</option></select></div><button type="submit" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">تنزيل راتب ${displayName} (CSV)</button></form>`);
    };
    window.exportSingleStaffPayrollCSV = async function(e, uid, memberName = "") {
      e.preventDefault(); if (!can("canViewPayroll")) return;
      const member = state.members?.[uid]; if (!member || member.role === "owner") return;
      const startStr = document.getElementById("single-payroll-start")?.value, endStr = document.getElementById("single-payroll-end")?.value, overtimeMult = Number(document.getElementById("single-payroll-ot-mult")?.value || 1.5);
      const overtimeMode = normalizeOvertimeMode(document.getElementById("single-payroll-ot-mode")?.value || state.meta?.overtimeMode || member.overtimeMode);
      const startMs = parseLocalDateStart(startStr).getTime(), endMs = parseLocalDateStart(endStr).getTime() + 86399999, currency = state.meta?.currency || "USD";
      const calc = calcMemberPayrollForRange(member, state.attendance?.[uid] || {}, startMs, endMs, overtimeMult, { storeMeta: state.meta || {}, overtimeMode });
      const headers = ["Store ID", "Store Name", "From", "To", "Staff Name", "Role", "Job Title", "Pay Type", "Overtime Mode", "Pay Rate", "Off Days Paid", "Attended Days", "Off Days Count", "Working Days Count", "Gross Hours", "Break Hours", "Total Worked Hours", "Regular Hours", "Overtime Hours", "Base Pay", "Overtime Pay", "Total Pay", "Currency"];
      const row = [state.storeId, state.meta?.storeName || "", startStr, endStr, member.name || memberName || "", member.role || "staff", member.jobTitle || "", calc.payType, calc.overtimeMode, Number(member.payRate || 0).toFixed(2), calc.payOffDays ? "yes" : "no", calc.attendedDays, calc.offDaysCount, calc.workingDaysCount, calc.grossHours, calc.breakHours, calc.workedHours, calc.regularHours, calc.overtimeHours, calc.basePay, calc.overtimePay, calc.totalPay, currency].map(escapeCsvCell).join(",");
      const url = URL.createObjectURL(new Blob(["\uFEFF" + [headers.map(escapeCsvCell).join(","), row].join("\n")], { type: "text/csv;charset=utf-8;" }));
      const a = document.createElement("a"); a.href = url; a.download = `payroll_${state.storeId}_${String(member.name || uid).replace(/[^\w\u0600-\u06FF-]+/g, "_")}_${startStr}_to_${endStr}.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      try { await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "payroll_export_single", itemName: member.name || memberName || uid, user: state.profile?.name || "", note: `تصدير راتب فردي (${startStr} → ${endStr}) • ${calc.totalPay} ${currency}`, ts: Date.now() })); } catch (_) {}
      closeModal(); showToast(`تم تنزيل راتب ${member.name || memberName}`, "success");
    };
  }

  return { getShiftTimerSnapshot, syncShiftTimerOnly, renderEmployeeShiftTab, renderTimesheetsBoardOwner, renderTimesheetsTabOwner, registerWindowHandlers };
}
