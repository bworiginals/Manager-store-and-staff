import { createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, signOut, onAuthStateChanged, deleteUser, updateEmail, updatePassword, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, set, get, push, update, remove, off, query, orderByChild, equalTo, limitToLast } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { onValue, resetNet } from "./net.js";
import { clean, cleanSnap } from "./safe.js";
import { auth, db, secondaryAuth, BILLING_CONFIG, CURRENCIES, planForLimit, isExpired } from "./firebase.js";
import { createT, createFormatMoney } from "./i18n.js";
import { pushSupported, pushEnabled, enablePush, disablePush, syncPush } from "./push.js";
import { PERMISSION_KEYS, buildPermissionsPreset, normalizeMemberPermissions, createPermissionHelpers } from "./permissions.js";
import { createTasksLeaveModule, getLeaveInfo, normalizeLeaveConfig, getCurrentYearlyPeriodKey, getCurrentMonthlyPeriodKey } from "./tasks-leave.js";
import { createInventoryModule } from "./inventory.js";
import { createAttendanceModule, formatTimeAMPM, formatHM, getDateKeyFromTs, groupEntriesByDate, computeDaySummary, computeTimesheetSummary, evaluatePunctuality, setActiveLatePolicy, DEFAULT_STORE_TIMEZONE, getStoreTimeZone, setStoreTimeZone } from "./attendance.js";
import { createUiShellModule } from "./modules/ui-shell.js";
import { createBranchesModule } from "./modules/branches.js";
import { createBillingUiModule } from "./modules/billing-ui.js";
import { canCancel, cancelSubscription } from "./paddle.js";
import { createSupportLegalModule } from "./modules/support-legal.js";
import { createStaffAdminModule } from "./modules/staff-admin.js";

const BRANCH_FILTER_STORAGE_KEY = "almudeer_branch_filter";
const WORKER_BOOTSTRAP_URL = "https://api.tillcrew.app/bootstrap";
const SESSION_CACHE_KEY = "almudeer_session_cache_v1";

function saveFullCache() {
  if (!state.storeId || !state.profile) return;
  try {
    localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify({
      uid: state.user?.uid || state.profile.uid,
      storeId: state.storeId,
      profile: state.profile,
      meta: state.meta,
      branches: state.branches || {},
      members: state.members || {},
      attendance: state.attendance || {},
      inventory: state.allInventory || {},
      tasks: state.allTasks || {},
      leaveRequests: state.leaveRequests || {}
    }));
  } catch (_) {}
}

function loadFullCache() {
  try {
    const cached = clean(JSON.parse(localStorage.getItem(SESSION_CACHE_KEY) || "null"));
    if (!cached || cached.storeId !== state.storeId || !cached.profile) return false;
    state.profile = cached.profile;
    state.meta = cached.meta || state.meta;
    state.branches = cached.branches || {};
    state.members = cached.members || {};
    state.attendance = cached.attendance || {};
    state.allInventory = cached.inventory || {};
    state.allTasks = cached.tasks || {};
    applyBranchScope();
    state.leaveRequests = cached.leaveRequests || {};
    return true;
  } catch (_) {
    return false;
  }
}

const STORE_TIMEZONES = [
  { id: "Asia/Amman", labelAr: "عمان / الأردن (UTC+3)", labelEn: "Amman / Jordan (Asia/Amman)" },
  { id: "Asia/Riyadh", labelAr: "الرياض / السعودية (UTC+3)", labelEn: "Riyadh / Saudi Arabia (Asia/Riyadh)" },
  { id: "Asia/Dubai", labelAr: "دبي / الإمارات (UTC+4)", labelEn: "Dubai / UAE (Asia/Dubai)" },
  { id: "Asia/Kuwait", labelAr: "الكويت (UTC+3)", labelEn: "Kuwait (Asia/Kuwait)" },
  { id: "Asia/Qatar", labelAr: "الدوحة / قطر (UTC+3)", labelEn: "Doha / Qatar (Asia/Qatar)" },
  { id: "Asia/Bahrain", labelAr: "البحرين (UTC+3)", labelEn: "Bahrain (Asia/Bahrain)" },
  { id: "Asia/Muscat", labelAr: "مسقط / عُمان (UTC+4)", labelEn: "Muscat / Oman (Asia/Muscat)" },
  { id: "Asia/Baghdad", labelAr: "بغداد / العراق (UTC+3)", labelEn: "Baghdad / Iraq (Asia/Baghdad)" },
  { id: "Asia/Beirut", labelAr: "بيروت / لبنان", labelEn: "Beirut / Lebanon (Asia/Beirut)" },
  { id: "Asia/Damascus", labelAr: "دمشق / سوريا", labelEn: "Damascus / Syria (Asia/Damascus)" },
  { id: "Africa/Casablanca", labelAr: "الدار البيضاء / المغرب", labelEn: "Casablanca / Morocco (Africa/Casablanca)" },
  { id: "Asia/Jerusalem", labelAr: "القدس (Asia/Jerusalem)", labelEn: "Jerusalem (Asia/Jerusalem)" },
  { id: "Africa/Cairo", labelAr: "القاهرة / مصر (Africa/Cairo)", labelEn: "Cairo / Egypt (Africa/Cairo)" },
  { id: "Europe/Istanbul", labelAr: "إسطنبول / تركيا (Europe/Istanbul)", labelEn: "Istanbul / Turkey (Europe/Istanbul)" },
  { id: "Europe/London", labelAr: "لندن (Europe/London)", labelEn: "London (Europe/London)" },
  { id: "America/New_York", labelAr: "نيويورك (America/New_York)", labelEn: "New York (America/New_York)" },
  { id: "UTC", labelAr: "التوقيت العالمي (UTC)", labelEn: "UTC" },
];

const state = {
  lang: ["ar", "en"].includes(localStorage.getItem("almudeer_lang") || "ar") ? localStorage.getItem("almudeer_lang") || "ar" : "en", user: null, storeId: localStorage.getItem("almudeer_store_id") || "",
  profile: null, meta: null, branches: {}, inventory: {}, logs: {}, auditLogs: {}, members: {}, attendance: {}, tasks: {}, leaveRequests: {},
  activeTab: "overview", selectedBranchFilter: localStorage.getItem(BRANCH_FILTER_STORAGE_KEY) ?? "all",
  billingCycle: "monthly",
  selectedShiftDate: getDateKeyFromTs(Date.now(), DEFAULT_STORE_TIMEZONE), timesheetViewMode: "daily",
  timesheetSearch: "", timesheetMonth: getDateKeyFromTs(Date.now(), DEFAULT_STORE_TIMEZONE).slice(0, 7), searchQuery: "", expandedInventoryId: null, listeners: [], unsubscribers: []
};
window.state = state;
window.auth = auth;

const t = createT(() => state.lang);
const formatMoney = createFormatMoney(() => state, t);
const isArLang = () => state.lang === "ar";
const ui = (ar, en) => (isArLang() ? ar : en);
const { isStoreOwner, hasManagerAccess, can, isOwner, hasInventoryAccess } = createPermissionHelpers(() => state);
window.isOwner = isOwner;

const escapeSupportHtml = (str = "") => String(str).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const getMyBranchId = () => state.profile?.branchId || "";
const isBranchManager = () => !isStoreOwner() && state.profile?.role === "branch_manager";
const getMainBranchName = () => (state.meta?.mainBranchName || "").trim() || ui("الفرع الرئيسي / غير محدد", "Main / Unassigned");
const getBranchName = branchId => (!branchId ? getMainBranchName() : (state.branches?.[branchId]?.name || branchId));
const getBranchOptionsHtml = (selectedId = "", includeAll = false, isAr = isArLang()) => {
  const list = Object.entries(state.branches || {}).map(([id, b]) => ({ id, name: b?.name || id }));
  const allOpt = includeAll ? `<option value="all" ${selectedId === "all" ? "selected" : ""}>${isAr ? "كل الفروع" : "All branches"}</option>` : "";
  const emptyOpt = `<option value="" ${selectedId === "" ? "selected" : ""}>${escapeSupportHtml(getMainBranchName())}</option>`;
  return allOpt + emptyOpt + list.map(b => `<option value="${b.id}" ${selectedId === b.id ? "selected" : ""}>${escapeSupportHtml(b.name)}</option>`).join("");
};
const getScopedMembers = () => {
  const all = Object.values(state.members || {}).filter(m => m.role !== "owner");
  // القيمة الفاضية معناها الفرع الرئيسي، مش "كل الفروع"
  if (isStoreOwner()) return (state.selectedBranchFilter !== "all") ? all.filter(m => (m.branchId || "") === state.selectedBranchFilter) : all;
  if (isBranchManager()) return all.filter(m => (m.branchId || "") === getMyBranchId());
  if (can("canManageStaff") || can("canViewTimesheets") || can("canViewPayroll") || can("canEditAttendance")) {
    const myBranch = getMyBranchId();
    return all.filter(m => can("fullManagerView") || (can("canViewPayroll") && !can("canManageStaff")) || !myBranch || (m.branchId || "") === myBranch);
  }
  return all.filter(m => m.uid === state.profile?.uid);
};
// كل فرع إله مخزونه ومهامه. القيمة الفاضية = الفرع الرئيسي
const viewBranch = () => isStoreOwner() ? state.selectedBranchFilter : (can("fullManagerView") ? "all" : (state.profile?.branchId || ""));
const branchOf = id => (id && state.branches?.[id] ? id : "");
function applyBranchScope() {
  const view = viewBranch(), inv = state.allInventory || {}, tasks = state.allTasks || {};
  if (view === "all") { state.inventory = inv; state.tasks = tasks; return; }
  state.inventory = Object.fromEntries(Object.entries(inv).filter(([, i]) => branchOf(i.branchId) === view));
  state.tasks = Object.fromEntries(Object.entries(tasks).filter(([, tk]) => {
    const person = tk.assignedTo === state.profile?.uid ? state.profile : state.members?.[tk.assignedTo];
    if (person) return branchOf(person.branchId) === view;
    return tk.branchId === undefined || branchOf(tk.branchId) === view; // مهمة "للكل" قديمة بتظهر بكل الفروع
  }));
}
window.setBranchFilter = val => {
  const nextVal = val == null ? "all" : String(val);
  if (!isStoreOwner() && nextVal !== (getMyBranchId() || "")) return showToast(t("noPermission"), "error");
  state.selectedBranchFilter = nextVal;
  try { localStorage.setItem(BRANCH_FILTER_STORAGE_KEY, state.selectedBranchFilter); } catch (_) {}
  window.renderApp?.();
};

