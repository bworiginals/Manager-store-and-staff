import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  deleteUser,
  updateEmail,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase,
  ref,
  set,
  get,
  push,
  update,
  remove,
  onValue,
  off
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyBdgAFyg62l6fvpKYmn4UV6LI59NIg1hrs",
  authDomain: "manager-store-and-staf.firebaseapp.com",
  databaseURL: "https://manager-store-and-staf-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "manager-store-and-staf",
  storageBucket: "manager-store-and-staf.firebasestorage.app",
  messagingSenderId: "428346546311",
  appId: "1:428346546311:web:6f7bfa8c8684686aa28022",
  measurementId: "G-LKC2CJ6L85"
};

const BILLING_CONFIG = {
  provider: "pending_store_iap",
  autoActivateOnWebhook: true,
  plans: [
    { id: "starter", nameAr: "فريق صغير", nameEn: "Starter", staffLimit: 5, productIdIos: "com.almudeer.seats.5", productIdAndroid: "seats_5" },
    { id: "growth", nameAr: "فريق متوسط", nameEn: "Growth", staffLimit: 15, productIdIos: "com.almudeer.seats.15", productIdAndroid: "seats_15" },
    { id: "scale", nameAr: "فريق كبير", nameEn: "Scale", staffLimit: 9999, productIdIos: "com.almudeer.seats.unlimited", productIdAndroid: "seats_unlimited" }
  ]
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);
window.db = db;

const secondaryApp = initializeApp(firebaseConfig, "StaffProvisionerApp");
const secondaryAuth = getAuth(secondaryApp);

const CURRENCIES = [
  { code: "JOD", symbol: "د.أ", name: "Jordanian Dinar (JOD)" },
  { code: "SAR", symbol: "ر.س", name: "Saudi Riyal (SAR)" },
  { code: "AED", symbol: "د.إ", name: "UAE Dirham (AED)" },
  { code: "USD", symbol: "$", name: "US Dollar (USD)" },
  { code: "EUR", symbol: "€", name: "Euro (EUR)" },
  { code: "TRY", symbol: "₺", name: "Turkish Lira (TRY)" },
  { code: "GBP", symbol: "£", name: "British Pound (GBP)" },
  { code: "EGP", symbol: "ج.م", name: "Egyptian Pound (EGP)" },
  { code: "KWD", symbol: "د.ك", name: "Kuwaiti Dinar (KWD)" },
  { code: "QAR", symbol: "ر.ق", name: "Qatari Riyal (QAR)" }
];

const I18N = {
  ar: {
    appName: "المدير", appSub: "إدارة المتاجر والموظفين", iconChar: "م",
    saasBadge: "منصة سحابية متعددة المتاجر", welcomeTitle: "مرحباً بك في المدير",
    welcomeSubtitle: "أدر مخزونك، ورديات موظفيك، ومهامك اليومية من مكان واحد",
    loginTab: "تسجيل الدخول", createStoreTab: "إنشاء متجر جديد",
    storeIdLabel: "رمز المتجر (Store ID)", emailLabel: "البريد الإلكتروني",
    passwordLabel: "كلمة المرور", loginBtn: "دخول إلى المتجر",
    storeNameLabel: "اسم المتجر / الشركة", ownerNameLabel: "اسم المدير",
    currencyLabel: "العملة", createStoreBtn: "إنشاء متجر وبدء التجربة (14 يوم)",
    privacyPolicy: "سياسة الخصوصية", termsOfUse: "شروط الاستخدام",
    ownerRole: "مدير المتجر", managerAccessRole: "صلاحية مدير", staffRole: "موظف",
    jobTitleLabel: "المسمى الوظيفي", jobTitlePlaceholder: "مثال: مدير، مسؤول، كاشير...",
    navOverview: "الرئيسية", navInventory: "المخزون", navLogs: "الحركات",
    navSubscriptions: "الاشتراكات", logoutBtn: "تسجيل الخروج",
    navTimesheets: "التايم شيت", navStaff: "الموظفون", navSettings: "الإعدادات", navShift: "دوامي", navTasks: "مهامي",
    staffTasksHeading: "مهام الموظفين", assignedToPrefix: "مهمة مسندة لـ",
    totalSkus: "إجمالي الأصناف", stockValue: "قيمة المخزون", activeStaff: "على رأس العمل",
    pendingTasks: "مهام غير منجزة", addItem: "إضافة صنف جديد",
    searchPlaceholder: "بحث بالاسم أو الباركود...", stockIn: "إدخال (+)", stockOut: "صرف / بيع (-)",
    lowStock: "مخزون منخفض", inStock: "متوفر", addStaff: "إضافة موظف", assignTask: "إسناد مهمة",
    onShift: "في الوردية", onBreak: "في استراحة", offShift: "خارج الدوام",
    trialActive: "الفترة التجريبية نشطة", deleteAccount: "حذف الحساب نهائياً",
    timeoutError: "انتهت مهلة الاتصال بالخادم (25 ثانية).", copiedStoreId: "تم نسخ رمز المتجر!",
    noData: "لا توجد بيانات حالياً", markDone: "تأكيد الإنجاز", undoDone: "إعادة فتح",
    assignedToAll: "جميع الموظفين", completedByLabel: "أنجزها",
    notDoneBadge: "غير منجزة", doneBadge: "منجزة", editTask: "تعديل", deleteTask: "حذف"
  },
  en: {
    appName: "Manager - Store & Staff", appSub: "Inventory, Shifts & Team Ops", iconChar: "M",
    saasBadge: "Multi-Tenant Cloud SaaS", welcomeTitle: "Welcome to Manager",
    welcomeSubtitle: "Control your inventory, staff shifts, and daily tasks in one place",
    loginTab: "Sign In", createStoreTab: "Create New Store",
    storeIdLabel: "Store ID", emailLabel: "Email Address", passwordLabel: "Password",
    loginBtn: "Enter Workspace", storeNameLabel: "Store / Business Name",
    ownerNameLabel: "Manager Name", currencyLabel: "Currency",
    createStoreBtn: "Create Store & Start 14-Day Trial", privacyPolicy: "Privacy Policy",
    termsOfUse: "Terms of Use", ownerRole: "Owner", managerAccessRole: "Manager Access", staffRole: "Staff",
    jobTitleLabel: "Job Title", jobTitlePlaceholder: "e.g. Manager, Supervisor, Cashier...",
    navOverview: "Home", navInventory: "Stock", navLogs: "Logs",
    navSubscriptions: "Subscriptions", logoutBtn: "Logout",
    navTimesheets: "Timesheets", navStaff: "Staff", navSettings: "Settings", navShift: "My Shift", navTasks: "Tasks",
    staffTasksHeading: "Staff Tasks", assignedToPrefix: "Assigned to",
    totalSkus: "Total SKUs", stockValue: "Stock Value", activeStaff: "Active Staff",
    pendingTasks: "Pending Tasks", addItem: "Add Product",
    searchPlaceholder: "Search name or barcode...", stockIn: "Stock In (+)", stockOut: "Stock Out (-)",
    lowStock: "Low Stock", inStock: "In Stock", addStaff: "Add Staff Member", assignTask: "Assign Task",
    onShift: "On Shift", onBreak: "On Break", offShift: "Off Shift",
    trialActive: "Free Trial Active", deleteAccount: "Delete Account Permanently",
    timeoutError: "Connection timed out (25s).", copiedStoreId: "Store ID copied!", noData: "No records yet",
    markDone: "Confirm Done", undoDone: "Reopen",
    assignedToAll: "All Staff", completedByLabel: "Completed by",
    notDoneBadge: "Not Done", doneBadge: "Done", editTask: "Edit", deleteTask: "Delete"
  }
};

const PERMISSION_KEYS = [
  "fullManagerView",
  "canViewTimesheets",
  "canEditAttendance",
  "canManageStaff",
  "canViewLogs",
  "canViewPayroll",
  "canManageSettings",
  "canManageInventory"
];

function buildPermissionsPreset(preset = "basic", canAccessInventory = false) {
  if (preset === "full_manager") {
    return {
      fullManagerView: true,
      canViewTimesheets: true,
      canEditAttendance: true,
      canManageStaff: true,
      canViewLogs: true,
      canViewPayroll: true,
      canManageSettings: true,
      canManageInventory: true
    };
  }
  if (preset === "supervisor") {
    return {
      fullManagerView: false,
      canViewTimesheets: true,
      canEditAttendance: false,
      canManageStaff: false,
      canViewLogs: true,
      canViewPayroll: false,
      canManageSettings: false,
      canManageInventory: true
    };
  }
  return {
    fullManagerView: false,
    canViewTimesheets: false,
    canEditAttendance: false,
    canManageStaff: false,
    canViewLogs: false,
    canViewPayroll: false,
    canManageSettings: false,
    canManageInventory: Boolean(canAccessInventory)
  };
}

function normalizeMemberPermissions(member = {}) {
  if (member.role === "owner") return buildPermissionsPreset("full_manager", true);
  const base = buildPermissionsPreset("basic", Boolean(member.canAccessInventory));
  const raw = member.permissions || {};
  const perms = { ...base };
  PERMISSION_KEYS.forEach(k => {
    if (typeof raw[k] === "boolean") perms[k] = raw[k];
  });
  if (perms.fullManagerView) {
    PERMISSION_KEYS.forEach(k => { perms[k] = true; });
  }
  return perms;
}

function isStoreOwner() { return state.profile?.role === "owner"; }
function hasManagerAccess() {
  if (!state.profile) return false;
  if (isStoreOwner()) return true;
  return Boolean(normalizeMemberPermissions(state.profile).fullManagerView);
}
function can(permKey) {
  if (!state.profile) return false;
  if (isStoreOwner()) return true;
  const perms = normalizeMemberPermissions(state.profile);
  if (perms.fullManagerView) return true;
  if (permKey === "canManageInventory") return Boolean(perms.canManageInventory || state.profile.canAccessInventory);
  return Boolean(perms[permKey]);
}
function isOwner() { return hasManagerAccess(); }
function hasInventoryAccess() { return Boolean(state.profile) && (hasManagerAccess() || can("canManageInventory")); }

const state = {
  lang: localStorage.getItem("almudeer_lang") || "ar",
  user: null,
  storeId: localStorage.getItem("almudeer_store_id") || "",
  profile: null,
  meta: null,
  inventory: {},
  logs: {},
  auditLogs: {},
  members: {},
  attendance: {},
  tasks: {},
  leaveRequests: {},
  activeTab: "overview",
  selectedShiftDate: new Date().toISOString().slice(0, 10),
  timesheetViewMode: "daily",
  timesheetSearch: "",
  timesheetMonth: new Date().toISOString().slice(0, 7),
  searchQuery: "",
  expandedInventoryId: null,
  listeners: []
};
window.state = state;

let shiftStripScrollLeft = 0;
let shiftUserInteractingUntil = 0;
let barcodeStream = null;
let barcodeScanTimer = null;
let zxingReader = null;
let isStoppingBarcode = false;

function stopBarcodeScanner() {
  if (isStoppingBarcode) return;
  isStoppingBarcode = true;
  try {
    if (barcodeScanTimer) { clearInterval(barcodeScanTimer); barcodeScanTimer = null; }
    if (zxingReader) {
      try { zxingReader.reset(); } catch (_) {}
      zxingReader = null;
    }
    if (barcodeStream) {
      barcodeStream.getTracks().forEach(tr => { try { tr.stop(); } catch (_) {} });
      barcodeStream = null;
    }
  } finally {
    isStoppingBarcode = false;
  }
}
window.__appStopBarcode = stopBarcodeScanner;

function getStaffLimitByPlan(meta = {}) {
  if (typeof meta.staffLimit === "number") return meta.staffLimit;
  if (meta.plan === "scale" || meta.plan === "enterprise") return 9999;
  if (meta.plan === "growth" || meta.plan === "pro") return 15;
  return 5;
}

function getStaffCount() {
  return Object.values(state.members || {}).filter(m => m.role !== "owner").length;
}

function withTimeout(promise, ms = 25000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(t("timeoutError"))), ms))
  ]);
}

function formatErr(err, fallback = "حدث خطأ") {
  const code = err?.code ? `[${err.code}] ` : "";
  return `${code}${err?.message || fallback}`;
}

function t(key) {
  return (I18N[state.lang] && I18N[state.lang][key]) || I18N.en[key] || key;
}

function formatMoney(amount) {
  const code = (state.meta && state.meta.currency) || "USD";
  const curr = CURRENCIES.find(c => c.code === code) || { symbol: code, code };
  const num = Number(amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return state.lang === "ar" ? `${num} ${curr.symbol}` : `${curr.symbol}${num}`;
}

function showToast(msg, type = "info") {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  const colors = { success: "bg-emerald-600 text-white", error: "bg-rose-600 text-white", info: "bg-slate-900 text-white" };
  el.className = `${colors[type] || colors.info} px-4 py-3 rounded-2xl shadow-xl text-xs font-bold max-w-sm w-full text-center pointer-events-auto transition-all`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 300); }, 3600);
}
window.showToast = showToast;

function maybeNotify(title, body) {
  if (state.meta?.notificationsEnabled && "Notification" in window && Notification.permission === "granted") {
    try { new Notification(title, { body }); } catch (_) {}
  }
}

async function writeAuditLog(action, target, details = "") {
  if (!state.storeId) return;
  try {
    await push(ref(db, `commercial_stores/${state.storeId}/auditLogs`), {
      action, target, details, byUid: state.profile?.uid || "", byName: state.profile?.name || "", ts: Date.now()
    });
  } catch (_) {}
}

function setLoading(show, text = "") {
  const overlay = document.getElementById("loading-overlay");
  const label = document.getElementById("loading-text");
  if (text) label.textContent = text;
  overlay.classList.toggle("hidden", !show);
  overlay.classList.toggle("flex", show);
}
window.setLoading = setLoading;

let drawerCloseTimer = null;

function applyDrawerPosition(drawer, isOpen) {
  const isRtl = document.documentElement.dir === "rtl";
  drawer.style.left = isRtl ? "0" : "auto";
  drawer.style.right = isRtl ? "auto" : "0";
  drawer.style.transform = isOpen ? "translateX(0)" : (isRtl ? "translateX(-100%)" : "translateX(100%)");
}

function syncDrawerPermissions() {
  const ownerStore = isStoreOwner();
  const canLogs = can("canViewLogs");
  const canSettings = can("canManageSettings");
  const logsBtn = document.getElementById("drawer-logs-btn");
  const subsBtn = document.getElementById("drawer-subs-btn");
  const settingsBtn = document.getElementById("drawer-settings-btn");
  if (logsBtn) logsBtn.classList.toggle("hidden", !canLogs);
  if (subsBtn) subsBtn.classList.toggle("hidden", !ownerStore);
  if (settingsBtn) {
    settingsBtn.classList.remove("hidden");
    settingsBtn.classList.toggle("is-locked", !canSettings);
    settingsBtn.classList.toggle("bg-indigo-50", state.activeTab === "settings");
    settingsBtn.classList.toggle("text-indigo-700", state.activeTab === "settings");
  }
}

window.openDrawer = function() {
  clearTimeout(drawerCloseTimer);
  const backdrop = document.getElementById("drawer-backdrop");
  const drawer = document.getElementById("side-drawer");
  if (!backdrop || !drawer) return;

  const ownerStore = isStoreOwner();
  const mgrAccess = hasManagerAccess();
  syncDrawerPermissions();

  const roleLabel = ownerStore ? t("ownerRole") : (mgrAccess ? t("managerAccessRole") : t("staffRole"));
  const jobTitle = state.profile?.jobTitle ? ` • ${state.profile.jobTitle}` : "";
  document.getElementById("drawer-store-name").textContent = state.meta?.storeName || state.storeId;
  document.getElementById("drawer-user-info").textContent = `${state.profile?.name || ""} • ${roleLabel}${jobTitle}`;

  backdrop.classList.remove("hidden");
  drawer.classList.remove("hidden");
  applyDrawerPosition(drawer, false);
  requestAnimationFrame(() => applyDrawerPosition(drawer, true));
  lucide.createIcons();
};

window.closeDrawer = function() {
  const backdrop = document.getElementById("drawer-backdrop");
  const drawer = document.getElementById("side-drawer");
  if (!backdrop || !drawer) return;

  applyDrawerPosition(drawer, false);
  backdrop.classList.add("hidden");
  clearTimeout(drawerCloseTimer);
  drawerCloseTimer = setTimeout(() => {
    if (backdrop.classList.contains("hidden")) drawer.classList.add("hidden");
  }, 210);
};

window.openModal = function(title, htmlContent) {
  stopBarcodeScanner();
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = htmlContent;
  const backdrop = document.getElementById("modal-backdrop");
  backdrop.classList.remove("hidden");
  backdrop.classList.add("flex");
  lucide.createIcons();
};

window.closeModal = function() {
  stopBarcodeScanner();
  const backdrop = document.getElementById("modal-backdrop");
  backdrop.classList.add("hidden");
  backdrop.classList.remove("flex");
};

window.openLegalModal = function(type) {
  const isPrivacy = type === "privacy";
  openModal(
    isPrivacy ? t("privacyPolicy") : t("termsOfUse"),
    `<p class="text-xs leading-6 text-slate-600">${isPrivacy ? "البيانات محفوظة لكل متجر بشكل مستقل عبر Firebase." : "يرجى استخدام النظام بمسؤولية."}</p>`
  );
};

// ==================== MY INFO (PERMISSIONS) ====================
window.openMyInfoModal = function() {
  const canEditStore = can("canManageSettings");
  const curr = state.meta?.currency || "JOD";
  const displayEmail = auth.currentUser?.email || state.profile?.email || "";

  openModal("معلوماتي", `
    <form onsubmit="saveMyInfo(event)" class="space-y-3 text-xs">
      ${canEditStore ? `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
          <p class="font-extrabold text-slate-800">بيانات الشركة / المتجر</p>
          <div>
            <label class="block font-bold mb-1">اسم الشركة / المتجر</label>
            <input type="text" id="my-store-name" value="${(state.meta?.storeName || "").replace(/"/g, "&quot;")}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" />
          </div>
          <div>
            <label class="block font-bold mb-1">العملة</label>
            <select id="my-store-currency" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">
              ${CURRENCIES.map(c => `<option value="${c.code}" ${curr === c.code ? "selected" : ""}>${c.name}</option>`).join("")}
            </select>
          </div>
        </div>
      ` : `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-[11px]">
          <p class="font-extrabold text-slate-700">معلومات الحساب (للقراءة فقط)</p>
          <div class="flex justify-between"><span class="text-slate-500">الشركة / المتجر:</span><b class="text-slate-900">${state.meta?.storeName || state.storeId}</b></div>
          <div class="flex justify-between"><span class="text-slate-500">العملة:</span><b class="text-slate-900 font-mono">${curr}</b></div>
          <div class="flex justify-between"><span class="text-slate-500">الاسم:</span><b class="text-slate-900">${state.profile?.name || ""}</b></div>
          <div class="flex justify-between"><span class="text-slate-500">${t("jobTitleLabel")}:</span><b class="text-indigo-700">${state.profile?.jobTitle || t("staffRole")}</b></div>
        </div>
      `}

      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
        <p class="font-extrabold text-slate-800">${canEditStore ? "بياناتي الشخصية" : "بيانات الدخول"}</p>
        ${canEditStore ? `
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block font-bold mb-1">الاسم</label>
              <input type="text" id="my-name" value="${(state.profile?.name || "").replace(/"/g, "&quot;")}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" />
            </div>
            <div>
              <label class="block font-bold mb-1">${t("jobTitleLabel")}</label>
              <input type="text" id="my-job-title" value="${(state.profile?.jobTitle || "").replace(/"/g, "&quot;")}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" />
            </div>
          </div>
        ` : ""}
        <div>
          <label class="block font-bold mb-1">البريد الإلكتروني</label>
          <input type="email" id="my-email" value="${displayEmail.replace(/"/g, "&quot;")}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" dir="ltr" />
        </div>
      </div>

      <div class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2.5">
        <p class="font-extrabold text-amber-900">تغيير كلمة السر (اختياري)</p>
        <div>
          <label class="block font-bold mb-1">كلمة السر الحالية (مطلوبة عند تغيير البريد أو كلمة السر)</label>
          <input type="password" id="my-current-pass" placeholder="••••••••" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" />
        </div>
        <div>
          <label class="block font-bold mb-1">كلمة السر الجديدة (6 أحرف+)</label>
          <input type="password" id="my-new-pass" minlength="6" placeholder="اتركه فارغاً إذا لا تريد تغييره" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white" />
        </div>
      </div>

      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">حفظ التعديلات</button>
    </form>
  `);
};

window.saveMyInfo = async function(e) {
  e.preventDefault();
  const user = auth.currentUser;
  const uid = state.profile?.uid;
  if (!user || !uid) return;

  const canEditStore = can("canManageSettings");
  const newEmail = document.getElementById("my-email").value.trim();
  const currentPass = document.getElementById("my-current-pass").value;
  const newPass = document.getElementById("my-new-pass").value;

  const emailChanged = newEmail && newEmail !== (user.email || "");
  const passChanged = Boolean(newPass);

  if ((emailChanged || passChanged) && !currentPass) {
    return showToast("أدخل كلمة السر الحالية لتغيير البريد أو كلمة السر", "error");
  }

  setLoading(true, "جاري حفظ المعلومات...");
  try {
    if (emailChanged || passChanged) {
      const cred = EmailAuthProvider.credential(user.email, currentPass);
      await withTimeout(reauthenticateWithCredential(user, cred));
      if (emailChanged) await withTimeout(updateEmail(user, newEmail));
      if (passChanged) await withTimeout(updatePassword(user, newPass));
    }

    const memberUpdates = { email: newEmail };

    if (canEditStore) {
      const newStoreName = document.getElementById("my-store-name").value.trim();
      const newCurrency = document.getElementById("my-store-currency").value;
      const newName = document.getElementById("my-name").value.trim();
      const newJobTitle = document.getElementById("my-job-title").value.trim();

      await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), {
        storeName: newStoreName,
        currency: newCurrency,
        updatedAt: Date.now()
      }));

      memberUpdates.name = newName;
      memberUpdates.jobTitle = newJobTitle;
    }

    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), memberUpdates));
    await writeAuditLog("profile_update", state.profile?.name || uid, canEditStore ? "تحديث بيانات المتجر والحساب" : "تحديث البريد/كلمة السر");

    closeModal();
    showToast("تم تحديث المعلومات بنجاح", "success");
  } catch (err) {
    showToast(formatErr(err), "error");
  } finally {
    setLoading(false);
  }
};

