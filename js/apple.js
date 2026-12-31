// الاشتراك من داخل تطبيق الآيفون (Apple In-App Purchase)
import { auth } from "./firebase.js";

const PRODUCTS = {
  team15: { monthly: "app.tillcrew.team15.monthly", annual: "app.tillcrew.team15.annual" },
  team30: { monthly: "app.tillcrew.team30.monthly", annual: "app.tillcrew.team30.annual" },
  unlimited: { monthly: "app.tillcrew.unlimited.monthly", annual: "app.tillcrew.unlimited.annual" }
};

const plugin = () => window.Capacitor?.Plugins?.NativePurchases;
export const isIosApp = () => !!window.Capacitor?.isNativePlatform?.() && window.Capacitor.getPlatform?.() === "ios";

// رقم ثابت لكل متجر، بينبعث مع الشراء عشان السيرفر يعرف لمين الاشتراك
async function storeToken(storeId) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tillcrew:${storeId}`));
  const hex = [...new Uint8Array(hash).slice(0, 16)].map(b => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// السيرفر بيتأكد من Apple نفسها وبعدها بيفعّل الخطة
async function activate(storeId, transactionId) {
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("https://tillcrew.app/api/apple", {
    method: "POST",
    headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ storeId, transactionId: String(transactionId) })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `http_${res.status}`);
  return data;
}

let prices = null;
export const applePrice = (planId, cycle) => prices?.[PRODUCTS[planId]?.[cycle]] || "";

export async function loadApplePrices() {
  if (prices) return false;
  const productIdentifiers = Object.values(PRODUCTS).flatMap(p => Object.values(p));
  const { products } = await plugin().getProducts({ productIdentifiers, productType: "subs" });
  if (!products?.length) return false;
  prices = Object.fromEntries(products.map(p => [p.identifier, p.priceString]));
  return true;
}

export async function buyApple({ planId, cycle, storeId }) {
  const productIdentifier = PRODUCTS[planId]?.[cycle];
  if (!productIdentifier || !plugin()) throw new Error("unavailable");
  const tx = await plugin().purchaseProduct({ productIdentifier, productType: "subs", quantity: 1, appAccountToken: await storeToken(storeId) });
  return activate(storeId, tx.transactionId);
}

// بيفعّل الاشتراك الموجود على حساب Apple لهاد المتجر (بعد إعادة تثبيت أو إذا انقطع النت وقت الدفع)
export async function syncApple(storeId) {
  if (!plugin()) return false;
  const token = await storeToken(storeId);
  const { purchases } = await plugin().getPurchases({ productType: "subs", onlyCurrentEntitlements: true });
  const mine = (purchases || []).find(p => p.appAccountToken?.toLowerCase() === token);
  if (!mine) return false;
  await activate(storeId, mine.transactionId);
  return true;
}

export async function restoreApple(storeId) {
  if (!plugin()) throw new Error("unavailable");
  await plugin().restorePurchases();
  return syncApple(storeId);
}

export const manageApple = () => plugin()?.manageSubscriptions();