window.closeStaffActionsMenus = function() {
  document.querySelectorAll('[id^="staff-menu-"]').forEach(el => el.classList.add("hidden"));
};
window.toggleStaffActionsMenu = function(uid) {
  const target = document.getElementById(`staff-menu-${uid}`);
  const wasOpen = target && !target.classList.contains("hidden");
  window.closeStaffActionsMenus();
  if (target && !wasOpen) target.classList.remove("hidden");
};
document.addEventListener("click", e => {
  if (!e.target.closest('[id^="staff-menu-"]') && !e.target.closest("[data-staff-menu-btn]")) {
    window.closeStaffActionsMenus?.();
  }
});

const getStaffLimitByPlan = (meta = {}) => isExpired(meta) ? 5 : typeof meta.staffLimit === "number" ? meta.staffLimit : ({ unlimited: 9999, scale: 9999, enterprise: 9999, team30: 30, team15: 15, growth: 15, pro: 15, starter: 5 }[String(meta.plan || "trial").toLowerCase()] ?? 5);
// إذا انتهى الاشتراك بضلوا شغالين أقدم 5 موظفين بالفرع الرئيسي بس
function syncFreeSeats() {
  if (!isStoreOwner() || !state.meta) return;
  const seats = Object.entries(state.members || {}).filter(([, m]) => m.role !== "owner" && m.status !== "deleted" && !state.branches?.[m.branchId])
    .sort(([a, x], [b, y]) => (x.createdAt || 0) - (y.createdAt || 0) || a.localeCompare(b)).slice(0, 5).map(([id]) => id);
  if (!seats.length || Object.values(state.meta.freeSeats || {}).join() === seats.join()) return;
  update(ref(db, `commercial_stores/${state.storeId}/meta`), { freeSeats: seats }).catch(() => {});
}
const getStaffCount = () => Object.values(state.members || {}).filter(m => m.role !== "owner" && m.status !== "deleted").length;
const withTimeout = (promise, ms = 25000) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(t("timeoutError"))), ms))]);
const formatErr = (err, fallback = "") => `${err?.code ? `[${err.code}] ` : ""}${err?.message || fallback || ui("حدث خطأ", "Error")}`;
const maybeNotify = (title, body) => { if (state.meta?.notificationsEnabled && "Notification" in window && Notification.permission === "granted") { try { new Notification(title, { body }); } catch (_) {} } };
async function writeAuditLog(action, target, details = "") { if (!state.storeId) return; try { await push(ref(db, `commercial_stores/${state.storeId}/auditLogs`), { action, target, details, byUid: state.profile?.uid || "", byName: state.profile?.name || "", ts: Date.now() }); } catch (_) {} }

let shiftStripScrollLeft = 0, shiftUserInteractingUntil = 0;
let barcodeStream = null, barcodeScanTimer = null, zxingReader = null, isStoppingBarcode = false;
function stopBarcodeScanner() {
  if (isStoppingBarcode) return; isStoppingBarcode = true;
  try { if (barcodeScanTimer) { clearInterval(barcodeScanTimer); barcodeScanTimer = null; } if (zxingReader) { try { zxingReader.reset(); } catch (_) {} zxingReader = null; } if (barcodeStream) { barcodeStream.getTracks().forEach(tr => { try { tr.stop(); } catch (_) {} }); barcodeStream = null; } } finally { isStoppingBarcode = false; }
}
window.__appStopBarcode = stopBarcodeScanner;
window.__setShiftStrip = (left, holdMs) => { shiftStripScrollLeft = left; if (holdMs) shiftUserInteractingUntil = Date.now() + holdMs; };

const uiShell = createUiShellModule({ state, t, ui, can, isStoreOwner, hasManagerAccess, isBranchManager, getBranchName, getMyBranchId, stopBarcodeScanner });
uiShell.registerWindowHandlers();
const { showToast, setLoading, openModal, closeModal, syncDrawerPermissions, applyDrawerPosition } = uiShell;

const tasksLeaveMod = createTasksLeaveModule({ viewBranch: () => viewBranch(), state, t, formatTimeAMPM, formatErr, withTimeout, setLoading, showToast, writeAuditLog, openModal, closeModal, hasManagerAccess, can, syncTasksSectionUI: () => { const host = document.getElementById("tasks-host"); if (host && state.profile) { host.innerHTML = tasksLeaveMod.renderTasksSection(hasManagerAccess()); lucide.createIcons(); } } });
const inventoryMod = createInventoryModule({ isStoreOwner, getBranchOptionsHtml: (...a) => getBranchOptionsHtml(...a), isArLang: () => isArLang(), viewBranch: () => viewBranch(), state, t, formatMoney, formatErr, withTimeout, setLoading, showToast, writeAuditLog, openModal, closeModal, renderApp: () => window.renderApp(), can, stopBarcodeScanner, setBarcodeScannerRefs: ({ stream, timer, reader }) => { if (stream) barcodeStream = stream; if (timer) barcodeScanTimer = timer; if (reader) zxingReader = reader; } });
const attendanceMod = createAttendanceModule({ state, t, formatMoney, formatErr, withTimeout, setLoading, showToast, maybeNotify, writeAuditLog, openModal, closeModal, renderApp: () => window.renderApp(), isStoreOwner, can, getLeaveInfo, renderEmployeeLeaveCard: tasksLeaveMod.renderEmployeeLeaveCard, renderOwnerLeaveRequestsSection: tasksLeaveMod.renderOwnerLeaveRequestsSection, renderTasksSection: tasksLeaveMod.renderTasksSection, setShiftStripScrollLeft: v => { shiftStripScrollLeft = v; } });
const branchesMod = createBranchesModule({ db, state, t, ui, isArLang, isStoreOwner, can, escapeSupportHtml, getMainBranchName, getMyBranchId, setBranchFilter: window.setBranchFilter, withTimeout, formatErr, setLoading, showToast, writeAuditLog, openModal, closeModal, renderApp: () => window.renderApp() });
const billingUiMod = createBillingUiModule({ db, billingConfig: BILLING_CONFIG, state, t, isArLang, isStoreOwner, getStaffLimitByPlan, getStaffCount, escapeSupportHtml, withTimeout, formatErr, setLoading, showToast, writeAuditLog, openModal, closeModal, renderApp: () => window.renderApp() });
const supportLegalMod = createSupportLegalModule({ auth, db, state, t, ui, isArLang, can, escapeSupportHtml, withTimeout, formatErr, setLoading, showToast, writeAuditLog, openModal, closeModal });
const staffAdminMod = createStaffAdminModule({ db, secondaryAuth, state, t, ui, isArLang, isStoreOwner, isBranchManager, can, escapeSupportHtml, getBranchName, getBranchOptionsHtml, getMyBranchId, getStaffLimitByPlan, getStaffCount, permissionKeys: PERMISSION_KEYS, buildPermissionsPreset, normalizeMemberPermissions, normalizeLeaveConfig, getLeaveInfo, getCurrentYearlyPeriodKey, getCurrentMonthlyPeriodKey, withTimeout, formatErr, setLoading, showToast, writeAuditLog, openModal, closeModal });

tasksLeaveMod.registerWindowHandlers(); inventoryMod.registerWindowHandlers(); attendanceMod.registerWindowHandlers();
branchesMod.registerWindowHandlers(); billingUiMod.registerWindowHandlers(); supportLegalMod.registerWindowHandlers(); staffAdminMod.registerWindowHandlers();

function syncLeaveSectionUI() {
  if (!state.profile) return;
  const ownerHost = document.getElementById("owner-leave-host"); if (ownerHost && can("canViewTimesheets")) { ownerHost.innerHTML = tasksLeaveMod.renderOwnerLeaveRequestsSection(); lucide.createIcons(); }
  const empHost = document.getElementById("employee-leave-host"); if (empHost && !hasManagerAccess()) { empHost.innerHTML = tasksLeaveMod.renderEmployeeLeaveCard(state.profile); lucide.createIcons(); }
}

// رقم الإصدار الظاهر للمستخدم (نفس رقم الكاش بملف sw.js)
const APP_VERSION = "1.80";
const versionLabel = document.getElementById("app-version");
if (versionLabel) versionLabel.textContent = `v${APP_VERSION}`;

function getTimezoneOptionsHtml(selectedTz = DEFAULT_STORE_TIMEZONE) {
  const active = getStoreTimeZone({ timezone: selectedTz });
  const hasCustom = !STORE_TIMEZONES.some(item => item.id === active);
  const customOpt = hasCustom ? `<option value="${escapeSupportHtml(active)}" selected>${escapeSupportHtml(active)}</option>` : "";
  return customOpt + STORE_TIMEZONES.map(tzItem => `<option value="${tzItem.id}" ${active === tzItem.id ? "selected" : ""}>${escapeSupportHtml(ui(tzItem.labelAr, tzItem.labelEn))}</option>`).join("");
}

// المتجر الجديد بياخد توقيت تلفون صاحبه إذا كان بالقائمة
const deviceTimeZone = () => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return STORE_TIMEZONES.some(x => x.id === tz) ? tz : DEFAULT_STORE_TIMEZONE;
};