window.setLanguage = function(lang) {
  state.lang = lang;
  localStorage.setItem("almudeer_lang", lang);
  const isAr = lang === "ar";
  document.documentElement.lang = lang;
  document.documentElement.dir = isAr ? "rtl" : "ltr";
  document.body.classList.toggle("font-ar", isAr);
  document.body.classList.toggle("font-en", !isAr);

  shiftStripScrollLeft = 0;

  const drawer = document.getElementById("side-drawer");
  if (drawer) {
    const isOpen = !document.getElementById("drawer-backdrop").classList.contains("hidden");
    applyDrawerPosition(drawer, isOpen);
  }

  const appName = t("appName");
  const iconChar = t("iconChar");
  document.getElementById("page-title").textContent = appName;
  document.getElementById("apple-app-title").setAttribute("content", appName);
  document.getElementById("brand-name-auth").textContent = appName;
  document.getElementById("brand-sub-auth").textContent = t("appSub");
  document.getElementById("brand-badge-auth").textContent = iconChar;
  document.getElementById("brand-badge-app").textContent = iconChar;
  document.getElementById("lang-select-auth").value = lang;
  document.getElementById("lang-select-app").value = lang;

  document.querySelectorAll("[data-i18n]").forEach(el => {
    el.textContent = t(el.getAttribute("data-i18n"));
  });
  if (state.profile) renderApp();
};

window.switchAuthTab = function(tab) {
  const isLogin = tab === "login";
  document.getElementById("login-form").classList.toggle("hidden", !isLogin);
  document.getElementById("register-form").classList.toggle("hidden", isLogin);
  document.getElementById("tab-login-btn").className = isLogin ? "py-2.5 text-xs font-bold rounded-xl bg-white text-indigo-600 shadow-sm transition" : "py-2.5 text-xs font-bold rounded-xl text-slate-600 transition";
  document.getElementById("tab-register-btn").className = !isLogin ? "py-2.5 text-xs font-bold rounded-xl bg-white text-indigo-600 shadow-sm transition" : "py-2.5 text-xs font-bold rounded-xl text-slate-600 transition";
};

function populateCurrencies() {
  document.getElementById("reg-currency").innerHTML = CURRENCIES.map(c => `<option value="${c.code}">${c.code} (${c.symbol})</option>`).join("");
}

function generateStoreId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
  return `ST-${code}`;
}

window.handleCreateStore = async function(e) {
  e.preventDefault();
  const storeName = document.getElementById("reg-store-name").value.trim();
  const ownerName = document.getElementById("reg-owner-name").value.trim();
  const currency = document.getElementById("reg-currency").value;
  const email = document.getElementById("reg-email").value.trim();
  const password = document.getElementById("reg-password").value;
  setLoading(true, "جاري إنشاء المتجر...");
  try {
    const cred = await withTimeout(createUserWithEmailAndPassword(auth, email, password), 25000);
    const uid = cred.user.uid;
    const storeId = generateStoreId();
    const now = Date.now();
    await withTimeout(set(ref(db, `commercial_stores/${storeId}/members/${uid}`), {
      uid, name: ownerName, jobTitle: t("ownerRole"), email, role: "owner", status: "active",
      canAccessInventory: true, permissions: buildPermissionsPreset("full_manager", true),
      shiftStart: "09:00", graceMinutes: 10, createdAt: now
    }), 25000);
    await withTimeout(set(ref(db, `commercial_stores/${storeId}/meta`), {
      storeId, storeName, currency, ownerUid: uid, plan: "trial", staffLimit: 5, billingStatus: "trialing", trialEndsAt: now + 14 * 86400000, createdAt: now
    }), 25000);
    localStorage.setItem("almudeer_store_id", storeId);
    state.storeId = storeId;
    await bootWorkspace(uid, storeId);
  } catch (err) {
    showToast(formatErr(err), "error");
  } finally {
    setLoading(false);
  }
};

window.handleLogin = async function(e) {
  e.preventDefault();
  const storeId = document.getElementById("login-store-id").value.trim().toUpperCase();
  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value.trim();
  setLoading(true, "جاري التحقق من الحساب...");
  try {
    const cred = await withTimeout(signInWithEmailAndPassword(auth, email, password), 25000);
    localStorage.setItem("almudeer_store_id", storeId);
    state.storeId = storeId;
    setLoading(true, "جاري تحميل بيانات المتجر...");
    await bootWorkspace(cred.user.uid, storeId);
  } catch (err) {
    showToast(formatErr(err, "فشل الدخول"), "error");
  } finally {
    setLoading(false);
  }
};

function detachListeners() {
  state.listeners.forEach(r => off(r));
  state.listeners = [];
}

async function bootWorkspace(uid, storeId) {
  detachListeners();
  const memberSnap = await withTimeout(
    get(ref(db, `commercial_stores/${storeId}/members/${uid}`)),
    25000
  );
  if (!memberSnap.exists()) {
    await signOut(auth);
    throw new Error("هذا الحساب غير مسجل في هذا المتجر");
  }
  const metaSnap = await withTimeout(
    get(ref(db, `commercial_stores/${storeId}/meta`)),
    25000
  );
  state.profile = memberSnap.val();
  state.meta = metaSnap.val() || { storeName: storeId, currency: "USD", plan: "trial", staffLimit: 5 };
  const mgrMode = hasManagerAccess();
  state.activeTab = mgrMode ? "overview" : "shift";

  const fullRenderPaths = ["inventory"];
  if (can("canViewLogs")) fullRenderPaths.push("logs", "auditLogs");
  fullRenderPaths.forEach(p => {
    const r = ref(db, `commercial_stores/${storeId}/${p}`);
    onValue(r, snap => { state[p] = snap.val() || {}; renderApp(); });
    state.listeners.push(r);
  });

  const taskRef = ref(db, `commercial_stores/${storeId}/tasks`);
  onValue(taskRef, snap => {
    state.tasks = snap.val() || {};
    if (!document.getElementById("tasks-host")) renderApp();
    else syncTasksSectionUI();
  });
  state.listeners.push(taskRef);

  const leaveRef = ref(db, `commercial_stores/${storeId}/leaveRequests`);
  onValue(leaveRef, snap => {
    state.leaveRequests = snap.val() || {};
    if (!(can("canViewTimesheets") ? document.getElementById("owner-leave-host") : document.getElementById("employee-leave-host"))) renderApp();
    else syncLeaveSectionUI();
  });
  state.listeners.push(leaveRef);

  const metaRef = ref(db, `commercial_stores/${storeId}/meta`);
  onValue(metaRef, snap => {
    if (snap.exists()) {
      state.meta = { ...(state.meta || {}), ...snap.val() };
      renderApp();
    }
  });
  state.listeners.push(metaRef);

  const selfRef = ref(db, `commercial_stores/${storeId}/members/${uid}`);
  onValue(selfRef, snap => {
    if (snap.exists()) {
      state.profile = snap.val();
      if (isStoreOwner() && state.activeTab === "shift") state.activeTab = "overview";
      if (!isStoreOwner() && state.activeTab === "subscriptions") state.activeTab = hasManagerAccess() ? "overview" : "shift";
      if (!can("canViewLogs") && state.activeTab === "logs") state.activeTab = hasManagerAccess() ? "overview" : "shift";
      if (!can("canViewTimesheets") && state.activeTab === "timesheets") state.activeTab = isStoreOwner() ? "overview" : "shift";
      if (!hasInventoryAccess() && state.activeTab === "inventory") state.activeTab = hasManagerAccess() ? "overview" : "shift";
      renderApp();
      syncLeaveSectionUI();
    }
  });
  state.listeners.push(selfRef);

  if (can("canManageStaff") || can("canViewTimesheets") || can("canViewPayroll")) {
    const membersRef = ref(db, `commercial_stores/${storeId}/members`);
    onValue(membersRef, snap => { state.members = snap.val() || {}; renderApp(); });
    state.listeners.push(membersRef);
  }

  if (can("canViewTimesheets") || can("canViewPayroll")) {
    const attRef = ref(db, `commercial_stores/${storeId}/attendance`);
    onValue(attRef, snap => { state.attendance = snap.val() || {}; renderApp(); });
    state.listeners.push(attRef);
  } else {
    const myAttRef = ref(db, `commercial_stores/${storeId}/attendance/${uid}`);
    onValue(myAttRef, snap => {
      state.attendance = { [uid]: snap.val() || {} };
      if (state.activeTab === "shift" && document.getElementById("shift-live-timer")) {
        syncShiftTimerOnly();
      } else {
        renderApp();
      }
    });
    state.listeners.push(myAttRef);
  }

  document.getElementById("auth-screen").classList.add("hidden");
  document.getElementById("app-shell").classList.remove("hidden");
  renderApp();
}

window.handleLogout = async function() {
  stopBarcodeScanner();
  detachListeners();
  await signOut(auth);
  state.profile = null;
  document.getElementById("app-shell").classList.add("hidden");
  document.getElementById("auth-screen").classList.remove("hidden");
};

window.copyStoreId = function() {
  navigator.clipboard?.writeText(state.storeId);
  showToast(`${state.storeId} — ${t("copiedStoreId")}`, "success");
};

window.switchTab = function(tab) {
  if (tab === "shift" && isStoreOwner()) {
    state.activeTab = "overview";
    renderApp();
    return;
  }
  if (tab === "subscriptions" && !isStoreOwner()) {
    showToast("إدارة الاشتراكات مخصصة لمالك المتجر فقط", "error");
    return;
  }
  if (tab === "logs" && !can("canViewLogs")) {
    showToast("لا تملك صلاحية عرض الحركات", "error");
    return;
  }
  if (tab === "timesheets" && !can("canViewTimesheets")) {
    showToast("لا تملك صلاحية عرض التايم شيت", "error");
    return;
  }
  if (tab === "staff" && !can("canManageStaff") && !can("canViewPayroll")) {
    showToast("لا تملك صلاحية إدارة الموظفين", "error");
    return;
  }
  if (tab === "inventory" && !hasInventoryAccess()) {
    showToast("صلاحية الدخول للمخزون غير مفعّلة لحسابك", "error");
    return;
  }
  state.activeTab = tab;
  renderApp();
};

// ==================== PERMISSIONS UI HELPERS ====================
function renderPermissionsEditorHtml(prefix = "staff", currentPerms = {}) {
  const p = { ...buildPermissionsPreset("basic", false), ...(currentPerms || {}) };
  const labels = [
    { key: "fullManagerView", title: "وصول كامل مثل المدير", desc: "يرى كل شيء يراه المدير (الرئيسية، المخزون، التايم شيت، الموظفون، الحركات)" },
    { key: "canViewTimesheets", title: "عرض التايم شيت وطلبات العطل", desc: "مراجعة دوام الموظفين والرزنامة الشهرية" },
    { key: "canEditAttendance", title: "تعديل وإضافة حركات الدوام", desc: "إضافة/تعديل/حذف أوقات الدخول والبريك والخروج" },
    { key: "canManageStaff", title: "إدارة الموظفين وصلاحياتهم", desc: "إضافة موظف وتعديل بياناته" },
    { key: "canViewPayroll", title: "حساب وتصدير الرواتب", desc: "عرض الأجور وحساب الراتب وتصدير CSV" },
    { key: "canViewLogs", title: "عرض الحركات وسجل التدقيق", desc: "الاطلاع على سجل المخزون والعمليات" },
    { key: "canManageSettings", title: "إدارة إعدادات المتجر وGPS", desc: "تعديل اسم المتجر والعملة والنسخ الاحتياطي" },
    { key: "canManageInventory", title: "إدارة وتعديل المخزون", desc: "إضافة/تعديل/حذف الأصناف والجرد" }
  ];
  return `
    <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <p class="font-extrabold text-slate-800">مستوى الصلاحيات</p>
        <div class="flex items-center gap-1">
          <button type="button" onclick="applyPermPreset('${prefix}', 'basic')" class="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold hover:bg-slate-100">صلاحيات أقل</button>
          <button type="button" onclick="applyPermPreset('${prefix}', 'supervisor')" class="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-bold hover:bg-indigo-100">مشرف</button>
          <button type="button" onclick="applyPermPreset('${prefix}', 'full_manager')" class="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold hover:bg-slate-800">كامل مثل المدير</button>
        </div>
      </div>
      <div class="space-y-1.5">
        ${labels.map(item => `
          <label class="flex items-start justify-between gap-2.5 p-2 rounded-xl bg-white border border-slate-200/80 cursor-pointer">
            <div class="min-w-0">
              <p class="font-bold text-slate-900">${item.title}</p>
              <p class="text-[10px] text-slate-500">${item.desc}</p>
            </div>
            <input type="checkbox" id="${prefix}-perm-${item.key}" ${p[item.key] ? "checked" : ""} onchange="onPermCheckboxChange('${prefix}', '${item.key}')" class="w-4 h-4 accent-indigo-600 mt-0.5 shrink-0" />
          </label>
        `).join("")}
      </div>
    </div>
  `;
}

window.applyPermPreset = function(prefix, preset) {
  const p = buildPermissionsPreset(preset, preset !== "basic");
  PERMISSION_KEYS.forEach(k => {
    const el = document.getElementById(`${prefix}-perm-${k}`);
    if (el) el.checked = Boolean(p[k]);
  });
  const invEl = document.getElementById(`${prefix}-can-inv`);
  if (invEl) invEl.checked = Boolean(p.canManageInventory);
};

window.onPermCheckboxChange = function(prefix, key) {
  if (key === "fullManagerView") {
    const fullEl = document.getElementById(`${prefix}-perm-fullManagerView`);
    if (fullEl?.checked) applyPermPreset(prefix, "full_manager");
  }
  if (key === "canManageInventory") {
    const invPerm = document.getElementById(`${prefix}-perm-canManageInventory`);
    const invFlag = document.getElementById(`${prefix}-can-inv`);
    if (invPerm && invFlag) invFlag.checked = invPerm.checked;
  }
};

function readPermissionsFromEditor(prefix = "staff") {
  const perms = {};
  PERMISSION_KEYS.forEach(k => {
    perms[k] = Boolean(document.getElementById(`${prefix}-perm-${k}`)?.checked);
  });
  if (perms.fullManagerView) {
    PERMISSION_KEYS.forEach(k => { perms[k] = true; });
  }
  return perms;
}

// ==================== LATE / EARLY CHECK-IN ALERTS ====================
function evaluatePunctuality(member, firstInTs, dateKey) {
  if (!firstInTs) return { status: "none", diffMin: 0, label: "" };
  const shiftStart = member?.shiftStart || "09:00";
  const graceMin = Number(member?.graceMinutes ?? 10);
  const [hh, mm] = String(shiftStart).split(":").map(Number);
  if (isNaN(hh) || isNaN(mm)) return { status: "none", diffMin: 0, label: "" };
  const [y, m, d] = String(dateKey).split("-").map(Number);
  const expectedMs = new Date(y, (m || 1) - 1, d || 1, hh, mm, 0, 0).getTime();
  const diffMin = Math.round((firstInTs - expectedMs) / 60000);
  if (diffMin > graceMin) return { status: "late", diffMin, label: `متأخر ${diffMin} د` };
  if (diffMin < -graceMin) return { status: "early", diffMin: Math.abs(diffMin), label: `مبكر ${Math.abs(diffMin)} د` };
  return { status: "ontime", diffMin, label: "بالوقت" };
}

// ==================== PER-STAFF SALARY CALCULATOR ====================
window.openStaffSalaryCalcModal = function(uid, memberName = "") {
  if (!can("canViewPayroll")) return showToast("لا تملك صلاحية حساب الرواتب", "error");
  const member = state.members?.[uid];
  if (!member || member.role === "owner") return;
  const { start, end } = getDefaultPayrollRange();
  const displayName = memberName || member.name || uid;
  openModal(`حساب راتب — ${displayName}`, `
    <div class="space-y-3 text-xs">
      <div class="grid grid-cols-2 gap-2.5">
        <div><label class="block font-bold mb-1">من تاريخ</label><input type="date" id="sal-start" value="${start}" onchange="recalcStaffSalaryUI('${uid}')" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
        <div><label class="block font-bold mb-1">إلى تاريخ</label><input type="date" id="sal-end" value="${end}" onchange="recalcStaffSalaryUI('${uid}')" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
      </div>
      <div class="grid grid-cols-2 gap-2.5">
        <div><label class="block font-bold mb-1">نوع الأجر</label>
          <select id="sal-type" onchange="recalcStaffSalaryUI('${uid}')" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">
            <option value="hourly" ${(member.payType || "monthly") === "hourly" ? "selected" : ""}>بالساعة</option>
            <option value="monthly" ${(member.payType || "monthly") === "monthly" ? "selected" : ""}>شهري</option>
            <option value="weekly" ${(member.payType || "monthly") === "weekly" ? "selected" : ""}>أسبوعي</option>
          </select>
        </div>
        <div><label class="block font-bold mb-1">قيمة الأجر</label><input type="number" step="0.01" id="sal-rate" value="${Number(member.payRate || 0)}" oninput="recalcStaffSalaryUI('${uid}')" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
      </div>
      <div>
        <label class="block font-bold mb-1">معامل الإضافي (يوم عمل 8 ساعات)</label>
        <select id="sal-mult" onchange="recalcStaffSalaryUI('${uid}')" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">
          <option value="1">1x</option>
          <option value="1.25">1.25x</option>
          <option value="1.5" selected>1.5x</option>
          <option value="2">2x</option>
        </select>
      </div>
      <div id="sal-result-box" class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 font-mono space-y-1.5"></div>
      <button type="button" onclick="saveStaffSalaryCalcLog('${uid}', '${displayName.replace(/'/g, "\\'")}')" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">اعتماد وتسجيل في السجل</button>
    </div>
  `);
  recalcStaffSalaryUI(uid);
};

window.recalcStaffSalaryUI = function(uid) {
  const member = state.members?.[uid];
  const box = document.getElementById("sal-result-box");
  if (!member || !box) return;
  const s = document.getElementById("sal-start")?.value;
  const e = document.getElementById("sal-end")?.value;
  const startMs = new Date(`${s}T00:00:00`).getTime();
  const endMs = new Date(`${e}T23:59:59.999`).getTime();
  const mult = Number(document.getElementById("sal-mult")?.value || 1.5);
  const tempMember = {
    ...member,
    payType: document.getElementById("sal-type")?.value || member.payType || "monthly",
    payRate: Number(document.getElementById("sal-rate")?.value || 0)
  };
  const calc = calcMemberPayrollForRange(tempMember, state.attendance?.[uid] || {}, startMs, endMs, mult);
  box.innerHTML = `
    <div class="flex justify-between"><span>ساعات العمل الصافية:</span><b>${calc.workedHours}h</b></div>
    <div class="flex justify-between"><span>أساسي / إضافي:</span><b>${calc.regularHours}h / ${calc.overtimeHours}h</b></div>
    <div class="flex justify-between"><span>الأجر الأساسي:</span><b>${formatMoney(calc.basePay)}</b></div>
    <div class="flex justify-between"><span>أجر الإضافي (${mult}x):</span><b>${formatMoney(calc.overtimePay)}</b></div>
    <div class="flex justify-between pt-1.5 border-t border-slate-200 text-emerald-700 text-sm"><span>الإجمالي:</span><b>${formatMoney(calc.totalPay)}</b></div>
  `;
};

