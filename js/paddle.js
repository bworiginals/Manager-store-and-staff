// الدفع بالفيزا والماستركارد ع الموقع عن طريق Paddle (مش داخل تطبيق الآيفون)
import { auth } from "./firebase.js";

const PADDLE = {
  env: "live", // للتجربة: "sandbox" مع مفتاح وأرقام أسعار التجريبي
  token: "live_15c3e4ba9e3065b2c1847969bf0", // client-side token، مش سري
  testStores: ["ST-YSPFD8"], // بالوضع التجريبي الدفع ظاهر لهدول المتاجر بس
  prices: {
    team15: { monthly: "pri_01mb68qk49as4sj0385r188pbc", annual: "pri_01mb68rfvc50y7k726h8gcpve7" },
    team30: { monthly: "pri_01mb68v13x0mrh7xnmd1cpjw4e", annual: "pri_01mb68vvejsyvzpvrv4s9be5j0" },
    unlimited: { monthly: "pri_01mb68ywdpjd842ww5nj72mrqj", annual: "pri_01mb69029yp4p9aj938seewfd9" }
  }
};

// اشتراك بيتجدد لحاله فعلاً (الاشتراكات التجريبية القديمة ما بتنحسب)
export const autoRenewing = meta => !!meta?.autoRenew && (meta.billingSource === "apple" || meta.billingSource === "google" || meta.paddleEnv === PADDLE.env);

// في اشتراك بنقدر نلغيه؟ (شغال وبيتجدد، أو متأخر بالدفع)
export const canCancel = meta => meta?.billingSource !== "apple" && meta?.billingSource !== "google" && meta?.paddleEnv === PADDLE.env && !!meta.paddleSubscriptionId
  && meta.billingStatus !== "canceled" && (!!meta.autoRenew || meta.billingStatus !== "active");

// الإلغاء بيمر على سيرفرنا، ورابط كامل عشان يشتغل من تطبيق الآيفون كمان
export async function cancelSubscription({ storeId, now = false }) {
  const token = await auth.currentUser.getIdToken();
  const res = await fetch("https://tillcrew.app/api/cancel", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ storeId, now })
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `http_${res.status}`);
}

export const paddleAvailable = storeId =>
  !window.Capacitor?.isNativePlatform?.() && (PADDLE.env === "live" || PADDLE.testStores.includes(storeId));

let ready = null, onDone = null;
function loadPaddle() {
  ready ||= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    s.onload = () => {
      if (PADDLE.env === "sandbox") window.Paddle.Environment.set("sandbox");
      window.Paddle.Initialize({ token: PADDLE.token, eventCallback: e => { if (e?.name === "checkout.completed") onDone?.(); } });
      resolve(window.Paddle);
    };
    s.onerror = () => { ready = null; s.remove(); reject(new Error("Paddle failed to load")); };
    document.head.appendChild(s);
  });
  return ready;
}

export async function openPaddleCheckout({ planId, cycle, storeId, email, locale, onCompleted }) {
  const priceId = PADDLE.prices[planId]?.[cycle];
  if (!priceId) throw new Error("Unknown plan");
  const paddle = await loadPaddle();
  onDone = onCompleted;
  paddle.Checkout.open({
    items: [{ priceId, quantity: 1 }],
    customData: { storeId },
    ...(email ? { customer: { email } } : {}),
    settings: { displayMode: "overlay", locale }
  });
}