window.openMyInfoModal = function() {
  const canEditStore = isStoreOwner() && can("canManageSettings"), curr = state.meta?.currency || "JOD", storeTz = getStoreTimeZone(state.meta), displayEmail = auth.currentUser?.email || state.profile?.email || "";
  openModal(t("myInfo"), `<form onsubmit="saveMyInfo(event)" class="space-y-3 text-xs">${canEditStore ? "" : `<div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-[11px]"><div class="flex justify-between"><span class="text-slate-500">${t("storeNameLabel")}:</span><b class="text-slate-900">${state.meta?.storeName || state.storeId}</b></div><div class="flex justify-between"><span class="text-slate-500">${t("ownerNameLabel")}:</span><b class="text-slate-900">${state.profile?.name || ""}</b></div><div class="flex justify-between"><span class="text-slate-500">${ui("المنطقة الزمنية", "Timezone")}:</span><b class="text-slate-900 font-mono" dir="ltr">${escapeSupportHtml(storeTz)}</b></div></div>`}<div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">${canEditStore ? `<div class="grid grid-cols-2 gap-2"><input type="text" id="my-name" value="${escapeSupportHtml(state.profile?.name || "")}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" /><input type="text" id="my-job-title" value="${escapeSupportHtml(state.profile?.jobTitle || "")}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" /></div>` : ""}<input type="email" id="my-email" value="${escapeSupportHtml(displayEmail)}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" dir="ltr" /></div><div class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2.5"><input type="password" id="my-current-pass" placeholder="${ui("كلمة السر الحالية", "Current password")}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" /><input type="password" id="my-new-pass" minlength="6" placeholder="${ui("كلمة السر الجديدة (6 أحرف+)", "New password (6+ chars)")}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" /></div><button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">${t("saveBtn")}</button></form>`);
};
window.openStoreInfoModal = function() {
  if (!(isStoreOwner() && can("canManageSettings"))) return showToast(t("noPermission"), "error");
  const curr = state.meta?.currency || "JOD", storeTz = getStoreTimeZone(state.meta);
  openModal(ui("بيانات المتجر", "Store details"), `<form onsubmit="saveStoreInfo(event)" class="space-y-3 text-xs"><div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5"><p class="font-extrabold text-slate-800">${ui("بيانات الشركة / المتجر", "Store Details")}</p><input type="text" id="my-store-name" value="${escapeSupportHtml(state.meta?.storeName || "")}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" /><select id="my-store-currency" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">${CURRENCIES.map(c => `<option value="${c.code}" ${curr === c.code ? "selected" : ""}>${c.name}</option>`).join("")}</select><div><label class="block font-bold text-slate-600 mb-1">${ui("المنطقة الزمنية للمتجر (موحّدة لكل الأجهزة)", "Store Timezone (Synced for all devices)")}</label><select id="my-store-timezone" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold font-mono" dir="ltr">${getTimezoneOptionsHtml(storeTz)}</select></div></div><button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-extrabold text-sm">${t("saveBtn")}</button></form>`);
};
window.saveStoreInfo = async function(e) {
  e.preventDefault(); if (!(isStoreOwner() && can("canManageSettings"))) return showToast(t("noPermission"), "error");
  setLoading(true, ui("جاري حفظ المعلومات...", "Saving..."));
  try {
    const nextTz = setStoreTimeZone(document.getElementById("my-store-timezone")?.value || DEFAULT_STORE_TIMEZONE);
    const updates = { storeName: document.getElementById("my-store-name").value.trim(), currency: document.getElementById("my-store-currency").value, timezone: nextTz };
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), { ...updates, updatedAt: Date.now() }));
    state.meta = { ...(state.meta || {}), ...updates };
    const todayKey = getDateKeyFromTs(Date.now(), nextTz);
    state.selectedShiftDate = todayKey;
    state.timesheetMonth = todayKey.slice(0, 7);
    await writeAuditLog("store_update", state.storeId, "store");
    saveFullCache();
    closeModal({ forceAll: true }); showToast(t("savedToast"), "success"); window.renderApp();
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};
window.saveMyInfo = async function(e) {
  e.preventDefault(); const user = auth.currentUser, uid = state.profile?.uid; if (!user || !uid) return;
  const canEditStore = isStoreOwner() && can("canManageSettings"), newEmail = document.getElementById("my-email").value.trim(), currentPass = document.getElementById("my-current-pass").value, newPass = document.getElementById("my-new-pass").value;
  if ((newEmail !== (user.email || "") || Boolean(newPass)) && !currentPass) return showToast(ui("أدخل كلمة السر الحالية لتغيير البريد أو كلمة السر", "Enter current password first"), "error");
  setLoading(true, ui("جاري حفظ المعلومات...", "Saving..."));
  try {
    if (newEmail !== (user.email || "") || Boolean(newPass)) { await withTimeout(reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPass))); if (newEmail !== (user.email || "")) await withTimeout(updateEmail(user, newEmail)); if (newPass) await withTimeout(updatePassword(user, newPass)); }
    const memberUpdates = { email: newEmail };
    if (canEditStore) {
      memberUpdates.name = document.getElementById("my-name").value.trim();
      memberUpdates.jobTitle = document.getElementById("my-job-title").value.trim();
    }
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), memberUpdates));
    await writeAuditLog("profile_update", state.profile?.name || uid, "profile");
    saveFullCache();
    closeModal({ forceAll: true }); showToast(t("savedToast"), "success"); window.renderApp();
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
  document.getElementById("lang-select-auth").value = lang; document.getElementById("lang-select-app").value = lang;
  document.querySelectorAll("[data-i18n]").forEach(el => { const key = el.getAttribute("data-i18n"); const val = t(key); if (val && val !== key) el.textContent = val; });
  document.querySelectorAll("[data-i18n-placeholder]").forEach(el => { const key = el.getAttribute("data-i18n-placeholder"); const val = t(key); if (val && val !== key) el.setAttribute("placeholder", val); });
  if (state.profile) window.renderApp();
};
window.switchAuthTab = tab => { const isLogin = tab === "login"; document.getElementById("login-form").classList.toggle("hidden", !isLogin); document.getElementById("register-form").classList.toggle("hidden", isLogin); document.getElementById("tab-login-btn").className = isLogin ? "py-2.5 text-xs font-bold rounded-xl bg-white text-indigo-600 shadow-sm transition" : "py-2.5 text-xs font-bold rounded-xl text-slate-600 transition"; document.getElementById("tab-register-btn").className = !isLogin ? "py-2.5 text-xs font-bold rounded-xl bg-white text-indigo-600 shadow-sm transition" : "py-2.5 text-xs font-bold rounded-xl text-slate-600 transition"; };
function populateCurrencies() { document.getElementById("reg-currency").innerHTML = CURRENCIES.map(c => `<option value="${c.code}">${c.code} (${c.symbol})</option>`).join(""); }
function generateStoreId() { const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let code = ""; for (let i = 0; i < 6; i++) code += chars.charAt(Math.floor(Math.random() * chars.length)); return `ST-${code}`; }

window.handleCreateStore = async function(e) {
  e.preventDefault(); setLoading(true, ui("جاري إنشاء المتجر...", "Creating store..."));
  let newUser = null;
  try {
    state.storeId = ""; // حتى ما يحاول المتصفح يفتح متجر قديم أثناء الإنشاء
    const cred = await withTimeout(createUserWithEmailAndPassword(auth, document.getElementById("reg-email").value.trim(), document.getElementById("reg-password").value), 35000);
    const uid = cred.user.uid, storeId = generateStoreId(), now = Date.now(), storeName = document.getElementById("reg-store-name").value.trim(), ownerName = document.getElementById("reg-owner-name").value.trim(), currency = document.getElementById("reg-currency").value;
    newUser = cred.user;
    // المتجر وصاحبه بينحفظوا مرة وحدة، لأن قواعد قاعدة البيانات بترفض الحفظ على خطوتين
    const owner = { uid, name: ownerName, jobTitle: t("ownerRole"), email: cred.user.email, role: "owner", branchId: "", status: "active", canAccessInventory: true, permissions: buildPermissionsPreset("full_manager", true), shiftStart: "09:00", shiftEnd: "17:00", graceMinutes: 10, createdAt: now };
    const meta = { storeId, storeName, currency, timezone: deviceTimeZone(), ownerUid: uid, plan: "trial", staffLimit: 5, branchLimit: 1, billingStatus: "trialing", trialEndsAt: now + 14 * 86400000, weeklyOffDays: [5], createdAt: now, termsAcceptedAt: now };
    await withTimeout(set(ref(db, `commercial_stores/${storeId}`), { meta, members: { [uid]: owner } }), 35000);
    newUser = null;
    localStorage.setItem("almudeer_store_id", storeId); state.storeId = storeId; state.user = cred.user; await bootWorkspace(uid, storeId);
  } catch (err) {
    // إذا ما انحفظ المتجر، منمسح الحساب حتى ما يضل الإيميل محجوز
    if (newUser) await deleteUser(newUser).catch(() => {});
    showToast(err?.code === "auth/email-already-in-use" ? ui("هذا الإيميل مسجل من قبل. جرّب تسجيل الدخول أو استخدم إيميل ثاني", "This email is already registered. Sign in or use another email") : formatErr(err), "error");
  } finally { setLoading(false); }
};
window.handleForgotPassword = async function() {
  const email = document.getElementById("login-email").value.trim();
  if (!email) return showToast(ui("اكتب بريدك الإلكتروني فوق، بعدين اكبس «نسيت كلمة السر»", "Type your email above, then tap “Forgot password”"), "error");
  setLoading(true, ui("جاري الإرسال...", "Sending..."));
  try {
    auth.languageCode = isArLang() ? "ar" : "en";
    await withTimeout(sendPasswordResetEmail(auth, email));
    showToast(ui("إذا الإيميل مسجل، رح يوصلك رابط تغيير كلمة السر. شيّك على Spam كمان", "If this email is registered, a reset link is on its way. Check spam too"), "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};
window.handleLogin = async function(e) {
  e.preventDefault(); const storeId = document.getElementById("login-store-id").value.trim().toUpperCase(); setLoading(true, ui("جاري التحقق من الحساب...", "Signing in..."));
  try {
    const email = document.getElementById("login-email").value.trim(), password = document.getElementById("login-password").value;
    // كلمة المرور زي ما انكتبت، وإذا فشلت منجرب بدون الفراغات اللي بالأطراف
    const cred = await withTimeout(signInWithEmailAndPassword(auth, email, password).catch(err => { if (password === password.trim()) throw err; return signInWithEmailAndPassword(auth, email, password.trim()); }), 35000);
    localStorage.setItem("almudeer_store_id", storeId); state.storeId = storeId; state.user = cred.user; setLoading(true, ui("جاري تحميل بيانات المتجر...", "Loading workspace...")); await bootWorkspace(cred.user.uid, storeId);
  } catch (err) { showToast(err?.code === "auth/invalid-credential" ? ui("الإيميل أو كلمة المرور غلط", "Wrong email or password") : formatErr(err, ui("فشل الدخول", "Login failed")), "error"); } finally { setLoading(false); }
};

function detachListeners() {
  resetNet();
  state.listeners.forEach(r => off(r)); state.listeners = [];
  if (Array.isArray(state.unsubscribers)) { state.unsubscribers.forEach(fn => { try { fn(); } catch (_) {} }); state.unsubscribers = []; }
}

async function fetchStoreBootstrapSnaps(uid, storeId) {
  const memberRef = ref(db, `commercial_stores/${storeId}/members/${uid}`);
  const metaRef = ref(db, `commercial_stores/${storeId}/meta`);

  const sdkPromise = withTimeout(Promise.all([get(memberRef), get(metaRef)]), 12000);

  const workerPromise = (async () => {
    const token = await auth.currentUser?.getIdToken?.().catch(() => "");
    if (!token) throw new Error("NO_TOKEN");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const url = `${WORKER_BOOTSTRAP_URL}?storeId=${encodeURIComponent(storeId)}&uid=${encodeURIComponent(uid)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: ctrl.signal,
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.member == null) throw new Error("NO_MEMBER"); // رد فاضي: منعتمد على Firebase مباشرة
      return [
        { exists: () => data.member !== null && data.member !== undefined, val: () => data.member },
        { exists: () => data.meta !== null && data.meta !== undefined, val: () => data.meta },
      ];
    } finally {
      clearTimeout(timer);
    }
  })();

  try {
    return (await Promise.any([workerPromise, sdkPromise])).map(cleanSnap);
  } catch (_) {
    return (await sdkPromise).map(cleanSnap);
  }
}