window.saveStaffSalaryCalcLog = async function(uid, displayName) {
  const member = state.members?.[uid];
  if (!member || member.role === "owner" || !can("canViewPayroll")) return;
  const s = document.getElementById("sal-start")?.value;
  const e = document.getElementById("sal-end")?.value;
  const startMs = new Date(`${s}T00:00:00`).getTime();
  const endMs = new Date(`${e}T23:59:59.999`).getTime();
  const mult = Number(document.getElementById("sal-mult")?.value || 1.5);
  const payType = document.getElementById("sal-type")?.value || member.payType || "monthly";
  const payRate = Number(document.getElementById("sal-rate")?.value || 0);
  const calc = calcMemberPayrollForRange({ ...member, payType, payRate }, state.attendance?.[uid] || {}, startMs, endMs, mult);
  setLoading(true);
  try {
    await update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), { payType, payRate });
    await push(ref(db, `commercial_stores/${state.storeId}/logs`), {
      type: "salary_calc", itemName: displayName, user: state.profile?.name || "",
      note: `راتب (${s} → ${e}) • ${calc.totalPay} ${state.meta?.currency || ""} (${mult}x)`, ts: Date.now()
    });
    await writeAuditLog("salary_calc", displayName, `${calc.totalPay} ${state.meta?.currency || ""}`);
    closeModal();
    showToast("تم اعتماد وحفظ حساب الراتب", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

// ==================== INDEPENDENT LIVE SYNC HELPERS ====================
function getShiftTimerSnapshot() {
  const uid = state.profile?.uid;
  if (!uid) return { text: "00:00:00", mode: "متوقف (00:00:00)", status: "off" };
  const att = state.attendance[uid] || {};
  const grouped = groupEntriesByDate(att);
  const now = Date.now();
  const todayKey = getDateKeyFromTs(now);
  const activeDate = state.selectedShiftDate || todayKey;
  const dayEntries = grouped[activeDate] || [];
  const daySum = computeDaySummary(dayEntries);

  let displayTimerSec = daySum.netWorkedSec;
  let timerModeLabel = "إجمالي ساعات اليوم (بدون خصم بريك)";
  if (activeDate === todayKey) {
    if (att.status === "off") {
      displayTimerSec = 0;
      timerModeLabel = "متوقف (00:00:00)";
    } else if (att.status === "break") {
      const bStart = Number(att.breakCycleResetAt || att.currentBreakStart || daySum.breakStart || now);
      displayTimerSec = Math.max(0, Math.floor((now - bStart) / 1000));
      timerModeLabel = "عداد البريك الحالي";
    } else {
      const cycleEntries = dayEntries.filter(e => e.ts >= Number(att.cycleResetAt || 0));
      const cycleSum = computeDaySummary(cycleEntries);
      displayTimerSec = cycleSum.grossWorkedSec;
      timerModeLabel = "عداد جلسة العمل الحالية";
    }
  }
  return { text: formatHMS(displayTimerSec), mode: timerModeLabel, status: att.status || "off" };
}

function syncShiftTimerOnly() {
  const timerEl = document.getElementById("shift-live-timer");
  const modeEl = document.getElementById("shift-timer-mode");
  if (!timerEl || !state.profile) return;
  const snap = getShiftTimerSnapshot();
  timerEl.textContent = snap.text;
  timerEl.className = `text-3xl font-extrabold font-mono ${snap.status === "break" ? "text-amber-600" : "text-slate-900"}`;
  if (modeEl) modeEl.textContent = snap.mode;
}

function syncTasksSectionUI() {
  const host = document.getElementById("tasks-host");
  if (!host || !state.profile) return;
  host.innerHTML = renderTasksSection(hasManagerAccess());
  lucide.createIcons();
}

function syncLeaveSectionUI() {
  if (!state.profile) return;
  const ownerHost = document.getElementById("owner-leave-host");
  if (ownerHost && can("canViewTimesheets")) {
    ownerHost.innerHTML = renderOwnerLeaveRequestsSection();
    lucide.createIcons();
  }
  const empHost = document.getElementById("employee-leave-host");
  if (empHost && !hasManagerAccess()) {
    empHost.innerHTML = renderEmployeeLeaveCard(state.profile);
    lucide.createIcons();
  }
}

// ==================== LEAVE BALANCE & REQUESTS ====================
function getLeaveInfo(member = {}) {
  const lc = member.leaveConfig || {};
  const mode = lc.mode || "monthly";
  const monthlyAllowance = Number(lc.monthlyAllowance ?? 0);
  const monthlyUsed = Number(lc.monthlyUsed ?? 0);
  const annualAllowance = Number(lc.annualAllowance ?? 0);
  const annualUsed = Number(lc.annualUsed ?? 0);
  const allowance = mode === "annual" ? annualAllowance : monthlyAllowance;
  const used = mode === "annual" ? annualUsed : monthlyUsed;
  return {
    mode, monthlyAllowance, monthlyUsed, annualAllowance, annualUsed,
    allowance, used, remaining: Math.max(0, allowance - used)
  };
}

function renderEmployeeLeaveCard(member = {}) {
  const info = getLeaveInfo(member);
  const modeLabel = info.mode === "annual" ? "عطل سنوية" : "عطل شهرية";
  const myReqs = Object.entries(state.leaveRequests || {})
    .map(([id, v]) => ({ id, ...v }))
    .filter(r => r.uid === member.uid)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  return `
    <div class="bg-white rounded-3xl p-4 border border-slate-100 shadow-sm space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h3 class="text-xs font-extrabold text-slate-900">رصيد العطل (${modeLabel})</h3>
          <p class="text-[11px] text-slate-500 mt-0.5">المتبقي: <b class="text-indigo-700">${info.remaining}</b> من <b>${info.allowance}</b> يوم (مستخدم: ${info.used})</p>
        </div>
        <button type="button" onclick="openLeaveRequestModal()" class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0">طلب عطلة</button>
      </div>
      ${myReqs.length > 0 ? `
        <div class="space-y-1.5 pt-2 border-t border-slate-100">
          ${myReqs.slice(0, 5).map(r => {
            const badge = r.status === "approved"
              ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">مقبولة</span>`
              : r.status === "rejected"
              ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">مرفوضة</span>`
              : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">قيد الانتظار</span>`;
            return `
              <div class="p-2.5 rounded-xl bg-slate-50 flex items-center justify-between gap-2 text-[11px]">
                <div class="min-w-0">
                  <span class="font-mono font-bold text-slate-800" dir="ltr">${r.fromDate} → ${r.toDate}</span>
                  <span class="text-slate-500 ms-1">(${r.days} يوم)</span>
                  ${r.reason ? `<p class="text-[10px] text-slate-400 truncate">${r.reason}</p>` : ""}
                </div>
                ${badge}
              </div>
            `;
          }).join("")}
        </div>
      ` : ""}
    </div>
  `;
}

window.openLeaveRequestModal = function() {
  const today = new Date().toISOString().slice(0, 10);
  openModal("طلب عطلة", `
    <form onsubmit="submitLeaveRequest(event)" class="space-y-3 text-xs">
      <div class="grid grid-cols-2 gap-2.5">
        <div><label class="block font-bold mb-1">من تاريخ</label><input type="date" id="leave-from" value="${today}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
        <div><label class="block font-bold mb-1">إلى تاريخ</label><input type="date" id="leave-to" value="${today}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
      </div>
      <div><label class="block font-bold mb-1">عدد الأيام</label><input type="number" step="0.5" min="0.5" id="leave-days" value="1" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
      <div><label class="block font-bold mb-1">السبب</label><input type="text" id="leave-reason" placeholder="ظرف عائلي / راحة..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-extrabold text-sm">إرسال الطلب</button>
    </form>
  `);
};

window.submitLeaveRequest = async function(e) {
  e.preventDefault();
  const uid = state.profile?.uid;
  if (!uid) return;
  const info = getLeaveInfo(state.profile);
  const days = Number(document.getElementById("leave-days").value || 0);
  setLoading(true);
  try {
    await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/leaveRequests`), {
      uid, memberName: state.profile.name || "", mode: info.mode, days,
      fromDate: document.getElementById("leave-from").value,
      toDate: document.getElementById("leave-to").value,
      reason: document.getElementById("leave-reason").value.trim(),
      status: "pending", createdAt: Date.now()
    }));
    closeModal();
    showToast("تم إرسال طلب العطلة للإدارة", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.reviewLeaveRequest = async function(reqId, approve) {
  if (!can("canViewTimesheets")) return;
  const reqObj = state.leaveRequests?.[reqId];
  if (!reqObj || reqObj.status !== "pending") return;
  const member = state.members?.[reqObj.uid] || {};
  const info = getLeaveInfo(member);
  const days = Number(reqObj.days || 0);

  setLoading(true);
  try {
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/leaveRequests/${reqId}`), {
      status: approve ? "approved" : "rejected", reviewedBy: state.profile.name, reviewedAt: Date.now()
    }));

    if (approve) {
      const nextConfig = {
        mode: info.mode, monthlyAllowance: info.monthlyAllowance, annualAllowance: info.annualAllowance,
        monthlyUsed: reqObj.mode === "monthly" ? info.monthlyUsed + days : info.monthlyUsed,
        annualUsed: reqObj.mode === "annual" ? info.annualUsed + days : info.annualUsed
      };
      await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${reqObj.uid}`), { leaveConfig: nextConfig }));
    }
    await writeAuditLog(approve ? "leave_approved" : "leave_rejected", reqObj.memberName || reqObj.uid, `${days} يوم`);
    showToast(approve ? "تم اعتماد العطلة وخصم الرصيد" : "تم رفض طلب العطلة", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

function renderOwnerLeaveRequestsSection() {
  const reqs = Object.entries(state.leaveRequests || {})
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => (a.status === "pending" ? -1 : 1) - (b.status === "pending" ? -1 : 1) || (b.createdAt || 0) - (a.createdAt || 0));
  const pendingCount = reqs.filter(r => r.status === "pending").length;

  return `
    <div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-2.5">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <h3 class="font-extrabold text-xs text-slate-800">طلبات العطل (${reqs.length})</h3>
          ${pendingCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${pendingCount} بانتظار المراجعة</span>` : ""}
        </div>
      </div>
      ${reqs.length === 0 ? `<p class="text-xs text-slate-400 text-center py-3">لا توجد طلبات عطل حالياً</p>` : reqs.map(r => {
        const name = r.memberName || state.members?.[r.uid]?.name || "موظف";
        const modeLabel = r.mode === "annual" ? "سنوية" : "شهرية";
        const badge = r.status === "approved"
          ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">مقبولة</span>`
          : r.status === "rejected"
          ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">مرفوضة</span>`
          : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">قيد الانتظار</span>`;
        return `
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-2 text-xs">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-bold text-slate-900">${name} <span class="text-[10px] font-normal text-slate-500">• ${r.days} يوم (${modeLabel})</span></p>
                <p class="text-[11px] font-mono text-slate-500 mt-0.5" dir="ltr">${r.fromDate} → ${r.toDate}</p>
                ${r.reason ? `<p class="text-[11px] text-slate-600 mt-0.5">${r.reason}</p>` : ""}
              </div>
              ${badge}
            </div>
            ${r.status === "pending" ? `
              <div class="flex gap-2 pt-1">
                <button type="button" onclick="reviewLeaveRequest('${r.id}', true)" class="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]">اعتماد وخصم الرصيد</button>
                <button type="button" onclick="reviewLeaveRequest('${r.id}', false)" class="px-4 py-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 font-bold text-[11px]">رفض</button>
              </div>
            ` : ""}
          </div>
        `;
      }).join("")}
    </div>
  `;
}

// ==================== GPS GEO-FENCE ====================
function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getCurrentCoords(timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("الجهاز لا يدعم GPS"));
    navigator.geolocation.getCurrentPosition(
      pos => resolve(pos.coords),
      () => reject(new Error("يرجى تفعيل صلاحية الموقع (GPS) لتسجيل الدخول")),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
    );
  });
}

window.openGeoFenceModal = function() {
  if (!can("canManageSettings")) return showToast("لا تملك صلاحية تعديل موقع GPS", "error");
  const geo = state.meta?.geoFence || {};
  openModal("تحديد موقع GPS للدوام", `
    <form onsubmit="saveGeoFenceSettings(event)" class="space-y-3 text-xs">
      <label class="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 font-bold">
        <span>تفعيل شرط الموقع للـ Clock In</span>
        <input type="checkbox" id="geo-enabled" ${geo.enabled ? "checked" : ""} class="w-4 h-4 accent-indigo-600" />
      </label>
      <div class="grid grid-cols-2 gap-2.5">
        <div><label class="block font-bold mb-1">Latitude</label><input type="number" step="any" id="geo-lat" value="${geo.lat ?? ""}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
        <div><label class="block font-bold mb-1">Longitude</label><input type="number" step="any" id="geo-lng" value="${geo.lng ?? ""}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
      </div>
      <div><label class="block font-bold mb-1">نطاق السماح (بالمتر)</label><input type="number" min="10" max="2000" id="geo-radius" value="${geo.radiusMeters ?? 100}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
      <button type="button" onclick="fillCurrentLocationToGeoModal()" class="w-full py-2.5 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold">التقاط موقعي الحالي الآن</button>
      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">حفظ الموقع</button>
    </form>
  `);
};

window.fillCurrentLocationToGeoModal = function() {
  if (!navigator.geolocation) return showToast("GPS غير مدعوم على هذا الجهاز", "error");
  navigator.geolocation.getCurrentPosition(
    pos => {
      document.getElementById("geo-lat").value = pos.coords.latitude.toFixed(6);
      document.getElementById("geo-lng").value = pos.coords.longitude.toFixed(6);
      showToast("تم التقاط الإحداثيات", "success");
    },
    () => showToast("تعذر قراءة الموقع، تأكد من صلاحية GPS", "error"),
    { enableHighAccuracy: true, timeout: 10000 }
  );
};

window.saveGeoFenceSettings = async function(e) {
  e.preventDefault();
  if (!can("canManageSettings")) return;
  const geoFence = {
    enabled: Boolean(document.getElementById("geo-enabled")?.checked),
    lat: Number(document.getElementById("geo-lat")?.value),
    lng: Number(document.getElementById("geo-lng")?.value),
    radiusMeters: Math.max(10, Number(document.getElementById("geo-radius")?.value || 100))
  };
  setLoading(true);
  try {
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), { geoFence, updatedAt: Date.now() }));
    await writeAuditLog("geofence_update", state.storeId, geoFence.enabled ? `مفعّل (${geoFence.radiusMeters}m)` : "معطّل");
    closeModal(); showToast("تم حفظ إعدادات GPS للمتجر", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

// ==================== ATTENDANCE, CALENDAR, BREAK TIMER & TIMESHEETS ====================
function formatTimeAMPM(ms) {
  if (!ms) return "—";
  const d = new Date(Number(ms));
  return isNaN(d.getTime()) ? "—" : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase();
}
function formatTime24(ms) {
  if (!ms) return "—";
  const d = new Date(Number(ms));
  if (isNaN(d.getTime())) return "—";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function formatHM(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}
function formatHMS(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
function toDatetimeLocalValue(ms) {
  const d = new Date(Number(ms || Date.now()));
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function getDateKeyFromTs(ms) {
  const d = new Date(Number(ms || Date.now()));
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function getLastNDaysKeys(days = 7) {
  const out = [];
  const base = new Date();
  base.setHours(12, 0, 0, 0);
  for (let i = 0; i < days; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    const p = n => String(n).padStart(2, "0");
    out.push(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
  }
  return out;
}

function getMonthCalendarCells(yearMonth) {
  const [yStr, mStr] = String(yearMonth || "").split("-");
  const year = Number(yStr) || new Date().getFullYear();
  const monthIdx = (Number(mStr) || (new Date().getMonth() + 1)) - 1;
  const firstDay = new Date(year, monthIdx, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const p = n => String(n).padStart(2, "0");
  const cells = [];

  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ day, key: `${year}-${p(monthIdx + 1)}-${p(day)}` });
  }
  return cells;
}

function getWeekDaysForDate(dateStr) {
  const base = new Date(`${dateStr}T12:00:00`);
  const day = base.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const monday = new Date(base);
  monday.setDate(base.getDate() + diffToMon);
  const labels = ["M", "T", "W", "T", "F", "S", "S"];
  return labels.map((lbl, idx) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    const p = n => String(n).padStart(2, "0");
    const key = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    return { key, label: lbl, dayNum: d.getDate() };
  });
}

function groupEntriesByDate(att = {}) {
  const entries = Object.entries(att.entries || {})
    .map(([id, v]) => ({ id, ...v, ts: Number(v.ts || 0) }))
    .filter(e => e.ts > 0)
    .sort((a, b) => a.ts - b.ts);

  const grouped = {};
  for (const e of entries) {
    const key = getDateKeyFromTs(e.ts);
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(e);
  }
  return grouped;
}

function computeDaySummary(entries = []) {
  const sorted = [...entries].sort((a, b) => Number(a.ts) - Number(b.ts));
  let grossWorkedSec = 0, breakSec = 0, workStart = null, breakStart = null, status = "off";
  const breaksList = [];

  for (const e of sorted) {
    if (e.type === "in") {
      if (breakStart !== null) {
        breakSec += Math.max(0, Math.floor((e.ts - breakStart) / 1000));
        breaksList[breaksList.length - 1].end = e.ts;
        breakStart = null;
      }
      workStart = e.ts;
      status = "working";
    } else if (e.type === "break") {
      if (workStart !== null) {
        grossWorkedSec += Math.max(0, Math.floor((e.ts - workStart) / 1000));
        workStart = null;
      }
      breakStart = e.ts;
      breaksList.push({ start: e.ts, end: null });
      status = "break";
    } else if (e.type === "out") {
      if (workStart !== null) {
        grossWorkedSec += Math.max(0, Math.floor((e.ts - workStart) / 1000));
        workStart = null;
      }
      if (breakStart !== null) {
        breakSec += Math.max(0, Math.floor((e.ts - breakStart) / 1000));
        breaksList[breaksList.length - 1].end = e.ts;
        breakStart = null;
      }
      status = "off";
    }
  }

  const now = Date.now();
  const todayKey = getDateKeyFromTs(now);
  const dayKey = sorted[0] ? getDateKeyFromTs(sorted[0].ts) : todayKey;
  if (dayKey === todayKey) {
    if (workStart !== null && now > workStart) grossWorkedSec += Math.floor((now - workStart) / 1000);
    if (breakStart !== null && now > breakStart) breakSec += Math.floor((now - breakStart) / 1000);
  }

  const netWorkedSec = grossWorkedSec;
  const firstInEntry = sorted.find(e => e.type === "in") || sorted[0] || null;
  const outEntries = sorted.filter(e => e.type === "out");
  const lastOutEntry = outEntries.length ? outEntries[outEntries.length - 1] : null;

  return {
    entries: sorted,
    firstIn: firstInEntry ? firstInEntry.ts : null,
    lastOut: lastOutEntry ? lastOutEntry.ts : null,
    grossWorkedSec,
    breakSec,
    netWorkedSec,
    workedSec: netWorkedSec,
    breaksList,
    status,
    breakStart
  };
}

function computeTimesheetSummary(att = {}) {
  const entries = Object.entries(att.entries || {})
    .map(([id, v]) => ({ id, ...v, ts: Number(v.ts || 0) }))
    .sort((a, b) => a.ts - b.ts);

  let grossWorkedSec = 0, breakSec = 0, workStart = null, breakStart = null, status = "off";
  for (const e of entries) {
    if (e.type === "in") {
      if (breakStart !== null) { breakSec += Math.max(0, Math.floor((e.ts - breakStart) / 1000)); breakStart = null; }
      workStart = e.ts; status = "working";
    } else if (e.type === "break") {
      if (workStart !== null) { grossWorkedSec += Math.max(0, Math.floor((e.ts - workStart) / 1000)); workStart = null; }
      breakStart = e.ts; status = "break";
    } else if (e.type === "out") {
      if (workStart !== null) { grossWorkedSec += Math.max(0, Math.floor((e.ts - workStart) / 1000)); workStart = null; }
      if (breakStart !== null) { breakSec += Math.max(0, Math.floor((e.ts - breakStart) / 1000)); breakStart = null; }
      status = "off";
    }
  }
  const now = Date.now();
  if (workStart !== null && now > workStart) grossWorkedSec += Math.floor((now - workStart) / 1000);
  if (breakStart !== null && now > breakStart) breakSec += Math.floor((now - breakStart) / 1000);
  const netWorkedSec = grossWorkedSec;

  const firstInEntry = entries.find(e => e.type === "in") || entries[0] || null;
  const outEntries = entries.filter(e => e.type === "out");
  const lastOutEntry = outEntries.length ? outEntries[outEntries.length - 1] : null;
  const firstIn = firstInEntry ? firstInEntry.ts : (att.checkInTime || null);
  const lastOut = lastOutEntry ? lastOutEntry.ts : (att.checkOutTime || null);

  return {
    entries, firstInEntry, lastOutEntry, firstIn, lastOut,
    grossWorkedSec, breakSec, netWorkedSec, workedSec: netWorkedSec,
    regularSec: Math.min(netWorkedSec, 8 * 3600),
    overtimeSec: Math.max(0, netWorkedSec - 8 * 3600),
    status, workStart, breakStart
  };
}

async function recomputeAndSaveAttendance(uid, entriesObj, extraFields = {}) {
  const sum = computeTimesheetSummary({ entries: entriesObj || {} });
  const payload = {
    entries: entriesObj || {}, status: sum.status, totalSeconds: sum.netWorkedSec, totalMinutes: Math.floor(sum.netWorkedSec / 60),
    grossSeconds: sum.grossWorkedSec, breakSeconds: sum.breakSec, checkInTime: sum.firstIn || null, checkOutTime: sum.lastOut || null,
    lastCheckIn: sum.workStart || null, currentBreakStart: sum.breakStart || null, updatedAt: Date.now(),
    ...extraFields
  };
  state.attendance[uid] = { ...(state.attendance[uid] || {}), ...payload };
  if (state.storeId) {
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/attendance/${uid}`), payload));
  }
}

