// الاشتراك من داخل تطبيق الأندرويد (Google Play Billing)
import { auth } from "./firebase.js";

// بـ Play Console: كل خطة اشتراك (subscription) وجواته خطتين أساسيتين: monthly و annual
const PRODUCTS = { team15: "app.tillcrew.team15", team30: "app.tillcrew.team30", unlimited: "app.tillcrew.unlimited" };
const RANK = { team15: 1, team30: 2, unlimited: 3 };

const plugin = () => window.Capacitor?.Plugins?.NativePurchases;
export const isAndroidApp = () => !!window.Capacitor?.isNativePlatform?.() && window.Capacitor.getPlatform?.() === "android";

// رقم ثابت لكل متجر، بينبعث مع الشراء عشان السيرفر يعرف لمين الاشتراك
async function storeToken(storeId) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tillcrew:${storeId}`));
  const hex = [...new Uint8Array(hash).slice(0, 16)].map(b => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// السيرفر بيتأكد من Google نفسها، بيفعّل الخطة، وبيأكد استلام الشراء (وإلا Google بترجّع المبلغ بعد 3 أيام)
async function activate(storeId, purchaseToken) {
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("https://tillcrew.app/api/google", {
    method: "POST",
    headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ storeId, purchaseToken })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `http_${res.status}`);
  return data;
}

// الاشتراك الشغال على حساب Google لهاد المتجر
async function currentPurchase(storeId) {
  const token = await storeToken(storeId);
  const { purchases } = await plugin().getPurchases({ productType: "subs" });
  return (purchases || []).find(p => p.purchaseState === "1" && p.appAccountToken?.toLowerCase() === token);
}

let prices = null;
export const googlePrice = (planId, cycle) => prices?.[`${PRODUCTS[planId]}:${cycle}`] || "";

export async function loadGooglePrices() {
  if (prices) return false;
  const { products } = await plugin().getProducts({ productIdentifiers: Object.values(PRODUCTS), productType: "subs" });
  if (!products?.length) return false;
  // على أندرويد: identifier هو رقم الخطة الأساسية، و planIdentifier هو رقم الاشتراك
  prices = Object.fromEntries(products.map(p => [`${p.planIdentifier}:${p.identifier}`, p.priceString]));
  return true;
}

export async function buyGoogle({ planId, cycle, storeId, currentPlanId, currentCycle }) {
  const productIdentifier = PRODUCTS[planId];
  if (!productIdentifier || !plugin()) throw new Error("unavailable");
  const options = { productIdentifier, planIdentifier: cycle, productType: "subs", quantity: 1, appAccountToken: await storeToken(storeId), autoAcknowledgePurchases: false };
  // في اشتراك شغال: منبدّله بدل ما نفتح واحد تاني. الترقية فوراً، والتنزيل عند التجديد
  const old = await currentPurchase(storeId);
  if (old) {
    const upgrade = (RANK[planId] || 0) > (RANK[currentPlanId] || 0) || (planId === currentPlanId && cycle === "annual" && currentCycle === "monthly");
    Object.assign(options, { oldPurchaseToken: old.purchaseToken, oldProductIdentifier: old.productIdentifier, replacementMode: upgrade ? "CHARGE_FULL_PRICE" : "DEFERRED" });
  }
  const tx = await plugin().purchaseProduct(options);
  const token = tx?.purchaseToken || (await currentPurchase(storeId))?.purchaseToken;
  if (!token) throw new Error("no_purchase");
  return activate(storeId, token);
}

// بيفعّل الاشتراك الموجود (بعد إعادة تثبيت أو إذا انقطع النت وقت الدفع)
export async function syncGoogle(storeId) {
  if (!plugin()) return false;
  const mine = await currentPurchase(storeId);
  if (!mine) return false;
  await activate(storeId, mine.purchaseToken);
  return true;
}

export async function restoreGoogle(storeId) {
  if (!plugin()) throw new Error("unavailable");
  await plugin().restorePurchases();
  return syncGoogle(storeId);
}

export const manageGoogle = () => plugin()?.manageSubscriptions();