async function bootWorkspace(uid, storeId) {
  detachListeners();
  const [memberSnap, metaSnap] = await fetchStoreBootstrapSnaps(uid, storeId);
  if (!memberSnap.exists() || memberSnap.val().status === "deleted") { await signOut(auth); throw new Error(ui("هذا الحساب غير مسجل في هذا المتجر", "Account not registered in this store")); }
  state.profile = memberSnap.val(); state.meta = metaSnap.val() || { storeName: storeId, currency: "USD", timezone: DEFAULT_STORE_TIMEZONE, plan: "trial", staffLimit: 5 };
  saveFullCache();
  const storeTz = setStoreTimeZone(state.meta.timezone || DEFAULT_STORE_TIMEZONE);
  const todayKey = getDateKeyFromTs(Date.now(), storeTz);
  state.selectedShiftDate = todayKey;
  state.timesheetMonth = todayKey.slice(0, 7);
  const savedBranch = localStorage.getItem(BRANCH_FILTER_STORAGE_KEY);
  state.selectedBranchFilter = isStoreOwner() ? (savedBranch ?? "all") : (state.profile?.branchId || "");
  if (!state.tabChosen) state.activeTab = hasManagerAccess() ? "overview" : "shift";

  const branchesRef = ref(db, `commercial_stores/${storeId}/branches`);
  onValue(branchesRef, snap => { state.branches = snap.val() || {}; syncFreeSeats(); saveFullCache(); renderFromData(); });
  state.listeners.push(branchesRef);

  const fullRenderPaths = ["inventory"]; if (can("canViewLogs")) fullRenderPaths.push("logs", "auditLogs");
  fullRenderPaths.forEach(p => { const node = ref(db, `commercial_stores/${storeId}/${p}`), r = p === "inventory" ? node : query(node, limitToLast(200)); onValue(r, snap => { if (p === "inventory") { state.allInventory = snap.val() || {}; applyBranchScope(); } else state[p] = snap.val() || {}; saveFullCache(); renderFromData(); }); state.listeners.push(r); });

  const taskRef = ref(db, `commercial_stores/${storeId}/tasks`);
  onValue(taskRef, snap => { state.allTasks = snap.val() || {}; applyBranchScope(); saveFullCache(); const host = document.getElementById("tasks-host"); if (!host) renderFromData(); else { host.innerHTML = tasksLeaveMod.renderTasksSection(hasManagerAccess()); lucide.createIcons(); } });
  state.listeners.push(taskRef);

  const leaveRef = ref(db, `commercial_stores/${storeId}/leaveRequests`);
  // الموظف العادي بيقرأ طلباته بس (نفس شرط قواعد Firebase بالزبط)
  const perms = state.profile?.permissions || {};
  const seesAllLeaves = state.profile?.role === "owner" || perms.fullManagerView === true || perms.canViewTimesheets === true || perms.canViewPayroll === true;
  const leaveQuery = seesAllLeaves ? leaveRef : query(leaveRef, orderByChild("uid"), equalTo(uid));
  onValue(leaveQuery, snap => { state.leaveRequests = snap.val() || {}; saveFullCache(); if (!(can("canViewTimesheets") ? document.getElementById("owner-leave-host") : document.getElementById("employee-leave-host"))) renderFromData(); else syncLeaveSectionUI(); });
  state.listeners.push(leaveQuery);

  const metaRef = ref(db, `commercial_stores/${storeId}/meta`);
  onValue(metaRef, snap => {
    if (snap.exists()) {
      const prevTz = getStoreTimeZone(state.meta);
      state.meta = snap.val(); // نسخة السيرفر كاملة، بدون بقايا قديمة
      const nextTz = setStoreTimeZone(state.meta.timezone || DEFAULT_STORE_TIMEZONE);
      if (prevTz !== nextTz) {
        const nextToday = getDateKeyFromTs(Date.now(), nextTz);
        state.selectedShiftDate = nextToday;
        state.timesheetMonth = nextToday.slice(0, 7);
      }
      saveFullCache();
      renderFromData();
    }
  });
  state.listeners.push(metaRef);

  const selfRef = ref(db, `commercial_stores/${storeId}/members/${uid}`);
  onValue(selfRef, snap => { if (snap.val()?.status === "deleted") { detachListeners(); signOut(auth); showToast(ui("تم حذف حسابك من هذا المتجر", "Your account was removed from this store"), "error"); return; } if (snap.exists()) { state.profile = snap.val(); if (state.members?.[uid]) state.members[uid] = state.profile; saveFullCache(); renderFromData(); syncLeaveSectionUI(); } });
  state.listeners.push(selfRef);

  if (!(can("canManageStaff") || can("canViewTimesheets") || can("canViewPayroll"))) {
    // الموظف العادي: ما نحتفظ بنسخ قديمة من بيانات الموظفين (من حساب أو صلاحيات سابقة)
    state.members = { [uid]: state.profile }; // بس بياناته هو، النسخة الجديدة من السيرفر
    state.attendance = state.attendance?.[uid] ? { [uid]: state.attendance[uid] } : {};
    saveFullCache();
  }

  if (can("canManageStaff") || can("canViewTimesheets") || can("canViewPayroll")) {
    const membersRef = ref(db, `commercial_stores/${storeId}/members`);
    onValue(membersRef, snap => {
      // الموظف المحذوف ما بيظهر بأي قائمة
      state.members = Object.fromEntries(Object.entries(snap.val() || {}).filter(([, m]) => m.status !== "deleted"));
      state.formerMembers = Object.fromEntries(Object.entries(snap.val() || {}).filter(([, m]) => m.status === "deleted" && m.role !== "owner"));
      syncFreeSeats();
      tasksLeaveMod.runLeaveRolloverForStore(false).catch(() => {});
      saveFullCache();
      renderFromData();
    });
    state.listeners.push(membersRef);
  }
  if (can("canViewTimesheets") || can("canViewPayroll")) { const attRef = ref(db, `commercial_stores/${storeId}/attendance`); onValue(attRef, snap => { state.attendance = snap.val() || {}; saveFullCache(); renderFromData(); }); state.listeners.push(attRef); }
  else {
    const myAttRef = ref(db, `commercial_stores/${storeId}/attendance/${uid}`);
    onValue(myAttRef, snap => {
      const prev = state.attendance?.[uid] || {}, nextVal = snap.val() || {}, mergedEntries = snap.exists() ? (nextVal.entries || {}) : {}, nextAtt = { ...prev, ...nextVal, entries: mergedEntries };
      const statusChanged = prev.status !== nextAtt.status, countChanged = Object.keys(prev.entries || {}).length !== Object.keys(mergedEntries).length;
      state.attendance = { ...state.attendance, [uid]: nextAtt };
      saveFullCache();
      if (state.activeTab === "shift" && document.getElementById("shift-live-timer") && !statusChanged && !countChanged) attendanceMod.syncShiftTimerOnly();
      else renderFromData();
    });
    state.listeners.push(myAttRef);
  }

  document.getElementById("auth-screen").classList.add("hidden"); document.getElementById("app-shell").classList.remove("hidden"); renderApp(true);
  syncPush(state.profile, state.lang);
}

