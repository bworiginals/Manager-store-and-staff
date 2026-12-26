import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase, goOffline, goOnline, forceLongPolling } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

export const firebaseConfig = {
  apiKey: "AIzaSyBdgAFyg62l6fvpKYmn4UV6LI59NIg1hrs",
  authDomain: "manager-store-and-staf.firebaseapp.com",
  databaseURL: "https://manager-store-and-staf-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "manager-store-and-staf",
  storageBucket: "manager-store-and-staf.firebasestorage.app",
  messagingSenderId: "428346546311",
  appId: "1:428346546311:web:6f7bfa8c8684686aa28022",
  measurementId: "G-LKC2CJ6L85"
};

export const BILLING_CONFIG = {
  provider: "pending_store_iap",
  autoActivateOnWebhook: true,
  annualDiscountMonths: 2,
  plans: [
    {
      id: "starter",
      nameAr: "فريق صغير",
      nameEn: "Starter",
      badgeAr: "أساسي",
      badgeEn: "Starter",
      staffLimit: 5,
      branchLimit: 1,
      productIdIos: "com.almudeer.seats.5",
      productIdIosAnnual: "com.almudeer.seats.5.annual",
      productIdAndroid: "seats_5",
      productIdAndroidAnnual: "seats_5_annual",
      featuresAr: ["فرع واحد", "حضور وانصراف وتايم شيت", "إجازات ومهام", "مخزون كامل وباركود"],
      featuresEn: ["1 branch", "Attendance & timesheets", "Leave & tasks", "Full inventory & barcode"]
    },
    {
      id: "growth",
      nameAr: "فريق متوسط",
      nameEn: "Growth",
      badgeAr: "الأكثر شيوعاً",
      badgeEn: "Popular",
      staffLimit: 15,
      branchLimit: 3,
      productIdIos: "com.almudeer.seats.15",
      productIdIosAnnual: "com.almudeer.seats.15.annual",
      productIdAndroid: "seats_15",
      productIdAndroidAnnual: "seats_15_annual",
      featuresAr: ["حتى 3 فروع ومديرو فروع", "حساب الرواتب وتصدير CSV", "تقييد الموقع (GPS)", "سجل حركات كامل"],
      featuresEn: ["Up to 3 branches & managers", "Payroll & CSV export", "GPS geofencing", "Full activity logs"]
    },
    {
      id: "scale",
      nameAr: "فريق كبير",
      nameEn: "Scale",
      badgeAr: "مؤسسات",
      badgeEn: "Enterprise",
      staffLimit: 9999,
      branchLimit: 9999,
      productIdIos: "com.almudeer.seats.unlimited",
      productIdIosAnnual: "com.almudeer.seats.unlimited.annual",
      productIdAndroid: "seats_unlimited",
      productIdAndroidAnnual: "seats_unlimited_annual",
      featuresAr: ["موظفون وفروع غير محدودة", "صلاحيات متقدمة", "سجل تدقيق ونسخ احتياطي", "دعم أولوية"],
      featuresEn: ["Unlimited staff & branches", "Advanced RBAC", "Audit log & backups", "Priority support"]
    }
  ]
};

export const app = initializeApp(firebaseConfig);
export const auth = (() => {
  try {
    return initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence]
    });
  } catch (_) {
    return getAuth(app);
  }
})();
forceLongPolling();
export const db = getDatabase(app);
window.db = db;

export async function reconnectRealtimeDb() {
  try {
    goOffline(db);
    await new Promise(resolve => setTimeout(resolve, 250));
    goOnline(db);
  } catch (_) {}
}

export const secondaryApp = initializeApp(firebaseConfig, "StaffProvisionerApp");
export const secondaryAuth = getAuth(secondaryApp);

export const CURRENCIES = [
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