window.setShiftAction = async function(action) {
  const uid = state.profile?.uid;
  if (!uid || isStoreOwner()) return;

  if (action === "start_work") {
    const geo = state.meta?.geoFence;
    if (geo?.enabled && typeof geo.lat === "number" && typeof geo.lng === "number") {
      setLoading(true, "جاري التحقق من موقع GPS...");
      try {
        const coords = await getCurrentCoords();
        const dist = distanceMeters(coords.latitude, coords.longitude, geo.lat, geo.lng);
        if (dist > Number(geo.radiusMeters || 100)) {
          setLoading(false);
          showToast(`أنت خارج نطاق المتجر (${Math.round(dist)}m من ${geo.radiusMeters}m)`, "error");
          return;
        }
      } catch (err) {
        setLoading(false);
        showToast(formatErr(err), "error");
        return;
      }
    }
  }

  const now = Date.now();
  const current = state.attendance[uid] || {};
  const entries = { ...(current.entries || {}) };
  const typeMap = { start_work: "in", start_break: "break", end_work: "out" };
  const id = `e_${now}_${Math.random().toString(36).slice(2, 6)}`;
  entries[id] = { id, type: typeMap[action] || "in", ts: now, source: "iPhone", location: state.meta?.storeName || "Jordan", note: action };
  const history = { ...(current.history || {}), [`h_${now}`]: { action, ts: now } };

  const cycleResetAt = (action === "end_work" || action === "start_work") ? now : (current.cycleResetAt || null);
  const breakCycleResetAt = action === "start_break" ? now : (current.breakCycleResetAt || null);
  const todayKey = getDateKeyFromTs(now);
  state.selectedShiftDate = todayKey;

  setLoading(true);
  try {
    await recomputeAndSaveAttendance(uid, entries, { history, cycleResetAt, breakCycleResetAt });
    if (action === "start_work") {
      const p = evaluatePunctuality(state.profile, now, todayKey);
      if (p.status === "late") {
        maybeNotify("تنبيه تأخير دوام", `${state.profile.name}: ${p.label}`);
      }
    }
    if (action === "start_break") showToast("بدأ عدّ البريك من 00:00:00", "info");
    else if (action === "end_work") showToast("تم إيقاف العمل وتصفير العداد", "success");
    else showToast("تم بدء/استئناف العمل وتصفير عداد الدورة", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.selectShiftDate = function(dateKey, targetUid = null) {
  const strip = document.getElementById("last-7-days-strip");
  if (strip) shiftStripScrollLeft = strip.scrollLeft;
  state.selectedShiftDate = dateKey;
  state.timesheetMonth = dateKey.slice(0, 7);
  if (targetUid) {
    const safeName = (state.members?.[targetUid]?.name || "").replace(/'/g, "\\'");
    renderApp();
    openShiftDateModal(dateKey, targetUid, safeName);
    return;
  }
  renderApp();
};

window.openFullShiftCalendarModal = function(monthKey = null, targetUid = null) {
  const uid = targetUid || (isStoreOwner() ? null : state.profile?.uid);
  const isTeamMode = !uid && can("canViewTimesheets");
  if (!uid && !isTeamMode) return;

  const now = Date.now();
  const todayKey = getDateKeyFromTs(now);
  const activeMonth = monthKey || state.timesheetMonth || todayKey.slice(0, 7);
  state.timesheetMonth = activeMonth;

  const cells = getMonthCalendarCells(activeMonth);
  const weekHeaders = ["أح", "إث", "ث", "أر", "خ", "ج", "س"];
  const memberGrouped = uid ? groupEntriesByDate(state.attendance[uid] || {}) : null;

  const getDayNetSec = (dk) => {
    if (uid) return computeDaySummary(memberGrouped[dk] || []).netWorkedSec;
    return Object.values(state.members || {}).filter(m => m.role !== "owner").reduce((sum, m) => {
      const g = groupEntriesByDate(state.attendance[m.uid] || {});
      return sum + computeDaySummary(g[dk] || []).netWorkedSec;
    }, 0);
  };

  const monthTotalSec = cells.filter(Boolean).reduce((acc, cell) => acc + getDayNetSec(cell.key), 0);
  const titleLabel = uid
    ? `رزنامة ${state.members?.[uid]?.name || state.profile?.name || ""} — ${activeMonth}`
    : `رزنامة الفريق الكاملة — ${activeMonth}`;

  const staffFilterHtml = can("canViewTimesheets") ? `
    <select onchange="openFullShiftCalendarModal('${activeMonth}', this.value || null)" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold">
      <option value="" ${!uid ? "selected" : ""}>كل الموظفين (مجموع الساعات الصافية)</option>
      ${Object.values(state.members || {}).filter(m => m.role !== "owner").map(m => `<option value="${m.uid}" ${uid === m.uid ? "selected" : ""}>${m.name}</option>`).join("")}
    </select>
  ` : "";

  openModal(titleLabel, `
    <div class="space-y-3 text-xs">
      ${staffFilterHtml}
      <div class="flex items-center justify-between gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-100">
        <input type="month" value="${activeMonth}" onchange="openFullShiftCalendarModal(this.value, ${uid ? `'${uid}'` : "null"})" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-mono font-bold" dir="ltr" />
        <div class="text-end font-mono">
          <span class="text-[10px] text-slate-500 block">مجموع الشهر الصافي</span>
          <b class="text-emerald-700">${formatHM(monthTotalSec)}</b>
        </div>
      </div>

      <div class="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">
        ${weekHeaders.map(h => `<div class="py-1">${h}</div>`).join("")}
      </div>

      <div class="grid grid-cols-7 gap-1.5">
        ${cells.map(cell => {
          if (!cell) return `<div class="h-14 rounded-xl bg-slate-50/40"></div>`;
          const netSec = getDayNetSec(cell.key);
          const hasWork = netSec > 0;
          const isToday = cell.key === todayKey;
          const isSelected = cell.key === state.selectedShiftDate;
          return `
            <button type="button" onclick="closeModal(); selectShiftDate('${cell.key}', ${uid ? `'${uid}'` : "null"});" class="h-14 rounded-xl border p-1 flex flex-col items-center justify-between transition ${
              isSelected ? "bg-indigo-600 text-white border-indigo-600" :
              isToday ? "bg-indigo-50 text-indigo-900 border-indigo-300" :
              hasWork ? "bg-emerald-50/70 text-slate-900 border-emerald-200 hover:border-emerald-400" :
              "bg-white text-slate-500 border-slate-100 hover:border-slate-300"
            }">
              <span class="text-[11px] font-extrabold font-mono">${cell.day}</span>
              <span class="text-[9px] font-mono font-bold leading-tight ${isSelected ? "text-indigo-100" : hasWork ? "text-emerald-700" : "text-slate-300"}">${hasWork ? formatHM(netSec) : "—"}</span>
            </button>
          `;
        }).join("")}
      </div>
    </div>
  `);
};

window.openShiftDateModal = function(dateKey, targetUid = null, memberName = "") {
  const uid = targetUid || state.profile?.uid;
  if (!uid) return;
  const member = state.members?.[uid] || state.profile || {};
  const displayName = memberName || member.name || "";
  const grouped = groupEntriesByDate(state.attendance[uid] || {});
  const dayEntries = grouped[dateKey] || [];
  const daySum = computeDaySummary(dayEntries);
  const punct = evaluatePunctuality(member, daySum.firstIn, dateKey);

  openModal(`تفاصيل دوام ${dateKey}${displayName ? " — " + displayName : ""}`, `
    <div class="space-y-3 text-xs">
      ${punct.status !== "none" ? `<div class="p-2.5 rounded-xl ${punct.status === "late" ? "bg-rose-50 text-rose-700 border border-rose-200" : "bg-emerald-50 text-emerald-700 border border-emerald-200"} font-bold">الالتزام بالوردية (${member.shiftStart || "09:00"}): ${punct.label}</div>` : ""}
      <div class="grid grid-cols-2 gap-2.5 font-mono">
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-100"><span class="text-slate-400 block text-[11px]">أول دخول</span><b>${formatTimeAMPM(daySum.firstIn)}</b></div>
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-100"><span class="text-slate-400 block text-[11px]">آخر خروج</span><b>${formatTimeAMPM(daySum.lastOut)}</b></div>
        <div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-100"><span class="text-indigo-700 block text-[11px]">ساعات العمل (Gross)</span><b class="text-indigo-900">${formatHMS(daySum.grossWorkedSec)}</b></div>
        <div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-100"><span class="text-amber-700 block text-[11px]">إجمالي البريكات (بدون خصم)</span><b class="text-amber-900">${formatHMS(daySum.breakSec)}</b></div>
        <div class="col-span-2 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between"><span class="text-emerald-800 font-bold">توتال الساعات الصافي (بدون خصم بريك)</span><b class="text-emerald-900 text-sm">${formatHMS(daySum.netWorkedSec)}</b></div>
      </div>
      <div class="space-y-1.5">
        <p class="font-extrabold text-slate-800">فترات البريك</p>
        ${daySum.breaksList.length === 0
          ? `<p class="text-slate-400 text-[11px]">لا يوجد بريكات مسجلة في هذا اليوم</p>`
          : daySum.breaksList.map(b => `<div class="p-2.5 rounded-xl bg-amber-50/50 border border-amber-100 font-mono flex justify-between"><span>${formatTimeAMPM(b.start)}</span><span>→</span><span>${b.end ? formatTimeAMPM(b.end) : "مستمر"}</span></div>`).join("")}
      </div>
      <div class="space-y-1.5">
        <p class="font-extrabold text-slate-800">حركات اليوم (${dayEntries.length})</p>
        ${dayEntries.length === 0
          ? `<p class="text-slate-400 text-[11px]">لا توجد حركات مسجلة في هذا اليوم</p>`
          : [...dayEntries].reverse().map(e => `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex justify-between items-center"><span class="font-mono font-bold">${formatTimeAMPM(e.ts)}</span><span class="px-2 py-0.5 rounded-full bg-white border text-[10px] font-bold">${e.type.toUpperCase()}</span></div>`).join("")}
      </div>
    </div>
  `);
};

window.openTimesheetModal = function(uid, memberName = "") {
  if (state.members?.[uid]?.role === "owner") return;
  const canEdit = can("canEditAttendance");
  const canPayroll = can("canViewPayroll");
  const memberJobTitle = state.members?.[uid]?.jobTitle || "";
  const sum = computeTimesheetSummary(state.attendance[uid] || {});
  const list = [...sum.entries].reverse();
  const safeName = (memberName || "").replace(/'/g, "\\'");

  openModal(`Daily Timesheet ${memberName ? "— " + memberName : ""}`, `
    <div class="space-y-4">
      <div class="flex items-center justify-between gap-2 bg-slate-50 rounded-2xl p-3 border border-slate-100">
        <div class="min-w-0">
          <p class="text-xs font-extrabold text-slate-900 truncate">${memberName || state.profile?.name || ""}</p>
          <p class="text-[11px] text-slate-500 truncate">${memberJobTitle ? memberJobTitle + " • " : ""}${canEdit ? "إدارة وتعديل أوقات الدوام" : "عرض فقط"}</p>
        </div>
        <div class="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
          ${canPayroll ? `<button type="button" onclick="openStaffSalaryCalcModal('${uid}', '${safeName}')" class="px-2.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold">الراتب</button>` : ""}
          <button type="button" onclick="openFullShiftCalendarModal('${state.timesheetMonth}', '${uid}')" class="px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">رزنامة</button>
          ${canPayroll ? `<button type="button" onclick="openExportSingleStaffPayrollModal('${uid}', '${safeName}')" class="px-2.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">CSV</button>` : ""}
          ${canEdit ? `<button type="button" onclick="openAddEntryModal('${uid}', '${safeName}')" class="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold">+ إضافة حركة</button>` : ""}
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2.5 text-xs font-mono">
        <button type="button" ${canEdit && sum.firstInEntry ? `onclick="openEditEntryModal('${uid}', '${sum.firstInEntry.id}', '${safeName}')"` : ""} class="p-3 rounded-2xl bg-slate-50 border border-slate-100 text-start ${canEdit && sum.firstInEntry ? "hover:border-indigo-300" : ""}">
          <span class="text-slate-400 block text-[11px]">First in ${canEdit ? "• تعديل" : ""}</span>
          <b>${formatTimeAMPM(sum.firstIn)}</b>
        </button>
        <button type="button" ${canEdit && sum.lastOutEntry ? `onclick="openEditEntryModal('${uid}', '${sum.lastOutEntry.id}', '${safeName}')"` : ""} class="p-3 rounded-2xl bg-slate-50 border border-slate-100 text-start ${canEdit && sum.lastOutEntry ? "hover:border-indigo-300" : ""}">
          <span class="text-slate-400 block text-[11px]">Last out ${canEdit ? "• تعديل" : ""}</span>
          <b>${formatTimeAMPM(sum.lastOut)}</b>
        </button>
        <div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-100"><span class="text-indigo-700 block text-[11px]">Gross hours</span><b class="text-indigo-900">${formatHM(sum.grossWorkedSec)}</b></div>
        <div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-100"><span class="text-amber-700 block text-[11px]">Breaks (no deduction)</span><b class="text-amber-900">${formatHM(sum.breakSec)}</b></div>
        <div class="col-span-2 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between"><span class="text-emerald-800 font-bold">Total hours (no deduction)</span><b class="text-emerald-900">${formatHMS(sum.netWorkedSec)}</b></div>
      </div>

      <div class="space-y-2">
        <p class="text-xs font-extrabold text-slate-700">Time Entries ${canEdit ? "(اضغط للتعديل)" : ""}</p>
        ${list.length === 0 ? `<p class="text-xs text-slate-400 text-center py-4">لا توجد حركات مسجلة بعد</p>` : list.map(e => `
          <button type="button" ${canEdit ? `onclick="openEditEntryModal('${uid}', '${e.id}', '${safeName}')"` : "disabled"} class="w-full p-3 rounded-2xl border border-slate-200 ${canEdit ? "hover:border-indigo-400" : "opacity-90 cursor-default"} bg-white flex items-center justify-between text-start transition">
            <div>
              <b class="text-xs font-mono text-slate-900">${formatTimeAMPM(e.ts)}</b>
              <span class="ms-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">${e.type.toUpperCase()}</span>
              <p class="text-[11px] text-slate-500 mt-0.5">${e.location || "Jordan"} ${e.note ? "• " + e.note : ""}</p>
            </div>
            ${canEdit ? `<i data-lucide="pencil" class="w-4 h-4 text-slate-400"></i>` : ""}
          </button>
        `).join("")}
      </div>

      <div class="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 text-xs font-mono">
        <div class="p-3 rounded-2xl bg-indigo-50/70"><span class="text-slate-500 block text-[11px]">Regular hours</span><b class="text-indigo-900">${formatHM(sum.regularSec)}</b></div>
        <div class="p-3 rounded-2xl bg-amber-50/70"><span class="text-amber-500 block text-[11px]">Overtime hours</span><b class="text-amber-900">${formatHM(sum.overtimeSec)}</b></div>
      </div>
    </div>
  `);
};

window.nudgeEntryDt = function(inputId, deltaMinutes) {
  const el = document.getElementById(inputId);
  if (!el) return;
  const base = deltaMinutes === 0 && !el.value ? Date.now() : (new Date(el.value).getTime() || Date.now());
  el.value = toDatetimeLocalValue(deltaMinutes === 999999 ? Date.now() : base + deltaMinutes * 60000);
};

window.openAddEntryModal = function(uid, memberName = "") {
  if (!can("canEditAttendance")) return;
  const safeName = (memberName || "").replace(/'/g, "\\'");
  openModal("Add Time Entry", `
    <form onsubmit="saveNewEntry(event, '${uid}', '${safeName}')" class="space-y-3.5">
      <div>
        <label class="block text-xs font-bold text-slate-700 mb-1">نوع الحركة</label>
        <select id="new-entry-type" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm">
          <option value="in">دخول / استئناف (Clock In)</option>
          <option value="break">بريك / استراحة (Break)</option>
          <option value="out">خروج / إنهاء دوام (Clock Out)</option>
        </select>
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-700 mb-1">التاريخ والوقت</label>
        <input type="datetime-local" id="new-entry-dt" value="${toDatetimeLocalValue(Date.now())}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" />
        <div class="flex gap-1.5 mt-2">
          <button type="button" onclick="nudgeEntryDt('new-entry-dt', -15)" class="flex-1 py-1.5 rounded-lg bg-slate-100 text-[11px] font-bold">-15m</button>
          <button type="button" onclick="nudgeEntryDt('new-entry-dt', 15)" class="flex-1 py-1.5 rounded-lg bg-slate-100 text-[11px] font-bold">+15m</button>
          <button type="button" onclick="nudgeEntryDt('new-entry-dt', 999999)" class="flex-1 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-[11px] font-bold">Now</button>
        </div>
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-700 mb-1">الموقع / الفرع</label>
        <input type="text" id="new-entry-loc" value="${state.meta?.storeName || "Jordan"}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-700 mb-1">ملاحظة</label>
        <input type="text" id="new-entry-note" placeholder="سبب الإضافة..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </div>
      <button type="submit" class="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm">Confirm</button>
    </form>
  `);
};

window.saveNewEntry = async function(e, uid, memberName = "") {
  e.preventDefault();
  if (!can("canEditAttendance")) return;
  const ts = new Date(document.getElementById("new-entry-dt").value).getTime();
  if (isNaN(ts)) return;
  const entries = { ...(state.attendance[uid]?.entries || {}) };
  const id = `e_${ts}_${Math.random().toString(36).slice(2, 6)}`;
  entries[id] = { id, type: document.getElementById("new-entry-type").value, ts, location: document.getElementById("new-entry-loc").value.trim(), note: document.getElementById("new-entry-note").value.trim(), editedBy: state.profile.name };
  setLoading(true);
  try {
    await recomputeAndSaveAttendance(uid, entries);
    await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), {
      type: "attendance_edit", itemName: memberName || state.members[uid]?.name || uid, user: state.profile.name, note: `+${entries[id].type} @ ${formatTimeAMPM(ts)}`, ts: Date.now()
    }));
    await writeAuditLog("attendance_add", memberName || uid, `+${entries[id].type} @ ${formatTimeAMPM(ts)}`);
    showToast("تمت إضافة الحركة وتحديث الدوام", "success");
    openTimesheetModal(uid, memberName);
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.openEditEntryModal = function(uid, entryId, memberName = "") {
  if (!can("canEditAttendance")) return;
  const entry = state.attendance[uid]?.entries?.[entryId];
  if (!entry) return;
  const safeName = (memberName || "").replace(/'/g, "\\'");
  openModal("Edit Time Entry", `
    <form onsubmit="saveEditedEntry(event, '${uid}', '${entryId}', '${safeName}')" class="space-y-3.5">
      <div class="flex items-center gap-3 p-3 rounded-2xl bg-slate-50">
        <div class="w-10 h-10 rounded-full bg-slate-200 flex items-center justify-center font-extrabold text-slate-700">${(memberName || "A").charAt(0).toUpperCase()}</div>
        <div>
          <p class="text-sm font-extrabold text-slate-900">${memberName || ""}</p>
          <p class="text-[11px] text-slate-500">${state.meta?.storeName || "Jordan"}</p>
        </div>
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-700 mb-1">نوع الحركة</label>
        <select id="edit-entry-type" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm">
          <option value="in" ${entry.type === "in" ? "selected" : ""}>دخول / استئناف (Clock In)</option>
          <option value="break" ${entry.type === "break" ? "selected" : ""}>بريك / استراحة (Break)</option>
          <option value="out" ${entry.type === "out" ? "selected" : ""}>خروج / إنهاء دوام (Clock Out)</option>
        </select>
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-700 mb-1">التاريخ والوقت</label>
        <input type="datetime-local" id="edit-entry-dt" value="${toDatetimeLocalValue(entry.ts)}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" />
        <div class="flex gap-1.5 mt-2">
          <button type="button" onclick="nudgeEntryDt('edit-entry-dt', -15)" class="flex-1 py-1.5 rounded-lg bg-slate-100 text-[11px] font-bold">-15m</button>
          <button type="button" onclick="nudgeEntryDt('edit-entry-dt', 15)" class="flex-1 py-1.5 rounded-lg bg-slate-100 text-[11px] font-bold">+15m</button>
          <button type="button" onclick="nudgeEntryDt('edit-entry-dt', 999999)" class="flex-1 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-[11px] font-bold">Now</button>
        </div>
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-700 mb-1">الموقع / الفرع</label>
        <input type="text" id="edit-entry-loc" value="${entry.location || state.meta?.storeName || "Jordan"}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-700 mb-1">ملاحظة</label>
        <input type="text" id="edit-entry-note" value="${entry.note || ""}" placeholder="Add a note" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </div>
      <button type="button" onclick="deleteTimeEntry('${uid}', '${entryId}', '${safeName}')" class="w-full py-2.5 text-rose-600 font-bold text-xs hover:bg-rose-50 rounded-xl transition">Delete Time Entry</button>
      <button type="submit" class="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm">Confirm</button>
    </form>
  `);
};

window.saveEditedEntry = async function(e, uid, entryId, memberName = "") {
  e.preventDefault();
  if (!can("canEditAttendance")) return;
  const ts = new Date(document.getElementById("edit-entry-dt").value).getTime();
  if (isNaN(ts)) return;
  const entries = { ...(state.attendance[uid]?.entries || {}) };
  if (!entries[entryId]) return;
  entries[entryId] = { ...entries[entryId], type: document.getElementById("edit-entry-type").value, ts, location: document.getElementById("edit-entry-loc").value.trim(), note: document.getElementById("edit-entry-note").value.trim(), editedBy: state.profile.name };
  setLoading(true);
  try {
    await recomputeAndSaveAttendance(uid, entries);
    await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), {
      type: "attendance_edit", itemName: memberName || state.members[uid]?.name || uid, user: state.profile.name, note: `Edit ${entries[entryId].type} -> ${formatTimeAMPM(ts)}`, ts: Date.now()
    }));
    await writeAuditLog("attendance_edit", memberName || uid, `${entries[entryId].type} -> ${formatTimeAMPM(ts)}`);
    showToast("تم تعديل الحركة وإعادة حساب الساعات", "success");
    openTimesheetModal(uid, memberName);
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.deleteTimeEntry = async function(uid, entryId, memberName = "") {
  if (!can("canEditAttendance")) return;
  const entries = { ...(state.attendance[uid]?.entries || {}) };
  const removed = entries[entryId];
  delete entries[entryId];
  setLoading(true);
  try {
    await recomputeAndSaveAttendance(uid, entries);
    await writeAuditLog("attendance_delete", memberName || uid, removed ? `${removed.type} @ ${formatTimeAMPM(removed.ts)}` : entryId);
    showToast("تم حذف الحركة", "info");
    openTimesheetModal(uid, memberName);
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

function renderOwnerOverview() {
  const items = Object.values(state.inventory);
  const totalValue = items.reduce((sum, item) => sum + (Number(item.qty || 0) * Number(item.cost || 0)), 0);
  const lowStockItems = items.filter(i => Number(i.qty || 0) <= Number(i.minStock || 5));
  const membersList = Object.values(state.members).filter(m => m.role !== "owner");
  const activeStaffCount = membersList.filter(m => state.attendance?.[m.uid]?.status === "working").length;
  const pendingTasksCount = Object.values(state.tasks).filter(tk => !tk.done).length;
  const todayKey = getDateKeyFromTs(Date.now());

  const punctAlerts = membersList
    .map(m => {
      const g = groupEntriesByDate(state.attendance[m.uid] || {});
      const dSum = computeDaySummary(g[todayKey] || []);
      const p = evaluatePunctuality(m, dSum.firstIn, todayKey);
      return p.status === "late" || p.status === "early" ? { name: m.name, ...p } : null;
    })
    .filter(Boolean);

  return `
    <div class="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-5 shadow-xl">
      <div class="flex items-start justify-between gap-3">
        <div>
          <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-amber-300 text-[11px] font-bold">
            <i data-lucide="crown" class="w-3.5 h-3.5"></i>${t("trialActive")}
          </span>
          <h2 class="text-lg font-extrabold mt-2">${state.meta.storeName}</h2>
          <p class="text-xs text-slate-300 mt-0.5">${state.profile.name}${state.profile.jobTitle ? " • " + state.profile.jobTitle : ""} • ${state.meta.currency}</p>
        </div>
        <button type="button" onclick="copyStoreId()" class="bg-white/10 hover:bg-white/20 px-3 py-2 rounded-2xl text-right transition">
          <span class="block text-[10px] text-slate-300">Store ID</span>
          <span class="font-mono font-extrabold text-sm tracking-wider text-amber-300">${state.storeId}</span>
        </button>
      </div>
    </div>

    <div class="grid grid-cols-2 gap-3">
      <button type="button" onclick="switchTab('inventory')" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start hover:border-indigo-300 active:scale-[0.98] transition">
        <div class="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-2"><i data-lucide="boxes" class="w-5 h-5"></i></div>
        <p class="text-xs text-slate-500 font-medium">${t("totalSkus")}</p>
        <p class="text-xl font-extrabold text-slate-900 mt-0.5">${items.length}</p>
      </button>

      <button type="button" onclick="openStockValueModal()" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start hover:border-emerald-300 active:scale-[0.98] transition">
        <div class="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2"><i data-lucide="wallet" class="w-5 h-5"></i></div>
        <p class="text-xs text-slate-500 font-medium">${t("stockValue")}</p>
        <p class="text-lg font-extrabold text-slate-900 mt-0.5 truncate">${formatMoney(totalValue)}</p>
      </button>

      <button type="button" onclick="openActiveStaffModal()" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start hover:border-sky-300 active:scale-[0.98] transition">
        <div class="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center mb-2"><i data-lucide="user-check" class="w-5 h-5"></i></div>
        <p class="text-xs text-slate-500 font-medium">${t("activeStaff")}</p>
        <p class="text-xl font-extrabold text-slate-900 mt-0.5" dir="ltr">${activeStaffCount} / ${membersList.length}</p>
      </button>

      <button type="button" onclick="openPendingTasksModal()" class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-start hover:border-amber-300 active:scale-[0.98] transition">
        <div class="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mb-2"><i data-lucide="list-todo" class="w-5 h-5"></i></div>
        <p class="text-xs text-slate-500 font-medium">${t("pendingTasks")}</p>
        <p class="text-xl font-extrabold text-slate-900 mt-0.5">${pendingTasksCount}</p>
      </button>
    </div>

    ${punctAlerts.length > 0 ? `
      <div class="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-1.5">
        <p class="text-xs font-extrabold text-slate-800">تنبيهات الدوام اليوم (${punctAlerts.length})</p>
        <div class="flex flex-wrap gap-1.5">
          ${punctAlerts.map(a => `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${a.status === "late" ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700"}">${a.name}: ${a.label}</span>`).join("")}
        </div>
      </div>
    ` : ""}

    ${lowStockItems.length > 0 ? `
      <div class="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2 text-amber-800 font-bold text-xs"><i data-lucide="alert-triangle" class="w-4 h-4"></i><span>${t("lowStock")} (${lowStockItems.length})</span></div>
          <button type="button" onclick="openRestockListModal()" class="text-[11px] font-extrabold text-amber-900 underline">قائمة التوريد</button>
        </div>
        <div class="space-y-1.5">
          ${lowStockItems.slice(0, 4).map(item => `<div class="flex items-center justify-between bg-white/80 px-3 py-2 rounded-xl text-xs"><span class="font-bold text-slate-800">${item.name}</span><span class="font-mono font-bold text-rose-600">${item.qty} pcs</span></div>`).join("")}
        </div>
      </div>
    ` : ""}

    <div class="grid grid-cols-2 gap-3">
      ${can("canManageInventory") ? `<button type="button" onclick="openProductModal()" class="p-3.5 rounded-2xl bg-indigo-600 text-white font-bold text-xs shadow-md flex items-center justify-center gap-2"><i data-lucide="plus-circle" class="w-4 h-4"></i><span>${t("addItem")}</span></button>` : ""}
      ${can("canManageStaff") ? `<button type="button" onclick="openAddStaffModal()" class="${can("canManageInventory") ? "" : "col-span-2"} p-3.5 rounded-2xl bg-slate-900 text-white font-bold text-xs shadow-md flex items-center justify-center gap-2"><i data-lucide="user-plus" class="w-4 h-4"></i><span>${t("addStaff")}</span></button>` : ""}
    </div>
  `;
}

window.openStockValueModal = function() {
  const items = Object.values(state.inventory || {});
  const totalCost = items.reduce((s, i) => s + (Number(i.qty || 0) * Number(i.cost || 0)), 0);
  const totalSell = items.reduce((s, i) => s + (Number(i.qty || 0) * Number(i.sellPrice || i.cost || 0)), 0);
  openModal(t("stockValue"), `
    <div class="space-y-3 text-xs">
      <div class="grid grid-cols-2 gap-2.5">
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-100"><span class="text-slate-400 block">قيمة التكلفة</span><b class="text-sm font-extrabold text-slate-900">${formatMoney(totalCost)}</b></div>
        <div class="p-3 rounded-2xl bg-emerald-50 border border-emerald-100"><span class="text-emerald-700 block">قيمة البيع التقديرية</span><b class="text-sm font-extrabold text-emerald-800">${formatMoney(totalSell)}</b></div>
      </div>
      <div class="max-h-60 overflow-y-auto space-y-1.5">
        ${items.map(i => `<div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50"><span class="font-bold text-slate-800">${i.name} (${i.qty || 0})</span><span class="font-mono font-bold text-slate-700">${formatMoney((i.qty || 0) * (i.cost || 0))}</span></div>`).join("") || `<p class="text-center text-slate-400 py-3">${t("noData")}</p>`}
      </div>
      <button type="button" onclick="closeModal(); switchTab('inventory');" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold">فتح المخزون</button>
    </div>
  `);
};

window.openActiveStaffModal = function() {
  const members = Object.values(state.members || {}).filter(m => m.role !== "owner");
  const active = members.filter(m => state.attendance?.[m.uid]?.status === "working");
  openModal(`${t("activeStaff")} (${active.length} / ${members.length})`, `
    <div class="space-y-2.5 text-xs">
      ${members.map(m => {
        const st = state.attendance?.[m.uid]?.status || "off";
        const badge = st === "working"
          ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold">${t("onShift")}</span>`
          : st === "break"
          ? `<span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-bold">${t("onBreak")}</span>`
          : `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 font-bold">${t("offShift")}</span>`;
        return `<div class="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-100"><div><span class="font-bold text-slate-900">${m.name}</span>${m.jobTitle ? `<span class="ms-2 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">${m.jobTitle}</span>` : ""}</div>${badge}</div>`;
      }).join("") || `<p class="text-center text-slate-400 py-3">${t("noData")}</p>`}
      <button type="button" onclick="closeModal(); switchTab('staff');" class="w-full py-3 rounded-2xl bg-slate-900 text-white font-bold">إدارة الموظفين</button>
    </div>
  `);
};

window.openPendingTasksModal = function() {
  const tasks = Object.entries(state.tasks || {}).map(([id, v]) => ({ id, ...v })).filter(tk => !tk.done);
  openModal(`${t("pendingTasks")} (${tasks.length})`, `
    <div class="space-y-2 text-xs">
      ${tasks.map(tk => {
        const memberName = tk.assignedTo && tk.assignedTo !== "all" ? (state.members[tk.assignedTo]?.name || "موظف") : t("assignedToAll");
        return `
          <div class="p-3 rounded-2xl bg-slate-50 border border-amber-200/70 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <span class="font-bold text-slate-800 block truncate">${tk.title}</span>
              <span class="inline-block mt-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${t("notDoneBadge")}</span>
              <span class="text-[10px] text-slate-500 ms-1">${t("assignedToPrefix")} ${memberName}</span>
              ${tk.dueDate ? `<span class="text-[10px] font-mono text-indigo-700 ms-1">• ${tk.dueDate}</span>` : ""}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="toggleTask('${tk.id}', true).then(() => openPendingTasksModal());" class="px-2.5 py-1.5 rounded-xl bg-white border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-[11px] font-bold">${t("markDone")}</button>
              <button type="button" onclick="closeModal(); openEditTaskModal('${tk.id}');" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-bold">${t("editTask")}</button>
              <button type="button" onclick="deleteTask('${tk.id}').then(() => openPendingTasksModal());" class="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-600 text-[11px] font-bold">${t("deleteTask")}</button>
            </div>
          </div>
        `;
      }).join("") || `<p class="text-center text-slate-400 py-3">لا توجد مهام غير منجزة</p>`}
      <button type="button" onclick="closeModal(); openAssignTaskModal();" class="w-full py-3 rounded-2xl bg-amber-500 text-white font-bold">+ ${t("assignTask")}</button>
    </div>
  `);
};

function renderEmployeeShiftTab() {
  const uid = state.profile?.uid;
  if (!uid || isStoreOwner()) return "";
  const att = state.attendance[uid] || {};
  const grouped = groupEntriesByDate(att);
  const now = Date.now();
  const todayKey = getDateKeyFromTs(now);
  const lastWeekKeys = getLastNDaysKeys(7);
  const activeDate = state.selectedShiftDate || todayKey;

  const dayEntries = grouped[activeDate] || [];
  const daySum = computeDaySummary(dayEntries);
  const timerSnap = getShiftTimerSnapshot();
  const punct = evaluatePunctuality(state.profile, daySum.firstIn, activeDate);

  const list = [...dayEntries].reverse();

  return `
    <div class="bg-white rounded-3xl border border-slate-100 p-4 shadow-sm space-y-3">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-extrabold text-slate-800">Daily Timesheet${state.profile?.jobTitle ? " • " + state.profile.jobTitle : ""}</span>
        <div class="flex items-center gap-1.5">
          <button type="button" onclick="openFullShiftCalendarModal('${activeDate.slice(0, 7)}', '${uid}')" class="px-2.5 py-1 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1">
            <i data-lucide="calendar-days" class="w-3.5 h-3.5"></i>
            <span>رزنامة</span>
          </button>
          <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full ${att.status === "working" ? "bg-emerald-50 text-emerald-700" : att.status === "break" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}">${att.status === "working" ? t("onShift") : att.status === "break" ? t("onBreak") : t("offShift")}</span>
        </div>
      </div>

      ${punct.status !== "none" ? `<div class="px-3 py-1.5 rounded-xl text-[11px] font-bold ${punct.status === "late" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}">وردية ${state.profile.shiftStart || "09:00"}: ${punct.label}</div>` : ""}

      <div
        id="last-7-days-strip"
        onscroll="shiftStripScrollLeft = this.scrollLeft; shiftUserInteractingUntil = Date.now() + 900;"
        ontouchstart="shiftUserInteractingUntil = Date.now() + 1500;"
        ontouchend="shiftUserInteractingUntil = Date.now() + 900;"
        class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
      >
        ${lastWeekKeys.map(dk => {
          const isSelected = dk === activeDate;
          const dSum = computeDaySummary(grouped[dk] || []);
          const netLabel = dSum.netWorkedSec > 0 ? formatHM(dSum.netWorkedSec) : "—";
          const shortDate = dk.slice(5);
          return `
            <button type="button" onclick="shiftStripScrollLeft = document.getElementById('last-7-days-strip')?.scrollLeft || 0; selectShiftDate('${dk}');" class="px-3 py-2 rounded-2xl text-start shrink-0 border transition min-w-[84px] ${isSelected ? "bg-indigo-600 text-white border-indigo-600" : "bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300"}">
              <span class="block text-[10px] font-mono font-bold ${isSelected ? "text-indigo-100" : "text-slate-500"}">${dk === todayKey ? "اليوم" : shortDate}</span>
              <span class="block text-[11px] font-mono font-extrabold mt-0.5 ${isSelected ? "text-white" : dSum.netWorkedSec > 0 ? "text-emerald-700" : "text-slate-400"}">${netLabel}</span>
            </button>
          `;
        }).join("")}
      </div>

      <div class="text-center py-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-1">
        <div id="shift-timer-mode" class="text-[10px] font-bold text-slate-500">${timerSnap.mode}</div>
        <div id="shift-live-timer" class="text-3xl font-extrabold font-mono ${att.status === "break" ? "text-amber-600" : "text-slate-900"}" dir="ltr">${timerSnap.text}</div>
        <div class="grid grid-cols-3 gap-1.5 px-2 pt-2 text-[10px] font-mono">
          <div class="p-1.5 rounded-xl bg-white border border-slate-200"><span class="text-slate-400 block">Gross</span><b>${formatHM(daySum.grossWorkedSec)}</b></div>
          <div class="p-1.5 rounded-xl bg-amber-50 border border-amber-200"><span class="text-amber-700 block">Breaks</span><b>${formatHM(daySum.breakSec)}</b></div>
          <div class="p-1.5 rounded-xl bg-emerald-50 border border-emerald-200"><span class="text-emerald-700 block">Total</span><b>${formatHM(daySum.netWorkedSec)}</b></div>
        </div>
        <div class="text-[11px] text-slate-400 pt-1">First in: ${formatTimeAMPM(daySum.firstIn)} • Last out: ${formatTimeAMPM(daySum.lastOut)}</div>
      </div>

      <div class="grid grid-cols-3 gap-2">
        <button type="button" onclick="setShiftAction('start_work')" class="py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-xs">بدء / استئناف</button>
        <button type="button" onclick="setShiftAction('start_break')" class="py-3 rounded-2xl bg-amber-500 text-white font-extrabold text-xs">بريك</button>
        <button type="button" onclick="setShiftAction('end_work')" class="py-3 rounded-2xl bg-rose-600 text-white font-extrabold text-xs">وقف العمل</button>
      </div>
    </div>
    <div id="employee-leave-host">${renderEmployeeLeaveCard(state.profile)}</div>
    <div class="bg-white rounded-3xl border border-slate-100 p-4 shadow-sm space-y-2">
      <div class="flex items-center justify-between">
        <h3 class="text-xs font-extrabold text-slate-800">Time Entries (${list.length})</h3>
        <button type="button" onclick="openShiftDateModal('${activeDate}')" class="text-[11px] font-bold text-indigo-600 hover:underline">ملخص ${activeDate}</button>
      </div>
      ${list.length === 0 ? `<p class="text-xs text-slate-400 text-center py-3">${t("noData")}</p>` : list.map(e => `
        <div class="w-full p-3 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-between text-start">
          <div>
            <b class="text-xs font-mono text-slate-900">${formatTimeAMPM(e.ts)}</b>
            <span class="ms-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-slate-200 text-slate-700">${e.type.toUpperCase()}</span>
            <p class="text-[11px] text-slate-500 mt-0.5">${e.location || ""}</p>
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

window.setTimesheetViewMode = function(mode) { state.timesheetViewMode = mode; renderApp(); };
window.setTimesheetSearch = function(val) { state.timesheetSearch = val; renderApp(); };
window.setTimesheetMonth = function(val) {
  state.timesheetMonth = val;
  if (val && !state.selectedShiftDate.startsWith(val)) state.selectedShiftDate = `${val}-01`;
  renderApp();
};

function renderTimesheetsBoardOwner() {
  const activeDate = state.selectedShiftDate || new Date().toISOString().slice(0, 10);
  const weekDays = getWeekDaysForDate(activeDate);
  const q = (state.timesheetSearch || "").trim().toLowerCase();
  const monthKey = state.timesheetMonth || activeDate.slice(0, 7);

  const members = Object.values(state.members || {})
    .filter(m => m.role !== "owner")
    .filter(m => !q || (m.name || "").toLowerCase().includes(q) || (m.jobTitle || "").toLowerCase().includes(q));

  let totalGrossSec = 0, totalBreakSec = 0, totalNetSec = 0;

  const rowsHtml = members.map(m => {
    const att = state.attendance[m.uid] || {};
    const grouped = groupEntriesByDate(att);

    let sum;
    let subLine = "Did not clock in";
    let punctBadge = "";
    if (state.timesheetViewMode === "monthly") {
      const monthEntries = Object.entries(grouped)
        .filter(([dk]) => dk.startsWith(monthKey))
        .flatMap(([, arr]) => arr);
      sum = computeDaySummary(monthEntries);
      subLine = monthEntries.length ? `${monthEntries.length} حركة في ${monthKey}` : "لا يوجد دوام في هذا الشهر";
    } else {
      const dayEntries = grouped[activeDate] || [];
      sum = computeDaySummary(dayEntries);
      if (dayEntries.length > 0) {
        const startStr = formatTime24(sum.firstIn);
        const endStr = att.status === "working" ? "Ongoing" : (sum.lastOut ? formatTime24(sum.lastOut) : "Ongoing");
        subLine = `${startStr} - ${endStr}`;
        const p = evaluatePunctuality(m, sum.firstIn, activeDate);
        if (p.status === "late") punctBadge = `<span class="ms-1.5 px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[9px] font-bold">${p.label}</span>`;
        else if (p.status === "early") punctBadge = `<span class="ms-1.5 px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700 text-[9px] font-bold">${p.label}</span>`;
      }
    }

    totalGrossSec += sum.grossWorkedSec;
    totalBreakSec += sum.breakSec;
    totalNetSec += sum.netWorkedSec;

    const initial = (m.name || "?").trim().charAt(0).toUpperCase();
    const safeName = (m.name || "").replace(/'/g, "\\'");

    return `
      <button type="button" onclick="openTimesheetModal('${m.uid}', '${safeName}')" class="w-full py-3 px-2 flex items-center justify-between gap-3 text-start hover:bg-slate-50 rounded-2xl transition border-b border-slate-100 last:border-b-0">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-full border border-slate-200 bg-slate-50 text-slate-500 font-bold text-sm flex items-center justify-center shrink-0">${initial}</div>
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-900 truncate">${m.name}${punctBadge}</p>
            <p class="text-[11px] ${dayEntriesSubColor(subLine)} font-mono truncate">${subLine}</p>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <div class="text-end font-mono">
            <span class="text-xs font-extrabold text-slate-800 block">${sum.netWorkedSec > 0 ? formatHM(sum.netWorkedSec) : ""}</span>
            ${sum.breakSec > 0 ? `<span class="text-[10px] text-amber-600 block">B: ${formatHM(sum.breakSec)}</span>` : ""}
          </div>
          <i data-lucide="chevron-left" class="w-4 h-4 text-slate-400"></i>
        </div>
      </button>
    `;
  }).join("");

  return `
    <div class="bg-white rounded-3xl border border-slate-100 p-4 shadow-sm space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h3 class="text-base font-extrabold text-slate-900">Timesheets</h3>
          <div class="flex items-center gap-1.5 mt-0.5">
            <input type="month" value="${monthKey}" onchange="setTimesheetMonth(this.value)" class="text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 font-mono" dir="ltr" />
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <button type="button" onclick="openFullShiftCalendarModal('${monthKey}', null)" class="px-2.5 py-2 rounded-2xl bg-slate-900 text-white hover:bg-slate-800 text-xs font-bold flex items-center gap-1" title="رزنامة كاملة">
            <i data-lucide="calendar-days" class="w-4 h-4"></i>
            <span>رزنامة</span>
          </button>
          ${can("canViewPayroll") ? `
            <button type="button" onclick="openExportPayrollModal()" class="p-2.5 rounded-2xl bg-slate-100 text-slate-700 hover:bg-slate-200" title="تصدير CSV">
              <i data-lucide="download" class="w-4 h-4"></i>
            </button>
          ` : ""}
        </div>
      </div>

      <div class="grid grid-cols-2 rounded-xl border border-amber-500/70 overflow-hidden text-xs font-extrabold">
        <button type="button" onclick="setTimesheetViewMode('daily')" class="py-2 ${state.timesheetViewMode === "daily" ? "bg-amber-50/80 text-amber-700" : "bg-white text-slate-500"}">Daily</button>
        <button type="button" onclick="setTimesheetViewMode('monthly')" class="py-2 border-s border-amber-500/70 ${state.timesheetViewMode === "monthly" ? "bg-amber-50/80 text-amber-700" : "bg-white text-slate-500"}">Monthly</button>
      </div>

      ${state.timesheetViewMode === "daily" ? `
        <div class="grid grid-cols-7 gap-1 text-center pt-1" dir="ltr">
          ${weekDays.map(d => {
            const selected = d.key === activeDate;
            const dayNetSec = Object.values(state.members || {}).filter(m => m.role !== "owner").reduce((acc, m) => {
              const g = groupEntriesByDate(state.attendance[m.uid] || {});
              return acc + computeDaySummary(g[d.key] || []).netWorkedSec;
            }, 0);
            return `
              <button type="button" onclick="selectShiftDate('${d.key}')" class="py-1.5 px-0.5 rounded-2xl flex flex-col items-center gap-0.5 transition ${selected ? "bg-slate-800 text-white" : "hover:bg-slate-100 text-slate-700"}">
                <span class="text-[10px] font-bold ${selected ? "text-slate-300" : "text-slate-400"}">${d.label}</span>
                <span class="text-xs font-extrabold">${d.dayNum}</span>
                <span class="text-[8px] font-mono ${selected ? "text-emerald-300" : dayNetSec > 0 ? "text-emerald-700" : "text-slate-300"}">${dayNetSec > 0 ? formatHM(dayNetSec) : "—"}</span>
              </button>
            `;
          }).join("")}
        </div>
      ` : ""}

      <div class="grid grid-cols-3 gap-2 text-center font-mono text-[11px]">
        <div class="p-2 rounded-2xl bg-indigo-50/70 border border-indigo-100"><span class="text-indigo-600 block text-[10px]">Gross</span><b>${formatHM(totalGrossSec)}</b></div>
        <div class="p-2 rounded-2xl bg-amber-50/70 border border-amber-100"><span class="text-amber-700 block text-[10px]">Breaks</span><b>${formatHM(totalBreakSec)}</b></div>
        <div class="p-2 rounded-2xl bg-emerald-50 border border-emerald-100"><span class="text-emerald-700 block text-[10px]">Total</span><b>${formatHM(totalNetSec)}</b></div>
      </div>

      <div class="relative">
        <input type="text" value="${state.timesheetSearch}" oninput="setTimesheetSearch(this.value)" placeholder="Search for an organization member..." class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs" />
      </div>

      <div class="divide-y divide-slate-100">
        ${rowsHtml || `<p class="text-xs text-slate-400 text-center py-6">${t("noData")}</p>`}
      </div>
    </div>
  `;
}

function dayEntriesSubColor(subLine) {
  if (subLine.includes("Did not") || subLine.includes("لا يوجد")) return "text-slate-400";
  if (subLine.includes("Ongoing")) return "text-emerald-600 font-bold";
  return "text-slate-500";
}

function renderSubscriptionsSection() {
  if (!isStoreOwner()) return `<div class="bg-white rounded-3xl p-8 text-center text-xs text-rose-600 font-bold">إدارة الاشتراكات مخصصة لمالك المتجر فقط</div>`;
  const plan = state.meta?.plan || "trial";
  const staffLimit = getStaffLimitByPlan(state.meta || {});
  const staffCount = getStaffCount();
  const trialEndsAt = state.meta?.trialEndsAt ? new Date(state.meta.trialEndsAt).toLocaleDateString() : "—";
  const limitLabel = staffLimit >= 9999 ? "غير محدود" : `${staffCount} / ${staffLimit}`;
  const pendingPlan = state.meta?.pendingPlan || "";

  return `
    <div class="bg-white rounded-3xl border border-slate-100 p-5 shadow-sm space-y-3">
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-extrabold text-slate-900">${t("navSubscriptions")}</h3>
        <span class="px-3 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 uppercase">${plan}</span>
      </div>
      <p class="text-xs text-emerald-700 font-bold">جميع المزايا مفعّلة في جميع الباقات — الفرق في عدد الموظفين فقط</p>
      <div class="text-xs text-slate-600 space-y-1.5">
        <p><span class="font-bold">Store ID:</span> <span class="font-mono">${state.storeId}</span></p>
        <p><span class="font-bold">الموظفون:</span> ${limitLabel}</p>
        <p><span class="font-bold">نهاية التجربة / الاشتراك:</span> ${trialEndsAt}</p>
        ${pendingPlan ? `<p class="text-amber-700 font-bold">بانتظار ربط الدفع للباقة: ${pendingPlan}</p>` : ""}
      </div>
    </div>

    <div class="bg-white rounded-3xl border border-slate-100 p-5 shadow-sm space-y-3">
      <div class="flex items-center justify-between">
        <h4 class="text-xs font-extrabold text-slate-900">باقات عدد الموظفين (جاهزة لربط الدفع لاحقاً)</h4>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">IAP / Webhook Ready</span>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        ${BILLING_CONFIG.plans.map(p => {
          const isCurrent = plan === p.id || (plan === "trial" && p.staffLimit === staffLimit);
          const seatsText = p.staffLimit >= 9999 ? "موظفون غير محدودين" : `حتى ${p.staffLimit} موظفين`;
          return `
            <div class="p-3.5 rounded-2xl border ${isCurrent ? "border-indigo-500 bg-indigo-50/40" : "border-slate-200 bg-slate-50/50"} flex flex-col justify-between gap-3">
              <div>
                <p class="text-xs font-extrabold text-slate-900">${state.lang === "ar" ? p.nameAr : p.nameEn}</p>
                <p class="text-[11px] font-bold text-indigo-700 mt-0.5">${seatsText}</p>
                <p class="text-[10px] text-slate-500 mt-1">كل المزايا مفتوحة</p>
              </div>
              <button type="button" onclick="prepareSubscriptionPlan('${p.id}')" class="w-full py-2 rounded-xl text-[11px] font-extrabold transition ${isCurrent ? "bg-indigo-600 text-white" : "bg-white border border-slate-300 text-slate-800 hover:bg-slate-100"}">
                ${isCurrent ? "الباقة الحالية" : "اختيار للربط لاحقاً"}
              </button>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

window.prepareSubscriptionPlan = async function(planId) {
  if (!isStoreOwner()) return;
  const planObj = BILLING_CONFIG.plans.find(p => p.id === planId);
  if (!planObj) return;
  setLoading(true);
  try {
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), {
      pendingPlan: planObj.id, pendingStaffLimit: planObj.staffLimit, billingProvider: BILLING_CONFIG.provider, updatedAt: Date.now()
    }));
    showToast("تم حفظ اختيار الباقة. التفعيل التلقائي سيعمل فور ربط حساب الدفع.", "info");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

function findInventoryEntryByBarcode(code) {
  const clean = String(code || "").trim().toLowerCase();
  if (!clean) return null;
  const found = Object.entries(state.inventory || {}).find(([, item]) => {
    const bc = String(item?.barcode || "").trim().toLowerCase();
    const sku = String(item?.sku || "").trim().toLowerCase();
    return (bc && bc === clean) || (sku && sku === clean);
  });
  return found ? { id: found[0], ...found[1] } : null;
}

window.openBarcodeScannerModal = async function(mode = "auto") {
  const canManageInv = can("canManageInventory");
  openModal("مسح الباركود بالكاميرا", `
    <div class="space-y-3">
      <div class="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-2xl text-xs font-bold">
        <button type="button" onclick="openBarcodeScannerModal('auto')" class="py-2 rounded-xl ${mode === "auto" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600"}">تلقائي</button>
        <button type="button" onclick="openBarcodeScannerModal('in')" class="py-2 rounded-xl ${mode === "in" ? "bg-white text-emerald-700 shadow-sm" : "text-slate-600"}">إدخال (+)</button>
        ${canManageInv
          ? `<button type="button" onclick="openBarcodeScannerModal('delete')" class="py-2 rounded-xl ${mode === "delete" ? "bg-white text-rose-700 shadow-sm" : "text-slate-600"}">حذف صنف</button>`
          : `<button type="button" onclick="openBarcodeScannerModal('out')" class="py-2 rounded-xl ${mode === "out" ? "bg-white text-amber-700 shadow-sm" : "text-slate-600"}">صرف (-)</button>`
        }
      </div>
      <div class="relative rounded-2xl overflow-hidden bg-slate-950 aspect-video flex items-center justify-center">
        <video id="barcode-video" autoplay playsinline muted class="w-full h-full object-cover"></video>
        <div class="pointer-events-none absolute inset-x-8 h-0.5 bg-emerald-400/80 shadow-[0_0_12px_#34d399]"></div>
      </div>
      <form onsubmit="handleManualBarcodeSubmit(event, '${mode}')" class="flex gap-2">
        <input type="text" id="manual-barcode-input" placeholder="أو اكتب الباركود يدوياً..." class="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono" dir="ltr" />
        <button type="submit" class="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold">تنفيذ</button>
      </form>
      <p id="barcode-status-msg" class="text-[11px] text-slate-500 text-center">وجّه الكاميرا نحو الباركود...</p>
    </div>
  `);
  await startBarcodeCamera(mode);
};

async function startBarcodeCamera(mode) {
  stopBarcodeScanner();
  const statusEl = document.getElementById("barcode-status-msg");
  const videoEl = document.getElementById("barcode-video");
  if (!navigator.mediaDevices?.getUserMedia || !videoEl) {
    if (statusEl) statusEl.textContent = "الكاميرا غير مدعومة هنا؛ استخدم الإدخال اليدوي.";
    return;
  }
  try {
    barcodeStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false
    });
    videoEl.srcObject = barcodeStream;
    await videoEl.play();

    if ("BarcodeDetector" in window) {
      const detector = new window.BarcodeDetector({
        formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"]
      });
      if (statusEl) statusEl.textContent = "جاري المسح (BarcodeDetector)...";
      barcodeScanTimer = setInterval(async () => {
        if (!videoEl || videoEl.readyState < 2) return;
        try {
          const codes = await detector.detect(videoEl);
          if (codes?.[0]?.rawValue) {
            stopBarcodeScanner();
            await handleScannedBarcode(String(codes[0].rawValue).trim(), mode);
          }
        } catch (_) {}
      }, 350);
      return;
    }

    if (window.ZXing?.BrowserMultiFormatReader) {
      zxingReader = new window.ZXing.BrowserMultiFormatReader();
      if (statusEl) statusEl.textContent = "جاري المسح عبر ZXing (iOS/Safari)...";
      zxingReader.decodeFromVideoElementContinuously(videoEl, async (result) => {
        if (result?.getText) {
          const code = String(result.getText()).trim();
          stopBarcodeScanner();
          await handleScannedBarcode(code, mode);
        }
      });
      return;
    }

    if (statusEl) statusEl.textContent = "المتصفح لا يدعم قراءة الباركود تلقائياً؛ استخدم الإدخال اليدوي.";
  } catch (_) {
    if (statusEl) statusEl.textContent = "تعذر فتح الكاميرا (تحقق من الصلاحية). يمكنك الإدخال يدوياً.";
  }
}

window.handleManualBarcodeSubmit = async function(e, mode) {
  e.preventDefault();
  const code = document.getElementById("manual-barcode-input")?.value?.trim();
  if (!code) return;
  stopBarcodeScanner();
  await handleScannedBarcode(code, mode);
};

async function handleScannedBarcode(code, mode) {
  const existing = findInventoryEntryByBarcode(code);
  const canManageInv = can("canManageInventory");
  if (mode === "delete") {
    if (!canManageInv) return showToast("حذف الأصناف غير متاح لصلاحياتك", "error");
    if (!existing) return showToast(`لا يوجد صنف بالباركود: ${code}`, "error");
    openModal("تأكيد حذف الصنف بالباركود", `
      <div class="space-y-3 text-xs">
        <p class="text-slate-700">هل تريد حذف الصنف <b>${existing.name}</b> (الباركود: <span class="font-mono">${code}</span>، الكمية: <b>${existing.qty || 0}</b>)؟</p>
        <div class="flex gap-2">
          <button type="button" onclick="confirmDeleteByBarcode('${existing.id}', '${code}')" class="flex-1 py-3 rounded-2xl bg-rose-600 text-white font-bold">حذف نهائي</button>
          <button type="button" onclick="closeModal()" class="px-4 py-3 rounded-2xl bg-slate-100 text-slate-700 font-bold">إلغاء</button>
        </div>
      </div>
    `);
    return;
  }
  if (mode === "out") {
    if (!existing) return showToast(`لا يوجد صنف بالباركود: ${code}`, "error");
    openStockAdjustModal(existing.id, "out");
    return;
  }
  if (existing) openStockAdjustModal(existing.id, "in");
  else if (canManageInv) { showToast(`باركود جديد (${code}) — أضف الصنف الآن`, "info"); openProductModal(code); }
  else showToast(`لا يوجد صنف بالباركود: ${code}`, "error");
}

window.confirmDeleteByBarcode = async function(itemId, code) {
  const item = state.inventory?.[itemId];
  setLoading(true);
  try {
    await withTimeout(remove(ref(db, `commercial_stores/${state.storeId}/inventory/${itemId}`)));
    if (state.expandedInventoryId === itemId) state.expandedInventoryId = null;
    await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), {
      type: "delete_barcode", itemName: item?.name || code, user: state.profile?.name || "", note: `حذف بالباركود ${code}`, ts: Date.now()
    }));
    await writeAuditLog("inventory_delete_barcode", item?.name || code, code);
    closeModal(); showToast("تم حذف الصنف بالباركود", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.toggleInventoryMenu = function(itemId) {
  state.expandedInventoryId = state.expandedInventoryId === itemId ? null : itemId;
  renderApp();
};

// ==================== QUICK STOCKTAKE & RESTOCK LIST ====================
window.openQuickStocktakeModal = function() {
  if (!can("canManageInventory")) return;
  const entries = Object.entries(state.inventory || {});
  openModal("الجرد السريع (Quick Stocktake)", `
    <form onsubmit="applyQuickStocktake(event)" class="space-y-3 text-xs">
      <p class="text-slate-500">أدخل الكمية الفعلية لكل صنف لحساب الفروقات (+/-) واعتمادها.</p>
      <div class="max-h-72 overflow-y-auto space-y-2">
        ${entries.map(([id, item]) => `
          <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <p class="font-bold text-slate-900 truncate">${item.name}</p>
              <p class="text-[10px] font-mono text-slate-500">الحالي: ${item.qty || 0}</p>
            </div>
            <input type="number" min="0" data-stocktake-id="${id}" value="${item.qty || 0}" class="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-center" dir="ltr" />
          </div>
        `).join("") || `<p class="text-center text-slate-400 py-4">${t("noData")}</p>`}
      </div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-extrabold text-sm">اعتماد الجرد وتحديث المخزون</button>
    </form>
  `);
};

window.applyQuickStocktake = async function(e) {
  e.preventDefault();
  if (!can("canManageInventory")) return;
  const inputs = Array.from(document.querySelectorAll("[data-stocktake-id]"));
  const diffs = [];
  setLoading(true);
  try {
    for (const inp of inputs) {
      const id = inp.getAttribute("data-stocktake-id");
      const item = state.inventory?.[id];
      if (!item) continue;
      const actualQty = Math.max(0, Number(inp.value || 0));
      const oldQty = Number(item.qty || 0);
      if (actualQty !== oldQty) {
        const diff = actualQty - oldQty;
        diffs.push(`${item.name} (${diff > 0 ? "+" : ""}${diff})`);
        await update(ref(db, `commercial_stores/${state.storeId}/inventory/${id}`), { qty: actualQty, updatedAt: Date.now() });
        await push(ref(db, `commercial_stores/${state.storeId}/logs`), {
          type: "stocktake", itemName: item.name, delta: diff, user: state.profile?.name || "", note: `جرد فعلي: ${oldQty} → ${actualQty}`, ts: Date.now()
        });
      }
    }
    if (diffs.length > 0) await writeAuditLog("stocktake", "المخزون", diffs.slice(0, 10).join("، "));
    closeModal();
    showToast(diffs.length ? `تم اعتماد الجرد (${diffs.length} صنف متغير)` : "لا توجد فروقات في الجرد", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.openRestockListModal = function() {
  const lowItems = Object.entries(state.inventory || {})
    .map(([id, v]) => ({ id, ...v }))
    .filter(i => Number(i.qty || 0) <= Number(i.minStock || 5));
  openModal(`قائمة التوريد (${lowItems.length})`, `
    <div class="space-y-3 text-xs">
      ${lowItems.length === 0 ? `<p class="text-center text-slate-400 py-4">جميع الأصناف فوق الحد الأدنى</p>` : `
        <div class="space-y-1.5 max-h-64 overflow-y-auto">
          ${lowItems.map(i => {
            const suggested = Math.max(10, Number(i.minStock || 5) * 2 - Number(i.qty || 0));
            return `<div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex justify-between items-center"><span class="font-bold text-slate-900">${i.name} (حالي: ${i.qty || 0})</span><span class="font-mono font-bold text-amber-800">طلب: +${suggested}</span></div>`;
          }).join("")}
        </div>
        <button type="button" onclick="exportRestockCSV()" class="w-full py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm">تنزيل قائمة التوريد CSV</button>
      `}
    </div>
  `);
};

window.exportRestockCSV = function() {
  const lowItems = Object.values(state.inventory || {}).filter(i => Number(i.qty || 0) <= Number(i.minStock || 5));
  const headers = ["Name", "Barcode", "Current Qty", "Min Stock", "Suggested Order"];
  const rows = lowItems.map(i => {
    const suggested = Math.max(10, Number(i.minStock || 5) * 2 - Number(i.qty || 0));
    return [i.name || "", i.barcode || i.sku || "", i.qty || 0, i.minStock || 5, suggested].map(escapeCsvCell).join(",");
  });
  const csv = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a"); a.href = url; a.download = `restock_${state.storeId}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  showToast("تم تنزيل قائمة التوريد CSV", "success");
};

function renderInventorySection(canManageInv) {
  const q = (state.searchQuery || "").toLowerCase();
  const items = Object.entries(state.inventory)
    .map(([id, val]) => ({ id, ...val }))
    .filter(item =>
      !q ||
      (item.name || "").toLowerCase().includes(q) ||
      (item.sku || "").toLowerCase().includes(q) ||
      (item.barcode || "").toLowerCase().includes(q)
    );

  return `
    <div class="flex items-center gap-2 flex-wrap">
      <input type="text" value="${state.searchQuery}" oninput="state.searchQuery=this.value; renderApp();" placeholder="${t("searchPlaceholder")}" class="flex-1 min-w-[180px] px-4 py-3 rounded-2xl bg-white border border-slate-200 text-xs" />
      <button type="button" onclick="openBarcodeScannerModal('auto')" class="px-3.5 py-3 rounded-2xl bg-slate-900 text-white font-bold text-xs shrink-0 flex items-center gap-1.5">
        <i data-lucide="scan-barcode" class="w-4 h-4"></i>
        <span>مسح باركود</span>
      </button>
      ${canManageInv ? `
        <button type="button" onclick="openQuickStocktakeModal()" class="px-3 py-3 rounded-2xl bg-amber-500 text-white font-bold text-xs shrink-0">جرد سريع</button>
        <button type="button" onclick="openRestockListModal()" class="px-3 py-3 rounded-2xl bg-emerald-600 text-white font-bold text-xs shrink-0">توريد</button>
        <button type="button" onclick="openProductModal()" class="px-4 py-3 rounded-2xl bg-indigo-600 text-white font-bold text-xs shrink-0">+ ${t("addItem")}</button>
      ` : ""}
    </div>
    <div class="space-y-2.5">
      ${items.length === 0 ? `<div class="bg-white rounded-3xl p-8 text-center text-xs text-slate-400">${t("noData")}</div>` : items.map(item => {
        const code = item.barcode || item.sku || "";
        const isOpen = state.expandedInventoryId === item.id;
        return `
          <div class="bg-white rounded-2xl border ${isOpen ? "border-indigo-300 shadow-md" : "border-slate-100 shadow-sm"} overflow-hidden transition">
            <button type="button" onclick="toggleInventoryMenu('${item.id}')" class="w-full p-4 flex items-start justify-between text-start hover:bg-slate-50/70 transition">
              <div>
                <div class="flex items-center gap-1.5">
                  <h3 class="font-bold text-sm text-slate-900">${item.name}</h3>
                  <i data-lucide="${isOpen ? "chevron-up" : "chevron-down"}" class="w-4 h-4 text-slate-400"></i>
                </div>
                ${code ? `<p class="text-[11px] font-mono text-slate-400 mt-0.5">باركود: ${code}</p>` : ""}
              </div>
              <div class="text-end">
                <span class="text-lg font-extrabold text-slate-900">${item.qty || 0}</span>
                <span class="block text-[11px] font-bold text-indigo-600">${formatMoney(item.sellPrice || item.cost || 0)}</span>
              </div>
            </button>
            ${isOpen ? `
              <div class="px-4 pb-4 pt-2.5 border-t border-slate-100 bg-slate-50/70 space-y-2">
                <div class="grid grid-cols-2 gap-2">
                  ${canManageInv ? `<button type="button" onclick="openStockAdjustModal('${item.id}', 'in')" class="py-2.5 px-3 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="plus" class="w-4 h-4"></i><span>${t("stockIn")}</span></button>` : ""}
                  <button type="button" onclick="openStockAdjustModal('${item.id}', 'out')" class="${canManageInv ? "" : "col-span-2"} py-2.5 px-3 rounded-xl bg-amber-500 text-white font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="minus" class="w-4 h-4"></i><span>${t("stockOut")}</span></button>
                </div>
                ${canManageInv ? `
                  <div class="grid grid-cols-2 gap-2">
                    <button type="button" onclick="openEditProductModal('${item.id}')" class="py-2.5 px-3 rounded-xl bg-white border border-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-100"><i data-lucide="pencil" class="w-3.5 h-3.5"></i><span>تعديل الصنف</span></button>
                    <button type="button" onclick="confirmDeleteProduct('${item.id}')" class="py-2.5 px-3 rounded-xl bg-rose-50 text-rose-600 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-rose-100"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i><span>حذف</span></button>
                  </div>
                ` : ""}
              </div>
            ` : ""}
          </div>
        `;
      }).join("")}
    </div>
  `;
}

window.openProductModal = function(prefillBarcode = "") {
  if (!can("canManageInventory")) return showToast("لا تملك صلاحية إضافة الأصناف", "error");
  const safeCode = String(prefillBarcode || "").replace(/"/g, "&quot;");
  openModal(t("addItem"), `
    <form onsubmit="saveProduct(event)" class="space-y-3">
      <input type="text" id="prod-name" required placeholder="اسم الصنف" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      <div class="grid grid-cols-2 gap-2.5">
        <input type="text" id="prod-sku" value="${safeCode}" placeholder="باركود (اختياري)" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" />
        <input type="text" id="prod-cat" placeholder="القسم" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </div>
      <div class="grid grid-cols-3 gap-2">
        <input type="number" id="prod-qty" required min="0" value="10" placeholder="الكمية" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input type="number" step="0.01" id="prod-cost" required min="0" value="5" placeholder="التكلفة" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input type="number" step="0.01" id="prod-sell" required min="0" value="10" placeholder="البيع" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">حفظ الصنف</button>
    </form>
  `);
};

window.saveProduct = async function(e) {
  e.preventDefault();
  if (!can("canManageInventory")) return;
  const name = document.getElementById("prod-name").value.trim();
  const skuOrBarcode = (document.getElementById("prod-sku")?.value || "").trim();
  const qty = Number(document.getElementById("prod-qty").value || 0);
  setLoading(true);
  try {
    await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/inventory`), {
      name, sku: skuOrBarcode, barcode: skuOrBarcode,
      category: document.getElementById("prod-cat").value.trim() || "General",
      qty, cost: Number(document.getElementById("prod-cost").value || 0),
      sellPrice: Number(document.getElementById("prod-sell").value || 0), minStock: 5, updatedAt: Date.now()
    }));
    closeModal(); showToast("تمت إضافة الصنف", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.openEditProductModal = function(itemId) {
  if (!can("canManageInventory")) return;
  const item = state.inventory?.[itemId]; if (!item) return;
  openModal("تعديل الصنف", `
    <form onsubmit="saveProductEdit(event, '${itemId}')" class="space-y-3">
      <input type="text" id="edit-prod-name" value="${String(item.name || "").replace(/"/g, "&quot;")}" required placeholder="اسم الصنف" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      <div class="grid grid-cols-2 gap-2.5">
        <input type="text" id="edit-prod-sku" value="${String(item.barcode || item.sku || "").replace(/"/g, "&quot;")}" placeholder="باركود (اختياري)" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" />
        <input type="text" id="edit-prod-cat" value="${String(item.category || "General").replace(/"/g, "&quot;")}" placeholder="القسم" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </div>
      <div class="grid grid-cols-3 gap-2">
        <input type="number" id="edit-prod-qty" required min="0" value="${item.qty || 0}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input type="number" step="0.01" id="edit-prod-cost" required min="0" value="${item.cost || 0}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input type="number" step="0.01" id="edit-prod-sell" required min="0" value="${item.sellPrice || 0}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">حفظ التعديلات</button>
    </form>
  `);
};

window.saveProductEdit = async function(e, itemId) {
  e.preventDefault();
  if (!can("canManageInventory")) return;
  const name = document.getElementById("edit-prod-name").value.trim();
  const skuOrBarcode = (document.getElementById("edit-prod-sku")?.value || "").trim();
  const category = document.getElementById("edit-prod-cat").value.trim() || "General";
  const qty = Number(document.getElementById("edit-prod-qty").value || 0);
  const cost = Number(document.getElementById("edit-prod-cost").value || 0);
  const sellPrice = Number(document.getElementById("edit-prod-sell").value || 0);
  setLoading(true);
  try {
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/inventory/${itemId}`), {
      name, sku: skuOrBarcode, barcode: skuOrBarcode, category, qty, cost, sellPrice, updatedAt: Date.now()
    }));
    await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), {
      type: "edit_item", itemName: name, user: state.profile?.name || "", note: `تعديل الصنف (الكمية: ${qty})`, ts: Date.now()
    }));
    closeModal(); showToast("تم تحديث الصنف", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.confirmDeleteProduct = function(itemId) {
  if (!can("canManageInventory")) return;
  const item = state.inventory?.[itemId]; if (!item) return;
  openModal("تأكيد حذف الصنف", `
    <div class="space-y-3 text-xs">
      <p class="text-slate-700">هل تريد حذف الصنف <b>${item.name}</b> (الكمية: <b>${item.qty || 0}</b>) نهائياً؟</p>
      <div class="flex gap-2">
        <button type="button" onclick="deleteProduct('${itemId}'); closeModal();" class="flex-1 py-3 rounded-2xl bg-rose-600 text-white font-bold">حذف نهائي</button>
        <button type="button" onclick="closeModal()" class="px-4 py-3 rounded-2xl bg-slate-100 text-slate-700 font-bold">إلغاء</button>
      </div>
    </div>
  `);
};

window.openStockAdjustModal = function(itemId, type) {
  const item = state.inventory[itemId]; if (!item) return;
  openModal(`${type === "in" ? t("stockIn") : t("stockOut")} — ${item.name}`, `
    <form onsubmit="submitStockAdjust(event, '${itemId}', '${type}')" class="space-y-3">
      <input type="number" id="adj-qty" required min="1" value="1" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      <input type="text" id="adj-note" placeholder="ملاحظة" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      <button type="submit" class="w-full py-3 rounded-2xl ${type === "in" ? "bg-emerald-600" : "bg-amber-600"} text-white font-bold text-sm">تأكيد</button>
    </form>
  `);
};

window.submitStockAdjust = async function(e, itemId, type) {
  e.preventDefault();
  const item = state.inventory[itemId];
  const delta = Number(document.getElementById("adj-qty").value || 0);
  setLoading(true);
  try {
    if (can("canManageInventory")) {
      const nextQty = type === "in" ? Number(item.qty || 0) + delta : Math.max(0, Number(item.qty || 0) - delta);
      await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/inventory/${itemId}`), { qty: nextQty, updatedAt: Date.now() }));
    }
    await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), {
      type, itemName: item.name, delta, user: state.profile.name, note: document.getElementById("adj-note").value.trim(), ts: Date.now()
    }));
    closeModal(); showToast("تم تسجيل الحركة", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.deleteProduct = async function(itemId) {
  if (!can("canManageInventory")) return;
  setLoading(true);
  try {
    await withTimeout(remove(ref(db, `commercial_stores/${state.storeId}/inventory/${itemId}`)));
    if (state.expandedInventoryId === itemId) state.expandedInventoryId = null;
    showToast("تم حذف الصنف", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

function renderLogsSection() {
  if (!can("canViewLogs")) return `<div class="bg-white rounded-3xl p-8 text-center text-xs text-rose-600 font-bold">لا تملك صلاحية عرض الحركات</div>`;
  const list = Object.values(state.logs).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const audits = Object.values(state.auditLogs || {}).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 15);
  return `
    <div class="space-y-2">${list.length === 0 ? `<div class="bg-white rounded-3xl p-8 text-center text-xs text-slate-400">${t("noData")}</div>` : list.map(l => `<div class="bg-white rounded-2xl p-3.5 border border-slate-100 flex justify-between text-xs"><span><b>${l.itemName || ""}</b> • ${l.note || ""}</span><span class="text-slate-400 font-mono">${formatTimeAMPM(l.ts)}</span></div>`).join("")}</div>
    ${audits.length ? `
      <div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-2">
        <h3 class="text-xs font-extrabold text-slate-800">سجل التدقيق الإداري (Audit Log)</h3>
        ${audits.map(a => `<div class="p-2.5 rounded-xl bg-slate-50 flex justify-between items-center text-[11px]"><span><b>${a.byName || ""}</b> • ${a.action} (${a.target || ""}) ${a.details ? "— " + a.details : ""}</span><span class="text-slate-400 font-mono">${formatTimeAMPM(a.ts)}</span></div>`).join("")}
      </div>
    ` : ""}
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
          <h3 class="font-extrabold text-xs">${headingLabel} (${tasks.length})</h3>
          <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${openCount} ${t("notDoneBadge")}</span>
        </div>
        ${mgrMode ? `<button type="button" onclick="openAssignTaskModal()" class="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold">+ ${t("assignTask")}</button>` : ""}
      </div>
      ${tasks.length === 0 ? `<p class="text-xs text-slate-400 text-center py-4">${t("noData")}</p>` : tasks.map(tk => {
        const memberName = tk.assignedTo && tk.assignedTo !== "all"
          ? (state.members?.[tk.assignedTo]?.name || (tk.assignedTo === myUid ? state.profile?.name : "موظف"))
          : t("assignedToAll");
        const assigneeLabel = `${t("assignedToPrefix")} ${memberName}`;
        const statusBadge = tk.done
          ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">${t("doneBadge")}</span>`
          : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${t("notDoneBadge")}</span>`;
        const repeatBadge = tk.repeat && tk.repeat !== "none"
          ? `<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">${tk.repeat === "daily" ? "يومي" : "أسبوعي"}</span>`
          : "";
        const completedInfo = tk.done && tk.completedByName
          ? `<span class="text-[10px] text-emerald-700 font-bold block mt-0.5">${t("completedByLabel")}: ${tk.completedByName} • ${formatTimeAMPM(tk.completedAt)}${tk.proofNote ? " — " + tk.proofNote : ""}</span>`
          : "";

        return `
          <div class="p-3.5 rounded-2xl border ${tk.done ? "border-emerald-200/70 bg-emerald-50/30" : "border-amber-200/70 bg-amber-50/20"} flex flex-col gap-2.5">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <p class="text-xs font-extrabold ${tk.done ? "line-through text-slate-400" : "text-slate-900"}">${tk.title}</p>
                  ${statusBadge}
                  ${repeatBadge}
                </div>
                <p class="text-[10px] text-slate-500 mt-0.5">${assigneeLabel}${tk.dueDate ? ` • استحقاق: <span class="font-mono">${tk.dueDate}</span>` : ""}</p>
                ${completedInfo}
              </div>
              <button type="button" onclick="${tk.done ? `toggleTask('${tk.id}', false)` : `openTaskCompleteModal('${tk.id}')`}" class="px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0 transition ${tk.done ? "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100" : "bg-white border border-emerald-600 text-emerald-700 hover:bg-emerald-50"}">
                ${tk.done ? t("undoDone") : t("markDone")}
              </button>
            </div>
            ${mgrMode ? `
              <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/60">
                <button type="button" onclick="openEditTaskModal('${tk.id}')" class="px-3 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-bold hover:bg-slate-50">${t("editTask")}</button>
                <button type="button" onclick="deleteTask('${tk.id}')" class="px-3 py-1 rounded-lg bg-rose-50 text-rose-600 text-[11px] font-bold hover:bg-rose-100">${t("deleteTask")}</button>
              </div>
            ` : ""}
          </div>
        `;
      }).join("")}
    </div>
  `;
}

window.openTaskCompleteModal = function(taskId) {
  const tk = state.tasks?.[taskId];
  if (!tk) return;
  openModal("تأكيد إنجاز المهمة", `
    <form onsubmit="submitTaskComplete(event, '${taskId}')" class="space-y-3 text-xs">
      <p class="font-bold text-slate-800">${tk.title}</p>
      <div><label class="block font-bold mb-1">ملاحظة إثبات (اختياري)</label><input type="text" id="task-proof-note" placeholder="مثال: تم ترتيب الرفوف..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm">${t("markDone")}</button>
    </form>
  `);
};

window.submitTaskComplete = async function(e, taskId) {
  e.preventDefault();
  const proofNote = document.getElementById("task-proof-note")?.value?.trim() || "";
  closeModal();
  await toggleTask(taskId, true, proofNote);
};

window.openAssignTaskModal = function() {
  const staffOptions = Object.values(state.members || {}).filter(m => m.role !== "owner").map(m => `<option value="${m.uid}">${m.name}${m.jobTitle ? " (" + m.jobTitle + ")" : ""}</option>`).join("");
  const today = new Date().toISOString().slice(0, 10);
  openModal(t("assignTask"), `
    <form onsubmit="createTask(event)" class="space-y-3 text-xs">
      <input type="text" id="task-title" required placeholder="عنوان المهمة..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      <div class="grid grid-cols-2 gap-2.5">
        <div>
          <label class="block font-bold text-slate-700 mb-1">إسناد إلى</label>
          <select id="task-assignee" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white">
            <option value="all">${t("assignedToAll")}</option>${staffOptions}
          </select>
        </div>
        <div>
          <label class="block font-bold text-slate-700 mb-1">التكرار</label>
          <select id="task-repeat" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white">
            <option value="none">مرة واحدة</option>
            <option value="daily">يومي</option>
            <option value="weekly">أسبوعي</option>
          </select>
        </div>
      </div>
      <div>
        <label class="block font-bold text-slate-700 mb-1">موعد التسليم</label>
        <input type="date" id="task-due" value="${today}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" />
      </div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-slate-900 text-white font-bold text-sm">حفظ المهمة</button>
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
      done: false, createdBy: state.profile?.uid || "", createdAt: Date.now()
    }));
    closeModal(); showToast("تمت إضافة وإسناد المهمة", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.openEditTaskModal = function(taskId) {
  if (!hasManagerAccess()) return;
  const tk = state.tasks?.[taskId]; if (!tk) return;
  const staffOptions = Object.values(state.members || {}).filter(m => m.role !== "owner").map(m => `<option value="${m.uid}" ${tk.assignedTo === m.uid ? "selected" : ""}>${m.name}${m.jobTitle ? " (" + m.jobTitle + ")" : ""}</option>`).join("");
  openModal(`${t("editTask")} — المهمة`, `
    <form onsubmit="saveTaskEdit(event, '${taskId}')" class="space-y-3 text-xs">
      <input type="text" id="edit-task-title" value="${(tk.title || "").replace(/"/g, "&quot;")}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      <div class="grid grid-cols-2 gap-2.5">
        <select id="edit-task-assignee" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white">
          <option value="all" ${!tk.assignedTo || tk.assignedTo === "all" ? "selected" : ""}>${t("assignedToAll")}</option>${staffOptions}
        </select>
        <select id="edit-task-repeat" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white">
          <option value="none" ${(tk.repeat || "none") === "none" ? "selected" : ""}>مرة واحدة</option>
          <option value="daily" ${tk.repeat === "daily" ? "selected" : ""}>يومي</option>
          <option value="weekly" ${tk.repeat === "weekly" ? "selected" : ""}>أسبوعي</option>
        </select>
      </div>
      <div class="grid grid-cols-2 gap-2.5">
        <input type="date" id="edit-task-due" value="${tk.dueDate || ""}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" />
        <select id="edit-task-status" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white">
          <option value="open" ${!tk.done ? "selected" : ""}>${t("notDoneBadge")}</option>
          <option value="done" ${tk.done ? "selected" : ""}>${t("doneBadge")}</option>
        </select>
      </div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">حفظ التعديلات</button>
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
    closeModal(); showToast("تم تحديث المهمة", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.deleteTask = async function(taskId) {
  if (!hasManagerAccess()) return;
  setLoading(true);
  try {
    await withTimeout(remove(ref(db, `commercial_stores/${state.storeId}/tasks/${taskId}`)));
    delete state.tasks[taskId];
    showToast("تم حذف المهمة", "info"); syncTasksSectionUI();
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
        title: tk.title, assignedTo: tk.assignedTo || "all", repeat: tk.repeat,
        dueDate: baseDate.toISOString().slice(0, 10), done: false, createdBy: state.profile?.uid || "", createdAt: now
      });
    }
    showToast(done ? "تم تسجيل إنجاز المهمة" : "تمت إعادة فتح المهمة", "success");
  } catch (err) { showToast(formatErr(err), "error"); }
};

// ==================== PAYROLL CSV ====================
function getDefaultPayrollRange() {
  const now = new Date();
  return { start: new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10), end: now.toISOString().slice(0, 10) };
}

function calcMemberPayrollForRange(member, att = {}, startMs, endMs, overtimeMult = 1.5) {
  const entries = Object.values(att.entries || {}).filter(e => Number(e?.ts || 0) >= startMs && Number(e?.ts || 0) <= endMs);
  let grossSec = 0, breakSec = 0;
  if (entries.length > 0) {
    const sorted = [...entries].sort((a, b) => Number(a.ts) - Number(b.ts));
    let workStart = null, breakStart = null;
    for (const e of sorted) {
      const ts = Number(e.ts || 0);
      if (e.type === "in") {
        if (breakStart !== null) { breakSec += Math.max(0, Math.floor((ts - breakStart) / 1000)); breakStart = null; }
        workStart = ts;
      } else if (e.type === "break") {
        if (workStart !== null) { grossSec += Math.max(0, Math.floor((ts - workStart) / 1000)); workStart = null; }
        breakStart = ts;
      } else if (e.type === "out") {
        if (workStart !== null) { grossSec += Math.max(0, Math.floor((ts - workStart) / 1000)); workStart = null; }
        if (breakStart !== null) { breakSec += Math.max(0, Math.floor((ts - breakStart) / 1000)); breakStart = null; }
      }
    }
    const capNow = Math.min(Date.now(), endMs);
    if (workStart !== null && capNow > workStart) grossSec += Math.floor((capNow - workStart) / 1000);
    if (breakStart !== null && capNow > breakStart) breakSec += Math.floor((capNow - breakStart) / 1000);
  } else {
    grossSec = Number(att.grossSeconds || att.totalSeconds || 0);
    breakSec = Number(att.breakSeconds || 0);
  }

  const netSec = grossSec;
  const workedHours = netSec / 3600;
  const daysCount = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
  const standardHours = daysCount * 8;
  const regularHours = Math.min(workedHours, standardHours);
  const overtimeHours = Math.max(0, workedHours - standardHours);

  const payRate = Number(member.payRate || 0);
  const payType = member.payType || "monthly";
  let basePay = payType === "hourly" ? regularHours * payRate : payType === "weekly" ? payRate * (daysCount / 7) : payRate * (daysCount / 30);
  let overtimePay = payType === "hourly" ? overtimeHours * payRate * overtimeMult : 0;

  return {
    grossHours: (grossSec / 3600).toFixed(2), breakHours: (breakSec / 3600).toFixed(2),
    workedHours: workedHours.toFixed(2), regularHours: regularHours.toFixed(2), overtimeHours: overtimeHours.toFixed(2),
    basePay: basePay.toFixed(2), overtimePay: overtimePay.toFixed(2), totalPay: (basePay + overtimePay).toFixed(2)
  };
}

function escapeCsvCell(v) { return `"${String(v ?? "").replace(/"/g, '""')}"`; }

window.togglePayrollSelectAll = function(checked) {
  document.querySelectorAll(".payroll-staff-cb").forEach(cb => { cb.checked = Boolean(checked); });
  updatePayrollSelectedCount();
};

window.updatePayrollSelectedCount = function() {
  const all = document.querySelectorAll(".payroll-staff-cb");
  const selected = document.querySelectorAll(".payroll-staff-cb:checked");
  const countEl = document.getElementById("payroll-selected-count");
  const allBtn = document.getElementById("payroll-select-all-btn");
  if (countEl) countEl.textContent = `${selected.length} / ${all.length}`;
  if (allBtn) {
    const allChecked = all.length > 0 && selected.length === all.length;
    allBtn.textContent = allChecked ? "إلغاء تحديد الكل" : "تحديد الكل";
    allBtn.dataset.checked = allChecked ? "1" : "0";
  }
};

window.openExportPayrollModal = function() {
  if (!can("canViewPayroll")) return showToast("لا تملك صلاحية تصدير الرواتب", "error");
  const { start, end } = getDefaultPayrollRange();
  const members = Object.values(state.members || {}).filter(m => m.role !== "owner");
  const staffListHtml = members.length === 0
    ? `<p class="text-center text-slate-400 py-4">${t("noData")}</p>`
    : members.map(m => `
        <label class="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer hover:border-indigo-300 transition">
          <div class="flex items-center gap-2.5 min-w-0">
            <input type="checkbox" value="${m.uid}" checked onchange="updatePayrollSelectedCount()" class="payroll-staff-cb w-4 h-4 accent-emerald-600 rounded shrink-0" />
            <div class="min-w-0">
              <p class="font-bold text-slate-900 truncate">${m.name || m.uid}</p>
              <p class="text-[10px] text-slate-500 truncate">${t("staffRole")}${m.jobTitle ? " • " + m.jobTitle : ""}</p>
            </div>
          </div>
          <span class="text-[10px] font-mono text-slate-500 shrink-0">${Number(m.payRate || 0).toFixed(2)} (${m.payType || "monthly"})</span>
        </label>
      `).join("");

  openModal("تصدير رواتب الموظفين (CSV)", `
    <form onsubmit="exportAllStaffPayrollCSV(event)" class="space-y-3.5 text-xs">
      <div class="grid grid-cols-2 gap-2.5">
        <div><label class="block font-bold text-slate-700 mb-1">من تاريخ</label><input type="date" id="payroll-start" value="${start}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
        <div><label class="block font-bold text-slate-700 mb-1">إلى تاريخ</label><input type="date" id="payroll-end" value="${end}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
      </div>
      <div>
        <label class="block font-bold text-slate-700 mb-1">معامل الإضافي (للموظفين بالساعة)</label>
        <select id="payroll-ot-mult" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">
          <option value="1">1x</option><option value="1.25">1.25x</option><option value="1.5" selected>1.5x</option><option value="2">2x</option>
        </select>
      </div>
      <div class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-bold text-slate-700">الموظفون المطلوب تصديرهم (<span id="payroll-selected-count" class="font-mono text-emerald-700">${members.length} / ${members.length}</span>)</span>
          <button type="button" id="payroll-select-all-btn" data-checked="1" onclick="togglePayrollSelectAll(this.dataset.checked !== '1')" class="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] hover:bg-indigo-100 transition">إلغاء تحديد الكل</button>
        </div>
        <div class="max-h-52 overflow-y-auto space-y-1.5 p-2 rounded-2xl bg-slate-50 border border-slate-100">${staffListHtml}</div>
      </div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">تنزيل ملف الرواتب CSV</button>
    </form>
  `);
  updatePayrollSelectedCount();
};

window.exportAllStaffPayrollCSV = async function(e) {
  e.preventDefault();
  if (!can("canViewPayroll")) return;
  const selectedUids = Array.from(document.querySelectorAll(".payroll-staff-cb:checked"))
    .map(cb => cb.value)
    .filter(uid => state.members?.[uid]?.role !== "owner");
  if (selectedUids.length === 0) return showToast("اختر موظفاً واحداً على الأقل للتصدير", "error");

  const startStr = document.getElementById("payroll-start")?.value;
  const endStr = document.getElementById("payroll-end")?.value;
  const overtimeMult = Number(document.getElementById("payroll-ot-mult")?.value || 1.5);
  const startMs = new Date(`${startStr}T00:00:00`).getTime();
  const endMs = new Date(`${endStr}T23:59:59.999`).getTime();
  if (isNaN(startMs) || isNaN(endMs) || endMs < startMs) return showToast("تأكد من صحة الفترة الزمنية", "error");

  const currency = state.meta?.currency || "USD";
  const members = selectedUids.map(uid => state.members?.[uid]).filter(Boolean);
  const headers = ["Store ID", "Store Name", "From", "To", "Staff Name", "Role", "Job Title", "Pay Type", "Pay Rate", "Gross Hours", "Break Hours", "Total Worked Hours", "Regular Hours", "Overtime Hours", "Base Pay", "Overtime Pay", "Total Pay", "Currency"];
  let grandTotal = 0;
  const rows = members.map(m => {
    const calc = calcMemberPayrollForRange(m, state.attendance?.[m.uid] || {}, startMs, endMs, overtimeMult);
    grandTotal += Number(calc.totalPay || 0);
    return [state.storeId, state.meta?.storeName || "", startStr, endStr, m.name || "", m.role || "staff", m.jobTitle || "", m.payType || "monthly", Number(m.payRate || 0).toFixed(2), calc.grossHours, calc.breakHours, calc.workedHours, calc.regularHours, calc.overtimeHours, calc.basePay, calc.overtimePay, calc.totalPay, currency].map(escapeCsvCell).join(",");
  });
  rows.push(["", "", "", "", "TOTAL", "", "", "", "", "", "", "", "", "", "", "", grandTotal.toFixed(2), currency].map(escapeCsvCell).join(","));

  const csvContent = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\n");
  const url = URL.createObjectURL(new Blob([csvContent], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a"); a.href = url; a.download = `payroll_${state.storeId}_${startStr}_to_${endStr}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);

  try {
    await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), {
      type: "payroll_export", itemName: `رواتب ${members.length} موظف`, user: state.profile?.name || "", note: `تصدير CSV (${startStr} → ${endStr}) • الإجمالي: ${grandTotal.toFixed(2)} ${currency}`, ts: Date.now()
    }));
  } catch (_) {}

  closeModal();
  showToast(`تم تنزيل ملف رواتب (${members.length}) موظف`, "success");
};