window.handleLogout = async function() {
  state.tabChosen = false;
  try { sessionStorage.removeItem("almudeer-tab"); } catch (_) {}
  stopBarcodeScanner();
  await stopPushHere();
  detachListeners();
  try { localStorage.removeItem(SESSION_CACHE_KEY); } catch (_) {}
  await signOut(auth);
  state.user = null;
  state.profile = null;
  tabTrail.length = 0; lastTab = null; saveTrail();
  state.meta = null; state.formerMembers = {}; state.members = {}; state.attendance = {}; state.branches = {}; state.inventory = {}; state.tasks = {}; state.allInventory = {}; state.allTasks = {}; state.leaveRequests = {}; state.logs = {}; state.auditLogs = {};
  document.getElementById("app-shell").classList.add("hidden");
  document.getElementById("auth-screen").classList.remove("hidden");
};
window.copyStoreId = function() { navigator.clipboard?.writeText(state.storeId); showToast(`${state.storeId} — ${t("copiedStoreId")}`, "success"); };
window.switchTab = function(tab) {
  if ((tab === "shift" || tab === "leaves") && isStoreOwner()) { state.activeTab = "overview"; return window.renderApp(); }
  if (tab === "subscriptions" && !isStoreOwner()) return showToast(t("noPermission"), "error");
  if (tab === "logs" && !can("canViewLogs")) return showToast(t("noPermission"), "error");
  if (tab === "timesheets" && !can("canViewTimesheets")) return showToast(t("noPermission"), "error");
  if (tab === "staff" && !can("canManageStaff") && !can("canViewPayroll")) return showToast(t("noPermission"), "error");
  if (tab === "inventory" && !hasInventoryAccess()) return showToast(t("noPermission"), "error");
  state.activeTab = tab; state.tabChosen = true; try { sessionStorage.setItem("almudeer-tab", tab); } catch (_) {} window.renderApp();
};

const tabTrail = [];
// بيضل محفوظ لو الصفحة انعملها تحديث
try { tabTrail.push(...JSON.parse(sessionStorage.getItem("almudeer-trail") || "[]")); } catch (_) {}
const saveTrail = () => { try { sessionStorage.setItem("almudeer-trail", JSON.stringify(tabTrail)); } catch (_) {} };
let lastTab = null, goingBack = false;

