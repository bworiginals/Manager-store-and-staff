import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase, goOffline, goOnline, ref, onValue } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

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
  // كل الميزات مفتوحة بكل الخطط، والفرق بعدد الموظفين والفروع
  plans: [
    {
      id: "free", nameAr: "المجانية", nameEn: "Free", staffLimit: 5, branchLimit: 1, monthlyUsd: 0, annualUsd: 0,
    },
    {
      id: "team15", nameAr: "الصغيرة", nameEn: "Small", staffLimit: 15, branchLimit: 3, monthlyUsd: 14.99, annualUsd: 149.99,
      productIdIos: "app.tillcrew.team15.monthly", productIdIosAnnual: "app.tillcrew.team15.annual",
      productIdAndroid: "seats_15", productIdAndroidAnnual: "seats_15_annual",
    },
    {
      id: "team30", nameAr: "المتوسطة", nameEn: "Medium", staffLimit: 30, branchLimit: 6, monthlyUsd: 29.99, annualUsd: 299.99,
      productIdIos: "app.tillcrew.team30.monthly", productIdIosAnnual: "app.tillcrew.team30.annual",
      productIdAndroid: "seats_30", productIdAndroidAnnual: "seats_30_annual",
    },
    {
      id: "unlimited", nameAr: "غير المحدودة", nameEn: "Unlimited", staffLimit: 9999, branchLimit: 9999, monthlyUsd: 49.99, annualUsd: 499.99,
      productIdIos: "app.tillcrew.unlimited.monthly", productIdIosAnnual: "app.tillcrew.unlimited.annual",
      productIdAndroid: "seats_unlimited", productIdAndroidAnnual: "seats_unlimited_annual",
    }
  ]
};

// الخطة بتتحدد من حد الموظفين (ما بيقدر العميل يغيّره)
export const planForLimit = limit => BILLING_CONFIG.plans.find(p => Number(limit) <= p.staffLimit) || BILLING_CONFIG.plans[BILLING_CONFIG.plans.length - 1];

// انتهاء الاشتراك: meta.paidUntil بصيغة "2027-01-30" (بنحط من Firebase بس)، شغال لآخر هداك اليوم
export const daysLeft = meta => {
  if (!meta?.paidUntil) return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: meta.timezone || "Asia/Amman" }).format(new Date());
  const left = Math.round((Date.parse(meta.paidUntil) - Date.parse(today)) / 86400000);
  return Number.isNaN(left) ? null : left;
};
export const isExpired = meta => (daysLeft(meta) ?? 0) < 0;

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
export const db = getDatabase(app);
window.db = db;

// الوقت من السيرفر، مش من ساعة التلفون (عشان ما حدا يغيّر ساعته ويتلاعب بالدوام)
let clockOffset = 0;
try { clockOffset = Number(localStorage.getItem("tc_clock_offset")) || 0; } catch (_) {}
onValue(ref(db, ".info/serverTimeOffset"), snap => {
  clockOffset = Number(snap.val()) || 0;
  try { localStorage.setItem("tc_clock_offset", String(clockOffset)); } catch (_) {}
});
export const serverNow = () => Date.now() + clockOffset;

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
  { code: "QAR", symbol: "ر.ق", name: "Qatari Riyal (QAR)" },
  { code: "BHD", symbol: "د.ب", name: "Bahraini Dinar (BHD)" },
  { code: "OMR", symbol: "ر.ع", name: "Omani Rial (OMR)" },
  { code: "IQD", symbol: "د.ع", name: "Iraqi Dinar (IQD)" },
  { code: "LBP", symbol: "ل.ل", name: "Lebanese Pound (LBP)" },
  { code: "MAD", symbol: "د.م", name: "Moroccan Dirham (MAD)" }
];