window.openExportSingleStaffPayrollModal = function(uid, memberName = "") {
  if (!can("canViewPayroll")) return;
  const member = state.members?.[uid]; if (!member || member.role === "owner") return;
  const displayName = memberName || member.name || uid;
  const { start, end } = getDefaultPayrollRange();
  openModal(`تصدير راتب — ${displayName}`, `
    <form onsubmit="exportSingleStaffPayrollCSV(event, '${uid}', '${displayName.replace(/'/g, "\\'")}')" class="space-y-3.5 text-xs">
      <div class="grid grid-cols-2 gap-2.5">
        <div><label class="block font-bold text-slate-700 mb-1">من تاريخ</label><input type="date" id="single-payroll-start" value="${start}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
        <div><label class="block font-bold text-slate-700 mb-1">إلى تاريخ</label><input type="date" id="single-payroll-end" value="${end}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
      </div>
      <div>
        <label class="block font-bold text-slate-700 mb-1">معامل الإضافي (للموظفين بالساعة)</label>
        <select id="single-payroll-ot-mult" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-bold">
          <option value="1">1x</option><option value="1.25">1.25x</option><option value="1.5" selected>1.5x</option><option value="2">2x</option>
        </select>
      </div>
      <button type="submit" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">تنزيل راتب ${displayName} (CSV)</button>
    </form>
  `);
};