function renderOwnerOverview() {
  const storeTz = setStoreTimeZone(state.meta?.timezone || DEFAULT_STORE_TIMEZONE);
  const items = Object.values(state.inventory), totalValue = items.reduce((s, i) => s + (Number(i.qty || 0) * Number(i.cost || 0)), 0), lowStockItems = items.filter(i => Number(i.qty || 0) <= Number(i.minStock ?? 5));
  // نفس الطلبات اللي بتظهر بصفحة الطلبات
  const pendingLeaves = Object.values(state.leaveRequests || {}).filter(r => r.status === "pending" && r.uid !== state.profile?.uid && (isStoreOwner() || getScopedMembers().some(m => m.uid === r.uid))).length;
  const membersList = getScopedMembers().filter(m => m.status !== "deleted"), activeStaffCount = membersList.filter(m => state.attendance?.[m.uid]?.status === "working").length, pendingTasksCount = Object.values(state.tasks).filter(tk => !tk.done).length, todayKey = getDateKeyFromTs(Date.now(), storeTz);
  const punctAlerts = membersList.map(m => { const p = evaluatePunctuality(m, computeDaySummary(groupEntriesByDate(state.attendance[m.uid] || {}, storeTz)[todayKey] || [], todayKey, storeTz).firstIn, todayKey, t, storeTz); return (p.status === "late" || p.status === "early") ? { name: m.name, ...p } : null; }).filter(Boolean);
  const branchFilterHtml = isStoreOwner() ? `<div class="flex items-center justify-between gap-2 bg-white px-3.5 py-2.5 rounded-2xl border border-slate-100 shadow-sm"><span class="text-xs font-extrabold text-slate-700">${ui("فلتر الفرع", "Branch Filter")}</span><select onchange="window.setBranchFilter(this.value)" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold">${getBranchOptionsHtml(state.selectedBranchFilter, true, isArLang())}</select></div>` : (isBranchManager() ? `<div class="px-3.5 py-2 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-800 text-xs font-extrabold">${ui("مدير فرع", "Branch Manager")}: ${escapeSupportHtml(getBranchName(getMyBranchId()))}</div>` : "");
  return billingUiMod.renderExpiryBanner() + `<div class="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-5 shadow-xl"><div class="flex items-start justify-between gap-3"><div><span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-amber-300 text-[11px] font-bold"><i data-lucide="crown" class="w-3.5 h-3.5"></i>${ui("الخطة " + planForLimit(getStaffLimitByPlan(state.meta)).nameAr, planForLimit(getStaffLimitByPlan(state.meta)).nameEn + " plan")}</span><h2 class="text-lg font-extrabold mt-2">${state.meta.storeName}</h2><p class="text-xs text-slate-300 mt-0.5">${state.profile.name}${isBranchManager() ? " • " + getBranchName(getMyBranchId()) : ""}${state.profile.jobTitle ? " • " + state.profile.jobTitle : ""} • ${state.meta.currency}</p></div><button type="button" onclick="copyStoreId()" class="bg-white/10 hover:bg-white/20 px-3 py-2 rounded-2xl text-right transition"><span class="block text-[10px] text-slate-300">${t("storeIdLabel")}</span><span class="font-mono font-extrabold text-sm tracking-wider text-amber-300">${state.storeId}</span></button></div></div>${branchFilterHtml}<div class="grid grid-cols-2 gap-3"><button type="button" onclick="switchTab('inventory')" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start"><div class="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-2"><i data-lucide="boxes" class="w-5 h-5"></i></div><p class="text-xs text-slate-500">${t("totalSkus")}</p><p class="text-xl font-extrabold text-slate-900 mt-0.5">${items.length}</p></button><button type="button" onclick="openStockValueModal()" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start"><div class="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2"><i data-lucide="wallet" class="w-5 h-5"></i></div><p class="text-xs text-slate-500">${t("stockValue")}</p><p class="text-lg font-extrabold text-slate-900 mt-0.5 truncate">${formatMoney(totalValue)}</p></button><button type="button" onclick="openActiveStaffModal()" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start"><div class="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center mb-2"><i data-lucide="user-check" class="w-5 h-5"></i></div><p class="text-xs text-slate-500">${t("activeStaff")}</p><p class="text-xl font-extrabold text-slate-900 mt-0.5" dir="ltr">${activeStaffCount} / ${membersList.length}</p></button><button type="button" onclick="openPendingTasksModal()" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start"><div class="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mb-2"><i data-lucide="list-todo" class="w-5 h-5"></i></div><p class="text-xs text-slate-500">${t("pendingTasks")}</p><p class="text-xl font-extrabold text-slate-900 mt-0.5">${pendingTasksCount}</p></button></div>${punctAlerts.length > 0 ? `<div class="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-1.5"><p class="text-xs font-extrabold text-slate-800">${t("attendanceAlerts", { count: punctAlerts.length })}</p><div class="flex flex-wrap gap-1.5">${punctAlerts.map(a => `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${a.status === "late" ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700"}">${a.name}: ${a.label}</span>`).join("")}</div></div>` : ""}${lowStockItems.length > 0 ? `<div class="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2"><div class="flex items-center justify-between"><span class="text-amber-800 font-bold text-xs">${t("lowStock")} (${lowStockItems.length})</span><button type="button" onclick="openRestockListModal()" class="text-[11px] font-extrabold text-amber-900 underline">${ui("قائمة التوريد", "Restock")}</button></div>${lowStockItems.slice(0, 4).map(item => `<div class="flex items-center justify-between bg-white/80 px-3 py-2 rounded-xl text-xs"><span class="font-bold text-slate-800">${item.name}</span><span class="font-mono font-bold text-rose-600">${item.qty} pcs</span></div>`).join("")}</div>` : ""}<div class="grid grid-cols-2 gap-3">${can("canViewTimesheets") ? `<button type="button" onclick="switchTab('requests')" class="p-3.5 rounded-2xl bg-indigo-600 text-white font-bold text-xs">${ui("طلبات الإجازة والمغادرة", "Leave requests")}${pendingLeaves ? ` <span class="inline-block min-w-[18px] px-1 rounded-full bg-amber-400 text-slate-900">${pendingLeaves}</span>` : ""}</button>` : ""}<button type="button" onclick="switchTab('tasks')" class="${can("canViewTimesheets") ? "" : "col-span-2"} p-3.5 rounded-2xl bg-slate-900 text-white font-bold text-xs">${ui("إسناد مهمة", "Assign task")}</button></div>`;
}
window.openStockValueModal = () => { const items = Object.values(state.inventory || {}); openModal(t("stockValue"), `<div class="space-y-3 text-xs"><div class="grid grid-cols-2 gap-2.5"><div class="p-3 rounded-2xl bg-slate-50"><span class="text-slate-400 block">${ui("قيمة التكلفة", "Cost Value")}</span><b>${formatMoney(items.reduce((s, i) => s + (Number(i.qty || 0) * Number(i.cost || 0)), 0))}</b></div><div class="p-3 rounded-2xl bg-emerald-50"><span class="text-emerald-700 block">${ui("قيمة البيع", "Retail Value")}</span><b>${formatMoney(items.reduce((s, i) => s + (Number(i.qty || 0) * Number(i.sellPrice || i.cost || 0)), 0))}</b></div></div><button type="button" onclick="closeModal({ forceAll: true }); switchTab('inventory');" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold">${t("navInventory")}</button></div>`); };
window.openActiveStaffModal = () => { const members = getScopedMembers().filter(m => m.status !== "deleted"); openModal(t("activeStaff"), `<div class="space-y-2 text-xs">${members.map(m => `<div class="flex items-center justify-between p-3 rounded-2xl bg-slate-50"><span class="font-bold">${m.name}</span><span class="font-bold">${state.attendance?.[m.uid]?.status === "working" ? t("onShift") : state.attendance?.[m.uid]?.status === "break" ? t("onBreak") : t("offShift")}</span></div>`).join("")}</div>`); };
window.openPendingTasksModal = () => { const tasks = Object.entries(state.tasks || {}).map(([id, v]) => ({ id, ...v })).filter(tk => !tk.done); openModal(`${t("pendingTasks")} (${tasks.length})`, `<div class="space-y-2 text-xs">${tasks.map(tk => `<div class="p-3 rounded-2xl bg-slate-50 flex items-center justify-between gap-2"><span class="font-bold">${tk.title}</span><button type="button" onclick="toggleTask('${tk.id}', true).then(() => openPendingTasksModal());" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white font-bold">${t("markDone")}</button></div>`).join("")}</div>`); };

function renderLogsSection() {
  if (!can("canViewLogs")) return `<div class="bg-white rounded-3xl p-8 text-center text-xs text-rose-600 font-bold">${t("noPermission")}</div>`;
  const storeTz = setStoreTimeZone(state.meta?.timezone || DEFAULT_STORE_TIMEZONE);
  const list = Object.values(state.logs).sort((a, b) => (b.ts || 0) - (a.ts || 0)), audits = Object.values(state.auditLogs || {}).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 15);
  return `<div class="space-y-2">${list.map(l => `<div class="bg-white rounded-2xl p-3.5 border border-slate-100 flex justify-between text-xs"><span><b>${l.itemName || ""}</b> • ${l.note || ""}</span><span class="text-slate-400 font-mono">${formatTimeAMPM(l.ts, storeTz)}</span></div>`).join("")}</div>${audits.length ? `<div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-2"><h3 class="text-xs font-extrabold">${ui("سجل التدقيق", "Audit Log")}</h3>${audits.map(a => `<div class="p-2.5 rounded-xl bg-slate-50 flex justify-between text-[11px]"><span><b>${a.byName || ""}</b> • ${a.action}</span><span class="text-slate-400 font-mono">${formatTimeAMPM(a.ts, storeTz)}</span></div>`).join("")}</div>` : ""}`;
}

function renderStaffAndTasksOwner() {
  const ownerStore = isStoreOwner();
  const members = getScopedMembers(), staffLimit = getStaffLimitByPlan(state.meta || {}), staffCount = getStaffCount();
  const branchFilter = ownerStore ? `<select onchange="window.setBranchFilter(this.value)" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold">${getBranchOptionsHtml(state.selectedBranchFilter, true, isArLang())}</select>` : "";
  return `<div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-3"><div class="flex items-center justify-between gap-2 flex-wrap"><div><h3 class="font-extrabold text-xs">${t("navStaff")} (${members.length})</h3><p class="text-[10px] text-slate-500">${ui("حد الموظفين", "Staff limit")}: ${staffLimit >= 9999 ? "∞" : `${staffCount} / ${staffLimit}`}${isBranchManager() ? ` • ${getBranchName(getMyBranchId())}` : ""}</p></div><div class="flex items-center gap-1.5 flex-wrap">${branchFilter}${can("canViewPayroll") ? `<button type="button" onclick="openExportPayrollModal()" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold">${ui("تصدير", "Export")}</button>` : ""}${can("canManageStaff") ? `<button type="button" onclick="openAddStaffModal()" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold">+ ${t("addStaff")}</button>` : ""}</div></div><div class="space-y-2">${members.map(m => {
    const isOwnerRow = m.role === "owner", sum = computeTimesheetSummary(state.attendance[m.uid] || {}), safeName = (m.name || "").replace(/'/g, "\\'"), roleBadge = (m.role === "branch_manager" ? ` • ${ui("مدير فرع", "Branch Mgr")}` : "") + (m.status === "deleted" ? ` • <span class="text-rose-600">${ui("حذف حسابه", "Account deleted")}</span>` : "");
    const isSelfRow = Boolean(state.profile?.uid && m.uid === state.profile.uid);
    const canEditThisRow = can("canManageStaff") && (!isSelfRow || ownerStore);
    const hasMenuActions = !isOwnerRow && (can("canViewPayroll") || can("canViewTimesheets") || canEditThisRow);
    return `<div class="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2"><div class="min-w-0"><p class="font-bold text-xs text-slate-900 truncate">${m.name}<span class="text-indigo-600">${roleBadge}</span></p><p class="text-[11px] text-slate-500 font-mono">${getBranchName(m.branchId)} • ${isOwnerRow ? t("ownerRole") : `${t("totalLabel")}: ${formatHM(sum.netWorkedSec)}`}</p></div>${hasMenuActions ? `<div class="relative shrink-0"><button type="button" data-staff-menu-btn onclick="event.stopPropagation(); toggleStaffActionsMenu('${m.uid}')" class="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center font-extrabold" aria-label="${ui("إجراءات الموظف", "Staff actions")}">•••</button><div id="staff-menu-${m.uid}" class="hidden absolute end-0 mt-1.5 w-44 rounded-2xl bg-white border border-slate-200 shadow-xl p-1.5 z-30 space-y-1 text-xs">${can("canViewPayroll") ? `<button type="button" onclick="closeStaffActionsMenus(); openStaffSalaryCalcModal('${m.uid}', '${safeName}')" class="w-full text-start px-3 py-2 rounded-xl hover:bg-emerald-50 text-emerald-700 font-bold">${t("salaryBtn")}</button>` : ""}${can("canViewTimesheets") ? `<button type="button" onclick="closeStaffActionsMenus(); openTimesheetModal('${m.uid}', '${safeName}')" class="w-full text-start px-3 py-2 rounded-xl hover:bg-indigo-50 text-indigo-700 font-bold">${t("navTimesheets")}</button>` : ""}${canEditThisRow ? `<button type="button" onclick="closeStaffActionsMenus(); openEditStaffModal('${m.uid}')" class="w-full text-start px-3 py-2 rounded-xl hover:bg-slate-100 text-slate-800 font-bold">${t("editTask")}</button>` : ""}</div></div>` : ""}</div>`;
  }).join("")}</div>${ownerStore && Object.keys(state.formerMembers || {}).length ? `<button type="button" onclick="openFormerStaffModal()" class="w-full py-2.5 rounded-2xl bg-slate-100 text-slate-600 text-xs font-bold">${ui("الموظفين السابقين", "Former staff")} (${Object.keys(state.formerMembers).length})</button>` : ""}</div>`;
}

function settingsRow(icon, title, hint, action, tone = "text-indigo-600 bg-indigo-50") {
  return `<button type="button" onclick="${action}" class="w-full flex items-center gap-3 px-3 py-3 text-start active:bg-slate-50"><span class="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${tone}"><i data-lucide="${icon}" class="w-4 h-4"></i></span><span class="flex-1 min-w-0"><span class="block font-extrabold text-slate-900">${title}</span>${hint ? `<span class="block text-[11px] text-slate-500 truncate">${hint}</span>` : ""}</span><i data-lucide="${isArLang() ? "chevron-left" : "chevron-right"}" class="w-4 h-4 shrink-0 text-slate-300"></i></button>`;
}
function settingsGroup(title, rows) {
  return `<section class="space-y-1.5"><h4 class="px-2 text-[11px] font-extrabold text-slate-500">${title}</h4><div class="bg-white rounded-3xl border border-slate-100 overflow-hidden divide-y divide-slate-100">${rows.join("")}</div></section>`;
}

function renderSettingsSection(canManageCfg) {
  const ownerStore = isStoreOwner();
  const canEditStoreCfg = ownerStore && canManageCfg;
  const meta = state.meta || {}, storeTz = getStoreTimeZone(state.meta);
  const header = `<div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-1"><h3 class="font-extrabold text-sm">${escapeSupportHtml(meta.storeName || state.storeId)}</h3><p class="text-slate-500">${escapeSupportHtml(state.profile?.name || "")}</p><p class="text-slate-500">${t("storeIdLabel")}: <span class="font-mono text-slate-900" dir="ltr">${state.storeId}</span></p>${canEditStoreCfg ? "" : `<p class="text-slate-500">${ui("المنطقة الزمنية", "Timezone")}: <span class="font-mono" dir="ltr">${escapeSupportHtml(storeTz)}</span></p>`}</div>`;
  const groups = [];
  if (canEditStoreCfg) {
    const dayNames = isArLang() ? ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const offDays = [].concat(meta.weeklyOffDays ?? [5]).map(Number).filter(d => d >= 0 && d <= 6);
    const off = ui("متوقف", "Off"), geo = meta.geoFence || {};
    groups.push(settingsGroup(ui("المتجر", "Store"), [
      settingsRow("store", ui("بيانات المتجر", "Store details"), `${escapeSupportHtml(meta.currency || "JOD")} • <span dir="ltr">${escapeSupportHtml(storeTz)}</span>`, "openStoreInfoModal()"),
      settingsRow("map-pin", ui("الفروع", "Branches"), `${Object.keys(state.branches || {}).length + 1}`, "openBranchesModal()", "text-amber-600 bg-amber-50"),
    ]));
    groups.push(settingsGroup(ui("الدوام والرواتب", "Attendance & payroll"), [
      settingsRow("calendar-off", ui("أيام العطلة", "Weekly off days"), offDays.length ? offDays.map(d => dayNames[d]).join("، ") : ui("لا يوجد", "None"), "openStoreOffDaysModal()"),
      settingsRow("locate-fixed", ui("موقع الدوام (GPS)", "Work location (GPS)"), geo.enabled ? `${ui("مفعّل", "On")} • ${Number(geo.radiusMeters || 100)} ${ui("متر", "m")}` : off, "openGeoFenceModal()"),
      settingsRow("banknote", ui("الرواتب والبريك والإضافي", "Payroll, breaks & overtime"), meta.payrollSchedule?.cycle === "weekly" ? ui("أسبوعي", "Weekly") : ui("شهري", "Monthly"), "openPayrollScheduleModal()", "text-emerald-600 bg-emerald-50"),
    ]));
    groups.push(settingsGroup(ui("التطبيق والبيانات", "App & data"), [
      settingsRow("download", ui("نسخة احتياطية", "Backup"), "JSON", "exportStoreBackupJson()", "text-slate-600 bg-slate-100"),
      `<label class="block cursor-pointer">${settingsRow("upload", ui("استعادة نسخة احتياطية", "Restore backup"), "JSON", "this.closest('label').querySelector('input').click()", "text-slate-600 bg-slate-100")}<input type="file" accept=".json,application/json" onchange="importStoreBackupJson(this.files[0]); this.value='';" class="hidden" /></label>`,
    ]));
  }
  groups.push(settingsGroup(ui("الحساب", "Account"), [
    ...(window.Capacitor?.isNativePlatform?.() ? [] : [settingsRow("bell", ui("الإشعارات على هذا الجهاز", "Notifications on this device"), pushEnabled() ? ui("مفعّلة", "On") : ui("متوقفة", "Off"), "togglePushNotifications()")]),
    settingsRow("user", t("myInfo"), ui("الاسم، البريد، كلمة السر", "Name, email, password"), "openMyInfoModal()"),
    ...(!ownerStore && hasManagerAccess() ? [settingsRow("wallet", ui("راتبي", "My pay"), "", "switchTab('salary')")] : []),
    ...(ownerStore ? [settingsRow("credit-card", ui("الاشتراك", "Subscription"), "", "switchTab('subscriptions')")] : []),
    settingsRow("shield-check", ui("سياسة الخصوصية", "Privacy Policy"), "", "openLegalModal('privacy')"),
    settingsRow("file-text", ui("شروط الاستخدام", "Terms of Use"), "", "openLegalModal('terms')"),
    settingsRow("log-out", t("logoutBtn"), "", "handleLogout()", "text-slate-600 bg-slate-100"),
  ]));
  return `<div class="space-y-3 text-xs">${header}${groups.join("")}${ownerStore ? `<button type="button" onclick="confirmDeleteAccount()" class="w-full py-3 rounded-2xl bg-rose-50 text-rose-600 font-bold">${t("deleteAccount")}</button>` : `<button type="button" onclick="openDeleteMyAccount()" class="w-full py-3 rounded-2xl bg-rose-50 text-rose-600 font-bold">${ui("حذف حسابي", "Delete my account")}</button>`}<p class="text-center text-[11px] text-slate-400 font-mono pt-1" dir="ltr">v${APP_VERSION}</p></div>`;
}

window.togglePushNotifications = async () => {
  if (pushEnabled()) { await disablePush(); showToast(ui("تم إيقاف الإشعارات على هذا الجهاز", "Notifications turned off"), "info"); return window.renderApp(); }
  if (!pushSupported()) return showToast(ui("على الآيفون: ضيف التطبيق للشاشة الرئيسية وافتحه من الأيقونة، بعدين فعّل الإشعارات", "On iPhone: add the app to your Home Screen, open it from the icon, then turn notifications on"), "error");
  try {
    const result = await enablePush(state.profile, state.lang);
    if (result === "denied") return showToast(ui("الإذن مرفوض. فعّله من إعدادات التلفون", "Permission denied. Allow it in phone settings"), "error");
    if (result !== "ok") return showToast(ui("ما قدرنا نفعّل الإشعارات", "Could not turn notifications on"), "error");
    showToast(ui("تم تفعيل الإشعارات", "Notifications are on"), "success"); window.renderApp();
  } catch (err) { showToast(formatErr(err, ui("ما قدرنا نفعّل الإشعارات", "Could not turn notifications on")), "error"); }
};
// ما بنعلّق الخروج إذا ما في إنترنت
const stopPushHere = () => Promise.race([disablePush().catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
window.confirmDeleteAccount = () => { if (!isStoreOwner()) return; openModal(t("deleteAccount"), `<form onsubmit="executeDeleteAccount(event)" class="space-y-3 text-xs"><p class="p-3 rounded-2xl bg-rose-50 text-rose-700 font-bold leading-relaxed">${ui("سيتم حذف حسابك والمتجر وكل بياناته نهائياً، وما في تراجع.", "Your account, the store and all its data are permanently deleted.")}</p>${state.meta?.billingSource === "apple" && state.meta.autoRenew ? `<p class="p-3 rounded-2xl bg-amber-50 text-amber-900 font-bold leading-relaxed">${ui("حذف الحساب ما بيلغي اشتراك App Store. ألغيه من: الإعدادات ← اسمك ← الاشتراكات.", "Deleting your account does not cancel your App Store subscription. Cancel it in Settings → your name → Subscriptions.")}</p>` : ""}${state.meta?.billingSource === "google" && state.meta.autoRenew ? `<p class="p-3 rounded-2xl bg-amber-50 text-amber-900 font-bold leading-relaxed">${ui("حذف الحساب ما بيلغي اشتراك Google Play. ألغيه من: متجر Google Play ← صورتك ← الدفعات والاشتراكات ← الاشتراكات.", "Deleting your account does not cancel your Google Play subscription. Cancel it in Google Play → your profile → Payments & subscriptions → Subscriptions.")}</p>` : ""}<input type="password" id="delete-owner-pass" required autocomplete="current-password" placeholder="${ui("كلمة السر للتأكيد", "Password to confirm")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><button type="submit" class="w-full py-3 rounded-2xl bg-rose-600 text-white font-bold text-sm">${t("deleteAccount")}</button></form>`); };
// حذف حساب الموظف: بينحذف الدخول والإيميل والصلاحيات، وسجلات الشغل بتضل عند المتجر
window.openDeleteMyAccount = () => { if (isStoreOwner()) return; openModal(ui("حذف حسابي", "Delete my account"), `<form onsubmit="deleteMyAccount(event)" class="space-y-3 text-xs"><div class="p-3 rounded-2xl bg-rose-50 text-rose-700 font-bold leading-relaxed space-y-1"><p>${ui("• بينحذف دخولك وإيميلك نهائياً، وما في تراجع.", "• Your login and email are deleted permanently.")}</p><p>${ui("• اسمك وسجلات دوامك وراتبك بتضل عند صاحب المتجر كسجلات عمل.", "• Your name, attendance and pay records stay with the store owner as work records.")}</p></div><input type="password" id="delete-my-pass" required autocomplete="current-password" placeholder="${ui("كلمة السر للتأكيد", "Password to confirm")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><button type="submit" class="w-full py-3 rounded-2xl bg-rose-600 text-white font-bold text-sm">${ui("احذف حسابي", "Delete my account")}</button></form>`); };
window.deleteMyAccount = async e => {
  e.preventDefault();
  const user = auth.currentUser, uid = state.profile?.uid, pass = document.getElementById("delete-my-pass").value;
  if (!user || !uid || isStoreOwner()) return;
  if (!navigator.onLine) return showToast(ui("لازم يكون في إنترنت", "You need to be online"), "error");
  setLoading(true);
  try {
    await withTimeout(reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, pass)));
    try { await writeAuditLog("account_deleted", state.profile?.name || uid, "profile"); } catch (_) {}
    await stopPushHere();
    detachListeners();
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), { status: "deleted", deletedAt: Date.now(), email: null, permissions: null, canAccessInventory: false }), 35000);
    await withTimeout(deleteUser(user), 35000);
    try { localStorage.removeItem(SESSION_CACHE_KEY); localStorage.removeItem("almudeer_store_id"); } catch (_) {}
    closeModal({ forceAll: true }); showToast(t("deletedToast"), "info");
    setTimeout(() => location.reload(), 1200);
  } catch (err) {
    const wrong = /wrong-password|invalid-credential/.test(err?.code || "");
    showToast(wrong ? ui("كلمة السر غلط", "Wrong password") : formatErr(err), "error");
    if (!wrong) setTimeout(() => location.reload(), 2500);
  } finally { setLoading(false); }
};
window.executeDeleteAccount = async e => {
  e.preventDefault();
  const user = auth.currentUser, pass = document.getElementById("delete-owner-pass")?.value;
  if (!isStoreOwner() || !user || !pass) return;
  if (!navigator.onLine) return showToast(ui("لازم يكون في إنترنت", "You need to be online"), "error");
  setLoading(true);
  let started = false;
  try {
    // كلمة السر أولاً: ما بينحذف أي إشي قبل ما تتأكد
    await withTimeout(reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, pass)));
    // لازم يتلغى الاشتراك قبل الحذف، وإلا بضل ينسحب من صاحبه
    if (canCancel(state.meta)) await withTimeout(cancelSubscription({ storeId: state.storeId, now: true }), 30000);
    started = true; detachListeners();
    await withTimeout(remove(ref(db, `commercial_stores/${state.storeId}`)), 35000);
    await withTimeout(deleteUser(user), 35000);
    try { localStorage.removeItem(SESSION_CACHE_KEY); localStorage.removeItem("almudeer_store_id"); } catch (_) {}
    closeModal({ forceAll: true }); showToast(t("deletedToast"), "info");
    setTimeout(() => location.reload(), 1200);
  } catch (err) {
    const wrong = /wrong-password|invalid-credential/.test(err?.code || "");
    showToast(wrong ? ui("كلمة السر غلط", "Wrong password") : formatErr(err), "error");
    if (started) setTimeout(() => location.reload(), 2500);
  } finally { setLoading(false); }
};

