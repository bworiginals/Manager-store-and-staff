import { ref, set, push, update, get, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db, isExpired, serverNow } from "./firebase.js";
import { clean } from "./safe.js";
import { getLeaveInfo as leaveInfoOf, policyMeta } from "./tasks-leave.js";
import { notify } from "./push.js";

const DEFAULT_LABELS = {
  lateShort: (mins) => `Late ${mins}m`,
  earlyShort: (mins) => `Early ${mins}m`,
  onTime: "On time",
};

const OVERTIME_POLICY_LABELS = {
  daily: { ar: "يومي (سقف ساعات كل يوم)", en: "Daily cap" },
  attended_days: { ar: "حسب أيام الحضور الفعلية", en: "Attended days" },
  period_days: { ar: "حسب أيام الفترة كاملة", en: "Period days" },
};

const WEEKDAY_LABELS = {
  ar: ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

export const DEFAULT_STORE_TIMEZONE = "Asia/Amman";

let ACTIVE_TIMEZONE = DEFAULT_STORE_TIMEZONE;
let ACTIVE_LATE = null;
export function setActiveLatePolicy(cfg) { ACTIVE_LATE = cfg || null; }

const dtfCache = new Map();
function dtf(locale, options) {
  const key = locale + JSON.stringify(options);
  if (!dtfCache.has(key)) dtfCache.set(key, new Intl.DateTimeFormat(locale, options));
  return dtfCache.get(key);
}

export function normalizeTimeZone(tz) {
  const candidate = String(tz || "").trim();
  if (!candidate) return DEFAULT_STORE_TIMEZONE;
  try {
    dtf("en-US", { timeZone: candidate }).format(0);
    return candidate;
  } catch (_) {
    return DEFAULT_STORE_TIMEZONE;
  }
}

export function setStoreTimeZone(tz) {
  ACTIVE_TIMEZONE = normalizeTimeZone(tz);
  return ACTIVE_TIMEZONE;
}

export function getStoreTimeZone(meta = null) {
  if (meta && meta.timezone) return normalizeTimeZone(meta.timezone);
  return ACTIVE_TIMEZONE;
}

function getZonedParts(ms, timeZone = ACTIVE_TIMEZONE) {
  const tz = normalizeTimeZone(timeZone);
  const d = new Date(Number(ms || serverNow()));
  if (isNaN(d.getTime())) return null;
  const parts = dtf("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(hour),
    minute: Number(map.minute),
    second: Number(map.second),
    dateKey: `${map.year}-${map.month}-${map.day}`,
  };
}

function getTimeZoneOffsetMs(dateUtcMs, timeZone) {
  const tz = normalizeTimeZone(timeZone);
  const d = new Date(dateUtcMs);
  const parts = dtf("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(hour),
    Number(map.minute),
    Number(map.second)
  );
  return asUtc - dateUtcMs;
}

function zonedWallTimeToMs(year, month, day, hour = 0, minute = 0, second = 0, ms = 0, timeZone = ACTIVE_TIMEZONE) {
  const tz = normalizeTimeZone(timeZone);
  // الأجزاء من الثانية بتنضاف بعدين، وإلا 23:59:59.999 بتقلب على اليوم اللي بعده
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset1 = getTimeZoneOffsetMs(utcGuess, tz);
  const candidate1 = utcGuess - offset1;
  const offset2 = getTimeZoneOffsetMs(candidate1, tz);
  return utcGuess - offset2 + ms;
}

export function getOvertimePolicyLabel(mode, isAr = true) {
  const m = normalizeOvertimeMode(mode);
  const item = OVERTIME_POLICY_LABELS[m] || OVERTIME_POLICY_LABELS.daily;
  return isAr ? item.ar : item.en;
}

export function formatTimeAMPM(ms, timeZone = ACTIVE_TIMEZONE) {
  if (!ms) return "—";
  const d = new Date(Number(ms));
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-US", {
    timeZone: normalizeTimeZone(timeZone),
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).toLowerCase();
}
export function formatTime24(ms, timeZone = ACTIVE_TIMEZONE) {
  if (!ms) return "—";
  const p = getZonedParts(ms, timeZone);
  if (!p) return "—";
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}
export function formatHM(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}
export function formatHMS(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
export function toDatetimeLocalValue(ms, timeZone = ACTIVE_TIMEZONE) {
  const p = getZonedParts(ms || serverNow(), timeZone);
  if (!p) return "";
  const pad = n => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
export function getDateKeyFromTs(ms, timeZone = ACTIVE_TIMEZONE) {
  const p = getZonedParts(ms || serverNow(), timeZone);
  return p ? p.dateKey : "1970-01-01";
}
export function getLastNDaysKeys(days = 7, timeZone = ACTIVE_TIMEZONE) {
  const out = [];
  const todayKey = getDateKeyFromTs(serverNow(), timeZone);
  const [y, m, d] = todayKey.split("-").map(Number);
  const base = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  for (let i = 0; i < days; i++) {
    const cur = new Date(base);
    cur.setUTCDate(base.getUTCDate() - i);
    const pad = n => String(n).padStart(2, "0");
    out.push(`${cur.getUTCFullYear()}-${pad(cur.getUTCMonth() + 1)}-${pad(cur.getUTCDate())}`);
  }
  return out;
}
export function getMonthCalendarCells(yearMonth) {
  const [yStr, mStr] = String(yearMonth || "").split("-");
  const nowP = getZonedParts(serverNow());
  const year = Number(yStr) || nowP.year;
  const monthIdx = (Number(mStr) || nowP.month) - 1;
  const startOffset = new Date(Date.UTC(year, monthIdx, 1, 12, 0, 0)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0, 12, 0, 0)).getUTCDate();
  const p = n => String(n).padStart(2, "0");
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push({ day, key: `${year}-${p(monthIdx + 1)}-${p(day)}` });
  return cells;
}
export function getWeekDaysForDate(dateStr) {
  const [y, m, d] = String(dateStr || "").split("-").map(Number);
  const base = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0));
  const day = base.getUTCDay();
  const monday = new Date(base);
  monday.setUTCDate(base.getUTCDate() + (day === 0 ? -6 : 1 - day));
  const labels = ["M", "T", "W", "T", "F", "S", "S"];
  return labels.map((lbl, idx) => {
    const cur = new Date(monday);
    cur.setUTCDate(monday.getUTCDate() + idx);
    const p = n => String(n).padStart(2, "0");
    return { key: `${cur.getUTCFullYear()}-${p(cur.getUTCMonth() + 1)}-${p(cur.getUTCDate())}`, label: lbl, dayNum: cur.getUTCDate() };
  });
}
export function groupEntriesByDate(att = {}, timeZone = ACTIVE_TIMEZONE) {
  const entries = Object.entries(att.entries || {}).map(([id, v]) => ({ id, ...v, ts: Number(v.ts || 0) })).filter(e => e.ts > 0).sort((a, b) => a.ts - b.ts);
  const grouped = {};
  for (const e of entries) { const k = getDateKeyFromTs(e.ts, timeZone); (grouped[k] ||= []).push(e); }
  return grouped;
}
export function getDayStartEndMs(dateKey, timeZone = ACTIVE_TIMEZONE) {
  const [y, m, d] = String(dateKey || "").split("-").map(Number);
  const start = zonedWallTimeToMs(y || 1970, m || 1, d || 1, 0, 0, 0, 0, timeZone);
  const end = zonedWallTimeToMs(y || 1970, m || 1, d || 1, 23, 59, 59, 999, timeZone);
  return { start, end };
}
// أي وردية أطول من هيك ما بتنحسب إلا بعد موافقة المدير (غالباً نسي يطفي)
export const MAX_SHIFT_HOURS = 16;
export function findLongShifts(att = {}, now = serverNow()) {
  const all = Object.entries(att.entries || {}).map(([id, v]) => ({ id, ...v, ts: Number(v.ts || 0) })).filter(e => e.ts > 0).sort((a, b) => a.ts - b.ts);
  const found = [];
  let shift = null;
  const close = (outEntry) => {
    const end = outEntry ? outEntry.ts : null;
    if (((end ?? now) - shift.start) > MAX_SHIFT_HOURS * 3600000 && !outEntry?.longApproved) found.push({ start: shift.start, end, outId: outEntry?.id || null, ids: shift.ids });
    shift = null;
  };
  for (const e of all) {
    if (!shift) { if (e.type === "in") shift = { start: e.ts, ids: [e.id] }; continue; }
    shift.ids.push(e.id);
    if (e.type === "out") close(e);
  }
  if (shift) close(null);
  return found;
}
// خلال الحساب الواحد منرتب سجل الموظف مرة وحدة بس، مش مرة لكل يوم
let entriesMemo = null;
function withEntriesMemo(fn) {
  if (entriesMemo) return fn();
  entriesMemo = new WeakMap();
  try { return fn(); } finally { entriesMemo = null; }
}
function preparedEntries(att) {
  const key = att.entries || att;
  let list = entriesMemo?.get(key);
  if (!list) {
    list = Object.entries(att.entries || {}).map(([id, v]) => ({ id, ...v, ts: Number(v.ts || 0) })).filter(e => e.ts > 0).sort((a, b) => a.ts - b.ts);
    const heldIds = new Set(findLongShifts(att).flatMap(x => x.ids));
    for (const e of list) if (heldIds.has(e.id)) e.held = true;
    entriesMemo?.set(key, list);
  }
  return list;
}
export function getEffectiveEntriesForDate(att = {}, dateKey, timeZone = ACTIVE_TIMEZONE) {
  const { start, end } = getDayStartEndMs(dateKey, timeZone);
  const all = preparedEntries(att);

  let carryStatus = "off";
  let carrySource = null;
  const dayEntries = [];

  for (const e of all) {
    if (e.ts < start) {
      if (e.type === "in") { carryStatus = "working"; carrySource = e; }
      else if (e.type === "break") { carryStatus = "break"; carrySource = e; }
      else if (e.type === "out") { carryStatus = "off"; carrySource = null; }
      continue;
    }
    if (e.ts <= end) {
      dayEntries.push(e);
    }
  }

  if (carryStatus !== "off") {
    if (dayEntries.length > 0) {
      const first = dayEntries[0];
      if (first.type === "out" || first.type === "break") {
        dayEntries.unshift({
          id: `midnight_in_${dateKey}`,
          type: "in",
          ts: start,
          location: carrySource?.location || "",
          note: "carry_from_prev_day",
          synthetic: true
        });
        if (carryStatus === "break" && first.type === "out") {
          dayEntries.splice(1, 0, {
            id: `midnight_break_${dateKey}`,
            type: "break",
            ts: start + 1,
            location: carrySource?.location || "",
            note: "carry_break_from_prev_day",
            synthetic: true
          });
        }
      }
    } else if (dateKey === getDateKeyFromTs(serverNow(), timeZone) || (start < serverNow() && all.some(e => e.ts > end))) {
      // يوم كامل داخل وردية ممتدة: ما فيه ولا حركة بس الدوام شغال
      dayEntries.push({
        id: `midnight_in_${dateKey}`,
        type: "in",
        ts: start,
        location: carrySource?.location || "",
        note: "carry_from_prev_day",
        synthetic: true
      });
      if (carryStatus === "break") dayEntries.push({ id: `midnight_break_${dateKey}`, type: "break", ts: start + 1, location: carrySource?.location || "", note: "carry_break_from_prev_day", synthetic: true });
    }
  }

  const nextDayStart = end + 1;
  const hasNextDayEntry = all.some(e => e.ts >= nextDayStart);
  if (hasNextDayEntry) {
    const sim = computeDaySummary(dayEntries, dateKey, timeZone);
    if (sim.status === "working" || sim.status === "break") {
      dayEntries.push({
        id: `midnight_out_${dateKey}`,
        type: "out",
        ts: end,
        location: carrySource?.location || "",
        note: "split_at_midnight",
        synthetic: true
      });
    }
  }

  if (carrySource?.held) for (const e of dayEntries) if (e.synthetic) e.held = true;
  return dayEntries;
}
export function computeDaySummary(entries = [], refDateKey = null, timeZone = ACTIVE_TIMEZONE) {
  const sorted = [...entries].sort((a, b) => Number(a.ts) - Number(b.ts));
  let grossWorkedSec = 0, breakSec = 0, workStart = null, breakStart = null, status = "off", workHeld = false, breakHeld = false;
  const breaksList = [];
  for (const e of sorted) {
    if (e.type === "in") {
      if (breakStart !== null) { breakSec += breakHeld ? 0 : Math.max(0, Math.floor((e.ts - breakStart) / 1000)); breaksList[breaksList.length - 1].end = e.ts; breakStart = null; }
      workStart = e.ts; workHeld = e.held; status = "working";
    } else if (e.type === "break") {
      if (workStart !== null) { grossWorkedSec += workHeld ? 0 : Math.max(0, Math.floor((e.ts - workStart) / 1000)); workStart = null; }
      breakStart = e.ts; breakHeld = e.held; breaksList.push({ start: e.ts, end: null }); status = "break";
    } else if (e.type === "out") {
      if (workStart !== null) { grossWorkedSec += workHeld ? 0 : Math.max(0, Math.floor((e.ts - workStart) / 1000)); workStart = null; }
      if (breakStart !== null) { breakSec += breakHeld ? 0 : Math.max(0, Math.floor((e.ts - breakStart) / 1000)); breaksList[breaksList.length - 1].end = e.ts; breakStart = null; }
      status = "off";
    }
  }
  const now = serverNow();
  const targetKey = refDateKey || (sorted[0] ? getDateKeyFromTs(sorted[0].ts, timeZone) : getDateKeyFromTs(now, timeZone));
  if (targetKey === getDateKeyFromTs(now, timeZone)) {
    if (workStart !== null && now > workStart) grossWorkedSec += workHeld ? 0 : Math.floor((now - workStart) / 1000);
    if (breakStart !== null && now > breakStart) breakSec += breakHeld ? 0 : Math.floor((now - breakStart) / 1000);
  }
  const realEntries = sorted.filter(e => !e.synthetic);
  const firstInEntry =
    realEntries.find(e => e.type === "in") ||
    // يوم مكمّل من امبارح: ما في دخول حقيقي، فما بنحسب تأخير
    (sorted.some(e => e.note === "carry_from_prev_day") ? null : realEntries[0] || sorted.find(e => e.type === "in") || sorted[0]) ||
    null;
  const realOuts = realEntries.filter(e => e.type === "out");
  const allOuts = sorted.filter(e => e.type === "out");
  const lastOutEntry = realOuts.length ? realOuts[realOuts.length - 1] : (allOuts.length ? allOuts[allOuts.length - 1] : null);
  return { entries: sorted, firstIn: firstInEntry?.ts || null, lastOut: lastOutEntry?.ts || null, grossWorkedSec, breakSec, netWorkedSec: grossWorkedSec, workedSec: grossWorkedSec, breaksList, status, breakStart, held: sorted.some(e => e.held) };
}
export function computeTimesheetSummary(att = {}) {
  const entries = Object.entries(att.entries || {}).map(([id, v]) => ({ id, ...v, ts: Number(v.ts || 0) })).sort((a, b) => a.ts - b.ts);
  let grossWorkedSec = 0, breakSec = 0, workStart = null, breakStart = null, status = "off", workHeld = false, breakHeld = false;
  const heldIds = new Set(findLongShifts(att).flatMap(x => x.ids));
  for (const e of entries) if (heldIds.has(e.id)) e.held = true;
  for (const e of entries) {
    if (e.type === "in") { if (breakStart !== null) { breakSec += breakHeld ? 0 : Math.max(0, Math.floor((e.ts - breakStart) / 1000)); breakStart = null; } workStart = e.ts; workHeld = e.held; status = "working"; }
    else if (e.type === "break") { if (workStart !== null) { grossWorkedSec += workHeld ? 0 : Math.max(0, Math.floor((e.ts - workStart) / 1000)); workStart = null; } breakStart = e.ts; breakHeld = e.held; status = "break"; }
    else if (e.type === "out") { if (workStart !== null) { grossWorkedSec += workHeld ? 0 : Math.max(0, Math.floor((e.ts - workStart) / 1000)); workStart = null; } if (breakStart !== null) { breakSec += breakHeld ? 0 : Math.max(0, Math.floor((e.ts - breakStart) / 1000)); breakStart = null; } status = "off"; }
  }
  const now = serverNow();
  if (workStart !== null && now > workStart) grossWorkedSec += workHeld ? 0 : Math.floor((now - workStart) / 1000);
  if (breakStart !== null && now > breakStart) breakSec += breakHeld ? 0 : Math.floor((now - breakStart) / 1000);
  const firstInEntry = entries.find(e => e.type === "in") || entries[0] || null;
  const outEntries = entries.filter(e => e.type === "out");
  const lastOutEntry = outEntries.length ? outEntries[outEntries.length - 1] : null;
  return { entries, firstInEntry, lastOutEntry, firstIn: firstInEntry?.ts || att.checkInTime || null, lastOut: lastOutEntry?.ts || att.checkOutTime || null, grossWorkedSec, breakSec, netWorkedSec: grossWorkedSec, workedSec: grossWorkedSec, regularSec: Math.min(grossWorkedSec, 8 * 3600), overtimeSec: Math.max(0, grossWorkedSec - 8 * 3600), status, workStart, breakStart };
}
export function evaluatePunctuality(member, firstInTs, dateKey, tFn = null, timeZone = ACTIVE_TIMEZONE) {
  if (!firstInTs) return { status: "none", diffMin: 0, label: "" };
  const [hh, mm] = String(member?.shiftStart || "09:00").split(":").map(Number);
  if (isNaN(hh) || isNaN(mm)) return { status: "none", diffMin: 0, label: "" };
  const [y, m, d] = String(dateKey).split("-").map(Number);
  const shiftStartMs = zonedWallTimeToMs(y || 1970, m || 1, d || 1, hh, mm, 0, 0, timeZone);
  const diffMin = Math.round((firstInTs - shiftStartMs) / 60000);
  const graceMin = Number((!member?.lateDeduction && ACTIVE_LATE?.enabled ? ACTIVE_LATE.graceMinutes : undefined) ?? member?.graceMinutes ?? 10);
  if (diffMin > graceMin) {
    const label = tFn ? tFn("lateMinutesShort", { mins: diffMin }) : DEFAULT_LABELS.lateShort(diffMin);
    return { status: "late", diffMin, label };
  }
  if (diffMin < -graceMin) {
    const absMin = Math.abs(diffMin);
    const label = tFn ? tFn("earlyMinutesShort", { mins: absMin }) : DEFAULT_LABELS.earlyShort(absMin);
    return { status: "early", diffMin: absMin, label };
  }
  const onTimeLabel = tFn ? tFn("onTimeLabel") : DEFAULT_LABELS.onTime;
  return { status: "ontime", diffMin, label: onTimeLabel };
}
export function normalizePayrollSchedule(raw = {}) {
  const cycle = raw?.cycle === "weekly" ? "weekly" : "monthly";
  const weeklyPayMode = raw?.weeklyPayMode === "hourly" ? "hourly" : "monthly_div_4";
  const paydayWeekday = Number.isInteger(Number(raw?.paydayWeekday))
    ? Math.min(6, Math.max(0, Number(raw.paydayWeekday)))
    : 4;
  const periodStartWeekday = Number.isInteger(Number(raw?.periodStartWeekday))
    ? Math.min(6, Math.max(0, Number(raw.periodStartWeekday)))
    : 4;
  const paydayDayOfMonth = Math.min(28, Math.max(1, Number(raw?.paydayDayOfMonth || 5)));
  const periodStartDayOfMonth = Math.min(28, Math.max(1, Number(raw?.periodStartDayOfMonth || 1)));
  // نهاية الفترة: إذا ما انحددت، بتكون قبل البداية بيوم (0 بالشهري = آخر الشهر)
  const endW = Number(raw?.periodEndWeekday ?? NaN), endD = Number(raw?.periodEndDayOfMonth ?? NaN);
  const periodEndWeekday = Number.isInteger(endW) && endW >= 0 && endW <= 6 ? endW : (periodStartWeekday + 6) % 7;
  const periodEndDayOfMonth = Number.isInteger(endD) && endD >= 0 && endD <= 28 ? endD : (periodStartDayOfMonth > 1 ? periodStartDayOfMonth - 1 : 0);
  return {
    periodEndWeekday,
    periodEndDayOfMonth,
    cycle,
    weeklyPayMode,
    paydayWeekday,
    periodStartWeekday,
    paydayDayOfMonth,
    periodStartDayOfMonth,
  };
}
// وقت مكتوب "2027-01-02" + "09:30" بتوقيت المتجر، مش بتوقيت التلفون
export function wallTimeToMs(date, time, timeZone = ACTIVE_TIMEZONE) {
  const [y, m, d] = String(date).split("-").map(Number), [h, min] = String(time).split(":").map(Number);
  return zonedWallTimeToMs(y, m, d, h, min, 0, 0, timeZone);
}
function formatDateKeyUtcNoon(dateObj) {
  const p = n => String(n).padStart(2, "0");
  return `${dateObj.getUTCFullYear()}-${p(dateObj.getUTCMonth() + 1)}-${p(dateObj.getUTCDate())}`;
}
export function getPayrollPeriodAndNextPayday(scheduleRaw = {}, refDate = new Date(), timeZone = ACTIVE_TIMEZONE) {
  const s = normalizePayrollSchedule(scheduleRaw);
  const refP = getZonedParts(refDate.getTime ? refDate.getTime() : serverNow(), timeZone);
  const now = new Date(Date.UTC(refP.year, refP.month - 1, refP.day, 12, 0, 0));

  if (s.cycle === "weekly") {
    const diffToPay = (s.paydayWeekday - now.getUTCDay() + 7) % 7;
    const nextPayday = new Date(now);
    nextPayday.setUTCDate(now.getUTCDate() + diffToPay);

    const diffSinceStart = (now.getUTCDay() - s.periodStartWeekday + 7) % 7;
    const periodStart = new Date(now);
    periodStart.setUTCDate(now.getUTCDate() - diffSinceStart);
    const periodEnd = new Date(periodStart);
    periodEnd.setUTCDate(periodStart.getUTCDate() + ((s.periodEndWeekday - s.periodStartWeekday + 7) % 7 || 6)); // نفس اليوم = أسبوع كامل

    return {
      cycle: "weekly",
      weeklyPayMode: s.weeklyPayMode,
      start: formatDateKeyUtcNoon(periodStart),
      end: formatDateKeyUtcNoon(periodEnd),
      nextPayday: formatDateKeyUtcNoon(nextPayday),
      daysRemaining: diffToPay,
    };
  }

  let payYear = now.getUTCFullYear();
  let payMonth = now.getUTCMonth();
  if (now.getUTCDate() > s.paydayDayOfMonth) {
    payMonth += 1;
    if (payMonth > 11) { payMonth = 0; payYear += 1; }
  }
  const nextPayday = new Date(Date.UTC(payYear, payMonth, s.paydayDayOfMonth, 12, 0, 0));
  const daysRemaining = Math.max(0, Math.round((nextPayday.getTime() - now.getTime()) / 86400000));

  const startMonth = now.getUTCDate() >= s.periodStartDayOfMonth ? now.getUTCMonth() : now.getUTCMonth() - 1;
  const periodStart = new Date(Date.UTC(now.getUTCFullYear(), startMonth, s.periodStartDayOfMonth, 12, 0, 0));
  const endDay = s.periodEndDayOfMonth;
  const endMonth = periodStart.getUTCMonth() + (endDay === 0 || endDay >= s.periodStartDayOfMonth ? 0 : 1);
  const periodEnd = endDay === 0
    ? new Date(Date.UTC(periodStart.getUTCFullYear(), endMonth + 1, 0, 12, 0, 0))
    : new Date(Date.UTC(periodStart.getUTCFullYear(), endMonth, endDay, 12, 0, 0));

  return {
    cycle: "monthly",
    weeklyPayMode: s.weeklyPayMode,
    start: formatDateKeyUtcNoon(periodStart),
    end: formatDateKeyUtcNoon(periodEnd),
    nextPayday: formatDateKeyUtcNoon(nextPayday),
    daysRemaining,
  };
}
export function getDefaultPayrollRange(scheduleRaw = {}, timeZone = ACTIVE_TIMEZONE) {
  const info = getPayrollPeriodAndNextPayday(scheduleRaw, new Date(), timeZone);
  return { start: info.start, end: info.end, info };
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
function computeMemberShiftHours(member = {}) {
  const parseMin = (hhmm) => {
    const [h, m] = String(hhmm || "").split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
  };
  const s = parseMin(member?.shiftStart || "09:00");
  const e = parseMin(member?.shiftEnd || "17:00");
  if (s === null || e === null) return 8;
  let diff = e - s;
  if (diff <= 0) diff += 24 * 60;
  return Math.max(0.5, Number((diff / 60).toFixed(2)));
}
function computeEarlyLeaveDaysForDay(member = {}, dayEntries = [], workedHours = 0) {
  const hasEarlyLeave = dayEntries.some(e => !e.synthetic && e.type === "out" && Boolean(e.earlyLeave));
  if (!hasEarlyLeave) return 0;
  const policy = normalizeEarlyLeavePolicy(member?.earlyLeavePolicy);
  if (policy === "half_day") return 0.5;
  const shiftHours = computeMemberShiftHours(member);
  const missingHours = Math.max(0, shiftHours - workedHours);
  return Math.min(1, Number((missingHours / shiftHours).toFixed(4)));
}
// خصم التأخير: بيشتغل إذا فعّله المالك، ومن تاريخ التفعيل وطالع
export function computeLate(member = {}, att = {}, dateKey, meta = {}, timeZone = ACTIVE_TIMEZONE) {
  meta = policyMeta(member, meta);
  const cfg = meta?.lateDeduction;
  if (!cfg?.enabled || !cfg.since || dateKey < cfg.since) return null;
  if (new Set(getEffectiveOffDays(member, meta)).has(new Date(`${dateKey}T12:00:00Z`).getUTCDay())) return null;
  let prev = "out", first = null;
  for (const e of getEffectiveEntriesForDate(att, dateKey, timeZone)) {
    if (e.type === "in" && prev === "out" && !e.synthetic) { first = e; break; }
    prev = e.type;
  }
  if (!first) return null;
  const p = evaluatePunctuality({ ...member, graceMinutes: cfg.graceMinutes ?? member.graceMinutes }, first.ts, dateKey, null, timeZone);
  if (p.status !== "late") return null;
  // كم من اليوم بينخصم: الدقايق الفعلية، أو مقرّبة لأعلى، أو قيمة ثابتة لكل مرة
  const shiftMin = computeMemberShiftHours(member) * 60, step = Number(cfg.roundMinutes || 30);
  const base = cfg.method === "fixed" ? Number(cfg.fixedDays || 0.25) : (cfg.method === "round" ? Math.ceil(p.diffMin / step) * step : p.diffMin) / shiftMin;
  const days = Math.min(1, Number((base * Number(cfg.multiplier || 1)).toFixed(4)));
  return { minutes: p.diffMin, days, entryId: first.id, ts: first.ts, forgiven: Boolean(first.lateForgiven) };
}

// سجل خصومات التأخير: كل يوم بينحسب مرة وحدة وبينقفل، وما بينعاد حسابه إلا إذا تغيّر وقت الدخول أو المسامحة
export function planLateLedger(member = {}, att = {}, meta = {}, timeZone = ACTIVE_TIMEZONE, todayKey = getDateKeyFromTs(serverNow(), timeZone)) {
  meta = policyMeta(member, meta);
  const cfg = meta?.lateDeduction || {}, r4 = n => Number(n.toFixed(4));
  const ledger = { ...(att.lateLedger || {}) }, changes = {}, lc = { ...(member.leaveConfig || {}) };
  const result = () => ({ ledger, changes, leaveConfig: lc });
  if (!Object.keys(att.entries || {}).length) return result();
  const usedKey = kind => kind === "annual" ? "annualUsed" : "monthlyUsed";
  const periodOf = kind => (kind === "annual" ? lc.lastYearlyPeriodKey : lc.lastMonthlyPeriodKey) || "";
  const refund = rec => {
    if (!(rec.leaveDays > 0)) return;
    const k = usedKey(rec.kind), used = Number(lc[k] ?? (rec.kind === "annual" ? lc.yearlyUsed : 0) ?? 0);
    // إذا الفترة اتجددت، بيرجع الرصيد على المرحّل
    const fromUsed = (rec.period || "") === periodOf(rec.kind) ? Math.min(used, rec.leaveDays) : 0;
    lc[k] = r4(used - fromUsed);
    const rest = r4(rec.leaveDays - fromUsed), carry = rec.kind === "annual" ? "yearlyCarriedOver" : "monthlyCarriedOver";
    if (rest > 0) lc[carry] = r4(Number(lc[carry] || 0) + rest);
  };
  const keys = new Set(Object.keys(ledger));
  if (cfg.enabled && cfg.since) {
    let ms = Date.parse(`${todayKey}T12:00:00Z`);
    for (let i = 0; i < 62; i += 1, ms -= 86400000) {
      const k = new Date(ms).toISOString().slice(0, 10);
      if (k >= cfg.since) keys.add(k);
    }
  }
  [...keys].sort().forEach(day => {
    const have = ledger[day];
    if (have) {
      let prev = "out", first = null;
      for (const e of getEffectiveEntriesForDate(att, day, timeZone)) {
        if (e.type === "in" && prev === "out" && !e.synthetic) { first = e; break; }
        prev = e.type;
      }
      if (first && first.ts === have.ts && Boolean(first.lateForgiven) === Boolean(have.forgiven)) return;
      refund(have);
      delete ledger[day];
      changes[day] = null;
    }
    const want = computeLate(member, att, day, meta, timeZone);
    if (!want) return;
    const rec = { ts: want.ts, entryId: want.entryId, minutes: want.minutes, forgiven: want.forgiven, free: false, days: 0, leaveDays: 0, salaryDays: 0, kind: "", period: "" };
    if (!want.forgiven && member.payType !== "hourly") {
      const usedFree = Object.entries(ledger).filter(([k, v]) => k.slice(0, 7) === day.slice(0, 7) && k < day && v.free).length;
      if (usedFree < Number(cfg.freePerMonth || 0)) rec.free = true;
      else {
        rec.days = want.days;
        const source = cfg.source || "salary";
        if (source === "salary") rec.salaryDays = want.days;
        else {
          const info = leaveInfoOf({ ...member, leaveConfig: lc }, meta);
          rec.kind = source === "balance" ? info.mode : source;
          const left = rec.kind === "annual" ? info.annualRemaining : info.monthlyRemaining;
          rec.leaveDays = r4(meta.leaveOverdraft ? want.days : Math.min(want.days, left));
          if (rec.leaveDays > 0) {
            const k = usedKey(rec.kind);
            lc[k] = r4(Number(info[k] || 0) + rec.leaveDays);
            rec.period = periodOf(rec.kind);
          }
          if (cfg.fallback !== "none") rec.salaryDays = r4(want.days - rec.leaveDays);
        }
      }
    }
    ledger[day] = rec;
    changes[day] = rec;
  });
  return result();
}
// الدوام الليلي (بيخلص تاني يوم) بينحسب كله على يوم بدايته
function payrollDay(member, att, day, timeZone) {
  const [sh, sm] = String(member.shiftStart || "09:00").split(":").map(Number);
  const [eh, em] = String(member.shiftEnd || "17:00").split(":").map(Number);
  if (eh * 60 + em > sh * 60 + sm) {
    const entries = getEffectiveEntriesForDate(att, day, timeZone);
    return { entries, sum: computeDaySummary(entries, day, timeZone) };
  }
  const from = wallTimeToMs(day, member.shiftStart || "09:00", timeZone) - 4 * 3600000, to = from + 86400000;
  const entries = preparedEntries(att).filter(e => e.ts >= from && e.ts < to);
  const sum = computeDaySummary(entries, day, timeZone);
  // وردية لسا شغالة بعد نص الليل
  const last = entries[entries.length - 1], now = serverNow();
  if (last && last.type === "in" && !last.held && now < to && getDateKeyFromTs(now, timeZone) !== day) {
    const extra = Math.max(0, Math.floor((now - last.ts) / 1000));
    sum.grossWorkedSec += extra; sum.netWorkedSec += extra; sum.workedSec += extra;
  }
  return { entries, sum };
}

// البريك: مدفوع أو لا، وكم دقيقة مسموح (من إعدادات المالك)
export function getBreakPolicy(meta = {}) {
  const b = meta?.breakPolicy || {};
  return { paid: b.paid === true, minutes: Math.max(0, Number(b.minutes ?? 60) || 0) };
}

// خلص وقت البريك المسموح لهاليوم؟ (الوردية اللي بتعدي نص الليل بتنحسب على يوم بدايتها)
function breakUsedUp(member, att = {}, meta = {}, timeZone = ACTIVE_TIMEZONE) {
  let prev = "out", start = null;
  for (const e of Object.values(att.entries || {}).sort((a, b) => Number(a.ts) - Number(b.ts))) {
    if (e.type === "in" && prev === "out") start = Number(e.ts);
    prev = e.type;
  }
  if (start === null) return false;
  return payrollDay(member, att, getDateKeyFromTs(start, timeZone), timeZone).sum.breakSec >= getBreakPolicy(meta).minutes * 60;
}

// مضاعف ساعة الإضافي من إعدادات المالك (1.5 إذا ما حدد)
export function getOvertimePrice(meta = {}) {
  const v = Number(meta?.overtimePrice?.value);
  return v > 0 && meta.overtimePrice.type !== "fixed" ? v : 1.5;
}

// الوقت المحسوب: الشغل، وفوقه البريك المدفوع لحد المدة المسموحة
function creditedSecOf(sum, meta) {
  const policy = getBreakPolicy(meta);
  return sum.netWorkedSec + (policy.paid ? Math.min(sum.breakSec, policy.minutes * 60) : 0);
}

// [الوقت المحسوب، الحد اللي بعده إضافي] بالثواني
function dayOtOf(member, sum, meta) {
  return member?.payType === "hourly" ? [sum.netWorkedSec, 8 * 3600] : [creditedSecOf(sum, meta), computeMemberShiftHours(member) * 3600];
}

// نسبة النقص عن الدوام المطلوب (0 = يوم كامل)
function shortfallOf(member, sum, meta) {
  const required = computeMemberShiftHours(member) * 3600; // الدوام الرسمي
  const gap = required - creditedSecOf(sum, meta);
  // لحد 10 دقايق نقص بنسامح فيها
  return gap <= 600 ? 0 : Math.min(1, Number((gap / required).toFixed(4)));
}

function excusedLate(member, rec) {
  if (!rec) return 0;
  const time = Number(rec.minutes || 0) / (computeMemberShiftHours(member) * 60);
  return rec.forgiven ? time : Math.min(time, Number(rec.leaveDays || 0) + Number(rec.salaryDays || 0));
}

// اللي داوم وطلع بكير بدون طلب: النقص من رصيد الإجازات، وإذا خلص من الراتب
export function planShortLedger(member = {}, att = {}, meta = {}, lateLedger = {}, timeZone = ACTIVE_TIMEZONE, todayKey = getDateKeyFromTs(serverNow(), timeZone)) {
  meta = policyMeta(member, meta);
  const lc = { ...(member.leaveConfig || {}) }, records = { ...(lc.shortDays || {}) }, changes = {}, settled = {}, r4 = n => Number(n.toFixed(4));
  const result = () => { lc.shortDays = records; return { records, changes, settled, leaveConfig: lc }; };
  if (member.payType === "hourly" || !Object.keys(att.entries || {}).length) return result();
  const usedKey = kind => kind === "annual" ? "annualUsed" : "monthlyUsed";
  const periodOf = kind => (kind === "annual" ? lc.lastYearlyPeriodKey : lc.lastMonthlyPeriodKey) || "";
  const from = ledgerStart(member, att, lc, meta, timeZone), end = Date.parse(`${todayKey}T12:00:00Z`);
  // اللي انخصم وقت الموافقة على المغادرة بيرجع، وبعدين بينخصم النقص الفعلي بس
  const early = approvedLeaves().filter(r => r.uid === member.uid && r.type === "early_leave" && r.status === "approved");
  for (const r of early) {
    const day = r.exitDate || r.fromDate || "", days = Number(r.deductedDays || 0);
    if (r.settledDays !== undefined || !(day >= from && day < todayKey)) continue;
    const kind = (r.balanceMode || leaveInfoOf({ ...member, leaveConfig: lc }, meta).mode) === "annual" ? "annual" : "monthly";
    const back = Math.min(Number(lc[usedKey(kind)] || 0), days);
    lc[usedKey(kind)] = r4(Number(lc[usedKey(kind)] || 0) - back);
    const carry = kind === "annual" ? "yearlyCarriedOver" : "monthlyCarriedOver";
    if (days > back) lc[carry] = r4(Number(lc[carry] || 0) + days - back);
    settled[r.id] = days;
  }
  for (let ms = Date.parse(`${from}T12:00:00Z`); ms < end; ms += 86400000) {
    const day = new Date(ms).toISOString().slice(0, 10), { entries, sum } = payrollDay(member, att, day, timeZone), have = records[day];
    const approved = early.some(r => (r.exitDate || r.fromDate) === day);
    let missing = 0;
    if (sum.grossWorkedSec > 0 && (approved || member.absenceSource !== "salary_only")) {
      missing = r4(Math.max(0, shortfallOf(member, sum, meta) - excusedLate(member, lateLedger[day])));
    }
    if (have && have.missing === missing) continue;
    if (!have && !missing) continue;
    if (have) {
      if (have.leaveDays > 0) {
        const k = usedKey(have.kind), used = Number(lc[k] || 0);
        const back = (have.period || "") === periodOf(have.kind) ? Math.min(used, have.leaveDays) : 0;
        lc[k] = r4(used - back);
        const carry = have.kind === "annual" ? "yearlyCarriedOver" : "monthlyCarriedOver";
        if (have.leaveDays > back) lc[carry] = r4(Number(lc[carry] || 0) + have.leaveDays - back);
      }
      delete records[day]; changes[day] = null;
    }
    if (!missing) continue;
    const info = leaveInfoOf({ ...member, leaveConfig: lc }, meta), kind = info.mode;
    const leaveDays = r4(meta.leaveOverdraft ? missing : Math.max(0, Math.min(missing, info.remaining)));
    if (leaveDays > 0) lc[usedKey(kind)] = r4(Number(info[usedKey(kind)] || 0) + leaveDays);
    records[day] = changes[day] = { missing, leaveDays, kind, period: periodOf(kind) };
  }
  return result();
}

// الخصم من الرصيد بيبدأ من فترة الراتب الماضية، ومش قبل التعيين أو أول دوام
function ledgerStart(member, att, lc, meta, timeZone) {
  const current = getPayrollPeriodAndNextPayday(meta.payrollSchedule || {}, new Date(), timeZone).start;
  const previous = getPayrollPeriodAndNextPayday(meta.payrollSchedule || {}, new Date(Date.parse(`${current}T12:00:00Z`) - 86400000), timeZone).start;
  const first = Math.min(...Object.values(att.entries || {}).map(e => Number(e.ts) || Infinity));
  const added = [member.createdAt ? getDateKeyFromTs(member.createdAt, timeZone) : "", Number.isFinite(first) ? getDateKeyFromTs(first, timeZone) : ""].filter(Boolean).sort()[0] || "";
  return [previous, lc.hireDate || member.hireDate || "", added].sort().pop();
}

// الغياب بدون طلب من رصيد الإجازات (إذا المالك اختار هيك): كل يوم بينسجّل مرة، وبيرجع الرصيد إذا انضاف دوام أو إجازة لليوم
export function planAbsenceLedger(member = {}, att = {}, meta = {}, timeZone = ACTIVE_TIMEZONE, todayKey = getDateKeyFromTs(serverNow(), timeZone)) {
  meta = policyMeta(member, meta);
  const lc = { ...(member.leaveConfig || {}) }, records = { ...(lc.absenceDays || {}) }, changes = {}, r4 = n => Number(n.toFixed(4));
  const fromBalance = member.absenceSource !== "salary_only";
  const periodStart = getPayrollPeriodAndNextPayday(meta.payrollSchedule || {}, new Date(), timeZone).start;
  const usedKey = kind => kind === "annual" ? "annualUsed" : "monthlyUsed";
  const periodOf = kind => (kind === "annual" ? lc.lastYearlyPeriodKey : lc.lastMonthlyPeriodKey) || "";
  const workedOn = day => { const { sum } = payrollDay(member, att, day, timeZone); return sum.grossWorkedSec > 0 || Boolean(sum.held); };
  Object.entries(records).forEach(([day, rec]) => {
    if (!workedOn(day) && !leaveOn(member.uid, day) && (fromBalance || day < periodStart)) return;
    if (rec.leaveDays > 0) {
      const k = usedKey(rec.kind), used = Number(lc[k] || 0);
      const back = (rec.period || "") === periodOf(rec.kind) ? Math.min(used, rec.leaveDays) : 0;
      lc[k] = r4(used - back);
      const carry = rec.kind === "annual" ? "yearlyCarriedOver" : "monthlyCarriedOver";
      if (rec.leaveDays > back) lc[carry] = r4(Number(lc[carry] || 0) + rec.leaveDays - back);
    }
    delete records[day];
    changes[day] = null;
  });
  if (fromBalance && member.payType !== "hourly" && Object.keys(att.entries || {}).length) {
    const offDays = new Set(getEffectiveOffDays(member, meta)), end = Date.parse(`${todayKey}T12:00:00Z`);
    const from = ledgerStart(member, att, lc, meta, timeZone);
    for (let ms = Math.max(Date.parse(`${from}T12:00:00Z`), end - 62 * 86400000); ms < end; ms += 86400000) {
      const day = new Date(ms).toISOString().slice(0, 10);
      if (records[day] || offDays.has(new Date(ms).getUTCDay()) || leaveOn(member.uid, day) || workedOn(day)) continue;
      const info = leaveInfoOf({ ...member, leaveConfig: lc }, meta), kind = info.mode;
      const leaveDays = r4(meta.leaveOverdraft ? 1 : Math.max(0, Math.min(1, info.remaining)));
      if (leaveDays > 0) lc[usedKey(kind)] = r4(Number(info[usedKey(kind)] || 0) + leaveDays);
      records[day] = changes[day] = { leaveDays, kind, period: periodOf(kind) };
    }
  }
  lc.absenceDays = records;
  return { records, changes, leaveConfig: lc };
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
function parseDateKeyToUtcNoon(val, timeZone = ACTIVE_TIMEZONE) {
  if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    const [y, m, d] = val.trim().split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  }
  const p = getZonedParts(val || serverNow(), timeZone);
  return new Date(Date.UTC(p.year, p.month - 1, p.day, 12, 0, 0));
}
function countDaysBreakdown(startMs, endMs, offDaysSet, timeZone = ACTIVE_TIMEZONE) {
  const startDay = parseDateKeyToUtcNoon(getDateKeyFromTs(startMs, timeZone), timeZone);
  const endDay = parseDateKeyToUtcNoon(getDateKeyFromTs(endMs, timeZone), timeZone);
  if (endDay.getTime() < startDay.getTime()) {
    return { totalDays: 1, offDaysCount: 0, workingDaysCount: 1 };
  }
  const cur = new Date(startDay);
  let totalDays = 0, offDaysCount = 0, workingDaysCount = 0;
  while (cur.getTime() <= endDay.getTime()) {
    totalDays += 1;
    if (offDaysSet.has(cur.getUTCDay())) offDaysCount += 1;
    else workingDaysCount += 1;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return { totalDays: Math.max(1, totalDays), offDaysCount, workingDaysCount: Math.max(0, workingDaysCount) };
}

let approvedLeaves = () => [];
const leaveOn = (uid, day) => approvedLeaves().find(r => r.uid === uid && r.type === "leave" && r.status === "approved" && r.fromDate <= day && day <= r.toDate);
function unpaidLeavePart(r, day) {
  const total = Number(r.deductedDays || 0) + Number(r.salaryDays || 0), index = Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${r.fromDate}T12:00:00Z`)) / 86400000);
  return Math.max(0, Math.min(1, Number((index + 1 - (total - Number(r.salaryDays || 0))).toFixed(4))));
}
export function buildPayrollDaysBreakdown(member, att = {}, startStr, endStr, overtimeMult = 1.5, options = {}) {
  return withEntriesMemo(() => buildPayrollDaysBreakdownRaw(member, att, startStr, endStr, overtimeMult, options));
}
function buildPayrollDaysBreakdownRaw(member, att = {}, startStr, endStr, overtimeMult = 1.5, options = {}) {
  overtimeMult = getOvertimePrice(options.storeMeta);
  const tz = getStoreTimeZone(options.storeMeta);
  const startDay = parseDateKeyToUtcNoon(startStr, tz);
  const endDay = parseDateKeyToUtcNoon(endStr, tz);
  const offDaysSet = new Set(getEffectiveOffDays(member, options.storeMeta || {}));
  const schedule = normalizePayrollSchedule(options.payrollSchedule || options.storeMeta?.payrollSchedule || {});
  const payType = (schedule.cycle === "weekly" && schedule.weeklyPayMode === "hourly") ? "hourly" : normalizePayType(member.payType);
  const payRate = Math.max(0, Number(member.payRate || 0));
  const dailyCapHours = Math.max(1, Number(options.dailyStandardHours ?? options.storeMeta?.dailyStandardHours ?? 8));
  const payOffDays = typeof options.payOffDays === "boolean" ? options.payOffDays : (member?.payOffDays !== false);

  const leaveCfg = member?.leaveConfig || {};
  const annualAllowance = Math.max(0, Number(leaveCfg.annualAllowance || 0));
  const annualUsed = Math.max(0, Number(leaveCfg.annualUsed || 0));
  let remainingLeave = Math.max(0, annualAllowance - annualUsed);

  const days = [];
  const cur = new Date(startDay);
  const todayKey = getDateKeyFromTs(serverNow(), tz);

  const latePlan = planLateLedger(member, att, options.storeMeta || {}, tz), lateLedger = latePlan.ledger;
  const absencePlan = planAbsenceLedger({ ...member, leaveConfig: latePlan.leaveConfig }, att, options.storeMeta || {}, tz), absence = absencePlan.records;
  const shortPlan = planShortLedger({ ...member, leaveConfig: absencePlan.leaveConfig }, att, options.storeMeta || {}, lateLedger, tz), short = shortPlan.records;
  // قبل التعيين: مش غياب (ما إله راتب عنهم). وبعد التعيين وقبل ما ينضاف عالتطبيق: ما بينخصم إشي
  const createdKey = member.createdAt ? getDateKeyFromTs(member.createdAt, tz) : "";
  const firstTs = Math.min(...Object.values(att.entries || {}).map(e => Number(e.ts) || Infinity));
  const firstKey = Number.isFinite(firstTs) ? getDateKeyFromTs(firstTs, tz) : "";
  const trackFrom = createdKey && firstKey && firstKey < createdKey ? firstKey : createdKey;
  const hireKey = leaveCfg.hireDate || member.hireDate || createdKey;

  while (cur.getTime() <= endDay.getTime()) {
    const dk = formatDateKeyUtcNoon(cur);
    const { entries: dayEntries, sum } = payrollDay(member, att, dk, tz);
    const isOff = offDaysSet.has(cur.getUTCDay());
    const workedH = sum.grossWorkedSec / 3600;
    const isFuture = dk > todayKey;

    let status = "absent";
    let deductionReason = "";
    let dayPay = 0;
    let leaveSalaryDays = 0, absentLeaveDays = 0, shortLeaveDays = 0;
    let earlyLeaveDeductDays = 0, lateDeductDays = 0, lateLeaveDays = 0, lateMin = 0, lateTimeDays = 0;

    if (workedH > 0) {
      status = "present";
      const regH = Math.min(workedH, dailyCapHours);
      const otH = Math.max(0, workedH - dailyCapHours);
      if (payType === "hourly") {
        dayPay = regH * payRate + otH * payRate * overtimeMult;
      } else {
        const dailyBase = schedule.cycle === "weekly" && schedule.weeklyPayMode === "monthly_div_4"
          ? (payRate / 4) / 7
          : payRate / 30;
        dayPay = dailyBase + otH * (dailyBase / dailyCapHours) * overtimeMult;
      }
      // طلب مقبول: المدير خصم من الرصيد وقت القبول، واللي ما غطّاه الرصيد بس بينخصم من الراتب
      const approved = dayEntries.find(e => !e.synthetic && e.type === "out" && typeof e.salaryDays === "number");
      const late = payType === "hourly" ? null : lateLedger[dk];
      if (late && dayEntries.length) {
        lateTimeDays = late.minutes / (computeMemberShiftHours(member) * 60);
        if (!late.forgiven && !late.free) {
          lateDeductDays = Number(late.salaryDays || 0);
          lateLeaveDays = Number(late.leaveDays || 0);
          lateMin = late.minutes;
          const base = schedule.cycle === "weekly" && schedule.weeklyPayMode === "monthly_div_4" ? (payRate / 4) / 7 : payRate / 30;
          dayPay = Math.max(0, dayPay - lateDeductDays * base);
        }
      }
      // المغادرة المحسوبة من ساعات العمل بتشمل وقت التأخير، فما بنخصمه مرتين
      const rawEarlyDays = approved ? approved.salaryDays : Math.max(0, computeEarlyLeaveDaysForDay(member, dayEntries, workedH) - lateTimeDays);
      if (rawEarlyDays > 0) {
        earlyLeaveDeductDays = rawEarlyDays;
        if (payType === "fixed") {
          const dailyBase = schedule.cycle === "weekly" && schedule.weeklyPayMode === "monthly_div_4"
            ? (payRate / 4) / 7
            : payRate / 30;
          dayPay = Math.max(0, dayPay - rawEarlyDays * dailyBase);
        }
        deductionReason = `خصم مغادرة مبكرة (${(rawEarlyDays * 100).toFixed(0)}%)`;
      }
    } else if (sum.held) {
      status = "held";
      deductionReason = `دوام أطول من ${MAX_SHIFT_HOURS} ساعة بانتظار الموافقة`;
    } else if (hireKey && dk < hireKey) {
      status = "not_hired";
      deductionReason = "قبل تاريخ التعيين";
    } else if (trackFrom && dk < trackFrom && !leaveOn(member.uid, dk)) {
      status = "untracked";
      deductionReason = "قبل إضافته على التطبيق";
    } else if (isOff) {
      status = "off";
      if (!payOffDays && remainingLeave <= 0) {
        status = "off_unpaid";
        deductionReason = "عطلة غير مدفوعة (رصيد الإجازات منتهي)";
      } else if (!payOffDays && remainingLeave > 0) {
        remainingLeave = Math.max(0, remainingLeave - 1);
        deductionReason = "مغطاة من رصيد الإجازة السنوية";
      }
    } else if (leaveOn(member.uid, dk)) {
      status = "leave_covered";
      deductionReason = "إجازة مقبولة";
      // إذا الإجازة أطول من الرصيد، الزيادة (آخر أيامها) من الراتب
      leaveSalaryDays = unpaidLeavePart(leaveOn(member.uid, dk), dk);
    } else if (dk < todayKey) {
      absentLeaveDays = Number(absence[dk]?.leaveDays || 0);
      status = absentLeaveDays >= 1 ? "absent_balance" : "absent_unpaid";
      deductionReason = absentLeaveDays >= 1 ? "غياب من رصيد الإجازات" : "غياب بدون إجازة";
    } else {
      status = "upcoming";
    }

    // الراتب الثابت على الدوام الفعلي: اليوم اللي ما انكبس فيه "بدء العمل" ما بينحسب، والناقص على قد ساعاته
    let paidUnit = 0;
    if (payType !== "hourly") {
      if (status === "present") {
        // يوم اليوم لسا ما خلص، فما بنحسب عليه نقص
        const missing = dk >= todayKey ? 0 : Math.max(0, shortfallOf(member, sum, options.storeMeta) - excusedLate(member, lateLedger[dk]));
        shortLeaveDays = Math.min(missing, Number(short[dk]?.leaveDays || 0));
        const salaryShort = missing - shortLeaveDays;
        paidUnit = Math.max(0, 1 - salaryShort - lateDeductDays);
        earlyLeaveDeductDays = Number(salaryShort.toFixed(4));
        deductionReason = salaryShort > 0 ? `ساعات ناقصة من الراتب (${(salaryShort * 100).toFixed(0)}%)` : shortLeaveDays > 0 ? `ساعات ناقصة من رصيد الإجازات (${(shortLeaveDays * 100).toFixed(0)}%)` : "";
        const dailyBase = schedule.cycle === "weekly" && schedule.weeklyPayMode === "monthly_div_4" ? (payRate / 4) / 7 : payRate / 30;
        const shiftH = computeMemberShiftHours(member);
        dayPay = paidUnit * dailyBase + Math.max(0, creditedSecOf(sum, options.storeMeta) / 3600 - shiftH) * (dailyBase / shiftH) * overtimeMult;
      } else if (!isFuture) {
        if (status === "off") paidUnit = firstKey && dk >= firstKey ? 1 : 0;
        else if (status === "leave_covered") paidUnit = Math.max(0, 1 - leaveSalaryDays);
        else if (status === "absent_balance") paidUnit = 1;
        else if (status === "absent_unpaid") paidUnit = absentLeaveDays;
        dayPay = paidUnit * (schedule.cycle === "weekly" && schedule.weeklyPayMode === "monthly_div_4" ? (payRate / 4) / 7 : payRate / 30);
      }
    }

    days.push({
      paidUnit,
      shortLeaveDays,
      lateLeaveDays,
      lateDeductDays,
      lateMin,
      dateKey: dk,
      status,
      firstIn: sum.firstIn,
      lastOut: sum.lastOut,
      breakSec: sum.breakSec,
      netWorkedSec: sum.netWorkedSec,
      workedHours: workedH,
      dayPay,
      earlyLeaveDeductDays,
      leaveSalaryDays,
      absentLeaveDays,
      deductionReason,
    });
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  // الرصيد بعد كل الخصومات (حتى قبل ما تنحفظ من حساب المالك)
  days.leaveConfig = shortPlan.leaveConfig;
  days.todayKey = todayKey;
  return days;
}

export function calcMemberPayrollForRange(member, att = {}, startMs, endMs, overtimeMult = 1.5, options = {}) {
  return withEntriesMemo(() => calcMemberPayrollForRangeRaw(member, att, startMs, endMs, overtimeMult, options));
}
function calcMemberPayrollForRangeRaw(member, att = {}, startMs, endMs, overtimeMult = 1.5, options = {}) {
  overtimeMult = getOvertimePrice(options.storeMeta);
  const tz = getStoreTimeZone(options.storeMeta);
  const startStr = typeof startMs === "string" ? startMs : getDateKeyFromTs(startMs, tz);
  const endStr = typeof endMs === "string" ? endMs : getDateKeyFromTs(endMs, tz);
  const rangeStart = getDayStartEndMs(startStr, tz).start;
  const rangeEnd = getDayStartEndMs(endStr, tz).end;

  const entries = Object.values(att.entries || {}).filter(e => Number(e?.ts || 0) >= rangeStart && Number(e?.ts || 0) <= rangeEnd);
  let grossSec = 0, breakSec = 0;
  const byDay = {};
  if (entries.length > 0) {
    const sorted = [...entries].sort((a, b) => Number(a.ts) - Number(b.ts));
    for (const e of sorted) {
      const dk = getDateKeyFromTs(Number(e.ts || 0), tz);
      (byDay[dk] ||= []).push(e);
    }
    let workStart = null, breakStart = null;
    for (const e of sorted) {
      const ts = Number(e.ts || 0);
      if (e.type === "in") { if (breakStart !== null) { breakSec += Math.max(0, Math.floor((ts - breakStart) / 1000)); breakStart = null; } workStart = ts; }
      else if (e.type === "break") { if (workStart !== null) { grossSec += Math.max(0, Math.floor((ts - workStart) / 1000)); workStart = null; } breakStart = ts; }
      else if (e.type === "out") { if (workStart !== null) { grossSec += Math.max(0, Math.floor((ts - workStart) / 1000)); workStart = null; } if (breakStart !== null) { breakSec += Math.max(0, Math.floor((ts - breakStart) / 1000)); breakStart = null; } }
    }
    const capNow = Math.min(serverNow(), rangeEnd);
    if (workStart !== null && capNow > workStart) grossSec += Math.floor((capNow - workStart) / 1000);
    if (breakStart !== null && capNow > breakStart) breakSec += Math.floor((capNow - breakStart) / 1000);
  }
  const offDaysSet = new Set(getEffectiveOffDays(member, options.storeMeta || {}));
  const stats = countDaysBreakdown(rangeStart, rangeEnd, offDaysSet, tz);
  const payOffDays = typeof options.payOffDays === "boolean" ? options.payOffDays : (member?.payOffDays !== false);
  const overtimeMode = normalizeOvertimeMode(options.overtimeMode || options.storeMeta?.overtimeMode || member?.overtimeMode);
  const dailyCapHours = Math.max(1, Number(options.dailyStandardHours ?? options.storeMeta?.dailyStandardHours ?? 8));

  const schedule = normalizePayrollSchedule(options.payrollSchedule || options.storeMeta?.payrollSchedule || {});
  const isWeeklyFixedDiv4 = schedule.cycle === "weekly" && schedule.weeklyPayMode === "monthly_div_4";

  const daysBreakdown = buildPayrollDaysBreakdown(
    member,
    att,
    startStr,
    endStr,
    overtimeMult,
    { ...options, payOffDays, dailyStandardHours: dailyCapHours, payrollSchedule: schedule }
  );
  // المجموع من تفصيل الأيام: بيشمل الأيام الكاملة داخل وردية ممتدة، وبيستثني الوردية المعلّقة
  grossSec = daysBreakdown.reduce((n, d) => n + d.netWorkedSec, 0);
  breakSec = daysBreakdown.reduce((n, d) => n + d.breakSec, 0);
  const workedHours = grossSec / 3600;
  const breakdownPresentDays = daysBreakdown.filter(d => d.status === "present").length;
  const breakdownOffDays = daysBreakdown.filter(d => d.status === "off" || d.status === "off_unpaid").length;
  const breakdownLeaveDays = daysBreakdown.filter(d => d.status === "leave_covered").length;
  const breakdownUnpaidOffDays = daysBreakdown.filter(d => d.status === "off_unpaid").length;
  const earlyLeaveDeductDays = Number(daysBreakdown.reduce((acc, d) => acc + Number(d.earlyLeaveDeductDays || 0), 0).toFixed(4));
  const lateDeductDays = Number(daysBreakdown.reduce((acc, d) => acc + Number(d.lateDeductDays || 0), 0).toFixed(4));
  const lateMinutes = daysBreakdown.reduce((acc, d) => acc + Number(d.lateMin || 0), 0);
  const lateLeaveDays = Number(daysBreakdown.reduce((acc, d) => acc + Number(d.lateLeaveDays || 0), 0).toFixed(4));
  const unpaidLeaveDays = Number(daysBreakdown.reduce((acc, d) => acc + Number(d.leaveSalaryDays || 0), 0).toFixed(4));
  const absentLeaveDays = Number(daysBreakdown.reduce((acc, d) => acc + Number(d.absentLeaveDays || 0), 0).toFixed(4));
  const absentSalaryDays = Number(daysBreakdown.reduce((acc, d) => acc + (d.status === "absent_unpaid" ? 1 - Number(d.absentLeaveDays || 0) : 0), 0).toFixed(4));
  const notHiredDays = daysBreakdown.filter(d => d.status === "not_hired").length;
  const totalDeductibleDays = notHiredDays + absentSalaryDays + breakdownUnpaidOffDays + earlyLeaveDeductDays + lateDeductDays + unpaidLeaveDays;

  const attendedDays = breakdownPresentDays;
  const shortLeaveDays = Number(daysBreakdown.reduce((n, d) => n + Number(d.shortLeaveDays || 0), 0).toFixed(2));
  const paidDays = Number(daysBreakdown.reduce((n, d) => n + d.paidUnit, 0).toFixed(2));
  const absentDays = absentSalaryDays;

  const leaveCfg = member?.leaveConfig || {};
  const annualAllowance = Math.max(0, Number(leaveCfg.annualAllowance || 0));
  const annualUsed = Math.max(0, Number((daysBreakdown.leaveConfig || leaveCfg).annualUsed || 0));
  const annualRemaining = policyMeta(member, options.storeMeta).leaveOverdraft ? annualAllowance + Number(leaveCfg.yearlyCarriedOver || 0) - annualUsed : Math.max(0, annualAllowance - annualUsed);
  const chargeableAbsentDays = totalDeductibleDays;

  // بالساعة: الإضافي فوق 8 ساعات. الراتب الثابت: فوق ساعات دوام الموظف
  const hourlyPaid = (schedule.cycle === "weekly" && schedule.weeklyPayMode === "hourly") || normalizePayType(member.payType) === "hourly";
  const otCapHours = hourlyPaid ? dailyCapHours : computeMemberShiftHours(member);
  const otDayHours = d => (hourlyPaid ? d.netWorkedSec : creditedSecOf(d, options.storeMeta)) / 3600;
  const otTotalHours = daysBreakdown.reduce((n, d) => n + otDayHours(d), 0);

  let regularHours = 0, overtimeHours = 0;
  if (workedHours > 0) {
    if (overtimeMode === "daily") {
      for (const d of daysBreakdown) {
        const dayH = otDayHours(d);
        regularHours += Math.min(dayH, otCapHours);
        overtimeHours += Math.max(0, dayH - otCapHours);
      }
    } else if (overtimeMode === "attended_days") {
      const standardHours = Math.max(1, attendedDays) * otCapHours;
      regularHours = Math.min(otTotalHours, standardHours);
      overtimeHours = Math.max(0, otTotalHours - standardHours);
    } else {
      const standardHours = Math.max(1, stats.totalDays) * otCapHours;
      regularHours = Math.min(otTotalHours, standardHours);
      overtimeHours = Math.max(0, otTotalHours - standardHours);
    }
  }

  const payRate = Math.max(0, Number(member.payRate || 0));
  const payType = (schedule.cycle === "weekly" && schedule.weeklyPayMode === "hourly")
    ? "hourly"
    : normalizePayType(member.payType);
  const monthRefDays = 30;

  let basePay = 0, overtimePay = 0, unpaidDeduction = 0, earlyLeaveDeduction = 0;
  if (payType === "hourly") {
    basePay = regularHours * payRate;
    overtimePay = overtimeHours * payRate * overtimeMult;
  } else {
    const dailyRate = payRate / monthRefDays;
    const periodBase = isWeeklyFixedDiv4
      ? (payRate / 4)
      : (payRate * (stats.totalDays >= 28 ? 1 : Math.min(1, stats.totalDays / monthRefDays)));
    earlyLeaveDeduction = earlyLeaveDeductDays * dailyRate;
    // إذا ولا يوم ناقص بياخد راتبه كامل (حتى بشباط أو شهر 31)، وإلا على عدد الأيام المدفوعة
    // الأيام اللي لسا ما إجت محسوبة كاملة: الراتب بيبدأ كامل وبينقص مع كل غياب
    const coming = d => d.dateKey >= daysBreakdown.todayKey && d.status !== "present" && d.status !== "not_hired";
    const expected = daysBreakdown.reduce((n, d) => n + (coming(d) ? 1 : d.paidUnit), 0);
    const full = expected >= daysBreakdown.length - 0.0001;
    const unit = isWeeklyFixedDiv4 ? periodBase / 7 : dailyRate, missingDays = Math.max(0, daysBreakdown.length - expected);
    // داوم أغلب الفترة: كل يوم ناقص بينخصم. داوم الأقل: بياخد على الأيام اللي داومها
    basePay = full ? periodBase : Math.max(0, Math.min(periodBase, missingDays <= expected ? periodBase - missingDays * unit : expected * unit));
    unpaidDeduction = periodBase - basePay;

    // أجر الساعة الإضافية من أجر اليوم دايماً، مش من الأساسي مقسوم على أيام الحضور
    const hourlyRate = dailyRate / otCapHours;

    overtimePay = overtimeHours * hourlyRate * overtimeMult;
  }
  return {
    payType,
    payrollCycle: schedule.cycle,
    weeklyPayMode: schedule.weeklyPayMode,
    overtimeMode,
    attendedDays: breakdownPresentDays || attendedDays,
    absentDays,
    notHiredDays,
    paidDays,
    shortLeaveDays,
    dayValue: isWeeklyFixedDiv4 ? payRate / 4 / 7 : payRate / monthRefDays,
    balance: leaveInfoOf({ ...member, leaveConfig: daysBreakdown.leaveConfig }, options.storeMeta || {}),
    days: daysBreakdown,
    unpaidLeaveDays,
    absentLeaveDays,
    leaveDays: breakdownLeaveDays,
    unpaidOffDays: breakdownUnpaidOffDays,
    earlyLeaveDeductDays,
    earlyLeaveDeduction: earlyLeaveDeduction.toFixed(2),
    lateDeductDays,
    lateLeaveDays,
    lateMinutes,
    lateDeduction: (payType === "hourly" ? 0 : lateDeductDays * (payRate / monthRefDays)).toFixed(2),
    annualAllowance,
    annualUsed,
    annualRemaining,
    chargeableAbsentDays,
    deductionAmount: unpaidDeduction.toFixed(2),
    payOffDays,
    offDaysCount: breakdownOffDays || stats.offDaysCount,
    workingDaysCount: stats.workingDaysCount,
    grossHours: (grossSec / 3600).toFixed(2),
    breakHours: (breakSec / 3600).toFixed(2),
    workedHours: workedHours.toFixed(2),
    regularHours: regularHours.toFixed(2),
    overtimeHours: overtimeHours.toFixed(2),
    basePay: basePay.toFixed(2),
    overtimePay: overtimePay.toFixed(2),
    totalPay: (basePay + overtimePay).toFixed(2),
  };
}
function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000, toRad = d => (d * Math.PI) / 180;
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function getCurrentCoords(timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("GPS not supported"));
    navigator.geolocation.getCurrentPosition(pos => resolve(pos.coords), () => reject(new Error("Location permission required")), { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 });
  });
}
function escapeCsvCell(v) { return `"${String(v ?? "").replace(/"/g, '""')}"`; }

/* ===== تصدير الرواتب: PDF و Excel و CSV ===== */
const xmlEsc = v => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = i => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : "") + String.fromCharCode(65 + (i % 26));
function crc32(bytes) {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++) { c ^= bytes[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return ~c >>> 0;
}
// ملف zip بدون ضغط (هيك بنية ملف xlsx)
function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [...u16(n & 65535), ...u16(n >>> 16)];
  let offset = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text);
    const common = [...u16(20), ...u16(0x800), ...u16(0), ...u16(0), ...u16(33), ...u32(crc32(d)), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0)];
    parts.push(new Uint8Array([...u32(0x04034b50), ...common]), n, d);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), n);
    offset += 30 + n.length + d.length;
  }
  const size = central.reduce((s, a) => s + a.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(size), ...u32(offset), ...u16(0)]);
  return [...parts, ...central, end];
}
function buildXlsx(table) {
  const sheet = table.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => {
    const ref = `${colName(c)}${r + 1}`;
    // الأعمدة من 9 وطالع أرقام، حتى يقدر يجمعها بالإكسل
    if (r && c >= 9 && /^-?\d+(\.\d+)?$/.test(String(v))) return `<c r="${ref}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(v)}</t></is></c>`;
  }).join("")}</row>`).join("");
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const pkg = "http://schemas.openxmlformats.org/package/2006", doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  return new Blob(zipStore([
    ["[Content_Types].xml", `${head}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/></Types>`],
    ["_rels/.rels", `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${head}<workbook xmlns="${main}" xmlns:r="${doc}"><sheets><sheet name="Payroll" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${doc}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ["xl/worksheets/sheet1.xml", `${head}<worksheet xmlns="${main}"><cols><col min="1" max="26" width="18" customWidth="1"/></cols><sheetData>${sheet}</sheetData></worksheet>`]
  ]), { type: `${type}.sheet` });
}
// PDF: كل صفحة صورة مرسومة بالمتصفح، حتى يطلع العربي مزبوط
async function buildPayrollPdf({ ar, storeName, from, to, currency, people, total }) {
  try { await Promise.all([document.fonts.load("700 30px Cairo", "راتب"), document.fonts.load("400 26px Cairo", "راتب")]); } catch (_) {}
  const W = 1240, H = 1754, M = 70, CARD = 340, GAP = 24, pages = [];
  const L = (a, e) => (ar ? a : e);
  let canvas, g, y;
  const text = (s, x, yy, size, color = "#0f172a", weight = 400, align = "start", max) => {
    g.font = `${weight} ${size}px Cairo, sans-serif`; g.fillStyle = color; g.textAlign = align; g.direction = ar ? "rtl" : "ltr";
    g.fillText(String(s), x, yy, max);
  };
  const sx = x => (ar ? W - x : x); // x محسوب من بداية السطر
  const box = (x, yy, w, h, color) => { g.fillStyle = color; g.fillRect(x, yy, w, h); };
  const newPage = () => {
    canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H; g = canvas.getContext("2d");
    box(0, 0, W, H, "#ffffff"); box(0, 0, W, 14, "#4f46e5"); pages.push(canvas);
    text(L("كشف الرواتب", "Payroll Report"), sx(M), 90, 44, "#0f172a", 700);
    text(storeName, sx(M), 140, 28, "#475569", 400, "start", 620);
    text(L(`من \u2066${from}\u2069 إلى \u2066${to}\u2069`, `${from} to ${to}`), sx(W - M), 90, 26, "#475569", 400, "end");
    box(M, 170, W - 2 * M, 2, "#e2e8f0"); y = 200;
  };
  newPage();
  for (const p of people) {
    if (y + CARD > H - M) newPage();
    const c = p.calc;
    box(M, y, W - 2 * M, CARD, "#f8fafc"); box(M, y, W - 2 * M, 96, "#eef2ff");
    text(p.name, sx(M + 30), y + 44, 32, "#0f172a", 700, "start", 640);
    text(p.jobTitle || "", sx(M + 30), y + 80, 22, "#64748b", 400, "start", 640);
    text(`${c.totalPay} ${currency}`, sx(W - M - 30), y + 62, 38, "#047857", 700, "end");
    const items = [
      [L("الراتب الأساسي", "Base pay"), `${c.basePay} ${currency}`], [L("أجر الإضافي", "Overtime pay"), `${c.overtimePay} ${currency}`], [L("ساعات العمل", "Worked hours"), c.workedHours],
      [L("ساعات إضافية", "Overtime hours"), c.overtimeHours], [L("أيام الحضور", "Attended days"), c.attendedDays], [L("أيام الغياب", "Absent days"), c.absentDays],
      [L("أيام العطلة", "Days off"), c.offDaysCount], [L("خصم خروج مبكر (يوم)", "Early leave deduction"), c.earlyLeaveDeductDays], [L("ساعات الاستراحة", "Break hours"), c.breakHours]
    ];
    items.forEach(([label, value], i) => {
      const x = M + 30 + (i % 3) * 360, yy = y + 140 + Math.floor(i / 3) * 74;
      text(label, sx(x), yy, 21, "#64748b", 400, "start", 330);
      text(value, sx(x), yy + 34, 27, "#0f172a", 700, "start", 330);
    });
    y += CARD + GAP;
  }
  if (people.length > 1) {
    if (y + 110 > H - M) newPage();
    box(M, y, W - 2 * M, 110, "#0f172a");
    text(L("المجموع", "Total"), sx(M + 30), y + 70, 32, "#ffffff", 700);
    text(`${total} ${currency}`, sx(W - M - 30), y + 72, 40, "#fbbf24", 700, "end");
  }
  const images = pages.map(cv => Uint8Array.from(atob(cv.toDataURL("image/jpeg", 0.9).split(",")[1]), ch => ch.charCodeAt(0)));
  const enc = new TextEncoder(), chunks = [], offsets = [];
  let length = 0;
  const add = d => { const b = typeof d === "string" ? enc.encode(d) : d; chunks.push(b); length += b.length; };
  const obj = (id, ...body) => { offsets[id] = length; add(`${id} 0 obj\n`); body.forEach(add); add("\nendobj\n"); };
  add("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  images.forEach((img, i) => {
    const id = 3 + i * 3, draw = "q 595 0 0 842 0 0 cm /Im0 Do Q";
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    obj(id + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    obj(id + 2, `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`, img, "\nendstream");
  });
  const xref = length, count = offsets.length;
  add(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(chunks, { type: "application/pdf" });
}
// تطبيق الأندرويد ما بنزّل الملفات لحاله: بنكتب الملف وبنفتح قائمة المشاركة
async function shareFromAndroid(blob, filename) {
  const { Filesystem, Share } = window.Capacitor.Plugins;
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const { uri } = await Filesystem.writeFile({ path: filename.replace(/[\\/:*?"<>|]+/g, "_"), data, directory: "CACHE" });
  try { await Share.share({ files: [uri] }); return true; }
  catch (err) { if (/cancel/i.test(err?.message || "")) return false; throw err; }
}
// على التلفون بنفتح قائمة المشاركة (حفظ أو واتساب)، وغير هيك تنزيل عادي
export async function saveFile(blob, filename) {
  if (window.Capacitor?.getPlatform?.() === "android") return shareFromAndroid(blob, filename);
  const file = new File([blob], filename, { type: blob.type });
  if (window.matchMedia?.("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (err) { if (err?.name === "AbortError") return false; }
  }
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}
async function exportPayrollFile(format, table, pdfData, baseName) {
  const blob = format === "pdf" ? await buildPayrollPdf(pdfData)
    : format === "xlsx" ? buildXlsx(table)
    : new Blob(["\uFEFF" + table.map(r => r.map(escapeCsvCell).join(",")).join("\n")], { type: "text/csv;charset=utf-8;" });
  return saveFile(blob, `${baseName}.${format}`);
}
const exportButtons = () => `<div class="grid grid-cols-3 gap-2">${[["pdf", "PDF", "bg-rose-600"], ["xlsx", "Excel", "bg-emerald-600"], ["csv", "CSV", "bg-slate-700"]].map(([v, label, color]) => `<button type="submit" value="${v}" class="py-3 rounded-2xl ${color} text-white font-extrabold text-sm">${label}</button>`).join("")}</div>`;

export function createAttendanceModule(ctx) {
  const { state, formatMoney, formatErr, withTimeout, setLoading, showToast, maybeNotify, writeAuditLog, openModal, closeModal, renderApp, isStoreOwner, can, getLeaveInfo, renderEmployeeLeaveCard, renderOwnerLeaveRequestsSection, renderTasksSection, setShiftStripScrollLeft } = ctx;
  const t = (key, vars) => (typeof ctx.t === "function" ? ctx.t(key, vars) : key);
  approvedLeaves = () => Object.entries(state.leaveRequests || {}).map(([id, r]) => ({ ...r, id }));
  // الأيام اللي انخصم فيها من رصيد الإجازات (أو من الراتب) خلال شهر، لإظهارها على الرزنامة
  function leaveUsageByDay(member, uid, month, storeTz) {
    const map = {}, num = v => Number(Number(v || 0).toFixed(2));
    const add = (day, label, days, salary) => { if (day.startsWith(month)) (map[day] ||= []).push({ label, days: num(days), salary: num(salary) }); };
    const ar = isAr();
    Object.entries(planLateLedger(member, state.attendance?.[uid] || {}, state.meta || {}, storeTz).ledger).forEach(([day, r]) => {
      if (r.leaveDays > 0 || r.salaryDays > 0) add(day, ar ? "تأخير" : "Late", r.leaveDays, r.salaryDays);
    });
    Object.entries(planAbsenceLedger(member, state.attendance?.[uid] || {}, state.meta || {}, storeTz).records).forEach(([day, r]) => {
      if (r.leaveDays > 0) add(day, ar ? "غياب" : "Absence", r.leaveDays, 0);
    });
    Object.entries(planShortLedger(member, state.attendance?.[uid] || {}, state.meta || {}, planLateLedger(member, state.attendance?.[uid] || {}, state.meta || {}, storeTz).ledger, storeTz).records).forEach(([day, r]) => {
      if (r.leaveDays > 0) add(day, ar ? "ساعات ناقصة" : "Missing hours", r.leaveDays, 0);
    });
    approvedLeaves().filter(r => r.uid === uid && r.status === "approved").forEach(r => {
      if (r.type === "early_leave" && r.settledDays !== undefined) return;
      if (r.type === "early_leave") return add(r.exitDate || r.fromDate || "", ar ? "مغادرة مبكرة" : "Early leave", r.deductedDays, r.salaryDays);
      const list = [];
      for (let ms = Date.parse(`${r.fromDate}T12:00:00Z`); ms <= Date.parse(`${r.toDate}T12:00:00Z`) && list.length < 366; ms += 86400000) list.push(new Date(ms).toISOString().slice(0, 10));
      list.forEach(day => { const unpaid = unpaidLeavePart(r, day); add(day, ar ? "إجازة" : "Leave", Number(r.deductedDays || r.days || 0) / list.length, unpaid); });
    });
    return map;
  }
  const isAr = () => state.lang !== "en";
  const tz = () => setStoreTimeZone(state.meta?.timezone || DEFAULT_STORE_TIMEZONE);

  const canManageStorePolicy = () => Boolean(typeof isStoreOwner === "function" && isStoreOwner() && can("canManageSettings"));

  const hasFullBranchScope = () => {
    if (isStoreOwner()) return true;
    return Boolean(state.profile?.permissions?.fullManagerView) || (can("canViewPayroll") && !can("canManageStaff"));
  };

  const isMemberInMyBranch = (member) => {
    if (!member) return false;
    if (hasFullBranchScope()) return true;
    const myBranch = state.profile?.branchId || "";
    const memberBranch = member.branchId || "";
    return !myBranch || myBranch === memberBranch;
  };

  const getScopedMembers = () =>
    Object.values(state.members || {}).filter(m => m.role !== "owner" && isMemberInMyBranch(m)
      && (!isStoreOwner() || (state.selectedBranchFilter ?? "all") === "all" || (m.branchId || "") === state.selectedBranchFilter));

  let lastCalendarContext = null;
  let lastPayrollModalContext = null;

  async function recomputeAndSaveAttendance(uid, entriesObj, extraFields = {}, stampId = "") {
    const sum = computeTimesheetSummary({ entries: entriesObj || {} });
    const payload = { entries: entriesObj || {}, status: sum.status, totalSeconds: sum.netWorkedSec, totalMinutes: Math.floor(sum.netWorkedSec / 60), grossSeconds: sum.grossWorkedSec, breakSeconds: sum.breakSec, checkInTime: sum.firstIn || null, checkOutTime: sum.lastOut || null, lastCheckIn: sum.workStart || null, currentBreakStart: sum.breakStart || null, updatedAt: serverNow(), ...extraFields };
    const prev = state.attendance?.[uid] || {};
    let changes = payload;
    if (uid === state.profile?.uid && !isStoreOwner() && !can("canEditAttendance")) {
      // الموظف يضيف حركات جديدة فقط، ولا يعيد كتابة سجله
      changes = { ...payload };
      delete changes.entries; delete changes.history;
      for (const node of ["entries", "history"]) {
        for (const [id, value] of Object.entries(payload[node] || {})) if (!prev[node]?.[id]) changes[`${node}/${id}`] = value;
      }
    }
    // وقت الحركة الجديدة بيكتبه السيرفر نفسه
    if (stampId && navigator.onLine !== false) {
      const stamp = entry => ({ ...entry, ts: serverTimestamp() });
      if (changes[`entries/${stampId}`]) changes = { ...changes, [`entries/${stampId}`]: stamp(changes[`entries/${stampId}`]) };
      else if (changes.entries?.[stampId]) changes = { ...changes, entries: { ...changes.entries, [stampId]: stamp(changes.entries[stampId]) } };
    }
    state.attendance = { ...(state.attendance || {}), [uid]: { ...prev, ...payload } };
    if (state.storeId) await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/attendance/${uid}`), changes));
  }

  function getShiftTimerSnapshot() {
    const uid = state.profile?.uid;
    if (!uid) return { text: "00:00:00", mode: t("timerStopped"), status: "off" };
    const storeTz = tz();
    const att = state.attendance[uid] || {};
    const now = serverNow(), todayKey = getDateKeyFromTs(now, storeTz), activeDate = state.selectedShiftDate || todayKey;
    const dayEntries = getEffectiveEntriesForDate(att, activeDate, storeTz), daySum = computeDaySummary(dayEntries, activeDate, storeTz);
    let displayTimerSec = daySum.netWorkedSec, timerModeLabel = t("timerDailyTotal");
    if (activeDate === todayKey) {
      if (att.status === "off") { displayTimerSec = 0; timerModeLabel = t("timerStopped"); }
      else if (att.status === "break") { displayTimerSec = Math.max(0, Math.floor((now - Number(att.breakCycleResetAt || att.currentBreakStart || daySum.breakStart || now)) / 1000)); timerModeLabel = t("timerBreakSession"); }
      else { displayTimerSec = computeDaySummary(dayEntries.filter(e => e.ts >= Number(att.cycleResetAt || 0)), activeDate, storeTz).grossWorkedSec; timerModeLabel = t("timerWorkSession"); }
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

  // تنبيه الوردية الأطول من الحد
  function renderLongShiftAlerts(ownOnly = false) {
    const me = state.profile?.uid, ar = isAr(), storeTz = tz();
    const canSee = !ownOnly && (can("canViewTimesheets") || can("canEditAttendance"));
    const people = canSee ? getScopedMembers() : [state.profile].filter(p => p && p.role !== "owner");
    const rows = people.flatMap(m => findLongShifts(state.attendance?.[m.uid] || {}).map(x => ({ m, ...x })));
    const fmt = ts => `${getDateKeyFromTs(ts, storeTz)} ${formatTimeAMPM(ts, storeTz)}`;
    return rows.map(({ m, start, end, outId }) => {
      const hours = Math.floor(((end ?? serverNow()) - start) / 3600000);
      const safe = (m.name || "").replace(/'/g, "\\'");
      const actions = canSee && can("canEditAttendance") && m.uid !== me ? `<div class="flex gap-2">${outId ? `<button type="button" onclick="approveLongShift('${m.uid}', '${outId}')" class="flex-1 py-2 rounded-xl bg-emerald-600 text-white font-extrabold">${ar ? "اعتمد الساعات" : "Approve"}</button>` : ""}<button type="button" onclick="openTimesheetFromCalendar('${getDateKeyFromTs(end ?? start, storeTz)}', '${m.uid}', '${safe}')" class="flex-1 py-2 rounded-xl bg-white border border-amber-300 font-extrabold">${ar ? "صحّح الوقت" : "Fix time"}</button></div>` : "";
      return `<div class="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-2"><p class="font-extrabold">⚠️ ${canSee ? `${m.name}: ` : ""}${ar ? `دوام ${hours} ساعة، يمكن نسي يطفي` : `${hours}h shift, forgot to clock out?`}</p><p dir="ltr" class="font-mono text-[11px] text-end">${fmt(start)} → ${end ? fmt(end) : "…"}</p><p class="text-[11px]">${ar ? "ما بينحسب لحد ما المدير يعتمده أو يصحّح الوقت." : "Not counted until a manager approves or fixes it."}</p>${actions}</div>`;
    }).join("");
  }

  function renderEmployeeShiftTab() {
    const uid = state.profile?.uid; if (!uid || isStoreOwner()) return "";
    const storeTz = tz();
    const att = state.attendance[uid] || {};
    const now = serverNow(), todayKey = getDateKeyFromTs(now, storeTz), lastWeekKeys = getLastNDaysKeys(7, storeTz), activeDate = state.selectedShiftDate || todayKey;
    const dayEntries = getEffectiveEntriesForDate(att, activeDate, storeTz), daySum = computeDaySummary(dayEntries, activeDate, storeTz), timerSnap = getShiftTimerSnapshot();
    const punct = evaluatePunctuality(state.profile, daySum.firstIn, activeDate, t, storeTz);
    const list = [...dayEntries].filter(e => !e.synthetic).reverse();
    const showAllEntries = Boolean(state.shiftEntriesExpanded);
    const hasMoreEntries = list.length > 2;
    const visibleList = showAllEntries ? list : list.slice(0, 2);
    const noBreak = att.status === "working" && breakUsedUp(state.profile, att, state.meta || {}, storeTz);
    const shiftButtonsHtml = att.status === "working"
      ? `<div class="grid grid-cols-2 gap-2"><button type="button" id="break-btn" onclick="setShiftAction('start_break')" ${noBreak ? `disabled class="py-3 rounded-2xl bg-slate-200 text-slate-400 font-extrabold text-xs"` : `class="py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-xs"`}>${noBreak ? (isAr() ? "خلص وقت البريك" : "Break time used") : t("breakAction")}</button><button type="button" onclick="setShiftAction('end_work')" class="py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs">${t("clockOutAction")}</button></div>`
      : att.status === "break"
        ? `<button type="button" onclick="setShiftAction('start_work')" class="w-full py-3 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs">${isAr() ? "إنهاء البريك" : "End break"}</button>`
        : `<button type="button" onclick="setShiftAction('start_work')" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs">${t("clockInAction")}</button>`;
    return `
      <div class="bg-white rounded-3xl border border-slate-100 p-4 shadow-sm space-y-3">
        <div class="flex items-center justify-between gap-2"><span class="text-xs font-extrabold text-slate-800">${state.profile?.jobTitle || t("onShift")}</span><div class="flex items-center gap-1.5"><button type="button" onclick="openFullShiftCalendarModal('${activeDate.slice(0, 7)}', '${uid}')" class="px-2.5 py-1 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1"><i data-lucide="calendar-days" class="w-3.5 h-3.5"></i><span>${t("calendarLabel")}</span></button><span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full ${att.status === "working" ? "bg-emerald-50 text-emerald-700" : att.status === "break" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}">${att.status === "working" ? t("onShift") : att.status === "break" ? t("onBreak") : t("offShift")}</span></div></div>
        ${punct.status !== "none" ? `<div class="px-3 py-1.5 rounded-xl text-[11px] font-bold ${punct.status === "late" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}">${t("shiftLabel")} ${state.profile.shiftStart || "09:00"}: ${punct.label}</div>` : ""}
        <div class="text-center py-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-1">
          <div id="shift-timer-mode" class="text-[10px] font-bold text-slate-500">${timerSnap.mode}</div>
          <div id="shift-live-timer" class="text-3xl font-extrabold font-mono ${att.status === "break" ? "text-amber-600" : "text-slate-900"}" dir="ltr">${timerSnap.text}</div>
          <div class="grid grid-cols-3 gap-1.5 px-2 pt-2 text-[10px] font-mono"><div class="p-1.5 rounded-xl bg-white border border-slate-200"><span class="text-slate-400 block">${t("grossLabel")}</span><b>${formatHM(daySum.grossWorkedSec)}</b></div><div class="p-1.5 rounded-xl bg-amber-50 border border-amber-200"><span class="text-amber-700 block">${t("breaksLabel")}</span><b>${formatHM(daySum.breakSec)}</b></div><div class="p-1.5 rounded-xl bg-emerald-50 border border-emerald-200"><span class="text-emerald-700 block">${t("totalLabel")}</span><b>${formatHM(daySum.netWorkedSec)}</b></div></div>
          <div class="text-[11px] text-slate-400 pt-1">${t("firstInLabel")}: ${formatTimeAMPM(daySum.firstIn, storeTz)} • ${t("lastOutLabel")}: ${formatTimeAMPM(daySum.lastOut, storeTz)}</div>
        </div>
        ${shiftButtonsHtml}
      </div>

      <div class="bg-white rounded-3xl border border-slate-100 p-4 shadow-sm space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-xs font-extrabold text-slate-800">${t("timeEntriesTitle")} (${list.length})</h3>
          <button type="button" onclick="openShiftDateModal('${activeDate}')" class="text-[11px] font-bold text-indigo-600 hover:underline">${t("summaryForDate", { date: activeDate })}</button>
        </div>
        <div id="last-7-days-strip" onscroll="window.__setShiftStrip(this.scrollLeft, 900)" ontouchstart="window.__setShiftStrip(this.scrollLeft, 1500)" ontouchend="window.__setShiftStrip(this.scrollLeft, 900)" class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          ${lastWeekKeys.map(dk => { const isSelected = dk === activeDate, dSum = computeDaySummary(getEffectiveEntriesForDate(att, dk, storeTz), dk, storeTz); return `<button type="button" onclick="window.__setShiftStrip(document.getElementById('last-7-days-strip')?.scrollLeft || 0, 0); selectShiftDate('${dk}');" class="px-3 py-2 rounded-2xl text-start shrink-0 border transition min-w-[84px] ${isSelected ? "bg-indigo-600 text-white border-indigo-600" : "bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300"}"><span class="block text-[10px] font-mono font-bold ${isSelected ? "text-indigo-100" : "text-slate-500"}">${dk === todayKey ? t("todayLabel") : dk.slice(5)}</span><span class="block text-[11px] font-mono font-extrabold mt-0.5 ${isSelected ? "text-white" : dSum.netWorkedSec > 0 ? "text-emerald-700" : "text-slate-400"}">${dSum.netWorkedSec > 0 ? formatHM(dSum.netWorkedSec) : "—"}</span></button>`; }).join("")}
        </div>
        ${visibleList.length === 0 ? `<p class="text-xs text-slate-400 text-center py-3">${t("noData")}</p>` : `<div class="space-y-2">${visibleList.map(e => `<div class="w-full p-3 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-between text-start"><div><b class="text-xs font-mono text-slate-900">${formatTimeAMPM(e.ts, storeTz)}</b><span class="ms-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-slate-200 text-slate-700">${e.type.toUpperCase()}${e.earlyLeave ? " • " + t("earlyLeaveTag") : ""}</span><p class="text-[11px] text-slate-500 mt-0.5">${e.location || ""} ${e.note ? "• " + e.note : ""}</p></div></div>`).join("")}</div>`}
        ${hasMoreEntries ? `<button type="button" onclick="toggleShiftEntriesExpand()" aria-label="${showAllEntries ? (isAr() ? "إخفاء" : "Hide") : (isAr() ? "عرض الكل" : "Show all")}" class="w-full py-1.5 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-600 flex items-center justify-center gap-1.5 text-[11px] font-bold transition"><i data-lucide="${showAllEntries ? "chevron-up" : "chevron-down"}" class="w-4 h-4"></i><span>${showAllEntries ? (isAr() ? "إخفاء" : "Hide") : `${isAr() ? "عرض الكل" : "Show all"} (${list.length - 2})`}</span></button>` : ""}
      </div>
    `;
  }

  function renderEmployeeLeavesTab() {
    const uid = state.profile?.uid; if (!uid || isStoreOwner()) return "";
    return `
      <div class="space-y-3">
        <div id="employee-leave-host">${renderEmployeeLeaveCard(state.profile)}</div>
      </div>
    `;
  }

  // الفترة: 0 الحالية، 1 اللي قبلها، وهكذا
  function payPeriod(back) {
    let info = getPayrollPeriodAndNextPayday(state.meta?.payrollSchedule || {}, new Date(), tz());
    for (let i = 0; i < back; i += 1) info = getPayrollPeriodAndNextPayday(state.meta?.payrollSchedule || {}, new Date(Date.parse(`${info.start}T12:00:00Z`) - 86400000), tz());
    return info;
  }
  function renderMySalaryTab() {
    const uid = state.profile?.uid; if (!uid || isStoreOwner()) return "";
    const member = state.profile, ar = isAr(), L = (a, e) => (ar ? a : e), storeTz = tz();
    const currency = state.meta?.currency || "USD", money = (v, sign = "") => `<span dir="ltr">${sign}${Number(v || 0).toFixed(2)} ${currency}</span>`;
    const back = Number(state.salaryBack || 0), period = payPeriod(back);
    const calc = calcMemberPayrollForRange(member, state.attendance?.[uid] || {}, getDayStartEndMs(period.start, storeTz).start, getDayStartEndMs(period.end, storeTz).end, 1.5, { storeMeta: state.meta || {} });
    const hourly = calc.payType === "hourly", rate = Number(member.payRate || 0), num = v => Number(Number(v || 0).toFixed(2));
    const deduct = days => hourly ? 0 : Number(days || 0) * rate / 30;
    const balance = calc.balance;
    const row = (label, value, tone = "text-slate-900") => `<div class="flex justify-between gap-2 py-1.5 border-b border-slate-100"><span class="text-slate-500">${label}</span><b class="${tone}">${value}</b></div>`;
    const minus = days => !num(days) ? "0" : `${num(days)} ${L("يوم", "d")}${hourly ? "" : ` • ${money(deduct(days), "−")}`}`;
    const unexcused = L("غياب بدون إذن", "Unexcused absence");
    const names = { absent_balance: unexcused, present: L("دوام", "Worked"), absent_unpaid: unexcused, leave_covered: L("إجازة", "Leave"), off: L("عطلة", "Day off"), off_unpaid: L("عطلة غير مدفوعة", "Unpaid day off"), not_hired: L("قبل التعيين", "Before hire date"), untracked: L("قبل التطبيق", "Before the app"), held: L("بانتظار موافقة المدير", "Waiting approval") };
    const red = ["absent_balance", "absent_unpaid", "leave_covered", "off", "off_unpaid", "not_hired", "untracked"];
    const leaveName = balance.mode === "annual" ? L("العطلة السنوية", "annual leave") : L("العطلة الشهرية", "monthly leave");
    const todayKey = getDateKeyFromTs(serverNow(), storeTz);
    const dayRows = calc.days.filter(d => d.status !== "upcoming" && d.dateKey <= todayKey).reverse().map(d => {
      const early = approvedLeaves().find(r => r.uid === uid && r.type === "early_leave" && r.status === "approved" && (r.exitDate || r.fromDate) === d.dateKey);
      // قديش انخصم من الرصيد وقديش من الراتب لهاليوم
      const past = d.dateKey < todayKey;
      const fromLeave = Number(d.absentLeaveDays || 0) + Number(d.shortLeaveDays || 0) + Number(d.lateLeaveDays || 0) + (past ? 0 : Number(early?.deductedDays || 0));
      const fromSalary = hourly ? 0 : Number(d.earlyLeaveDeductDays || 0) + Number(d.lateDeductDays || 0) + Number(d.leaveSalaryDays || 0)
        + (d.status === "absent_unpaid" ? 1 - Number(d.absentLeaveDays || 0) : 0) + (past && ["off_unpaid", "not_hired", "untracked"].includes(d.status) ? 1 : 0);
      const taken = [
        num(fromLeave) > 0 ? L(`انخصم من ${leaveName}: ${num(fromLeave)} يوم`, `From ${leaveName}: ${num(fromLeave)} d`) : "",
        num(fromSalary) > 0 ? `${L("انخصم من الراتب:", "From salary:")} ${money(fromSalary * calc.dayValue)}` : ""
      ].filter(Boolean);
      const notes = [
        d.status === "present" ? `${num(d.workedHours)} ${L("ساعة", "h")}` : "",
        d.lateMin > 0 ? `${L("تأخير", "Late")} ${d.lateMin} ${L("دقيقة", "min")}` : "",
        early ? L("مغادرة بإذن", "Approved early leave") : ""
      ].filter(Boolean).join(" • ");
      return `<div class="flex justify-between gap-2 py-1.5 border-b border-slate-100"><span class="font-mono text-slate-500" dir="ltr">${d.dateKey}</span><span class="text-end"><b class="${red.includes(d.status) ? "text-rose-600" : "text-slate-800"}">${names[d.status] || d.status}</b>${notes ? `<span class="block text-[10px] text-slate-500">${notes}</span>` : ""}${taken.map(x => `<span class="block text-[10px] font-bold text-rose-600">${x}</span>`).join("")}</span></div>`;
    }).join("");
    const card = body => `<div class="bg-white rounded-3xl p-4 border border-slate-100 shadow-sm text-xs">${body}</div>`;
    return `<div class="space-y-3">
      <div id="salary-strip" onscroll="window.__salaryScroll=this.scrollLeft" class="flex gap-1.5 p-1 rounded-2xl bg-slate-100 overflow-x-auto no-scrollbar">${Array.from({ length: 12 }, (_, v) => {
        const p = payPeriod(v), day = new Date(`${p.end}T12:00:00Z`);
        const text = state.meta?.payrollSchedule?.cycle === "weekly" ? `${p.start.slice(5)} → ${p.end.slice(5)}`
          : new Intl.DateTimeFormat(ar ? "ar-JO-u-nu-latn" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(day);
        return `<button type="button" onclick="setSalaryPeriod(${v})" class="shrink-0 px-3 py-2 rounded-xl text-xs font-extrabold ${back === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}">${text}</button>`;
      }).join("")}</div>
      ${!rate ? card(`<p class="font-bold text-amber-800">${L("المدير لسا ما حدد راتبك.", "Your pay rate is not set yet.")}</p>`) : `
      <div class="bg-slate-900 text-white rounded-3xl p-4"><p class="text-[11px] text-slate-300" dir="ltr">${period.start} → ${period.end}</p><p class="text-2xl font-extrabold mt-1">${money(calc.totalPay)}</p><p class="text-[11px] text-slate-300 mt-1">${back ? L("راتب الفترة", "Pay for the period") : L("بيبدأ من الراتب الكامل، بينقص بالغياب وبيزيد بالإضافي", "Starts at full salary; absences lower it, overtime raises it")}</p></div>
      ${card(
        row(hourly ? L("أجر الساعة", "Hourly rate") : L("الراتب الشهري", "Monthly salary"), money(rate)) +
        (hourly ? row(L("الأساسي", "Base"), money(calc.basePay)) : row(L("انخصم من الراتب", "Deducted from salary"), money(calc.deductionAmount, Number(calc.deductionAmount) > 0 ? "−" : ""), "text-rose-600")) +
        row(L("ساعات إضافية", "Overtime hours"), `${calc.overtimeHours} • ${money(calc.overtimePay, "+")}`, "text-emerald-700") +
        row(L("أيام الدوام", "Days worked"), calc.attendedDays) +
        row(L("ساعات العمل", "Hours worked"), calc.workedHours) +
        row(L("غياب بدون إذن (من الراتب)", "Unexcused absence (from salary)"), minus(calc.absentDays), "text-rose-600") +
        (calc.absentLeaveDays > 0 ? row(L("غياب بدون إذن (من رصيد الإجازات)", "Unexcused absence (from leave)"), `${num(calc.absentLeaveDays)} ${L("يوم", "d")}`, "text-rose-600") : "") +
        (calc.notHiredDays > 0 ? row(L("أيام قبل التعيين", "Days before hire date"), minus(calc.notHiredDays), "text-rose-600") : "") +
      row(L("ساعات ناقصة (من الراتب)", "Missing hours (from salary)"), minus(calc.earlyLeaveDeductDays), "text-rose-600") +
        (calc.shortLeaveDays > 0 ? row(L("ساعات ناقصة من رصيد الإجازات", "Missing hours (from leave)"), `${num(calc.shortLeaveDays)} ${L("يوم", "d")}`, "text-rose-600") : "") +
        row(L("تأخير (من الراتب)", "Lateness (from salary)"), minus(calc.lateDeductDays), "text-rose-600") +
        row(L("إجازة فوق الرصيد", "Leave over balance"), minus(calc.unpaidLeaveDays), "text-rose-600") +
        row(L("أيام إجازة مقبولة", "Approved leave days"), calc.leaveDays, "text-rose-600") +
        row(L("أيام العطلة", "Days off"), calc.days.filter(d => d.status === "off" && d.dateKey <= getDateKeyFromTs(serverNow(), storeTz)).length, "text-rose-600") +
        row(L("رصيد الإجازات المتبقي", "Leave balance left"), `${balance.remaining} / ${balance.allowance}`))}
      ${card(`<p class="font-extrabold text-slate-900 mb-1">${L("تفاصيل الأيام", "Daily details")}</p>${dayRows || `<p class="text-slate-500 py-2">${L("ما في أيام لسا", "No days yet")}</p>`}`)}`}
    </div>`;
  }

  // تجميع الحركات إلى دوامات
  function groupShifts(att = {}) {
    const all = Object.entries(att.entries || {}).map(([id, v]) => ({ ...v, id, ts: Number(v.ts || 0) })).filter(e => e.ts > 0).sort((a, b) => a.ts - b.ts);
    const shifts = [], extras = [];
    let s = null, br = null;
    for (const e of all) {
      if (!s) { if (e.type === "in") shifts.push(s = { in: e, out: null, breaks: [] }); else extras.push(e); continue; }
      if (e.type === "out") { s.out = e; s = br = null; }
      else if (e.type === "break" && !br) s.breaks.push(br = { start: e, end: null });
      else if (e.type === "in" && br) { br.end = e; br = null; }
      else extras.push(e);
    }
    return { shifts, extras };
  }

  const dayLabel = key => new Intl.DateTimeFormat(isAr() ? "ar-JO-u-nu-latn" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${key}T12:00:00Z`));
  function renderTimesheetsBoardOwner() {
    const storeTz = tz();
    const todayKey = getDateKeyFromTs(serverNow(), storeTz);
    const activeDate = state.selectedShiftDate || todayKey, weekDays = getWeekDaysForDate(activeDate);
    const q = (state.timesheetSearch || "").trim().toLowerCase(), monthKey = state.timesheetMonth || activeDate.slice(0, 7);
    const scopedMembers = getScopedMembers();
    const members = scopedMembers.filter(m => !q || (m.name || "").toLowerCase().includes(q) || (m.jobTitle || "").toLowerCase().includes(q));
    const rowsHtml = members.map(m => {
      const att = state.attendance[m.uid] || {}, grouped = groupEntriesByDate(att, storeTz);
      let sum, subLine = t("didNotClockIn"), punctBadge = "", isEmpty = false, isOngoing = false;
      if (state.timesheetViewMode === "monthly") {
        const monthKeys = Object.keys(grouped).filter(dk => dk.startsWith(monthKey));
        const days = monthKeys.map(dk => computeDaySummary(getEffectiveEntriesForDate(att, dk, storeTz), dk, storeTz));
        sum = { netWorkedSec: days.reduce((n, d) => n + d.netWorkedSec, 0), breakSec: days.reduce((n, d) => n + d.breakSec, 0), grossWorkedSec: 0 };
        subLine = "";
        isEmpty = !sum.netWorkedSec;
      } else {
        const dayEntries = getEffectiveEntriesForDate(att, activeDate, storeTz);
        const realEntries = dayEntries.filter(e => !e.synthetic);
        sum = computeDaySummary(dayEntries, activeDate, storeTz);
        if (realEntries.length > 0 || dayEntries.length > 0) {
          const ongoing = t("ongoingLabel");
          const { start, end } = getDayStartEndMs(activeDate, storeTz);
          const touching = groupShifts(att).shifts.filter(s => s.in.ts <= end && (s.out?.ts ?? serverNow()) >= start);
          const inTs = touching[0]?.in.ts ?? sum.firstIn, last = touching[touching.length - 1];
          const outTs = last ? last.out?.ts : sum.lastOut;
          isOngoing = !outTs;
          const startKey = inTs ? getDateKeyFromTs(inTs, storeTz) : activeDate;
          const prefix = startKey !== activeDate ? `${Number(startKey.slice(8))}/${Number(startKey.slice(5, 7))} ` : "";
          subLine = `<span dir="ltr">${prefix}${formatTime24(inTs, storeTz)} - ${outTs ? formatTime24(outTs, storeTz) : ongoing}</span>`;
          const p = evaluatePunctuality(m, sum.firstIn, activeDate, t, storeTz);
          if (p.status === "late") punctBadge = `<span class="ms-1.5 px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[9px] font-bold">${p.label}</span>`;
          else if (p.status === "early") punctBadge = `<span class="ms-1.5 px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700 text-[9px] font-bold">${p.label}</span>`;
        } else {
          isEmpty = true;
        }
      }
      const safeName = (m.name || "").replace(/'/g, "\\'");
      const subColor = isEmpty ? "text-slate-400" : isOngoing ? "text-emerald-600 font-bold" : "text-slate-500";
      const hm = `${Math.floor(sum.netWorkedSec / 3600)}:${String(Math.floor(sum.netWorkedSec / 60) % 60).padStart(2, "0")}`;
      return `<button type="button" onclick="${state.timesheetViewMode === "monthly" ? `openFullShiftCalendarModal('${monthKey}', '${m.uid}')` : `openTimesheetModal('${m.uid}', '${safeName}')`}" class="w-full py-3.5 px-1 flex items-center gap-3 text-start border-b border-slate-100 last:border-b-0"><div class="w-12 h-12 rounded-full bg-slate-100 text-slate-400 font-bold text-base flex items-center justify-center shrink-0">${(m.name || "?").trim().charAt(0).toUpperCase()}</div><div class="flex-1 min-w-0"><p class="text-sm font-bold text-slate-900 truncate">${m.name}${punctBadge}</p>${subLine ? `<p class="text-xs ${subColor} truncate mt-0.5">${subLine}</p>` : ""}</div><span class="text-xs font-mono text-slate-500 shrink-0" dir="ltr">${sum.netWorkedSec > 0 ? hm : ""}</span><i data-lucide="${isAr() ? "chevron-left" : "chevron-right"}" class="w-4 h-4 text-slate-300 shrink-0"></i></button>`;
    }).join("");
    return `<div class="bg-white rounded-3xl border border-slate-100 p-4 shadow-sm space-y-3"><div class="flex items-center justify-between gap-2"><div><h3 class="text-base font-extrabold text-slate-900">${t("navTimesheets")}</h3>${state.timesheetViewMode === "daily" ? `<input type="month" value="${monthKey}" onchange="setTimesheetMonth(this.value)" class="mt-0.5 text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 font-mono" dir="ltr" />` : ""}</div><div class="flex items-center gap-1.5"><button type="button" onclick="openFullShiftCalendarModal('${monthKey}', null)" class="px-2.5 py-2 rounded-2xl bg-slate-900 text-white hover:bg-slate-800 text-xs font-bold flex items-center gap-1"><i data-lucide="calendar-days" class="w-4 h-4"></i><span>${t("calendarLabel")}</span></button>${can("canViewPayroll") ? `<button type="button" onclick="openExportPayrollModal()" class="p-2.5 rounded-2xl bg-slate-100 text-slate-700 hover:bg-slate-200" title="CSV"><i data-lucide="download" class="w-4 h-4"></i></button>` : ""}</div></div><div class="grid grid-cols-2 rounded-xl border border-amber-500/70 overflow-hidden text-xs font-extrabold"><button type="button" onclick="setTimesheetViewMode('daily')" class="py-2 ${state.timesheetViewMode === "daily" ? "bg-amber-50/80 text-amber-700" : "bg-white text-slate-500"}">${t("dailyView")}</button><button type="button" onclick="setTimesheetViewMode('monthly')" class="py-2 border-s border-amber-500/70 ${state.timesheetViewMode === "monthly" ? "bg-amber-50/80 text-amber-700" : "bg-white text-slate-500"}">${t("monthlyView")}</button></div>${state.timesheetViewMode === "daily" ? `<div class="flex items-center justify-between" dir="ltr"><button type="button" onclick="shiftTimesheetWeek(-1)" class="px-4 py-2" aria-label="prev-week"><i data-lucide="chevron-left" class="w-5 h-5"></i></button><b class="text-xs text-slate-700">${dayLabel(weekDays[0].key)} – ${dayLabel(weekDays[6].key)}</b><button type="button" onclick="shiftTimesheetWeek(1)" class="px-4 py-2 ${weekDays[6].key >= todayKey ? "opacity-20" : ""}" ${weekDays[6].key >= todayKey ? "disabled" : ""} aria-label="next-week"><i data-lucide="chevron-right" class="w-5 h-5"></i></button></div><div id="week-strip" class="grid grid-cols-7 gap-1 text-center pt-1" dir="ltr" style="touch-action:pan-y" ontouchstart="this.dataset.x=event.touches[0].clientX" ontouchend="const d=event.changedTouches[0].clientX-this.dataset.x; if(Math.abs(d)>50) shiftTimesheetWeek(d>0?-1:1)">${weekDays.map(d => { const selected = d.key === activeDate; return `<button type="button" onclick="selectShiftDate('${d.key}')" class="py-1.5 px-0.5 rounded-2xl flex flex-col items-center gap-0.5 transition ${selected ? "bg-slate-800 text-white" : "hover:bg-slate-100 text-slate-700"}"><span class="text-[10px] font-bold ${selected ? "text-slate-300" : "text-slate-400"}">${d.label}</span><span class="text-sm font-extrabold">${d.dayNum}</span></button>`; }).join("")}</div>` : `<div class="flex items-center justify-between" dir="ltr"><button type="button" onclick="shiftTimesheetMonth(-1)" class="p-3" aria-label="prev-month"><i data-lucide="chevron-left" class="w-5 h-5"></i></button><b class="text-sm text-slate-900">${new Intl.DateTimeFormat(isAr() ? "ar-JO-u-nu-latn" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${monthKey}-15T12:00:00Z`))}</b><button type="button" onclick="shiftTimesheetMonth(1)" class="p-3" aria-label="next-month"><i data-lucide="chevron-right" class="w-5 h-5"></i></button></div>`}<input type="text" id="timesheet-search" value="${state.timesheetSearch}" oninput="setTimesheetSearch(this.value)" placeholder="${t("searchMemberPlaceholder")}" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs" /><div class="divide-y divide-slate-100">${rowsHtml || `<p class="text-xs text-slate-400 text-center py-6">${t("noData")}</p>`}</div></div>`;
  }

  function renderTimesheetsTabOwner() {
    return renderTimesheetsBoardOwner();
  }

  function registerWindowHandlers() {
    window.setSalaryPeriod = back => { state.salaryBack = back; renderApp(); const el = document.getElementById("salary-strip"); if (el) el.scrollLeft = window.__salaryScroll || 0; };
    // المغادرة المبكرة المقبولة: نسجّل الخروج بوقت المغادرة المطلوب.
    // المدير بيقدر يسجّلها بأي وقت، والموظف خلال ربع ساعة من وقتها (قواعد القاعدة).
    // طلبات انقبلت بالنسخة القديمة خصمت من السنوي حتى لو خالص: نعيد توزيعها مرة وحدة
    async function splitOldApproval(reqId) {
      const base = `commercial_stores/${state.storeId}`;
      const r = clean((await withTimeout(get(ref(db, `${base}/leaveRequests/${reqId}`)))).val());
      if (!r || r.status !== "approved" || r.salaryDays !== undefined) return r;
      const member = state.members?.[r.uid]; if (!member) return null;
      const lc = member.leaveConfig || {}, days = Number(r.deductedDays || 0), round = n => Number(n.toFixed(2));
      const annualBefore = round(Math.max(0, Number(lc.annualUsed ?? lc.yearlyUsed ?? 0) - days));
      const info = getLeaveInfo({ ...member, leaveConfig: { ...lc, annualUsed: annualBefore } }, state.meta || {});
      const covered = policyMeta(member, state.meta).leaveOverdraft ? days : round(Math.min(days, info.remaining)), salaryDays = round(days - covered);
      const leaveConfig = { ...lc, annualUsed: round(annualBefore + (info.mode === "annual" ? covered : 0)) };
      if (info.mode === "monthly") leaveConfig.monthlyUsed = round(Number(lc.monthlyUsed || 0) + covered);
      const changes = { [`members/${r.uid}/leaveConfig`]: leaveConfig, [`leaveRequests/${reqId}/salaryDays`]: salaryDays, [`leaveRequests/${reqId}/deductedDays`]: covered };
      const entry = state.attendance?.[r.uid]?.entries?.[`el_${reqId}`];
      if (entry) changes[`attendance/${r.uid}/entries/el_${reqId}/salaryDays`] = salaryDays;
      await withTimeout(update(ref(db, base), changes));
      member.leaveConfig = leaveConfig;
      if (entry) entry.salaryDays = salaryDays;
      Object.assign(state.leaveRequests[reqId], { salaryDays, deductedDays: covered });
      renderApp();
      return { ...r, salaryDays, deductedDays: covered };
    }
    const earlyLeaveOf = (uid, day) => Object.values(state.leaveRequests || {}).find(r => r.uid === uid && r.type === "early_leave" && r.status === "approved" && r.exitDate === day);
    let applyingEarlyLeaves = false;
    window.applyEarlyLeaves = async function() {
      const me = state.profile?.uid;
      if (applyingEarlyLeaves || !me || !state.storeId || navigator.onLine === false) return;
      applyingEarlyLeaves = true;
      try {
        const storeTz = tz(), now = serverNow(), recent = [getDateKeyFromTs(now, storeTz), getDateKeyFromTs(now - 86400000, storeTz)];
        for (let [reqId, r] of Object.entries(state.leaveRequests || {})) {
          if (r.type !== "early_leave" || r.status !== "approved" || !recent.includes(r.exitDate)) continue;
          if (r.salaryDays === undefined && isStoreOwner()) r = (await splitOldApproval(reqId)) || r;
          const exitTs = wallTimeToMs(r.exitDate, r.requestedExitTime, storeTz);
          if (!(exitTs <= now)) continue;
          const self = r.uid === me;
          const manager = can("canEditAttendance") && (self || isMemberInMyBranch(state.members?.[r.uid]));
          if (!manager && !(self && now - exitTs < 14 * 60000)) continue;
          const id = `el_${reqId}`, mark = `h_el_${reqId}`;
          const isOpen = att => {
            const last = Object.values(att?.entries || {}).sort((a, b) => Number(a.ts) - Number(b.ts)).pop();
            return Boolean(last) && !att.history?.[mark] && last.type !== "out" && Number(last.ts) <= exitTs;
          };
          if (!isOpen(state.attendance?.[r.uid])) continue;
          const path = `commercial_stores/${state.storeId}/attendance/${r.uid}`;
          const fresh = clean((await withTimeout(get(ref(db, path)))).val()) || {};
          if (!isOpen(fresh)) continue;
          const entry = { id, type: "out", ts: exitTs, location: state.meta?.storeName || "", note: "early_leave", earlyLeave: true, salaryDays: Number(r.salaryDays || 0) };
          const sum = computeTimesheetSummary({ entries: { ...fresh.entries, [id]: entry } });
          await withTimeout(update(ref(db, path), {
            [`entries/${id}`]: entry, [`history/${mark}`]: { action: "early_leave", ts: exitTs },
            status: sum.status, totalSeconds: sum.netWorkedSec, totalMinutes: Math.floor(sum.netWorkedSec / 60), grossSeconds: sum.grossWorkedSec, breakSeconds: sum.breakSec,
            checkInTime: sum.firstIn || null, checkOutTime: sum.lastOut || null, lastCheckIn: null, currentBreakStart: null, updatedAt: now, cycleResetAt: now, breakCycleResetAt: null
          }));
          showToast(isAr() ? `تم تسجيل خروج ${r.memberName || ""} (مغادرة مبكرة ${r.requestedExitTime})` : `Clocked out ${r.memberName || ""} (early leave ${r.requestedExitTime})`, "success");
        }
      } catch (err) { console.warn("applyEarlyLeaves", err); }
      finally { applyingEarlyLeaves = false; }
    };
    setInterval(() => window.applyEarlyLeaves(), 15000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(() => window.applyEarlyLeaves(), 3000); });
    window.toggleShiftEntriesExpand = function() {
      state.shiftEntriesExpanded = !state.shiftEntriesExpanded;
      renderApp();
    };
    let applyingLate = false;
    // المالك بس هو اللي بيسجّل الخصومات على الأرصدة
    window.applyLateLedger = async function() {
      // لازم طلبات الإجازة تكون محمّلة، حتى ما ينخصم يوم إجازة مقبولة
      if (applyingLate || !isStoreOwner() || !state.storeId || !navigator.onLine || !state.leaveRequests) return;
      applyingLate = true;
      try {
        for (const member of Object.values(state.members || {})) {
          const att = state.attendance?.[member.uid];
          if (!att || member.role === "owner") continue;
          const plan = planLateLedger(member, att, state.meta || {}, tz());
          const absent = planAbsenceLedger({ ...member, leaveConfig: plan.leaveConfig }, att, state.meta || {}, tz());
          const short = planShortLedger({ ...member, leaveConfig: absent.leaveConfig }, att, state.meta || {}, plan.ledger, tz());
          if (!Object.keys(plan.changes).length && !Object.keys(absent.changes).length && !Object.keys(short.changes).length && !Object.keys(short.settled).length) continue;
          plan.leaveConfig = short.leaveConfig;
          const updates = {};
          Object.entries(short.changes).forEach(([day, rec]) => { updates[`members/${member.uid}/leaveConfig/shortDays/${day}`] = rec; });
          Object.entries(absent.changes).forEach(([day, rec]) => { updates[`members/${member.uid}/leaveConfig/absenceDays/${day}`] = rec; });
          Object.entries(plan.changes).forEach(([day, rec]) => { updates[`attendance/${member.uid}/lateLedger/${day}`] = rec; });
          Object.entries(short.settled).forEach(([id, days]) => {
            Object.assign(updates, { [`leaveRequests/${id}/settledDays`]: days, [`leaveRequests/${id}/deductedDays`]: 0, [`leaveRequests/${id}/salaryDays`]: 0 });
          });
          const oldLc = member.leaveConfig || {};
          ["annualUsed", "monthlyUsed", "yearlyCarriedOver", "monthlyCarriedOver"].forEach(k => {
            if (plan.leaveConfig[k] !== undefined && plan.leaveConfig[k] !== oldLc[k]) updates[`members/${member.uid}/leaveConfig/${k}`] = plan.leaveConfig[k];
          });
          await withTimeout(update(ref(db, `commercial_stores/${state.storeId}`), updates));
          Object.entries(short.settled).forEach(([id, days]) => Object.assign(state.leaveRequests[id] || {}, { settledDays: days, deductedDays: 0, salaryDays: 0 }));
          att.lateLedger = plan.ledger;
          member.leaveConfig = plan.leaveConfig;
        }
      } catch (err) { console.warn("applyLateLedger", err); } finally { applyingLate = false; }
    };
    setInterval(() => window.applyLateLedger(), 15000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(() => window.applyLateLedger(), 3000); });

    window.toggleLateForgive = async function(uid, memberName, entryId, forgive) {
      if (!can("canEditAttendance") || (uid !== state.profile?.uid && !isMemberInMyBranch(state.members?.[uid]))) return showToast(t("noPermission"), "error");
      const entry = state.attendance?.[uid]?.entries?.[entryId]; if (!entry) return;
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/attendance/${uid}/entries/${entryId}`), { lateForgiven: forgive }));
        entry.lateForgiven = forgive;
        await window.applyLateLedger();
        try { await writeAuditLog(forgive ? "late_forgiven" : "late_restored", memberName || uid, entryId); } catch (_) {}
        showToast(t("savedToast"), "success"); renderApp(); window.openTimesheetModal(uid, memberName);
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.openGeoFenceModal = function() {
      if (!canManageStorePolicy()) return showToast(t("noPermission"), "error");
      const geo = state.meta?.geoFence || {};
      openModal(t("geoTitle"), `<form onsubmit="saveGeoFenceSettings(event)" class="space-y-3 text-xs"><label class="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 font-bold"><span>${t("geoEnableLabel")}</span><input type="checkbox" id="geo-enabled" ${geo.enabled ? "checked" : ""} class="w-4 h-4 accent-indigo-600" /></label><div class="grid grid-cols-2 gap-2.5"><div><label class="block font-bold mb-1">Latitude</label><input type="number" step="any" id="geo-lat" value="${geo.lat ?? ""}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><div><label class="block font-bold mb-1">Longitude</label><input type="number" step="any" id="geo-lng" value="${geo.lng ?? ""}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div></div><div><label class="block font-bold mb-1">${t("geoRadiusLabel")}</label><input type="number" min="10" max="2000" id="geo-radius" value="${geo.radiusMeters ?? 100}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><button type="button" onclick="fillCurrentLocationToGeoModal()" class="w-full py-2.5 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold">${t("geoCaptureBtn")}</button><button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">${t("saveBtn")}</button></form>`);
    };
    window.fillCurrentLocationToGeoModal = function() {
      if (!canManageStorePolicy()) return showToast(t("noPermission"), "error");
      if (!navigator.geolocation) return showToast("GPS not supported", "error");
      navigator.geolocation.getCurrentPosition(pos => { document.getElementById("geo-lat").value = pos.coords.latitude.toFixed(6); document.getElementById("geo-lng").value = pos.coords.longitude.toFixed(6); showToast(t("geoCapturedToast"), "success"); }, () => showToast("GPS error", "error"), { enableHighAccuracy: true, timeout: 10000 });
    };
    window.saveGeoFenceSettings = async function(e) {
      e.preventDefault(); if (!canManageStorePolicy()) return showToast(t("noPermission"), "error");
      const geoFence = { enabled: Boolean(document.getElementById("geo-enabled")?.checked), lat: Number(document.getElementById("geo-lat")?.value), lng: Number(document.getElementById("geo-lng")?.value), radiusMeters: Math.max(10, Number(document.getElementById("geo-radius")?.value || 100)) };
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), { geoFence, updatedAt: serverNow() }));
        state.meta = { ...(state.meta || {}), geoFence };
        try { await writeAuditLog("geofence_update", state.storeId, geoFence.enabled ? `${geoFence.radiusMeters}m` : "off"); } catch (_) {}
        closeModal(); renderApp();
        showToast(t("savedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.openEarlyLeaveModal = function() {
      if (typeof window.openEarlyLeaveRequestModal === "function") {
        window.openEarlyLeaveRequestModal();
      }
    };
    window.submitEarlyLeave = async function(e) {
      e.preventDefault();
      const uid = state.profile?.uid, storeId = state.storeId;
      if (!uid || !storeId || isStoreOwner()) return;
      const storeTz = tz();
      const reason = (document.getElementById("early-leave-reason")?.value || "").trim() || t("earlyLeaveTitle");
      const now = serverNow(), todayKey = getDateKeyFromTs(now, storeTz);
      const userAtt = state.attendance?.[uid] || {};
      setLoading(true);
      try {
        const entryId = `e_${now}_${Math.random().toString(36).slice(2, 6)}`;
        const entries = { ...(userAtt.entries || {}) };
        entries[entryId] = { id: entryId, type: "out", ts: now, source: "iPhone", location: state.meta?.storeName || "", earlyLeave: true, note: reason };
        const history = { ...(userAtt.history || {}), [`h_${now}`]: { action: "early_leave", ts: now } };
        state.selectedShiftDate = todayKey;

        await recomputeAndSaveAttendance(uid, entries, { history, cycleResetAt: now, breakCycleResetAt: null }, entryId);

        renderApp();
        try { await writeAuditLog("early_leave", state.profile?.name || uid, reason); } catch (_) {}
        closeModal();
        showToast(t("savedToast"), "success");
      } catch (err) {
        showToast(formatErr(err), "error");
      } finally {
        setLoading(false);
      }
    };
    window.setShiftAction = async function(action) {
      const uid = state.profile?.uid; if (!uid || isStoreOwner()) return;
      const storeTz = tz();
      if (action === "start_work" && isExpired(state.meta) && (state.branches?.[state.profile.branchId] || (state.meta.freeSeats && !Object.values(state.meta.freeSeats).includes(uid)))) {
        // اللي على البريك بقدر يكمل ورديته
        const last = Object.values(state.attendance[uid]?.entries || {}).sort((a, b) => a.ts - b.ts).pop()?.type;
        if (last !== "break") return showToast(state.lang === "ar" ? "اشتراك المتجر منتهي. راجع صاحب المتجر" : "The store subscription has expired. Ask the store owner", "error");
      }
      if (action === "start_work") {
        const geo = state.meta?.geoFence;
        if (geo?.enabled && typeof geo.lat === "number" && typeof geo.lng === "number") {
          setLoading(true);
          try { const coords = await getCurrentCoords(); const dist = distanceMeters(coords.latitude, coords.longitude, geo.lat, geo.lng); if (dist > Number(geo.radiusMeters || 100)) { setLoading(false); return showToast(`${Math.round(dist)}m / ${geo.radiusMeters}m`, "error"); } } catch (err) { setLoading(false); return showToast(formatErr(err), "error"); }
        }
      }
      if (action === "start_break" && breakUsedUp(state.profile, state.attendance[uid] || {}, state.meta || {}, storeTz)) { renderApp(); return showToast(isAr() ? "خلص وقت البريك المسموح لليوم" : "Today's break time is used up", "error"); }
      const now = serverNow(), current = state.attendance[uid] || {}, entries = { ...(current.entries || {}) };
      const typeMap = { start_work: "in", start_break: "break", end_work: "out" }, id = `e_${now}_${Math.random().toString(36).slice(2, 6)}`;
      entries[id] = { id, type: typeMap[action] || "in", ts: now, source: "iPhone", location: state.meta?.storeName || "", note: action };
      const history = { ...(current.history || {}), [`h_${now}`]: { action, ts: now } };
      const cycleResetAt = (action === "end_work" || action === "start_work") ? now : (current.cycleResetAt || null);
      const breakCycleResetAt = action === "start_break" ? now : null;
      const todayKey = getDateKeyFromTs(now, storeTz); state.selectedShiftDate = todayKey;
      setLoading(false);
      try {
        const saving = recomputeAndSaveAttendance(uid, entries, { history, cycleResetAt, breakCycleResetAt }, id);
        saving.catch(err => showToast(formatErr(err), "error"));
        renderApp();
        const lastType = Object.values(current.entries || {}).sort((a, b) => a.ts - b.ts).pop()?.type;
        // الرجوع من البريك مش دخول دوام
        if (action === "start_work" && lastType !== "break") {
          const punct = evaluatePunctuality(state.profile, now, todayKey, t, storeTz);
          // التأخير بنحسب على أول دخول باليوم بس
          const firstToday = !Object.values(current.entries || {}).some(e => e.type === "in" && getDateKeyFromTs(e.ts, storeTz) === todayKey);
          if (firstToday && punct.status === "late") notify("late", { minutes: punct.diffMin }); else notify("clock_in");
        } else if (action === "end_work") notify("clock_out");
        showToast(action === "start_break" ? t("breakStartedToast") : action === "end_work" ? t("shiftEndedToast") : t("shiftStartedToast"), action === "start_break" ? "info" : "success");
      } catch (err) { showToast(formatErr(err), "error"); }
    };
    window.selectShiftDate = function(dateKey, targetUid = null) {
      const strip = document.getElementById("last-7-days-strip"); if (strip) setShiftStripScrollLeft(strip.scrollLeft);
      state.selectedShiftDate = dateKey; state.timesheetMonth = dateKey.slice(0, 7);
      if (targetUid) { const safeName = (state.members?.[targetUid]?.name || "").replace(/'/g, "\\'"); renderApp(); window.openTimesheetModal(targetUid, safeName); return; }
      renderApp();
    };
    window.openTimesheetFromCalendar = function(dateKey, uid, memberName = "") {
      state.selectedShiftDate = dateKey;
      state.timesheetMonth = dateKey.slice(0, 7);
      lastCalendarContext = {
        monthKey: dateKey.slice(0, 7),
        uid: uid || null,
        fromPayroll: Boolean(lastPayrollModalContext && lastPayrollModalContext.uid === uid),
      };
      window.openTimesheetModal(uid, memberName);
    };
    window.openFullShiftCalendarModal = function(monthKey = null, targetUid = null) {
      const uid = targetUid || (isStoreOwner() ? null : state.profile?.uid), isTeamMode = !uid && can("canViewTimesheets");
      if (!uid && !isTeamMode) return;
      const scopedMembers = getScopedMembers();
      if (uid && uid !== state.profile?.uid && state.members?.[uid]?.role !== "owner" && !isMemberInMyBranch(state.members?.[uid])) {
        return showToast(t("noPermission"), "error");
      }
      const storeTz = tz();
      const now = serverNow(), todayKey = getDateKeyFromTs(now, storeTz), activeMonth = monthKey || state.timesheetMonth || todayKey.slice(0, 7);
      state.timesheetMonth = activeMonth;
      const member = uid ? (state.members?.[uid] || state.profile || {}) : null;
      const safeMemberName = (member?.name || "").replace(/'/g, "\\'");
      lastCalendarContext = { monthKey: activeMonth, uid: uid || null, fromPayroll: Boolean(lastPayrollModalContext && lastPayrollModalContext.uid === uid) };
      const cells = getMonthCalendarCells(activeMonth), weekHeaders = ["S", "M", "T", "W", "T", "F", "S"];
      const offDaysSet = new Set(uid ? getEffectiveOffDays(member, state.meta || {}) : normalizeOffDays(state.meta?.weeklyOffDays));
      const getDayNetSec = (dk) => uid
        ? computeDaySummary(getEffectiveEntriesForDate(state.attendance[uid] || {}, dk, storeTz), dk, storeTz).netWorkedSec
        : scopedMembers.reduce((sum, m) => sum + computeDaySummary(getEffectiveEntriesForDate(state.attendance[m.uid] || {}, dk, storeTz), dk, storeTz).netWorkedSec, 0);
      const monthTotalSec = cells.filter(Boolean).reduce((acc, cell) => acc + getDayNetSec(cell.key), 0);
      const staffFilterHtml = can("canViewTimesheets") ? `<select onchange="openFullShiftCalendarModal('${activeMonth}', this.value || null)" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"><option value="" ${!uid ? "selected" : ""}>${t("allStaffTotal")}</option>${scopedMembers.map(m => `<option value="${m.uid}" ${uid === m.uid ? "selected" : ""}>${m.name}</option>`).join("")}</select>` : "";
      const backToPayrollBtn = (uid && lastPayrollModalContext && lastPayrollModalContext.uid === uid)
        ? `<button type="button" onclick="openStaffSalaryCalcModal('${uid}', '${safeMemberName}')" class="px-2.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-[11px] font-extrabold">${isAr() ? "رجوع للراتب" : "Back to Salary"}</button>`
        : "";
      const usage = uid ? leaveUsageByDay(member, uid, activeMonth, storeTz) : {};
      const usageBadge = key => { const u = usage[key]; if (!u) return ""; const d = Number(u.reduce((n, x) => n + x.days, 0).toFixed(2)), sal = u.some(x => x.salary > 0); return `<span class="block text-[8px] leading-none font-extrabold rounded px-0.5 ${sal && !d ? "bg-rose-100 text-rose-700" : "bg-amber-200 text-amber-900"}" dir="ltr">${d ? `-${d}` : "$"}</span>`; };
      const usageRows = Object.keys(usage).sort().flatMap(day => usage[day].map(x => `<div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-amber-50 border border-amber-200"><b class="font-mono" dir="ltr">${day}</b><span>${x.label}</span><span class="font-bold">${x.days ? `${isAr() ? "من الرصيد" : "Balance"} ${x.days}` : ""}${x.salary ? ` <span class="text-rose-600">${isAr() ? "من الراتب" : "Salary"} ${x.salary}</span>` : ""}</span></div>`));
      const usageHtml = usageRows.length ? `<div class="space-y-1.5"><p class="font-extrabold">${isAr() ? "استخدام الإجازات بهالشهر (بالأيام)" : "Leave used this month (days)"}</p>${usageRows.join("")}</div>` : "";
      openModal(`${t("calendarLabel")} — ${activeMonth}`, `<div class="space-y-3 text-xs">${backToPayrollBtn ? `<div class="flex justify-end">${backToPayrollBtn}</div>` : ""}${staffFilterHtml}<div class="flex items-center justify-between gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-100"><input type="month" value="${activeMonth}" onchange="openFullShiftCalendarModal(this.value, ${uid ? `'${uid}'` : "null"})" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-mono font-bold" dir="ltr" /><div class="text-end font-mono"><span class="text-[10px] text-slate-500 block">${t("monthNetTotal")}</span><b class="text-emerald-700">${formatHM(monthTotalSec)}</b></div></div><div class="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">${weekHeaders.map(h => `<div class="py-1">${h}</div>`).join("")}</div><div class="grid grid-cols-7 gap-1.5">${cells.map(cell => { if (!cell) return `<div class="h-14 rounded-xl bg-slate-50/40"></div>`; const netSec = getDayNetSec(cell.key), hasWork = netSec > 0, isToday = cell.key === todayKey, isSelected = cell.key === state.selectedShiftDate, isOff = offDaysSet.has(parseDateKeyToUtcNoon(cell.key, storeTz).getUTCDay()); return `<button type="button" onclick="closeModal(); selectShiftDate('${cell.key}', ${uid ? `'${uid}'` : "null"});" class="h-14 rounded-xl border p-1 flex flex-col items-center justify-between transition ${isSelected ? "bg-indigo-600 text-white border-indigo-600" : isToday ? "bg-indigo-50 text-indigo-900 border-indigo-300" : hasWork ? "bg-emerald-50/70 text-slate-900 border-emerald-200 hover:border-emerald-400" : isOff ? "bg-amber-50/80 text-amber-800 border-amber-200" : "bg-white text-slate-500 border-slate-100 hover:border-slate-300"}"><span class="text-[11px] font-extrabold font-mono">${cell.day}</span><span class="text-[9px] font-mono font-bold leading-tight ${isSelected ? "text-indigo-100" : hasWork ? "text-emerald-700" : isOff ? "text-amber-700" : "text-slate-300"}">${hasWork ? formatHM(netSec) : (isOff ? t("offDayLabel") : "—")}</span>${usageBadge(cell.key)}</button>`; }).join("")}</div>${usageHtml}</div>`);
    };
    window.openShiftDateModal = function(dateKey, targetUid = null, memberName = "") {
      const uid = targetUid || state.profile?.uid; if (!uid) return;
      if (uid !== state.profile?.uid && state.members?.[uid] && !isMemberInMyBranch(state.members[uid])) {
        return showToast(t("noPermission"), "error");
      }
      const storeTz = tz();
      const member = state.members?.[uid] || state.profile || {}, displayName = memberName || member.name || "";
      const dayEntries = getEffectiveEntriesForDate(state.attendance[uid] || {}, dateKey, storeTz);
      const visibleEntries = dayEntries.filter(e => !e.synthetic);
      const daySum = computeDaySummary(dayEntries, dateKey, storeTz), punct = evaluatePunctuality(member, daySum.firstIn, dateKey, t, storeTz);
      openModal(`${dateKey}${displayName ? " — " + displayName : ""}`, `<div class="space-y-3 text-xs">${punct.status !== "none" ? `<div class="p-2.5 rounded-xl ${punct.status === "late" ? "bg-rose-50 text-rose-700 border border-rose-200" : "bg-emerald-50 text-emerald-700 border border-emerald-200"} font-bold">${t("shiftLabel")} (${member.shiftStart || "09:00"}): ${punct.label}</div>` : ""}<div class="grid grid-cols-2 gap-2.5 font-mono"><div class="p-3 rounded-2xl bg-slate-50 border border-slate-100"><span class="text-slate-400 block text-[11px]">${t("firstInLabel")}</span><b>${formatTimeAMPM(daySum.firstIn, storeTz)}</b></div><div class="p-3 rounded-2xl bg-slate-50 border border-slate-100"><span class="text-slate-400 block text-[11px]">${t("lastOutLabel")}</span><b>${formatTimeAMPM(daySum.lastOut, storeTz)}</b></div><div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-100"><span class="text-indigo-700 block text-[11px]">${t("grossLabel")}</span><b class="text-indigo-900">${formatHMS(daySum.grossWorkedSec)}</b></div><div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-100"><span class="text-amber-700 block text-[11px]">${t("breaksLabel")}</span><b class="text-amber-900">${formatHMS(daySum.breakSec)}</b></div><div class="col-span-2 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between"><span class="text-emerald-800 font-bold">${t("totalLabel")}</span><b class="text-emerald-900 text-sm">${formatHMS(daySum.netWorkedSec)}</b></div></div><div class="space-y-1.5"><p class="font-extrabold text-slate-800">${t("breaksLabel")}</p>${daySum.breaksList.length === 0 ? `<p class="text-slate-400 text-[11px]">${t("noData")}</p>` : daySum.breaksList.map(b => `<div class="p-2.5 rounded-xl bg-amber-50/50 border border-amber-100 font-mono flex justify-between"><span>${formatTimeAMPM(b.start, storeTz)}</span><span>→</span><span>${b.end ? formatTimeAMPM(b.end, storeTz) : t("ongoingLabel")}</span></div>`).join("")}</div><div class="space-y-1.5"><p class="font-extrabold text-slate-800">${t("timeEntriesTitle")} (${visibleEntries.length})</p>${visibleEntries.length === 0 ? `<p class="text-slate-400 text-[11px]">${t("noData")}</p>` : [...visibleEntries].reverse().map(e => `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex justify-between items-center"><span class="font-mono font-bold">${formatTimeAMPM(e.ts, storeTz)}</span><span class="px-2 py-0.5 rounded-full bg-white border text-[10px] font-bold">${e.type.toUpperCase()}${e.earlyLeave ? " • " + t("earlyLeaveTag") : ""}</span></div>`).join("")}</div></div>`);
    };
    // ===== صفحة دوام اليوم (ملء الشاشة) + صفحة إضافة/تعديل حركة =====
    const entryName = (e, prev) => {
      const ar = isAr();
      if (e.type === "out") return ar ? "خروج" : "Clock out";
      if (e.type === "break") return ar ? "بريك" : "Break";
      return prev?.type === "break" ? (ar ? "رجوع من البريك" : "Back from break") : (ar ? "دخول" : "Clock in");
    };
    const sortedEntries = entries => Object.entries(entries || {}).map(([id, v]) => ({ ...v, id, ts: Number(v.ts || 0) })).filter(e => e.ts > 0).sort((a, b) => a.ts - b.ts);
    // عدد الأخطاء بترتيب الحركات (دخولين ورا بعض، خروج بدون دخول...)
    const orderErrors = entries => {
      let prev = "out", n = 0;
      for (const e of sortedEntries(entries)) {
        const ok = prev === "out" ? e.type === "in" : prev === "break" ? e.type !== "break" : e.type !== "in";
        if (!ok) n++;
        prev = e.type;
      }
      return n;
    };
    function showPage(title, actions, body, backCall) {
      let page = document.getElementById("day-page");
      if (!page) {
        page = document.createElement("div");
        page.id = "day-page";
        page.className = "fixed inset-0 z-40 flex flex-col bg-slate-50 text-start";
        const modal = document.getElementById("modal-backdrop");
        modal.parentNode.insertBefore(page, modal);
      }
      page.innerHTML = `<div class="bg-white shadow-sm" style="padding-top:env(safe-area-inset-top)"><div class="max-w-lg mx-auto flex items-center gap-2 px-3 py-2.5"><button type="button" onclick="${backCall}" class="p-2.5 rounded-full" aria-label="back"><i data-lucide="${isAr() ? "arrow-right" : "arrow-left"}" class="w-5 h-5"></i></button><h2 class="flex-1 text-center text-base font-extrabold text-slate-900">${title}</h2><div class="flex items-center justify-end gap-1 min-w-[40px]">${actions}</div></div></div><div class="flex-1 overflow-y-auto" style="padding-bottom:calc(env(safe-area-inset-bottom) + 24px)"><div class="max-w-lg mx-auto">${body}</div></div>`;
      window.lucide?.createIcons();
    }
    window.closeDayPage = () => { document.getElementById("day-page")?.remove(); renderApp(); };
    window.shiftEditorDay = (uid, name, delta) => {
      const d = new Date(`${state.selectedShiftDate}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + delta);
      state.selectedShiftDate = d.toISOString().slice(0, 10);
      state.timesheetMonth = state.selectedShiftDate.slice(0, 7);
      window.openTimesheetModal(uid, name);
    };
    window.toggleDayEntries = () => {
      document.getElementById("day-entries").classList.toggle("hidden");
    };
    window.openTimesheetModal = function(uid, memberName = "") {
      if (state.members?.[uid]?.role === "owner") return;
      if (uid !== state.profile?.uid && state.members?.[uid] && !isMemberInMyBranch(state.members[uid])) {
        return showToast(t("noPermission"), "error");
      }
      closeModal({ forceAll: true });
      const storeTz = tz(), ar = isAr();
      const canEdit = can("canEditAttendance"), canPayroll = can("canViewPayroll");
      const member = state.members?.[uid] || state.profile || {};
      const displayName = memberName || member.name || "";
      const safeName = displayName.replace(/'/g, "\\'");
      const att = state.attendance[uid] || {};
      const day = state.selectedShiftDate || (state.selectedShiftDate = getDateKeyFromTs(serverNow(), storeTz));
      const { start, end } = getDayStartEndMs(day, storeTz);
      const { shifts, extras } = groupShifts(att);
      const list = [
        ...shifts.filter(s => s.in.ts <= end && (s.out?.ts ?? serverNow()) >= start).flatMap(s => [s.in, ...s.breaks.flatMap(b => [b.start, b.end]), s.out].filter(Boolean)),
        ...extras.filter(e => e.ts >= start && e.ts <= end)
      ].sort((a, b) => a.ts - b.ts);
      const sum = computeDaySummary(getEffectiveEntriesForDate(att, day, storeTz), day, storeTz);
      const cell = (label, value) => `<div><span class="block text-xs text-slate-400 mb-1">${label}</span><b class="text-base font-extrabold text-slate-900">${value}</b></div>`;
      const time = ts => ts ? `<span class="font-mono" dir="ltr">${formatTimeAMPM(ts, storeTz)}</span>` : "-";
      const hours = sec => `<span class="font-mono" dir="ltr">${formatHM(sec)}</span>`;

      const rows = list.map((e, i) => {
        const key = getDateKeyFromTs(e.ts, storeTz);
        const dot = e.type === "in" ? "bg-emerald-500" : e.type === "break" ? "bg-amber-400" : "bg-slate-400";
        return `<button type="button" ${canEdit ? `onclick="openEntryPage('${uid}', '${safeName}', '${e.id}')"` : "disabled"} class="day-entry w-full py-3.5 flex items-center gap-3 text-start border-t border-slate-100">
          <span class="w-2.5 h-2.5 rounded-full shrink-0 ${dot}"></span>
          <span class="flex-1 min-w-0"><span class="block text-sm font-bold text-slate-900">${entryName(e, list[i - 1])}</span>${key !== day ? `<span class="block text-[11px] text-amber-600">${dayLabel(key)}</span>` : ""}${e.note ? `<span class="block text-[11px] text-slate-400 truncate">${e.note}</span>` : ""}</span>
          <span class="text-sm font-extrabold text-slate-800">${time(e.ts)}</span>
          ${canEdit ? `<i data-lucide="${ar ? "chevron-left" : "chevron-right"}" class="w-4 h-4 text-slate-300 shrink-0"></i>` : ""}
        </button>`;
      }).join("");

      const held = canEdit ? findLongShifts(att, serverNow()).filter(x => x.outId && x.start <= end && x.end >= start) : [];
      showPage(ar ? "دوام اليوم" : "Daily Timesheet",
        `<button type="button" onclick="closeDayPage(); openFullShiftCalendarModal('${day.slice(0, 7)}', '${uid}')" class="p-2.5 rounded-full" aria-label="calendar"><i data-lucide="calendar-days" class="w-5 h-5"></i></button>${canEdit ? `<button type="button" id="add-entry-btn" onclick="openEntryPage('${uid}', '${safeName}')" class="p-2 rounded-full bg-slate-900 text-white" aria-label="add"><i data-lucide="plus" class="w-5 h-5"></i></button>` : ""}`,
        `<div class="flex items-center justify-between px-4 py-3">
          <button type="button" onclick="shiftEditorDay('${uid}', '${safeName}', -1)" class="p-2" aria-label="prev"><i data-lucide="${ar ? "chevron-right" : "chevron-left"}" class="w-5 h-5"></i></button>
          <b class="text-sm text-slate-900">${dayLabel(day)}</b>
          <button type="button" onclick="shiftEditorDay('${uid}', '${safeName}', 1)" class="p-2" aria-label="next"><i data-lucide="${ar ? "chevron-left" : "chevron-right"}" class="w-5 h-5"></i></button>
        </div>
        <div class="bg-white px-5 py-4 flex items-center gap-4 border-b border-slate-100"><div class="w-14 h-14 rounded-full bg-slate-100 text-slate-400 font-bold text-xl flex items-center justify-center shrink-0">${(displayName || "?").trim().charAt(0).toUpperCase()}</div><b class="text-base text-slate-900 truncate">${displayName}</b></div>
        <div class="bg-white px-5 pt-5 pb-2">
          <h4 class="text-sm font-extrabold text-slate-900 mb-4">${ar ? "الوقت المسجّل" : "Tracked Time"}</h4>
          <div class="grid grid-cols-2 gap-x-6 gap-y-5">${cell(t("firstInLabel"), time(sum.firstIn))}${cell(t("lastOutLabel"), time(sum.lastOut))}${cell(t("breaksLabel"), hours(sum.breakSec))}${cell(ar ? "ساعات العمل" : "Worked hours", hours(sum.netWorkedSec))}</div>
          ${(() => {
            const el = earlyLeaveOf(uid, day); if (!el || el.salaryDays === undefined || el.settledDays !== undefined) return "";
            const fromSalary = Number(el.salaryDays || 0), fromBalance = Number(el.deductedDays || 0);
            return `<div id="early-leave-info" class="mt-4 p-3 rounded-2xl text-xs border ${fromSalary > 0 ? "bg-rose-50 border-rose-200 text-rose-800" : "bg-amber-50 border-amber-200 text-amber-800"}"><p class="font-extrabold">${ar ? "مغادرة مبكرة الساعة" : "Early leave at"} <span dir="ltr">${el.requestedExitTime || ""}</span></p><p class="mt-1">${ar ? "من الرصيد" : "From balance"}: <b>${fromBalance}</b> ${ar ? "يوم" : "day"} • ${ar ? "من الراتب" : "From salary"}: <b>${fromSalary}</b> ${ar ? "يوم" : "day"}</p>${fromSalary > 0 ? `<p class="mt-1 font-bold">${ar ? "السبب: رصيد الإجازات ما بيكفي" : "Reason: not enough leave balance"}</p>` : ""}</div>`;
          })()}
          ${(() => {
            const late = planLateLedger(member, att, state.meta || {}, storeTz).ledger[day]; if (!late) return "";
            const hourly = member.payType === "hourly", num = n => Number(Number(n).toFixed(2));
            const parts = [];
            if (late.leaveDays > 0) parts.push(ar ? `${num(late.leaveDays)} يوم من الرصيد ${late.kind === "annual" ? "السنوي" : "الشهري"}` : `${num(late.leaveDays)} d from ${late.kind} leave`);
            if (late.salaryDays > 0) parts.push(ar ? `من الراتب: ${Math.round(late.salaryDays * 100)}% من أجر اليوم` : `From salary: ${Math.round(late.salaryDays * 100)}% of the day`);
            const text = late.forgiven ? (ar ? "تمت المسامحة، ما في خصم" : "Forgiven, no deduction") : hourly ? (ar ? "أجره بالساعة، ما في خصم إضافي" : "Hourly pay, no extra deduction") : late.free ? (ar ? "من المرات المسموحة بالشهر، ما في خصم" : "Within the free allowance, no deduction") : parts.join(" + ") || (ar ? "الرصيد خالص، ما في خصم" : "No balance left, no deduction");
            return `<div id="late-info" class="mt-4 p-3 rounded-2xl text-xs border ${late.forgiven || hourly ? "bg-slate-50 border-slate-200 text-slate-700" : "bg-rose-50 border-rose-200 text-rose-800"}"><p class="font-extrabold">${ar ? `تأخير ${late.minutes} دقيقة` : `Late ${late.minutes} min`}</p><p class="mt-1">${text}</p>${canEdit && !hourly ? `<button type="button" onclick="toggleLateForgive('${uid}', '${safeName}', '${late.entryId}', ${!late.forgiven})" class="mt-2 px-4 py-2 rounded-xl font-bold ${late.forgiven ? "bg-white border border-slate-300 text-slate-700" : "bg-rose-600 text-white"}">${late.forgiven ? (ar ? "رجّع الخصم" : "Restore") : (ar ? "سامح" : "Forgive")}</button>` : ""}</div>`;
          })()}
          ${held.map(x => `<div class="mt-4 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs"><p class="font-bold text-amber-800">⚠️ ${ar ? `دوام أطول من ${MAX_SHIFT_HOURS} ساعة، لسا مش محسوب` : `Shift over ${MAX_SHIFT_HOURS}h, not counted yet`}</p><button type="button" onclick="approveLongShift('${uid}', '${x.outId}').then(() => openTimesheetModal('${uid}', '${safeName}'))" class="mt-2 px-3 py-2 rounded-xl bg-amber-600 text-white font-bold">${ar ? "اعتمد الساعات" : "Approve hours"}</button></div>`).join("")}
          <button type="button" onclick="toggleDayEntries()" class="w-full py-2 mt-2 flex justify-center text-slate-300" aria-label="entries"><i data-lucide="chevron-down" class="w-6 h-6"></i></button>
          <div id="day-entries">${rows || `<p class="text-xs text-slate-400 text-center py-4 border-t border-slate-100">${ar ? "ما في حركات بهاد اليوم" : "No entries on this day"}</p>`}</div>
        </div>
        <div class="bg-white mt-2 px-5 py-5">
          <h4 class="text-sm font-extrabold text-slate-900 mb-4">${ar ? "ساعات الراتب" : "Payroll Hours"}</h4>
          <div class="grid grid-cols-2 gap-6">${cell(t("regularHoursLabel"), hours(Math.min(...dayOtOf(member, sum, state.meta || {}))))}${cell(t("overtimeHoursLabel"), hours(Math.max(0, dayOtOf(member, sum, state.meta || {})[0] - dayOtOf(member, sum, state.meta || {})[1])))}</div>
          ${canPayroll ? `<div class="flex gap-2 mt-5"><button type="button" onclick="openStaffSalaryCalcModal('${uid}', '${safeName}')" class="flex-1 py-2.5 rounded-xl bg-indigo-50 text-indigo-700 font-bold text-xs">${t("salaryBtn")}</button><button type="button" onclick="openExportSingleStaffPayrollModal('${uid}', '${safeName}')" class="flex-1 py-2.5 rounded-xl bg-emerald-50 text-emerald-700 font-bold text-xs">CSV</button></div>` : ""}
        </div>`,
        "closeDayPage()");
    };
    window.pickEntryType = type => document.querySelectorAll(".entry-type").forEach(b => {
      const on = b.dataset.type === type;
      b.setAttribute("aria-pressed", on);
      b.className = `entry-type py-3.5 rounded-2xl font-extrabold text-sm border ${on ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-500 border-slate-200"}`;
    });
    // عجلة اختيار الساعة (ساعة / دقيقة / AM-PM)
    const WHEEL_H = 44;
    const to12 = v => { const [h, m] = v.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
    window.openTimeWheel = () => {
      const ar = isAr(), page = document.getElementById("day-page"), input = document.getElementById("entry-time");
      if (!page || !input) return;
      document.activeElement?.blur?.();
      const now = toDatetimeLocalValue(serverNow(), tz()).split("T")[1];
      const [h, m] = (input.value || now).split(":").map(Number);
      const col = (name, items) => `<div class="wheel" data-name="${name}" style="height:${WHEEL_H * 5}px;width:96px;overflow-y:scroll;-webkit-overflow-scrolling:touch;touch-action:pan-y;scroll-snap-type:y mandatory;overscroll-behavior:contain;scrollbar-width:none;padding:${WHEEL_H * 2}px 0;box-sizing:border-box">${items.map((x, i) => `<div onclick="this.parentNode.scrollTo({top:${i * WHEEL_H},behavior:'smooth'})" style="height:${WHEEL_H}px;line-height:${WHEEL_H}px;scroll-snap-align:center;text-align:center;font-size:24px;font-weight:600;color:#0f172a;opacity:.3;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent">${x}</div>`).join("")}</div>`;
      page.insertAdjacentHTML("beforeend", `<div id="time-sheet" class="fixed inset-0 z-50 flex flex-col justify-end" style="background:rgba(15,23,42,.5)" onclick="if(event.target===this) this.remove()">
        <div class="bg-white w-full max-w-lg mx-auto" style="border-radius:28px 28px 0 0;padding:12px 16px calc(env(safe-area-inset-bottom) + 20px)">
          <div class="flex items-center justify-between mb-2"><b class="text-lg text-slate-900">${ar ? "اختر الساعة" : "Select time"}</b><button type="button" id="wheel-done" onclick="pickWheelTime()" class="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-extrabold text-sm">${ar ? "تم" : "Done"}</button></div>
          <div dir="ltr" style="position:relative;display:flex;justify-content:center;gap:8px">
            <div style="position:absolute;left:0;right:0;top:${WHEEL_H * 2}px;height:${WHEEL_H}px;background:rgba(148,163,184,.18);border-radius:14px;pointer-events:none"></div>
            ${col("h", Array.from({ length: 12 }, (_, i) => i + 1))}${col("m", Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0")))}${col("p", ["AM", "PM"])}
          </div>
        </div>
      </div>`);
      const start = { h: ((h + 11) % 12), m, p: h < 12 ? 0 : 1 };
      page.querySelectorAll("#time-sheet .wheel").forEach(w => {
        let current = null, queued = false;
        const paintCurrent = () => {
          queued = false;
          const next = w.children[Math.max(0, Math.min(w.children.length - 1, Math.round(w.scrollTop / WHEEL_H)))];
          if (next === current) return;
          if (current) current.style.opacity = ".3";
          next.style.opacity = "1";
          current = next;
        };
        const mark = () => { if (!queued) { queued = true; requestAnimationFrame(paintCurrent); } };
        w.addEventListener("scroll", mark, { passive: true });
        w.scrollTop = start[w.dataset.name] * WHEEL_H; paintCurrent();
      });
    };
    window.pickWheelTime = () => {
      const at = name => { const w = document.querySelector(`#time-sheet .wheel[data-name="${name}"]`); return Math.max(0, Math.min(w.children.length - 1, Math.round(w.scrollTop / WHEEL_H))); };
      const h = ((at("h") + 1) % 12) + (at("p") ? 12 : 0);
      const value = `${String(h).padStart(2, "0")}:${String(at("m")).padStart(2, "0")}`;
      document.getElementById("entry-time").value = value;
      document.getElementById("entry-time-label").textContent = to12(value);
      document.getElementById("time-sheet").remove();
    };
    window.openEntryPage = function(uid, memberName = "", entryId = "") {
      if (!can("canEditAttendance")) return;
      if (uid !== state.profile?.uid && state.members?.[uid] && !isMemberInMyBranch(state.members[uid])) return showToast(t("noPermission"), "error");
      const storeTz = tz(), ar = isAr(), safeName = memberName.replace(/'/g, "\\'");
      const entry = entryId ? state.attendance[uid]?.entries?.[entryId] : null;
      if (entryId && !entry) return;
      const day = state.selectedShiftDate, today = getDateKeyFromTs(serverNow(), storeTz);
      const last = sortedEntries(state.attendance[uid]?.entries).filter(e => e.ts <= getDayStartEndMs(day, storeTz).end).pop();
      const type = entry ? entry.type : last?.type === "in" ? "out" : "in";
      const local = entry ? toDatetimeLocalValue(Number(entry.ts), storeTz) : day === today ? toDatetimeLocalValue(serverNow(), storeTz) : `${day}T`;
      const [dateVal, timeVal] = local.split("T");
      const esc = v => String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
      const place = entry?.location || state.meta?.storeName || "";
      const icon = (name, color = "text-slate-500") => `<span class="w-14 flex justify-center shrink-0"><i data-lucide="${name}" class="w-5 h-5 ${color}"></i></span>`;
      showPage(entry ? (ar ? "تعديل الحركة" : "Edit Time Entry") : (ar ? "إضافة حركة" : "Add Time Entry"), "",
        `<form onsubmit="saveEntry(event, '${uid}', '${safeName}', '${entryId}')" novalidate class="bg-white">
          <div class="px-5 py-5 flex items-center gap-4 border-b border-slate-200"><div class="w-16 h-16 rounded-full bg-slate-100 text-slate-400 font-bold text-2xl flex items-center justify-center shrink-0">${(memberName || "?").trim().charAt(0).toUpperCase()}</div><div class="min-w-0"><p class="text-lg font-extrabold text-slate-900 truncate">${memberName}</p>${entry?.editedBy ? `<p class="text-xs text-slate-400">${ar ? "آخر تعديل" : "Edited by"}: ${esc(entry.editedBy)}</p>` : ""}</div></div>
          <div class="grid grid-cols-3 gap-2 px-4 py-3 border-b border-slate-100">${[["in", ar ? "دخول" : "In"], ["break", ar ? "بريك" : "Break"], ["out", ar ? "خروج" : "Out"]].map(([v, label]) => `<button type="button" class="entry-type" data-type="${v}" onclick="pickEntryType('${v}')">${label}</button>`).join("")}</div>
          <div class="flex items-stretch border-b border-slate-100">${icon("log-in", "text-emerald-600")}
            <input type="date" id="entry-date" value="${dateVal || ""}" class="flex-1 min-w-0 bg-transparent border-0 text-sm text-slate-700" style="-webkit-appearance:none;appearance:none;height:64px;border-radius:0" />
            <button type="button" id="entry-time-btn" onclick="openTimeWheel()" class="flex-1 px-3 text-base font-bold text-slate-900 border-s border-slate-200"><span id="entry-time-label" dir="ltr">${timeVal ? to12(timeVal) : (ar ? "اختر الساعة" : "Select time")}</span></button>
            <input type="hidden" id="entry-time" value="${timeVal || ""}" />
          </div>
          ${place ? `<div class="flex items-center border-b border-slate-100" style="min-height:64px">${icon("map-pin")}<span class="flex-1 text-sm text-slate-700 truncate pe-4">${esc(place)}</span></div>` : ""}
          <div class="flex items-center border-b border-slate-100">${icon("align-left")}<input type="text" id="entry-note" value="${esc(entry?.note)}" placeholder="${t("notePlaceholder")}" class="flex-1 min-w-0 bg-transparent border-0 text-base pe-4" style="height:64px" /></div>
          <div class="p-5 space-y-2">
            <button type="submit" class="w-full py-4 rounded-2xl bg-indigo-600 text-white font-extrabold text-base">${t("saveBtn")}</button>
            ${entry ? `<button type="button" onclick="deleteEntry('${uid}', '${safeName}', '${entryId}')" class="w-full py-3 rounded-2xl text-rose-600 font-bold text-sm">${ar ? "حذف الحركة" : "Delete entry"}</button>` : ""}
          </div>
        </form>`,
        `openTimesheetModal('${uid}', '${safeName}')`);
      window.pickEntryType(type);
    };
    async function commitEntries(uid, memberName, entries, note) {
      setLoading(true);
      try {
        await recomputeAndSaveAttendance(uid, entries);
        if (uid !== state.profile?.uid) notify("att_edit", { target: uid });
        try { await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "attendance_edit", itemName: memberName || uid, user: state.profile.name, note, ts: serverNow() })); await writeAuditLog("attendance_edit", memberName || uid, note); } catch (_) {}
        showToast(t("savedToast"), "success"); renderApp(); window.openTimesheetModal(uid, memberName);
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    }
    window.saveEntry = async function(ev, uid, memberName = "", entryId = "") {
      ev.preventDefault();
      if (!can("canEditAttendance")) return;
      if (uid !== state.profile?.uid && state.members?.[uid] && !isMemberInMyBranch(state.members[uid])) return showToast(t("noPermission"), "error");
      const storeTz = tz(), ar = isAr();
      const type = document.querySelector('.entry-type[aria-pressed="true"]').dataset.type;
      const date = document.getElementById("entry-date").value, time = document.getElementById("entry-time").value;
      if (!date || !time) return showToast(ar ? "عبّي التاريخ والساعة" : "Date and time are required", "error");
      const entries = { ...(state.attendance[uid]?.entries || {}) };
      const old = entryId ? entries[entryId] : null;
      if (entryId && !old) return;
      const value = `${date}T${time.slice(0, 5)}`;
      const ts = old && value === toDatetimeLocalValue(Number(old.ts), storeTz) ? Number(old.ts) : wallTimeToMs(date, time, storeTz);
      if (ts > serverNow() + 60000) return showToast(ar ? "ما بصير وقت بالمستقبل" : "Time cannot be in the future", "error");
      const id = entryId || `e_${ts}_${Math.random().toString(36).slice(2, 6)}`;
      const before = orderErrors(entries);
      entries[id] = { ...(old || { id, location: state.meta?.storeName || "" }), type, ts, note: document.getElementById("entry-note").value.trim(), editedBy: state.profile.name };
      if (!old || old.ts !== ts || old.type !== type) delete entries[id].longApproved;
      if (orderErrors(entries) > before && !confirm(ar ? "ترتيب الحركات مش مظبوط (مثلاً دخولين ورا بعض أو خروج بدون دخول). نحفظ؟" : "Entries are out of order. Save anyway?")) return;
      // دوام أطول من الحد: المدير هو اللي بيقرر ينحسب ولا لأ
      const shift = groupShifts({ entries }).shifts.find(s => s.out && [s.in.id, s.out.id].includes(id));
      if (shift && !shift.out.longApproved && shift.out.ts - shift.in.ts > MAX_SHIFT_HOURS * 3600000) {
        const h = Math.floor((shift.out.ts - shift.in.ts) / 3600000);
        entries[shift.out.id] = { ...entries[shift.out.id], longApproved: confirm(ar ? `هاد الدوام ${h} ساعة. نحسبه كامل؟` : `This shift is ${h} hours. Count all of it?`) };
      }
      await commitEntries(uid, memberName, entries, `${old ? "" : "+"}${type} @ ${date} ${formatTimeAMPM(ts, storeTz)}`);
    };
    window.deleteEntry = async function(uid, memberName = "", entryId = "") {
      if (!can("canEditAttendance")) return;
      if (uid !== state.profile?.uid && state.members?.[uid] && !isMemberInMyBranch(state.members[uid])) return showToast(t("noPermission"), "error");
      const entries = { ...(state.attendance[uid]?.entries || {}) }, old = entries[entryId];
      if (!old || !confirm(isAr() ? "متأكد بدك تحذف هالحركة؟" : "Delete this entry?")) return;
      delete entries[entryId];
      await commitEntries(uid, memberName, entries, `-${old.type} @ ${getDateKeyFromTs(Number(old.ts), tz())} ${formatTimeAMPM(Number(old.ts), tz())}`);
    };
    window.approveLongShift = async function(uid, outId) {
      if (!can("canEditAttendance") || !isMemberInMyBranch(state.members?.[uid])) return showToast(t("noPermission"), "error");
      const entry = state.attendance?.[uid]?.entries?.[outId];
      if (!entry || !confirm(isAr() ? "تأكيد: نحسب كل ساعات هالدوام؟" : "Count all hours of this shift?")) return;
      try {
        setLoading(true);
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/attendance/${uid}/entries/${outId}`), { longApproved: true }));
        entry.longApproved = true;
        try { await writeAuditLog("long_shift_approve", state.members?.[uid]?.name || uid, outId); } catch (_) {}
        showToast(t("savedToast"), "success"); renderApp();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.setTimesheetViewMode = function(mode) { state.timesheetViewMode = mode; renderApp(); };
    window.setTimesheetSearch = function(val) { state.timesheetSearch = val; renderApp(); const i = document.getElementById("timesheet-search"); if (i && document.activeElement !== i) { i.focus(); i.setSelectionRange(val.length, val.length); } };
    window.shiftTimesheetWeek = delta => {
      const today = getDateKeyFromTs(serverNow(), tz());
      // للخلف: آخر يوم بالأسبوع السابق. للأمام: أول يوم بالأسبوع التالي
      const week = getWeekDaysForDate(state.selectedShiftDate || today);
      const d = new Date(`${week[delta < 0 ? 0 : 6].key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + delta);
      let key = d.toISOString().slice(0, 10);
      if (key > today) key = today;
      if (key === state.selectedShiftDate) return;
      window.selectShiftDate(key);
    };
    window.shiftTimesheetMonth = delta => {
      const [y, m] = (state.timesheetMonth || state.selectedShiftDate.slice(0, 7)).split("-").map(Number);
      window.setTimesheetMonth(new Date(Date.UTC(y, m - 1 + delta, 15)).toISOString().slice(0, 7));
    };
    window.setTimesheetMonth = function(val) { state.timesheetMonth = val; if (val && !state.selectedShiftDate.startsWith(val)) state.selectedShiftDate = `${val}-01`; renderApp(); };

    window.openPayrollScheduleModal = function(returnUid = null, returnName = "") {
      if (!canManageStorePolicy()) return showToast(t("noPermission"), "error");
      const s = normalizePayrollSchedule(state.meta?.payrollSchedule || {});
      const ar = isAr();
      const days = WEEKDAY_LABELS[ar ? "ar" : "en"];
      const safeName = (returnName || "").replace(/'/g, "\\'");
      openModal(ar ? "جدولة دفع الرواتب" : "Payroll Schedule", `
        <form onsubmit="savePayrollScheduleSettings(event, '${returnUid || ""}', '${safeName}')" class="space-y-3 text-xs">
          <div>
            <label class="block font-bold mb-1">${ar ? "دورة الدفع" : "Pay Cycle"}</label>
            <select id="sched-cycle" onchange="togglePayrollScheduleFields()" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">
              <option value="weekly" ${s.cycle === "weekly" ? "selected" : ""}>${ar ? "أسبوعي" : "Weekly"}</option>
              <option value="monthly" ${s.cycle === "monthly" ? "selected" : ""}>${ar ? "شهري" : "Monthly"}</option>
            </select>
          </div>
          <div id="sched-weekly-fields" class="space-y-2.5 ${s.cycle === "weekly" ? "" : "hidden"}">
            <div><label class="block font-bold mb-1">${ar ? "يوم الدفع" : "Payday"}</label><select id="sched-pay-weekday" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">${days.map((lbl, idx) => `<option value="${idx}" ${s.paydayWeekday === idx ? "selected" : ""}>${lbl}</option>`).join("")}</select></div>
            <div class="grid grid-cols-2 gap-2.5">
              <div><label class="block font-bold mb-1">${ar ? "بداية فترة الحساب" : "Period Start"}</label><select id="sched-start-weekday" onchange="document.getElementById('sched-end-weekday').value = (Number(this.value) + 6) % 7" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">${days.map((lbl, idx) => `<option value="${idx}" ${s.periodStartWeekday === idx ? "selected" : ""}>${lbl}</option>`).join("")}</select></div>
              <div><label class="block font-bold mb-1">${ar ? "نهاية فترة الحساب" : "Period End"}</label><select id="sched-end-weekday" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">${days.map((lbl, idx) => `<option value="${idx}" ${s.periodEndWeekday === idx ? "selected" : ""}>${lbl}</option>`).join("")}</select></div>
            </div>
            <div><label class="block font-bold mb-1">${ar ? "طريقة احتساب الأسبوع" : "Weekly Calculation"}</label><select id="sched-weekly-mode" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="monthly_div_4" ${s.weeklyPayMode === "monthly_div_4" ? "selected" : ""}>${ar ? "الراتب الشهري ÷ 4" : "Monthly ÷ 4"}</option><option value="hourly" ${s.weeklyPayMode === "hourly" ? "selected" : ""}>${ar ? "بالساعة" : "Hourly"}</option></select></div>
          </div>
          <div id="sched-monthly-fields" class="space-y-2.5 ${s.cycle === "monthly" ? "" : "hidden"}">
            <div><label class="block font-bold mb-1">${ar ? "يوم الدفع من الشهر" : "Payday Day"}</label><input type="number" min="1" max="28" id="sched-pay-day" value="${s.paydayDayOfMonth}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
            <div class="grid grid-cols-2 gap-2.5">
              <div><label class="block font-bold mb-1">${ar ? "بداية فترة الحساب (يوم)" : "Period Start Day"}</label><input type="number" min="1" max="28" id="sched-start-day" value="${s.periodStartDayOfMonth}" oninput="const d = Number(this.value); if (d >= 1 && d <= 28) document.getElementById('sched-end-day').value = d > 1 ? d - 1 : 0" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
              <div><label class="block font-bold mb-1">${ar ? "نهاية فترة الحساب (يوم)" : "Period End Day"}</label><select id="sched-end-day" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="0" ${s.periodEndDayOfMonth === 0 ? "selected" : ""}>${ar ? "آخر الشهر" : "End of month"}</option>${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${s.periodEndDayOfMonth === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></div>
            </div>
          </div>
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <p class="font-extrabold text-indigo-700">${ar ? "البريك" : "Breaks"}</p>
            <div class="grid grid-cols-2 gap-2.5">
              <div><label class="block font-bold mb-1">${ar ? "نوع البريك" : "Break type"}</label><select id="sched-break-paid" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="0" ${getBreakPolicy(state.meta).paid ? "" : "selected"}>${ar ? "غير مدفوع" : "Unpaid"}</option><option value="1" ${getBreakPolicy(state.meta).paid ? "selected" : ""}>${ar ? "مدفوع" : "Paid"}</option></select></div>
              <div><label class="block font-bold mb-1">${ar ? "المدة المسموحة (دقيقة)" : "Allowed minutes"}</label><input type="number" min="0" max="240" step="5" id="sched-break-min" value="${getBreakPolicy(state.meta).minutes}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
            </div>
            <p class="text-[10px] text-slate-500 leading-relaxed">${ar ? "المطلوب هو ساعات الدوام الرسمي. مدفوع: البريك بينحسب منها لحد المدة المسموحة. غير مدفوع: البريك ما بينحسب دوام." : "Required time is the official shift. Paid: break counts towards it up to the allowed minutes. Unpaid: break does not count."}</p>
          </div>
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <p class="font-extrabold text-indigo-700">${ar ? "سعر ساعة الإضافي" : "Overtime hour price"}</p>
            <select id="sched-ot-type" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">${[1, 1.25, 1.5, 1.75, 2].map(v => `<option value="${v}" ${getOvertimePrice(state.meta) === v ? "selected" : ""}>${ar ? `${v} × أجر الساعة` : `${v}x hourly rate`}</option>`).join("")}</select>
          </div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">${t("saveBtn")}</button>
        </form>
      `);
    };
    window.togglePayrollScheduleFields = function() {
      const cycle = document.getElementById("sched-cycle")?.value;
      document.getElementById("sched-weekly-fields")?.classList.toggle("hidden", cycle !== "weekly");
      document.getElementById("sched-monthly-fields")?.classList.toggle("hidden", cycle !== "monthly");
    };
    window.savePayrollScheduleSettings = async function(e, returnUid = "", returnName = "") {
      e.preventDefault(); if (!canManageStorePolicy()) return showToast(t("noPermission"), "error");
      const payrollSchedule = normalizePayrollSchedule({
        cycle: document.getElementById("sched-cycle")?.value,
        weeklyPayMode: document.getElementById("sched-weekly-mode")?.value,
        paydayWeekday: Number(document.getElementById("sched-pay-weekday")?.value),
        periodStartWeekday: Number(document.getElementById("sched-start-weekday")?.value),
        periodEndWeekday: Number(document.getElementById("sched-end-weekday")?.value),
        periodEndDayOfMonth: Number(document.getElementById("sched-end-day")?.value),
        paydayDayOfMonth: Number(document.getElementById("sched-pay-day")?.value),
        periodStartDayOfMonth: Number(document.getElementById("sched-start-day")?.value),
      });
      const breakPolicy = { paid: document.getElementById("sched-break-paid")?.value === "1", minutes: Math.min(240, Math.max(0, Number(document.getElementById("sched-break-min")?.value || 0))) };
      const overtimePrice = { type: "mult", value: Number(document.getElementById("sched-ot-type")?.value || 1.5) };
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), { payrollSchedule, breakPolicy, overtimePrice, updatedAt: serverNow() }));
        state.meta = { ...(state.meta || {}), payrollSchedule, breakPolicy, overtimePrice };
        showToast(t("savedToast"), "success");
        if (returnUid) window.openStaffSalaryCalcModal(returnUid, returnName);
        else { closeModal(); renderApp(); }
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openPayrollMonthBreakdownModal = function(uid, memberName = "") {
      const member = state.members?.[uid]; if (!member) return;
      if (!isMemberInMyBranch(member)) return showToast(t("noPermission"), "error");
      const storeTz = tz();
      const ar = isAr();
      const startStr = document.getElementById("sal-start")?.value || getDefaultPayrollRange(state.meta?.payrollSchedule || {}, storeTz).start;
      const endStr = document.getElementById("sal-end")?.value || getDefaultPayrollRange(state.meta?.payrollSchedule || {}, storeTz).end;
      const mult = getOvertimePrice(state.meta);
      const payOffDays = document.getElementById("sal-off-paid")?.value !== "0";
      const payType = normalizePayType(document.getElementById("sal-type")?.value || member.payType);
      const payRate = Number(document.getElementById("sal-rate")?.value || 0);
      const displayName = memberName || member.name || uid;
      const safeName = displayName.replace(/'/g, "\\'");
      lastPayrollModalContext = { uid, name: displayName };
      const days = buildPayrollDaysBreakdown(
        { ...member, payType, payRate, payOffDays },
        state.attendance?.[uid] || {},
        startStr, endStr, mult,
        { storeMeta: state.meta || {}, payOffDays }
      );

      const weekHeaders = ar ? ["أح", "إث", "ث", "أر", "خ", "ج", "س"] : ["S", "M", "T", "W", "T", "F", "S"];
      const firstDayOffset = parseDateKeyToUtcNoon(days[0]?.dateKey || startStr, storeTz).getUTCDay();
      const blanks = Array.from({ length: firstDayOffset }, () => `<div class="h-14 rounded-xl bg-slate-50/50"></div>`).join("");

      const cells = days.map(d => {
        const dayNum = d.dateKey.slice(-2);
        const isDed = d.status === "absent_unpaid" || d.status === "off_unpaid" || d.earlyLeaveDeductDays > 0 || d.lateDeductDays > 0;
        const req = earlyLeaveOf(uid, d.dateKey);
        const fromBalance = Number(req?.salaryDays !== undefined ? req.deductedDays || 0 : 0) + Number(d.lateLeaveDays || 0) + Number(d.shortLeaveDays || 0);
        const salaryShare = d.earlyLeaveDeductDays + d.lateDeductDays;
        const leaveShare = salaryShare > 0 ? salaryShare : fromBalance + Number(d.absentLeaveDays || 0);
        const leaveTag = leaveShare > 0 ? `<span dir="ltr">-${Math.round(leaveShare * 100)}%</span>` : "";
        const cls = d.status === "absent_balance" ? "bg-amber-50 border-amber-200 text-amber-800" : d.status === "present" && fromBalance > 0 && salaryShare === 0
          ? "bg-amber-50 border-amber-200 text-amber-800"
          : d.status === "present" && salaryShare === 0
          ? "bg-emerald-50 border-emerald-200 text-emerald-900"
          : isDed
            ? "bg-rose-50 border-rose-200 text-rose-800"
            : d.status === "leave_covered"
              ? "bg-sky-50 border-sky-200 text-sky-800"
              : d.status === "off"
                ? "bg-slate-100 border-slate-200 text-slate-600"
                : "bg-white border-slate-100 text-slate-400";
        const subTxt = d.netWorkedSec > 0
            ? (leaveTag ? `<span dir="ltr">${Math.floor(d.netWorkedSec / 3600)}:${String(Math.floor(d.netWorkedSec / 60) % 60).padStart(2, "0")}</span>` : formatHM(d.netWorkedSec))
            : d.status === "held" ? (ar ? "معلّق" : "Held") : isDed ? (ar ? "خصم" : "Ded") : d.status === "absent_balance" ? (ar ? "غياب" : "Abs") : d.status === "leave_covered" ? (ar ? "إجازة" : "Leave") : d.status === "off" ? (ar ? "عطلة" : "Off") : "—";
        const titleTxt = `${d.dateKey} • ${formatTimeAMPM(d.firstIn, storeTz)} → ${formatTimeAMPM(d.lastOut, storeTz)}${ar && d.deductionReason ? " • " + d.deductionReason : ""}`;
        return `<button type="button" title="${titleTxt}" onclick="openTimesheetFromCalendar('${d.dateKey}', '${uid}', '${safeName}');" class="${leaveTag ? "h-[4.5rem]" : "h-14"} rounded-xl border p-1 flex flex-col items-center justify-between transition hover:ring-2 hover:ring-indigo-400 ${cls}">
          <span class="text-[11px] font-extrabold font-mono">${dayNum}</span>
          <span class="text-[9px] font-mono font-bold truncate w-full text-center">${subTxt}</span>
          ${leaveTag ? `<span class="text-[9px] font-extrabold truncate w-full text-center">${leaveTag}</span>` : ""}
        </button>`;
      }).join("");

      const legend = `
        <div class="flex flex-wrap gap-1.5 text-[10px] font-bold">
          <span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">${ar ? "حضور" : "Present"}</span>
          <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">${ar ? "عطلة" : "Off"}</span>
          <span class="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">${ar ? "إجازة" : "Leave"}</span>
          <span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">${ar ? "خصم / مغادرة" : "Deducted"}</span>
          <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">${ar ? "مغادرة من الرصيد" : "Early leave (balance)"}</span>
        </div>`;

      openModal(
        `${ar ? "تقويم الفترة" : "Period Calendar"} — ${displayName}`,
        `<div class="space-y-3 text-xs">
          ${legend}
          <div class="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">${weekHeaders.map(h => `<div>${h}</div>`).join("")}</div>
          <div class="grid grid-cols-7 gap-1">${blanks}${cells}</div>
          <p class="text-[11px] text-slate-500">${ar ? "اضغط على أي يوم لفتح التايم شيت الكامل (الدخول، الخروج، البريك، والصافي)." : "Tap any day to open its full timesheet."}</p>
        </div>`
      );
    };

    window.openStaffSalaryCalcModal = function(uid, memberName = "") {
      if (!can("canViewPayroll")) return showToast(t("noPermission"), "error");
      const member = state.members?.[uid]; if (!member || member.role === "owner") return;
      if (!isMemberInMyBranch(member)) return showToast(t("noPermission"), "error");
      const storeTz = tz();
      const schedule = normalizePayrollSchedule(state.meta?.payrollSchedule || {});
      const { start, end, info } = getDefaultPayrollRange(schedule, storeTz);
      const displayName = memberName || member.name || uid;
      lastPayrollModalContext = { uid, name: displayName };
      const payType = (schedule.cycle === "weekly" && schedule.weeklyPayMode === "hourly") ? "hourly" : normalizePayType(member.payType);
      const offPaidDefault = member.payOffDays !== false;
      const otModeDefault = normalizeOvertimeMode(state.meta?.overtimeMode || member.overtimeMode);
      const ar = isAr();
      const safeName = displayName.replace(/'/g, "\\'");
      const countdownText = info.daysRemaining === 0
        ? (ar ? `موعد الدفع اليوم (${info.nextPayday})` : `Payday today (${info.nextPayday})`)
        : (ar ? `متبقي ${info.daysRemaining} يوم للدفع (${info.nextPayday})` : `${info.daysRemaining}d left (${info.nextPayday})`);
      openModal(`${t("salaryBtn")} — ${displayName}`, `<div class="space-y-3 text-xs"><div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-indigo-50/80 border border-indigo-100"><span class="font-bold text-indigo-900 font-mono">${countdownText}</span>${canManageStorePolicy() ? `<button type="button" onclick="openPayrollScheduleModal('${uid}', '${safeName}')" class="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold text-[11px]">${ar ? "جدولة الدفع" : "Schedule"}</button>` : ""}</div><div class="grid grid-cols-2 gap-2.5"><input type="date" id="sal-start" value="${start}" onchange="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /><input type="date" id="sal-end" value="${end}" onchange="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><div class="grid grid-cols-2 gap-2.5"><label class="flex flex-col justify-end font-bold text-slate-600"><span class="mb-1">${ar ? "نوع الراتب" : "Pay type"}</span><select id="sal-type" onchange="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="fixed" ${payType === "fixed" ? "selected" : ""}>${t("payFixed")}</option><option value="hourly" ${payType === "hourly" ? "selected" : ""}>${t("payHourly")}</option></select></label><label class="flex flex-col justify-end font-bold text-slate-600"><span class="mb-1">${ar ? "الراتب (أو أجر الساعة)" : "Salary (or hourly rate)"}</span><input type="number" step="0.01" id="sal-rate" value="${Number(member.payRate || 0)}" oninput="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></label></div><div class="grid grid-cols-2 gap-2.5"><label class="flex flex-col justify-end font-bold text-slate-600"><span class="mb-1">${ar ? "أيام العطلة" : "Days off"}</span><select id="sal-off-paid" onchange="recalcStaffSalaryUI('${uid}')" class="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="1" ${offPaidDefault ? "selected" : ""}>${t("offPaid")}</option><option value="0" ${!offPaidDefault ? "selected" : ""}>${t("offUnpaid")}</option></select></label></div><div><label class="block font-bold text-slate-600 mb-1">${t("overtimeModeLabel")}</label><select id="sal-ot-mode" onchange="recalcStaffSalaryUI('${uid}')" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="daily" ${otModeDefault === "daily" ? "selected" : ""}>${getOvertimePolicyLabel("daily", ar)}</option><option value="attended_days" ${otModeDefault === "attended_days" ? "selected" : ""}>${getOvertimePolicyLabel("attended_days", ar)}</option><option value="period_days" ${otModeDefault === "period_days" ? "selected" : ""}>${getOvertimePolicyLabel("period_days", ar)}</option></select></div><button type="button" onclick="openPayrollMonthBreakdownModal('${uid}', '${safeName}')" class="w-full py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs flex items-center justify-center gap-1.5"><i data-lucide="calendar-days" class="w-4 h-4"></i><span>${ar ? "عرض أيام الشهر والتفاصيل (فتح التايم شيت)" : "View Month Days & Timesheet"}</span></button><div id="sal-result-box" class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 font-mono space-y-1.5"></div><button type="button" onclick="saveStaffSalaryCalcLog('${uid}', '${safeName}')" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">${t("saveBtn")}</button></div>`);
      window.recalcStaffSalaryUI(uid);
    };
    window.recalcStaffSalaryUI = function(uid) {
      const member = state.members?.[uid], box = document.getElementById("sal-result-box"); if (!member || !box) return;
      const storeTz = tz();
      const startStr = document.getElementById("sal-start")?.value || "";
      const endStr = document.getElementById("sal-end")?.value || "";
      const { start: startMs } = getDayStartEndMs(startStr, storeTz);
      const { end: endMs } = getDayStartEndMs(endStr, storeTz);
      const mult = getOvertimePrice(state.meta), payOffDays = document.getElementById("sal-off-paid")?.value !== "0";
      const overtimeMode = normalizeOvertimeMode(document.getElementById("sal-ot-mode")?.value || state.meta?.overtimeMode || member.overtimeMode);
      const payType = normalizePayType(document.getElementById("sal-type")?.value || member.payType);
      const payRate = Number(document.getElementById("sal-rate")?.value || 0);
      const calc = calcMemberPayrollForRange({ ...member, payType, payRate, payOffDays }, state.attendance?.[uid] || {}, startMs, endMs, mult, { storeMeta: state.meta || {}, payOffDays, overtimeMode });
      const ar = isAr();
      const deductionAmount = Number(calc.deductionAmount || 0);
            box.innerHTML = `
        <div class="flex justify-between text-slate-700 font-bold"><span>${ar ? "نوع الحساب" : "Pay type"}</span><span>${calc.payType === "hourly" ? (ar ? `بالساعة (${formatMoney(payRate)}/h)` : "Hourly") : (ar ? "ثابت" : "Fixed")}</span></div>
        <div class="flex justify-between text-[11px] text-slate-600"><span>${ar ? "رصيد الإجازات (ممنوح / مستخدم / متبقي)" : "Leave (allow/used/rem)"}</span><b>${calc.annualAllowance} / ${calc.annualUsed.toFixed(2)} / ${calc.annualRemaining.toFixed(2)}</b></div>
        <div class="flex justify-between"><span>${ar ? "أيام الحضور / العطلة" : "Present / Off"}</span><b>${calc.attendedDays} / ${calc.offDaysCount}</b></div>
        <div class="flex justify-between"><span>${ar ? "إجازة / غياب مخصوم" : "Leave / Absent"}</span><b>${calc.leaveDays} / ${calc.absentDays}</b></div>
        ${calc.notHiredDays > 0 ? `<div class="flex justify-between text-slate-600 font-bold"><span>${ar ? "أيام قبل التعيين (غير مدفوعة)" : "Days before hire date (unpaid)"}</span><b>${calc.notHiredDays}</b></div>` : ""}
      ${calc.lateLeaveDays > 0 ? `<div class="flex justify-between text-amber-700 font-bold"><span>${ar ? "تأخير من رصيد الإجازات" : "Lateness from leave balance"}</span><b>${Number(calc.lateLeaveDays.toFixed(2))} ${ar ? "يوم" : "d"}</b></div>` : ""}
        ${calc.lateDeductDays > 0 ? `<div class="flex justify-between text-rose-700 font-bold"><span>${ar ? `تأخير (${calc.lateMinutes} دقيقة)` : `Late (${calc.lateMinutes} min)`}</span><b>-${formatMoney(Number(calc.lateDeduction))}</b></div>` : ""}
        ${calc.earlyLeaveDeductDays > 0 ? `<div class="flex justify-between text-amber-700 font-bold"><span>${ar ? "ساعات ناقصة (من الراتب)" : "Missing hours (from salary)"}</span><b>${calc.earlyLeaveDeductDays.toFixed(2)} ${ar ? "يوم" : "d"}</b></div>` : ""}
        ${calc.shortLeaveDays > 0 || calc.absentLeaveDays > 0 ? `<div class="flex justify-between text-amber-700 font-bold"><span>${ar ? "مخصوم من رصيد الإجازات (غياب / ساعات ناقصة)" : "Taken from leave (absence / short)"}</span><b>${calc.absentLeaveDays} / ${calc.shortLeaveDays} ${ar ? "يوم" : "d"}</b></div>` : ""}
        ${calc.payType === "fixed" && deductionAmount > 0 ? `<div class="flex justify-between text-rose-700 font-bold"><span>${ar ? "غير مدفوع من الراتب" : "Not paid"}</span><b>-${formatMoney(deductionAmount)}</b></div>` : ""}
        <div class="flex justify-between"><span>${t("basePayLabel")}</span><b>${formatMoney(calc.basePay)}</b></div>
        <div class="flex justify-between"><span>${t("overtimePayLabel")} (${mult}x)</span><b>${formatMoney(calc.overtimePay)}</b></div>
        <div class="flex justify-between pt-1.5 border-t border-slate-200 text-emerald-700 text-sm font-extrabold"><span>${t("totalPayLabel")}</span><b>${formatMoney(calc.totalPay)}</b></div>
      `;
    };
    window.saveStaffSalaryCalcLog = async function(uid, displayName) {
      const member = state.members?.[uid]; if (!member || member.role === "owner" || !can("canViewPayroll")) return;
      if (!isMemberInMyBranch(member)) return showToast(t("noPermission"), "error");
      const storeTz = tz();
      const s = document.getElementById("sal-start")?.value, e = document.getElementById("sal-end")?.value;
      const { start: startMs } = getDayStartEndMs(s, storeTz);
      const { end: endMs } = getDayStartEndMs(e, storeTz);
      const mult = getOvertimePrice(state.meta), payType = normalizePayType(document.getElementById("sal-type")?.value || member.payType), payRate = Number(document.getElementById("sal-rate")?.value || 0), payOffDays = document.getElementById("sal-off-paid")?.value !== "0";
      const overtimeMode = normalizeOvertimeMode(document.getElementById("sal-ot-mode")?.value || state.meta?.overtimeMode || member.overtimeMode);
      const calc = calcMemberPayrollForRange({ ...member, payType, payRate, payOffDays }, state.attendance?.[uid] || {}, startMs, endMs, mult, { storeMeta: state.meta || {}, payOffDays, overtimeMode });
      setLoading(true);
      try {
        await update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), { payType, payRate, payOffDays, overtimeMode });
        if (canManageStorePolicy()) await update(ref(db, `commercial_stores/${state.storeId}/meta`), { overtimeMode });
        await push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "salary_calc", itemName: displayName, user: state.profile?.name || "", note: `${s} → ${e} • ${calc.totalPay} ${state.meta?.currency || ""} • earlyDed: ${calc.earlyLeaveDeductDays}d`, ts: serverNow() });
        try { await writeAuditLog("salary_calc", displayName, `${calc.totalPay} ${state.meta?.currency || ""}`); } catch (_) {}
        closeModal();
        showToast(t("savedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.togglePayrollSelectAll = function(checked) { document.querySelectorAll(".payroll-staff-cb").forEach(cb => { cb.checked = Boolean(checked); }); window.updatePayrollSelectedCount(); };
    window.updatePayrollSelectedCount = function() {
      const all = document.querySelectorAll(".payroll-staff-cb"), selected = document.querySelectorAll(".payroll-staff-cb:checked"), countEl = document.getElementById("payroll-selected-count"), allBtn = document.getElementById("payroll-select-all-btn");
      if (countEl) countEl.textContent = `${selected.length} / ${all.length}`;
      if (allBtn) { const allChecked = all.length > 0 && selected.length === all.length; allBtn.textContent = allChecked ? t("deselectAll") : t("selectAll"); allBtn.dataset.checked = allChecked ? "1" : "0"; }
    };
    window.openExportPayrollModal = function() {
      if (!can("canViewPayroll")) return showToast(t("noPermission"), "error");
      const { start, end } = getDefaultPayrollRange(state.meta?.payrollSchedule || {}, tz()), members = getScopedMembers();
      const otModeDefault = normalizeOvertimeMode(state.meta?.overtimeMode);
      const ar = isAr();
      openModal(ar ? "تصدير الرواتب" : "Export payroll", `<form onsubmit="exportAllStaffPayrollCSV(event)" class="space-y-3.5 text-xs"><div class="grid grid-cols-2 gap-2.5"><input type="date" id="payroll-start" value="${start}" required class="px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /><input type="date" id="payroll-end" value="${end}" required class="px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><div class="grid grid-cols-2 gap-2.5"><select id="payroll-ot-mode" class="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="daily" ${otModeDefault === "daily" ? "selected" : ""}>${getOvertimePolicyLabel("daily", ar)}</option><option value="attended_days" ${otModeDefault === "attended_days" ? "selected" : ""}>${getOvertimePolicyLabel("attended_days", ar)}</option><option value="period_days" ${otModeDefault === "period_days" ? "selected" : ""}>${getOvertimePolicyLabel("period_days", ar)}</option></select></div><div class="space-y-2"><div class="flex items-center justify-between"><span class="font-bold">${t("navStaff")} (<span id="payroll-selected-count" class="font-mono text-emerald-700">${members.length} / ${members.length}</span>)</span><button type="button" id="payroll-select-all-btn" data-checked="1" onclick="togglePayrollSelectAll(this.dataset.checked !== '1')" class="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px]">${t("deselectAll")}</button></div><div class="max-h-52 overflow-y-auto space-y-1.5 p-2 rounded-2xl bg-slate-50 border border-slate-100">${members.map(m => `<label class="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer"><div class="flex items-center gap-2.5 min-w-0"><input type="checkbox" value="${m.uid}" checked onchange="updatePayrollSelectedCount()" class="payroll-staff-cb w-4 h-4 accent-emerald-600 rounded shrink-0" /><span class="font-bold text-slate-900 truncate">${m.name || m.uid}</span></div><span class="text-[10px] font-mono text-slate-500">${Number(m.payRate || 0).toFixed(2)}</span></label>`).join("")}</div></div>${exportButtons()}</form>`);
      window.updatePayrollSelectedCount();
    };
    window.exportAllStaffPayrollCSV = async function(e) {
      e.preventDefault(); if (!can("canViewPayroll")) return;
      const format = e.submitter?.value || "pdf", people = [];
      const storeTz = tz();
      const selectedUids = Array.from(document.querySelectorAll(".payroll-staff-cb:checked")).map(cb => cb.value).filter(uid => {
        const m = state.members?.[uid];
        return m && m.role !== "owner" && isMemberInMyBranch(m);
      });
      if (!selectedUids.length) return showToast(t("selectAtLeastOne"), "error");
      const startStr = document.getElementById("payroll-start")?.value, endStr = document.getElementById("payroll-end")?.value, overtimeMult = Number(document.getElementById("payroll-ot-mult")?.value || 1.5);
      const overtimeMode = normalizeOvertimeMode(document.getElementById("payroll-ot-mode")?.value || state.meta?.overtimeMode);
      const { start: startMs } = getDayStartEndMs(startStr, storeTz);
      const { end: endMs } = getDayStartEndMs(endStr, storeTz);
      const currency = state.meta?.currency || "USD";
      const headers = ["Store ID", "Store Name", "From", "To", "Staff Name", "Role", "Job Title", "Pay Type", "Overtime Mode", "Pay Rate", "Off Days Paid", "Attended Days", "Absent Days", "Early Leave Deduct Days", "Chargeable Absent Days", "Off Days Count", "Working Days Count", "Gross Hours", "Break Hours", "Total Worked Hours", "Regular Hours", "Overtime Hours", "Base Pay", "Overtime Pay", "Total Pay", "Currency"];
      let grandTotal = 0;
      const rows = selectedUids.map(uid => state.members?.[uid]).filter(Boolean).map(m => { const calc = calcMemberPayrollForRange(m, state.attendance?.[m.uid] || {}, startMs, endMs, overtimeMult, { storeMeta: state.meta || {}, overtimeMode }); grandTotal += Number(calc.totalPay || 0); people.push({ name: m.name || "", jobTitle: m.jobTitle || "", calc }); return [state.storeId, state.meta?.storeName || "", startStr, endStr, m.name || "", m.role || "staff", m.jobTitle || "", calc.payType, calc.overtimeMode, Number(m.payRate || 0).toFixed(2), calc.payOffDays ? "yes" : "no", calc.attendedDays, calc.absentDays, calc.earlyLeaveDeductDays, calc.chargeableAbsentDays, calc.offDaysCount, calc.workingDaysCount, calc.grossHours, calc.breakHours, calc.workedHours, calc.regularHours, calc.overtimeHours, calc.basePay, calc.overtimePay, calc.totalPay, currency]; });
      rows.push(["", "", "", "", "TOTAL", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", grandTotal.toFixed(2), currency]);
      setLoading(true);
      try {
        if (!await exportPayrollFile(format, [headers, ...rows], { ar: state.lang === "ar", storeName: state.meta?.storeName || "", from: startStr, to: endStr, currency, people, total: grandTotal.toFixed(2) }, `payroll_${state.storeId}_${startStr}_to_${endStr}`)) return;
      } catch (err) { return showToast(formatErr(err), "error"); } finally { setLoading(false); }
      try { await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "payroll_export", itemName: `${format.toUpperCase()} (${selectedUids.length})`, user: state.profile?.name || "", note: `${startStr} → ${endStr} • ${grandTotal.toFixed(2)} ${currency}`, ts: serverNow() })); } catch (_) {}
      closeModal(); showToast(t("savedToast"), "success");
    };
    window.openFormerStaffModal = function() {
      if (!isStoreOwner()) return;
      const ar = isAr(), list = Object.entries(state.formerMembers || {}).sort(([, a], [, b]) => (b.deletedAt || 0) - (a.deletedAt || 0));
      openModal(ar ? "الموظفين السابقين" : "Former staff", `<div class="space-y-2 text-xs">${list.map(([uid, m]) => `<button type="button" onclick="openFormerStaffRecord('${uid}')" class="w-full p-3 rounded-2xl bg-slate-50 border border-slate-100 text-start"><b class="block text-slate-900">${xmlEsc(m.name)}</b><span class="text-[11px] text-slate-500">${xmlEsc(m.jobTitle || "")}${m.deletedAt ? ` • ${ar ? "انحذف" : "Removed"} <bdi dir="ltr">${getDateKeyFromTs(m.deletedAt, tz())}</bdi>` : ""}</span></button>`).join("")}</div>`);
    };
    window.openFormerStaffRecord = function(uid, month = "") {
      const m = state.formerMembers?.[uid]; if (!isStoreOwner() || !m) return;
      const ar = isAr(), storeTz = tz(), att = state.attendance?.[uid] || {};
      const activeMonth = month || getDateKeyFromTs(m.deletedAt || serverNow(), storeTz).slice(0, 7);
      const [y, mo] = activeMonth.split("-").map(Number);
      const clock = ts => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: storeTz }).format(new Date(Number(ts)));
      const names = { in: ar ? "دخول" : "In", out: ar ? "خروج" : "Out", break: ar ? "استراحة" : "Break", early_leave: ar ? "خروج مبكر" : "Early leave" };
      let total = 0;
      const rows = Array.from({ length: new Date(Date.UTC(y, mo, 0)).getUTCDate() }, (_, i) => {
        const key = `${activeMonth}-${String(i + 1).padStart(2, "0")}`, entries = getEffectiveEntriesForDate(att, key, storeTz);
        if (!entries.length) return "";
        const sec = computeDaySummary(entries, key, storeTz).netWorkedSec; total += sec;
        return `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100"><div class="flex justify-between font-bold font-mono" dir="ltr"><span>${key}</span><span class="text-emerald-700">${formatHM(sec)}</span></div><p class="text-[11px] text-slate-500 mt-1">${entries.map(e => `${names[e.type] || e.type} <bdi dir="ltr">${clock(e.ts)}</bdi>`).join(" • ")}</p></div>`;
      }).join("");
      openModal(xmlEsc(m.name), `<div class="space-y-2 text-xs"><input type="month" value="${activeMonth}" onchange="openFormerStaffRecord('${uid}', this.value)" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /><div class="flex justify-between font-extrabold"><span>${ar ? "مجموع الشهر" : "Month total"}</span><span class="font-mono text-emerald-700" dir="ltr">${formatHM(total)}</span></div>${rows || `<p class="text-center text-slate-400 py-4">${ar ? "ما في دوام بهالشهر" : "No shifts this month"}</p>`}<button type="button" onclick="openExportSingleStaffPayrollModal('${uid}')" class="w-full py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm">${ar ? "تصدير الراتب" : "Export payroll"}</button><button type="button" onclick="purgeFormerStaff('${uid}')" class="w-full py-3 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 font-bold text-sm">${ar ? "حذف نهائي" : "Delete permanently"}</button></div>`);
    };
    window.purgeFormerStaff = async function(uid) {
      const m = state.formerMembers?.[uid]; if (!isStoreOwner() || !m) return;
      const ar = isAr();
      if (!confirm(ar ? `حذف ${m.name} نهائياً؟ رح ينمسح اسمه وكل دوامه وطلبات إجازاته، وما في رجعة.` : `Permanently delete ${m.name}? Their name, attendance and leave requests will be erased. This cannot be undone.`)) return;
      setLoading(true);
      try {
        const base = `commercial_stores/${state.storeId}`;
        // الدوام والإجازات أولاً، واسمه آخر إشي: إذا انقطع النت بيضل بالقائمة وبتعيد المحاولة
        await withTimeout(set(ref(db, `${base}/attendance/${uid}`), null));
        for (const [id, r] of Object.entries(state.leaveRequests || {})) if (r.uid === uid) await withTimeout(set(ref(db, `${base}/leaveRequests/${id}`), null));
        await withTimeout(set(ref(db, `${base}/members/${uid}`), null));
        closeModal({ forceAll: true }); showToast(t("savedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.openExportSingleStaffPayrollModal = function(uid, memberName = "") {
      if (!can("canViewPayroll")) return;
      const member = state.members?.[uid] || (isStoreOwner() ? state.formerMembers?.[uid] : null); if (!member || member.role === "owner") return;
      if (!isMemberInMyBranch(member)) return showToast(t("noPermission"), "error");
      let { start, end } = getDefaultPayrollRange(state.meta?.payrollSchedule || {}, tz());
      // الموظف السابق: الفترة بتوقف عند يوم حذفه حتى ما تنحسب الأيام بعدها غياب
      if (member.deletedAt) { const left = getDateKeyFromTs(member.deletedAt, tz()); if (left < end) end = left; if (start > end) start = `${end.slice(0, 7)}-01`; }
      const displayName = memberName || member.name || uid;
      const otModeDefault = normalizeOvertimeMode(state.meta?.overtimeMode || member.overtimeMode);
      const ar = isAr();
      openModal(`${ar ? "تصدير" : "Export"} — ${displayName}`, `<form onsubmit="exportSingleStaffPayrollCSV(event, '${uid}', '${displayName.replace(/'/g, "\\'")}')" class="space-y-3.5 text-xs"><div class="grid grid-cols-2 gap-2.5"><input type="date" id="single-payroll-start" value="${start}" required class="px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /><input type="date" id="single-payroll-end" value="${end}" required class="px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div><div class="grid grid-cols-2 gap-2.5"><select id="single-payroll-ot-mode" class="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"><option value="daily" ${otModeDefault === "daily" ? "selected" : ""}>${getOvertimePolicyLabel("daily", ar)}</option><option value="attended_days" ${otModeDefault === "attended_days" ? "selected" : ""}>${getOvertimePolicyLabel("attended_days", ar)}</option><option value="period_days" ${otModeDefault === "period_days" ? "selected" : ""}>${getOvertimePolicyLabel("period_days", ar)}</option></select></div>${exportButtons()}</form>`);
    };
    window.exportSingleStaffPayrollCSV = async function(e, uid, memberName = "") {
      e.preventDefault(); if (!can("canViewPayroll")) return;
      const format = e.submitter?.value || "pdf";
      const storeTz = tz();
      const member = state.members?.[uid] || (isStoreOwner() ? state.formerMembers?.[uid] : null); if (!member || member.role === "owner") return;
      if (!isMemberInMyBranch(member)) return showToast(t("noPermission"), "error");
      const startStr = document.getElementById("single-payroll-start")?.value, endStr = document.getElementById("single-payroll-end")?.value, overtimeMult = Number(document.getElementById("single-payroll-ot-mult")?.value || 1.5);
      const overtimeMode = normalizeOvertimeMode(document.getElementById("single-payroll-ot-mode")?.value || state.meta?.overtimeMode || member.overtimeMode);
      const { start: startMs } = getDayStartEndMs(startStr, storeTz);
      const { end: endMs } = getDayStartEndMs(endStr, storeTz);
      const currency = state.meta?.currency || "USD";
      const calc = calcMemberPayrollForRange(member, state.attendance?.[uid] || {}, startMs, endMs, overtimeMult, { storeMeta: state.meta || {}, overtimeMode });
      const headers = ["Store ID", "Store Name", "From", "To", "Staff Name", "Role", "Job Title", "Pay Type", "Overtime Mode", "Pay Rate", "Off Days Paid", "Attended Days", "Absent Days", "Early Leave Deduct Days", "Chargeable Absent Days", "Off Days Count", "Working Days Count", "Gross Hours", "Break Hours", "Total Worked Hours", "Regular Hours", "Overtime Hours", "Base Pay", "Overtime Pay", "Total Pay", "Currency"];
      const row = [state.storeId, state.meta?.storeName || "", startStr, endStr, member.name || memberName || "", member.role || "staff", member.jobTitle || "", calc.payType, calc.overtimeMode, Number(member.payRate || 0).toFixed(2), calc.payOffDays ? "yes" : "no", calc.attendedDays, calc.absentDays, calc.earlyLeaveDeductDays, calc.chargeableAbsentDays, calc.offDaysCount, calc.workingDaysCount, calc.grossHours, calc.breakHours, calc.workedHours, calc.regularHours, calc.overtimeHours, calc.basePay, calc.overtimePay, calc.totalPay, currency];
      setLoading(true);
      try {
        const fileName = `payroll_${state.storeId}_${String(member.name || uid).replace(/[^\w\u0600-\u06FF-]+/g, "_")}_${startStr}_to_${endStr}`;
        const pdfData = { ar: state.lang === "ar", storeName: state.meta?.storeName || "", from: startStr, to: endStr, currency, people: [{ name: member.name || memberName || "", jobTitle: member.jobTitle || "", calc }], total: calc.totalPay };
        if (!await exportPayrollFile(format, [headers, row], pdfData, fileName)) return;
      } catch (err) { return showToast(formatErr(err), "error"); } finally { setLoading(false); }
      try { await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "payroll_export_single", itemName: member.name || memberName || uid, user: state.profile?.name || "", note: `${startStr} → ${endStr} • ${calc.totalPay} ${currency}`, ts: serverNow() })); } catch (_) {}
      closeModal(); showToast(t("savedToast"), "success");
    };
  }

  return { renderLongShiftAlerts, getShiftTimerSnapshot, syncShiftTimerOnly, renderEmployeeShiftTab, renderEmployeeLeavesTab, renderMySalaryTab, renderTimesheetsBoardOwner, renderTimesheetsTabOwner, registerWindowHandlers };
}