window.exportSingleStaffPayrollCSV = async function(e, uid, memberName = "") {
  e.preventDefault();
  if (!can("canViewPayroll")) return;
  const member = state.members?.[uid]; if (!member || member.role === "owner") return;
  const startStr = document.getElementById("single-payroll-start")?.value;
  const endStr = document.getElementById("single-payroll-end")?.value;
  const overtimeMult = Number(document.getElementById("single-payroll-ot-mult")?.value || 1.5);
  const startMs = new Date(`${startStr}T00:00:00`).getTime();
  const endMs = new Date(`${endStr}T23:59:59.999`).getTime();
  if (isNaN(startMs) || isNaN(endMs) || endMs < startMs) return showToast("تأكد من صحة الفترة الزمنية", "error");

  const currency = state.meta?.currency || "USD";
  const calc = calcMemberPayrollForRange(member, state.attendance?.[uid] || {}, startMs, endMs, overtimeMult);
  const headers = ["Store ID", "Store Name", "From", "To", "Staff Name", "Role", "Job Title", "Pay Type", "Pay Rate", "Gross Hours", "Break Hours", "Total Worked Hours", "Regular Hours", "Overtime Hours", "Base Pay", "Overtime Pay", "Total Pay", "Currency"];
  const row = [state.storeId, state.meta?.storeName || "", startStr, endStr, member.name || memberName || "", member.role || "staff", member.jobTitle || "", member.payType || "monthly", Number(member.payRate || 0).toFixed(2), calc.grossHours, calc.breakHours, calc.workedHours, calc.regularHours, calc.overtimeHours, calc.basePay, calc.overtimePay, calc.totalPay, currency].map(escapeCsvCell).join(",");

  const csvContent = "\uFEFF" + [headers.map(escapeCsvCell).join(","), row].join("\n");
  const url = URL.createObjectURL(new Blob([csvContent], { type: "text/csv;charset=utf-8;" }));
  const safeSlug = String(member.name || uid).replace(/[^\w\u0600-\u06FF-]+/g, "_");
  const a = document.createElement("a"); a.href = url; a.download = `payroll_${state.storeId}_${safeSlug}_${startStr}_to_${endStr}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);

  try {
    await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), {
      type: "payroll_export_single", itemName: member.name || memberName || uid, user: state.profile?.name || "", note: `تصدير راتب فردي (${startStr} → ${endStr}) • ${calc.totalPay} ${currency}`, ts: Date.now()
    }));
  } catch (_) {}

  closeModal();
  showToast(`تم تنزيل راتب ${member.name || memberName}`, "success");
};

function renderStaffAndTasksOwner() {
  const members = Object.values(state.members || {});
  const staffLimit = getStaffLimitByPlan(state.meta || {});
  const staffCount = getStaffCount();
  return `
    <div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-3">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h3 class="font-extrabold text-xs text-slate-800">${t("navStaff")} (${members.length})</h3>
          <p class="text-[10px] text-slate-500">حد الموظفين: ${staffLimit >= 9999 ? "غير محدود" : `${staffCount} / ${staffLimit}`}</p>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          ${can("canManageSettings") ? `
            <button type="button" onclick="openGeoFenceModal()" class="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1">
              <i data-lucide="map-pin" class="w-3.5 h-3.5"></i>
              <span>موقع GPS</span>
            </button>
          ` : ""}
          ${can("canViewPayroll") ? `
            <button type="button" onclick="openExportPayrollModal()" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1">
              <i data-lucide="download" class="w-3.5 h-3.5"></i>
              <span>تصدير الرواتب</span>
            </button>
          ` : ""}
          ${can("canManageStaff") ? `<button type="button" onclick="openAddStaffModal()" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold">+ ${t("addStaff")}</button>` : ""}
        </div>
      </div>
      <div class="space-y-2">
        ${members.map(m => {
          const isOwnerRow = m.role === "owner";
          const sum = computeTimesheetSummary(state.attendance[m.uid] || {});
          const leave = getLeaveInfo(m);
          const perms = normalizeMemberPermissions(m);
          const permBadge = isOwnerRow
            ? `<span class="px-2 py-0.5 rounded-full bg-slate-900 text-amber-300 text-[10px] font-bold">${t("ownerRole")}</span>`
            : perms.fullManagerView
            ? `<span class="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold">${t("managerAccessRole")}</span>`
            : `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">${t("staffRole")}</span>`;
          const jobBadge = m.jobTitle ? `<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">${m.jobTitle}</span>` : "";
          const leaveBadge = !isOwnerRow && leave.allowance > 0 ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">عطل: ${leave.remaining}/${leave.allowance}</span>` : "";
          const safeName = (m.name || "").replace(/'/g, "\\'");
          return `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <p class="font-bold text-xs text-slate-900 truncate">${m.name}</p>
                  ${permBadge}
                  ${jobBadge}
                  ${leaveBadge}
                </div>
                ${isOwnerRow
                  ? `<p class="text-[11px] text-slate-400 mt-0.5">حساب المالك — بدون دوام أو راتب</p>`
                  : `<p class="text-[11px] text-slate-500 font-mono">In: ${formatTimeAMPM(sum.firstIn)} • Gross: ${formatHM(sum.grossWorkedSec)} • Break: ${formatHM(sum.breakSec)} • Total: ${formatHM(sum.netWorkedSec)}</p>`
                }
              </div>
              <div class="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                ${!isOwnerRow && can("canViewPayroll") ? `<button type="button" onclick="openStaffSalaryCalcModal('${m.uid}', '${safeName}')" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold">الراتب</button>` : ""}
                ${!isOwnerRow && can("canViewTimesheets") ? `<button type="button" onclick="openTimesheetModal('${m.uid}', '${safeName}')" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-[11px] font-bold">Timesheet</button>` : ""}
                ${!isOwnerRow && can("canManageStaff") ? `<button type="button" onclick="openEditStaffModal('${m.uid}')" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-bold">تعديل</button>` : ""}
              </div>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function renderTimesheetsTabOwner() {
  return `
    ${renderTimesheetsBoardOwner()}
    <div id="owner-leave-host">${renderOwnerLeaveRequestsSection()}</div>
    <div id="tasks-host">${renderTasksSection(true)}</div>
  `;
}

// ==================== BACKUP / RESTORE JSON & NOTIFICATIONS ====================
window.exportStoreBackupJson = function() {
  if (!can("canManageSettings")) return;
  const payload = {
    exportedAt: new Date().toISOString(),
    storeId: state.storeId,
    meta: state.meta,
    inventory: state.inventory,
    tasks: state.tasks,
    leaveRequests: state.leaveRequests,
    logs: state.logs,
    auditLogs: state.auditLogs
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `backup_${state.storeId}_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  showToast("تم تنزيل نسخة احتياطية JSON", "success");
};

window.importStoreBackupJson = async function(file) {
  if (!can("canManageSettings") || !file) return;
  try {
    const parsed = JSON.parse(await file.text());
    setLoading(true, "جاري استعادة النسخة الاحتياطية...");
    if (parsed.inventory && typeof parsed.inventory === "object") {
      await set(ref(db, `commercial_stores/${state.storeId}/inventory`), parsed.inventory);
    }
    if (parsed.tasks && typeof parsed.tasks === "object") {
      await set(ref(db, `commercial_stores/${state.storeId}/tasks`), parsed.tasks);
    }
    await writeAuditLog("backup_restore", state.storeId, file.name);
    showToast("تم استعادة المخزون والمهام من النسخة الاحتياطية", "success");
  } catch (err) {
    showToast(formatErr(err, "ملف JSON غير صالح"), "error");
  } finally { setLoading(false); }
};

window.enableBrowserNotifications = async function() {
  if (!("Notification" in window)) return showToast("المتصفح لا يدعم الإشعارات", "error");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return showToast("لم يتم منح صلاحية الإشعارات", "error");
  await update(ref(db, `commercial_stores/${state.storeId}/meta`), { notificationsEnabled: true });
  showToast("تم تفعيل إشعارات المتصفح", "success");
  renderApp();
};

function renderSettingsSection(canManageCfg) {
  const geo = state.meta?.geoFence;
  const ownerStore = isStoreOwner();
  return `
    <div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-2.5 text-xs">
      <div class="flex items-center justify-between">
        <h3 class="font-extrabold text-sm text-slate-900">${t("navSettings")}</h3>
        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold ${canManageCfg ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600"}">${ownerStore ? t("ownerRole") : (hasManagerAccess() ? t("managerAccessRole") : "عرض فقط")}</span>
      </div>
      <p><b>Name:</b> ${state.profile?.name}</p>
      ${state.profile?.jobTitle ? `<p><b>${t("jobTitleLabel")}:</b> ${state.profile.jobTitle}</p>` : ""}
      <p><b>Store ID:</b> <span class="font-mono">${state.storeId}</span></p>
      ${canManageCfg ? `
        <div class="pt-2 border-t border-slate-100 space-y-2">
          <p class="text-[11px] text-slate-500">قيد GPS للـ Clock In: <b>${geo?.enabled ? `مفعّل (${geo.radiusMeters || 100}m)` : "غير مفعّل"}</b> • الإشعارات: <b>${state.meta?.notificationsEnabled ? "مفعّلة" : "متوقفة"}</b></p>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" onclick="openGeoFenceModal()" class="py-2.5 px-3 rounded-2xl bg-slate-900 text-white font-bold flex items-center justify-center gap-1.5">
              <i data-lucide="map-pin" class="w-4 h-4"></i><span>موقع GPS</span>
            </button>
            <button type="button" onclick="enableBrowserNotifications()" class="py-2.5 px-3 rounded-2xl bg-indigo-600 text-white font-bold flex items-center justify-center gap-1.5">
              <i data-lucide="bell" class="w-4 h-4"></i><span>تفعيل الإشعارات</span>
            </button>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" onclick="exportStoreBackupJson()" class="py-2.5 px-3 rounded-2xl bg-emerald-50 text-emerald-700 font-bold flex items-center justify-center gap-1.5">
              <i data-lucide="download" class="w-4 h-4"></i><span>نسخة احتياطية JSON</span>
            </button>
            <label class="py-2.5 px-3 rounded-2xl bg-amber-50 text-amber-800 font-bold flex items-center justify-center gap-1.5 cursor-pointer">
              <i data-lucide="upload" class="w-4 h-4"></i><span>استعادة JSON</span>
              <input type="file" accept=".json,application/json" onchange="importStoreBackupJson(this.files[0]); this.value='';" class="hidden" />
            </label>
          </div>
        </div>
      ` : ""}
      <button type="button" onclick="openMyInfoModal()" class="w-full py-3 rounded-2xl bg-indigo-50 text-indigo-700 font-bold flex items-center justify-center gap-2">
        <i data-lucide="user-cog" class="w-4 h-4"></i><span>معلوماتي</span>
      </button>
      <button type="button" onclick="handleLogout()" class="w-full py-3 rounded-2xl bg-slate-100 text-slate-700 font-bold flex items-center justify-center gap-2">
        <i data-lucide="log-out" class="w-4 h-4"></i><span>${t("logoutBtn")}</span>
      </button>
      ${ownerStore ? `<button type="button" onclick="confirmDeleteAccount()" class="w-full py-3 rounded-2xl bg-rose-50 text-rose-600 font-bold flex items-center justify-center gap-2"><i data-lucide="trash-2" class="w-4 h-4"></i><span>${t("deleteAccount")}</span></button>` : ""}
    </div>
  `;
}

window.openAddStaffModal = function() {
  if (!can("canManageStaff")) return showToast("لا تملك صلاحية إضافة الموظفين", "error");
  const staffLimit = getStaffLimitByPlan(state.meta || {});
  const staffCount = getStaffCount();
  if (staffCount >= staffLimit) {
    return showToast(`تم الوصول للحد الأقصى للموظفين في الباقة الحالية (${staffLimit}).`, "error");
  }
  openModal(t("addStaff"), `
    <form onsubmit="createStaffAccount(event)" class="space-y-3 text-xs">
      <input type="text" id="staff-name" required placeholder="اسم الموظف" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      <input type="text" id="staff-job-title" placeholder="${t("jobTitlePlaceholder")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      <input type="email" id="staff-email" required placeholder="staff@store.com" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      <input type="password" id="staff-password" required minlength="6" placeholder="كلمة مرور (6 أحرف+)" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      <div class="grid grid-cols-2 gap-2.5">
        <select id="staff-pay-type" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="monthly">شهري</option><option value="weekly">أسبوعي</option><option value="hourly">بالساعة</option></select>
        <input type="number" step="0.01" id="staff-pay-rate" value="0" placeholder="الأجر" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </div>
      <div class="grid grid-cols-2 gap-2.5">
        <div><label class="block font-bold mb-1">بداية الوردية</label><input type="time" id="staff-shift-start" value="09:00" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
        <div><label class="block font-bold mb-1">سماح التأخير (دقائق)</label><input type="number" min="0" max="120" id="staff-grace-min" value="10" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
      </div>
      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <p class="font-extrabold text-slate-800">رصيد العطل</p>
        <div class="grid grid-cols-3 gap-2">
          <div><label class="block text-[10px] font-bold mb-1">النوع</label><select id="staff-leave-mode" class="w-full px-2 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="monthly">شهري</option><option value="annual">سنوي</option></select></div>
          <div><label class="block text-[10px] font-bold mb-1">المسموح</label><input type="number" step="0.5" min="0" id="staff-leave-allow" value="0" class="w-full px-2 py-2 rounded-xl border border-slate-200 bg-white font-mono" dir="ltr" /></div>
          <div><label class="block text-[10px] font-bold mb-1">مستخدم</label><input type="number" step="0.5" min="0" id="staff-leave-used" value="0" class="w-full px-2 py-2 rounded-xl border border-slate-200 bg-white font-mono" dir="ltr" /></div>
        </div>
      </div>
      <label class="flex items-center justify-between p-3 rounded-xl bg-slate-50 text-xs font-bold"><span>السماح بدخول المخزون</span><input type="checkbox" id="staff-can-inv" class="w-4 h-4 accent-indigo-600" /></label>
      ${renderPermissionsEditorHtml("staff", buildPermissionsPreset("basic", false))}
      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">إنشاء حساب الموظف</button>
    </form>
  `);
};

window.createStaffAccount = async function(e) {
  e.preventDefault();
  if (!can("canManageStaff")) return;
  const staffLimit = getStaffLimitByPlan(state.meta || {});
  if (getStaffCount() >= staffLimit) {
    return showToast(`تم الوصول للحد الأقصى للموظفين في الباقة الحالية (${staffLimit}).`, "error");
  }
  const name = document.getElementById("staff-name").value.trim();
  const jobTitle = document.getElementById("staff-job-title").value.trim() || t("staffRole");
  const email = document.getElementById("staff-email").value.trim();
  const password = document.getElementById("staff-password").value;
  const canAccessInventory = document.getElementById("staff-can-inv").checked;
  const permissions = readPermissionsFromEditor("staff");
  if (canAccessInventory) permissions.canManageInventory = true;
  const leaveMode = document.getElementById("staff-leave-mode").value;
  const leaveAllow = Number(document.getElementById("staff-leave-allow").value || 0);
  const leaveUsed = Number(document.getElementById("staff-leave-used").value || 0);
  setLoading(true, "جاري إنشاء حساب الموظف...");
  try {
    const cred = await withTimeout(createUserWithEmailAndPassword(secondaryAuth, email, password), 25000);
    const uid = cred.user.uid;
    await withTimeout(set(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), {
      uid, name, jobTitle, email, role: "staff", status: "active",
      canAccessInventory: Boolean(permissions.canManageInventory), permissions,
      payType: document.getElementById("staff-pay-type").value,
      payRate: Number(document.getElementById("staff-pay-rate").value || 0),
      shiftStart: document.getElementById("staff-shift-start")?.value || "09:00",
      graceMinutes: Math.max(0, Number(document.getElementById("staff-grace-min")?.value ?? 10)),
      leaveConfig: {
        mode: leaveMode,
        monthlyAllowance: leaveMode === "monthly" ? leaveAllow : 0,
        monthlyUsed: leaveMode === "monthly" ? leaveUsed : 0,
        annualAllowance: leaveMode === "annual" ? leaveAllow : 0,
        annualUsed: leaveMode === "annual" ? leaveUsed : 0
      },
      createdAt: Date.now()
    }), 25000);
    await signOut(secondaryAuth);
    await writeAuditLog("staff_add", name, jobTitle);
    closeModal(); showToast("تم إنشاء حساب الموظف بنجاح", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.openEditStaffModal = function(uid) {
  if (!can("canManageStaff")) return showToast("لا تملك صلاحية تعديل الموظفين", "error");
  const m = state.members?.[uid]; if (!m || m.role === "owner") return;
  const leave = getLeaveInfo(m);
  const perms = normalizeMemberPermissions(m);
  openModal(`تعديل الموظف — ${m.name}`, `
    <form onsubmit="saveStaffEdit(event, '${uid}')" class="space-y-3 text-xs">
      <div><label class="block font-bold mb-1">اسم الموظف</label><input type="text" id="edit-staff-name" value="${(m.name || "").replace(/"/g, "&quot;")}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
      <div><label class="block font-bold mb-1">${t("jobTitleLabel")}</label><input type="text" id="edit-staff-job-title" value="${(m.jobTitle || "").replace(/"/g, "&quot;")}" placeholder="${t("jobTitlePlaceholder")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
      <div class="grid grid-cols-2 gap-2.5">
        <div><label class="block font-bold mb-1">نوع الأجر</label><select id="edit-staff-pay-type" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="monthly" ${(m.payType || "monthly") === "monthly" ? "selected" : ""}>شهري</option><option value="weekly" ${m.payType === "weekly" ? "selected" : ""}>أسبوعي</option><option value="hourly" ${m.payType === "hourly" ? "selected" : ""}>بالساعة</option></select></div>
        <div><label class="block font-bold mb-1">الأجر</label><input type="number" step="0.01" id="edit-staff-pay-rate" value="${Number(m.payRate || 0)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
      </div>
      <div class="grid grid-cols-2 gap-2.5">
        <div><label class="block font-bold mb-1">بداية الوردية</label><input type="time" id="edit-staff-shift-start" value="${m.shiftStart || "09:00"}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
        <div><label class="block font-bold mb-1">سماح التأخير (دقائق)</label><input type="number" min="0" max="120" id="edit-staff-grace-min" value="${Number(m.graceMinutes ?? 10)}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
      </div>
      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <p class="font-extrabold text-slate-800">رصيد العطل</p>
        <div class="grid grid-cols-3 gap-2">
          <div><label class="block text-[10px] font-bold mb-1">النوع</label><select id="edit-staff-leave-mode" class="w-full px-2 py-2 rounded-xl border border-slate-200 bg-white font-bold"><option value="monthly" ${leave.mode === "monthly" ? "selected" : ""}>شهري</option><option value="annual" ${leave.mode === "annual" ? "selected" : ""}>سنوي</option></select></div>
          <div><label class="block text-[10px] font-bold mb-1">المسموح</label><input type="number" step="0.5" min="0" id="edit-staff-leave-allow" value="${leave.allowance}" class="w-full px-2 py-2 rounded-xl border border-slate-200 bg-white font-mono" dir="ltr" /></div>
          <div><label class="block text-[10px] font-bold mb-1">مستخدم</label><input type="number" step="0.5" min="0" id="edit-staff-leave-used" value="${leave.used}" class="w-full px-2 py-2 rounded-xl border border-slate-200 bg-white font-mono" dir="ltr" /></div>
        </div>
      </div>
      <label class="flex items-center justify-between p-3 rounded-xl bg-slate-50 text-xs font-bold"><span>السماح بدخول المخزون</span><input type="checkbox" id="edit-staff-can-inv" ${perms.canManageInventory ? "checked" : ""} class="w-4 h-4 accent-indigo-600" /></label>
      ${renderPermissionsEditorHtml("edit-staff", perms)}
      <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">حفظ التعديلات</button>
    </form>
  `);
};

window.saveStaffEdit = async function(e, uid) {
  e.preventDefault();
  if (!can("canManageStaff")) return;
  const m = state.members?.[uid]; if (!m || m.role === "owner") return;
  const name = document.getElementById("edit-staff-name").value.trim();
  const jobTitle = document.getElementById("edit-staff-job-title").value.trim();
  const payType = document.getElementById("edit-staff-pay-type").value;
  const payRate = Number(document.getElementById("edit-staff-pay-rate").value || 0);
  const canAccessInventory = document.getElementById("edit-staff-can-inv").checked;
  const permissions = readPermissionsFromEditor("edit-staff");
  if (canAccessInventory) permissions.canManageInventory = true;
  const prevLeave = getLeaveInfo(m);
  const leaveMode = document.getElementById("edit-staff-leave-mode").value;
  const leaveAllow = Number(document.getElementById("edit-staff-leave-allow").value || 0);
  const leaveUsed = Number(document.getElementById("edit-staff-leave-used").value || 0);
  const leaveConfig = {
    mode: leaveMode,
    monthlyAllowance: leaveMode === "monthly" ? leaveAllow : prevLeave.monthlyAllowance,
    monthlyUsed: leaveMode === "monthly" ? leaveUsed : prevLeave.monthlyUsed,
    annualAllowance: leaveMode === "annual" ? leaveAllow : prevLeave.annualAllowance,
    annualUsed: leaveMode === "annual" ? leaveUsed : prevLeave.annualUsed
  };
  setLoading(true);
  try {
    await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${uid}`), {
      name, jobTitle, payType, payRate,
      canAccessInventory: Boolean(permissions.canManageInventory),
      permissions,
      shiftStart: document.getElementById("edit-staff-shift-start")?.value || "09:00",
      graceMinutes: Math.max(0, Number(document.getElementById("edit-staff-grace-min")?.value ?? 10)),
      leaveConfig
    }));
    await writeAuditLog("staff_edit", name, permissions.fullManagerView ? "fullManagerView" : jobTitle);
    closeModal(); showToast("تم تحديث بيانات وصلاحيات الموظف", "success");
  } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
};