// ما بنعيد رسم جزء إلا إذا تغيّر فعلاً، حتى ما تنسكّر القوائم تحت إصبع المستخدم
function paint(el, html, fromData) {
  if (fromData && el._html === html) return;
  const openMenu = el.querySelector('[id^="staff-menu-"]:not(.hidden)')?.id;
  el._html = html; el.innerHTML = html;
  if (openMenu) document.getElementById(openMenu)?.classList.remove("hidden");
}
// تحديثات البيانات القادمة من السيرفر تتجمع في رسمة وحدة
let dataRenderTimer;
function renderFromData() {
  clearTimeout(dataRenderTimer);
  dataRenderTimer = setTimeout(() => { if (state.profile) renderApp(true); }, 150);
}

function renderApp(fromData = false) {
  setActiveLatePolicy(state.meta?.lateDeduction);
  setStoreTimeZone(state.meta?.timezone || DEFAULT_STORE_TIMEZONE);
  const ownerStore = isStoreOwner(), mgrMode = hasManagerAccess(), canManageInv = can("canManageInventory"), canViewInv = hasInventoryAccess(), canViewTimesheets = can("canViewTimesheets"), canManageStaff = can("canManageStaff"), canViewPayroll = can("canViewPayroll"), canViewLogs = can("canViewLogs"), canManageCfg = can("canManageSettings");
  document.getElementById("header-store-name").textContent = state.meta?.storeName || state.storeId;
  document.getElementById("header-store-id").textContent = state.storeId;
  document.getElementById("header-role-badge").textContent = ownerStore ? t("ownerRole") : (isBranchManager() ? `${ui("مدير فرع", "Branch Mgr")} • ${getBranchName(getMyBranchId())}` : (mgrMode ? t("managerAccessRole") : t("staffRole")));
  syncDrawerPermissions();
  const navItems = mgrMode
    ? [
        { id: "overview", label: t("navOverview"), icon: "layout-dashboard" },
        ...(!ownerStore ? [{ id: "shift", label: t("navShift"), icon: "clock" }] : []),
        ...(canViewInv ? [{ id: "inventory", label: t("navInventory"), icon: "boxes" }] : []),
        ...(canViewTimesheets ? [{ id: "timesheets", label: t("navTimesheets"), icon: "clock" }] : []),
        ...(canManageStaff || canViewPayroll ? [{ id: "staff", label: t("navStaff"), icon: "users" }] : [])
      ]
    : [
        { id: "shift", label: t("navShift"), icon: "clock" },
        ...(canViewInv ? [{ id: "inventory", label: t("navInventory"), icon: "boxes" }] : []),
        { id: "leaves", label: ui("إجازاتي", "Leaves"), icon: "calendar-off" },
        { id: "salary", label: ui("راتبي", "My pay"), icon: "wallet" },
        { id: "tasks", label: t("navTasks"), icon: "check-square" }
      ];
  paint(document.getElementById("bottom-nav-items"), navItems.map(n => `<button type="button" onclick="switchTab('${n.id}')" class="flex flex-col items-center gap-0.5 py-1.5 px-3 rounded-2xl text-[11px] font-bold transition ${state.activeTab === n.id ? "text-indigo-600 bg-indigo-50" : "text-slate-500"}"><i data-lucide="${n.icon}" class="w-4 h-4"></i><span>${n.label}</span></button>`).join(""), fromData);
  applyBranchScope();
  const main = document.getElementById("main-content");
  let html;
  if (state.activeTab === "overview") html = mgrMode ? renderOwnerOverview() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "inventory") html = canViewInv ? inventoryMod.renderInventorySection(canManageInv) : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "timesheets") html = canViewTimesheets ? attendanceMod.renderTimesheetsTabOwner() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "staff") html = (canManageStaff || canViewPayroll) ? renderStaffAndTasksOwner() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "logs") html = canViewLogs ? renderLogsSection() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "subscriptions") html = ownerStore ? billingUiMod.renderSubscriptionsSection() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "settings") html = renderSettingsSection(canManageCfg);
  else if (state.activeTab === "shift") html = ownerStore ? renderOwnerOverview() : attendanceMod.renderEmployeeShiftTab();
  else if (state.activeTab === "leaves") html = ownerStore ? renderOwnerOverview() : attendanceMod.renderEmployeeLeavesTab();
  else if (state.activeTab === "salary") html = ownerStore ? renderOwnerOverview() : attendanceMod.renderMySalaryTab();
  else if (state.activeTab === "requests") html = mgrMode && can("canViewTimesheets") ? `<div id="owner-leave-host">${tasksLeaveMod.renderOwnerLeaveRequestsSection()}</div>` : renderOwnerOverview();
  else if (state.activeTab === "tasks") html = `<div id="tasks-host">${tasksLeaveMod.renderTasksSection(mgrMode)}</div>`;
  if (html !== undefined && ["overview", "shift", "timesheets"].includes(state.activeTab)) html = attendanceMod.renderLongShiftAlerts(state.activeTab === "shift" && !isStoreOwner()) + html;
  // اختيار الفرع بأعلى الصفحات اللي بياناتها حسب الفرع
  if (html !== undefined && ownerStore && Object.keys(state.branches || {}).length && ["inventory", "timesheets", "tasks", "requests"].includes(state.activeTab)) html = `<select onchange="window.setBranchFilter(this.value)" class="w-full mb-2 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold">${getBranchOptionsHtml(state.selectedBranchFilter, true, isArLang())}</select>` + html;
  // تاريخ التنقل بين الصفحات عشان الرجوع
  if (lastTab && lastTab !== state.activeTab && !goingBack) tabTrail.push(lastTab);
  if (tabTrail.length > 30) tabTrail.shift();
  lastTab = state.activeTab; goingBack = false;
  if (state.activeTab === (mgrMode ? "overview" : "shift")) tabTrail.length = 0;
  saveTrail();
  if (html !== undefined && (["settings", "subscriptions", "logs", "requests"].includes(state.activeTab) || (mgrMode && state.activeTab === "salary") || (mgrMode && state.activeTab === "tasks"))) html = `<button type="button" onclick="goBack()" class="flex items-center gap-1.5 px-3 py-2 mb-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold"><i data-lucide="${isArLang() ? "arrow-right" : "arrow-left"}" class="w-4 h-4"></i>${ui("رجوع", "Back")}</button>` + html;
  if (html !== undefined) paint(main, html, fromData);
  const strip = document.getElementById("last-7-days-strip"); if (strip && shiftStripScrollLeft > 0) strip.scrollLeft = shiftStripScrollLeft;
  lucide.createIcons();
}
window.renderApp = () => renderApp();

