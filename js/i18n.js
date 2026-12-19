import { CURRENCIES } from "./firebase.js";

export const I18N = {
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

export function createT(getLang) {
  return function t(key) {
    const lang = getLang();
    return (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
  };
}

export function createFormatMoney(getState, t) {
  return function formatMoney(amount) {
    const state = getState();
    const code = (state.meta && state.meta.currency) || "USD";
    const curr = CURRENCIES.find(c => c.code === code) || { symbol: code, code };
    const num = Number(amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return state.lang === "ar" ? `${num} ${curr.symbol}` : `${curr.symbol}${num}`;
  };
}