window.confirmDeleteAccount = function() {
  if (!isStoreOwner()) return;
  openModal(t("deleteAccount"), `<div class="space-y-4"><p class="text-xs text-rose-700 font-bold">سيتم حذف الحساب والبيانات نهائياً.</p><button type="button" onclick="executeDeleteAccount()" class="w-full py-3 rounded-2xl bg-rose-600 text-white font-bold text-sm">تأكيد الحذف النهائي</button></div>`);
};

window.executeDeleteAccount = async function() {
  if (!isStoreOwner()) return;
  const user = auth.currentUser; if (!user) return;
  setLoading(true);
  try {
    detachListeners();
    await withTimeout(remove(ref(db, `commercial_stores/${state.storeId}`)), 25000);
    await withTimeout(deleteUser(user), 25000);
    localStorage.removeItem("almudeer_store_id");
    closeModal();
    document.getElementById("app-shell").classList.add("hidden");
    document.getElementById("auth-screen").classList.remove("hidden");
    showToast("تم حذف الحساب نهائياً", "info");
  } catch (err) { showToast(formatErr(err, "أعد تسجيل الدخول ثم حاول"), "error"); } finally { setLoading(false); }
};

function renderApp() {
  const ownerStore = isStoreOwner();
  const mgrMode = hasManagerAccess();
  const canManageInv = can("canManageInventory");
  const canViewInv = hasInventoryAccess();
  const canViewTimesheets = can("canViewTimesheets");
  const canManageStaff = can("canManageStaff");
  const canViewPayroll = can("canViewPayroll");
  const canViewLogs = can("canViewLogs");
  const canManageCfg = can("canManageSettings");

  document.getElementById("header-store-name").textContent = state.meta?.storeName || state.storeId;
  document.getElementById("header-store-id").textContent = state.storeId;
  document.getElementById("header-role-badge").textContent = ownerStore ? t("ownerRole") : (mgrMode ? t("managerAccessRole") : t("staffRole"));
  syncDrawerPermissions();

  const navItems = mgrMode
    ? [
        { id: "overview", label: t("navOverview"), icon: "layout-dashboard" },
        ...(canViewInv ? [{ id: "inventory", label: t("navInventory"), icon: "boxes" }] : []),
        ...(canViewTimesheets ? [{ id: "timesheets", label: t("navTimesheets"), icon: "clock" }] : []),
        ...(canManageStaff || canViewPayroll ? [{ id: "staff", label: t("navStaff"), icon: "users" }] : [])
      ]
    : [
        { id: "shift", label: t("navShift"), icon: "clock" },
        ...(canViewInv ? [{ id: "inventory", label: t("navInventory"), icon: "boxes" }] : []),
        { id: "tasks", label: t("navTasks"), icon: "check-square" }
      ];

  document.getElementById("bottom-nav-items").innerHTML = navItems.map(n => `
    <button type="button" onclick="switchTab('${n.id}')" class="flex flex-col items-center gap-0.5 py-1.5 px-3 rounded-2xl text-[11px] font-bold transition ${state.activeTab === n.id ? "text-indigo-600 bg-indigo-50" : "text-slate-500"}">
      <i data-lucide="${n.icon}" class="w-4 h-4"></i><span>${n.label}</span>
    </button>
  `).join("");

  const main = document.getElementById("main-content");
  if (state.activeTab === "overview") main.innerHTML = mgrMode ? renderOwnerOverview() : renderEmployeeShiftTab();
  else if (state.activeTab === "inventory") main.innerHTML = canViewInv ? renderInventorySection(canManageInv) : renderEmployeeShiftTab();
  else if (state.activeTab === "timesheets") main.innerHTML = canViewTimesheets ? renderTimesheetsTabOwner() : renderEmployeeShiftTab();
  else if (state.activeTab === "staff") main.innerHTML = (canManageStaff || canViewPayroll) ? renderStaffAndTasksOwner() : renderEmployeeShiftTab();
  else if (state.activeTab === "logs") main.innerHTML = canViewLogs ? renderLogsSection() : renderEmployeeShiftTab();
  else if (state.activeTab === "subscriptions") main.innerHTML = ownerStore ? renderSubscriptionsSection() : renderEmployeeShiftTab();
  else if (state.activeTab === "settings") main.innerHTML = renderSettingsSection(canManageCfg);
  else if (state.activeTab === "shift") main.innerHTML = ownerStore ? renderOwnerOverview() : renderEmployeeShiftTab();
  else if (state.activeTab === "tasks") main.innerHTML = `<div id="tasks-host">${renderTasksSection(mgrMode)}</div>`;

  const strip = document.getElementById("last-7-days-strip");
  if (strip && shiftStripScrollLeft > 0) {
    strip.scrollLeft = shiftStripScrollLeft;
  }

  lucide.createIcons();
}

setInterval(() => {
  if (!state.profile || isStoreOwner()) return;
  if (state.activeTab === "shift" && Date.now() > shiftUserInteractingUntil) {
    syncShiftTimerOnly();
  }
}, 1000);

populateCurrencies();
setLanguage(state.lang);

onAuthStateChanged(auth, async (user) => {
  if (user && state.storeId) {
    try { await bootWorkspace(user.uid, state.storeId); }
    catch (_) { document.getElementById("auth-screen").classList.remove("hidden"); }
  }
});