setInterval(() => { if (!state.profile || isStoreOwner()) return; if (state.activeTab === "shift" && Date.now() > shiftUserInteractingUntil) attendanceMod.syncShiftTimerOnly(); }, 1000);
populateCurrencies(); setLanguage(state.lang);

// بعد السحب للتحديث نرجع لنفس الصفحة
try { const savedTab = sessionStorage.getItem("almudeer-tab"); if (savedTab) { state.activeTab = savedTab; state.tabChosen = true; } } catch (_) {}

if (loadFullCache()) {
  if (!state.tabChosen) state.activeTab = hasManagerAccess() ? "overview" : "shift";
  document.getElementById("auth-screen")?.classList.add("hidden");
  document.getElementById("app-shell")?.classList.remove("hidden");
  window.renderApp();
}

onAuthStateChanged(auth, async user => {
  state.user = user || null;
  if (user && state.storeId) {
    document.getElementById("auth-screen")?.classList.add("hidden");
    try {
      await bootWorkspace(user.uid, state.storeId);
      saveFullCache();
    } catch (err) {
      showToast(formatErr(err), "error");
    }
  } else {
    try { localStorage.removeItem(SESSION_CACHE_KEY); } catch (_) {}
    document.getElementById("app-shell")?.classList.add("hidden");
    document.getElementById("auth-screen")?.classList.remove("hidden");
  }
});

// ---------- الرجوع: بالسحب من طرف الشاشة اليسار ----------
function goBack() {
  const shown = id => { const el = document.getElementById(id); return el && !el.classList.contains("hidden") ? el : null; };
  const sheet = document.getElementById("time-sheet");
  if (sheet) return sheet.remove();
  if (shown("drawer-backdrop")) return window.closeDrawer();
  if (shown("modal-backdrop")) return window.closeModal();
  const page = document.getElementById("day-page");
  if (page) return page.querySelector('[aria-label="back"]')?.click();
  if (!state.profile) return;
  const home = hasManagerAccess() ? "overview" : "shift";
  if (state.activeTab === home) return;
  const prev = tabTrail.pop() || home;
  goingBack = true; state.activeTab = prev;
  try { sessionStorage.setItem("almudeer-tab", prev); } catch (_) {}
  renderApp(); window.scrollTo(0, 0);
}
window.goBack = goBack;

(() => {
  const EDGE = 32, TRIGGER = 70;
  let start = null, dx = 0, target = null;
  const reset = () => {
    target?.removeEventListener("touchmove", move);
    target?.removeEventListener("touchend", end);
    target?.removeEventListener("touchcancel", reset);
    target = null; start = null; dx = 0;
  };
  function move(e) {
    if (!start) return;
    const x = e.touches[0].clientX - start.x, y = Math.abs(e.touches[0].clientY - start.y);
    if (!start.horizontal) {
      if (y > 12 && y > x) return reset(); // تمرير عمودي عادي
      if (x < 12 || x <= y) return;
      start.horizontal = true;
    }
    e.preventDefault(); e.stopPropagation();
    dx = Math.max(0, x);
  }
  function end(e) {
    const go = start?.horizontal && dx >= TRIGGER;
    if (start?.horizontal) { e.preventDefault(); e.stopPropagation(); }
    reset();
    if (go) goBack();
  }
  document.addEventListener("touchstart", e => {
    reset();
    const t0 = e.touches[0];
    if (e.touches.length !== 1 || t0.clientX > EDGE) return;
    start = { x: t0.clientX, y: t0.clientY }; target = e.target;
    target.addEventListener("touchmove", move, { passive: false });
    target.addEventListener("touchend", end);
    target.addEventListener("touchcancel", reset);
  }, { passive: true, capture: true });
})();
