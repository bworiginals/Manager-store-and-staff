// الإشعارات: تسجيل الجهاز وإبلاغ Worker الإشعارات
import { ref, set, remove } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db, auth } from "./firebase.js";

const PUSH_URL = "https://push.tillcrew.app";
const FLAG = "tillcrew_push";
const storeId = () => localStorage.getItem("almudeer_store_id") || "";

export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const pushEnabled = () => pushSupported() && Notification.permission === "granted" && localStorage.getItem(FLAG) === "1";

async function deviceKey(endpoint) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(hash)).slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
}

let serverKey = null;
export async function loadServerKey() {
  if (serverKey) return serverKey;
  const res = await fetch(`${PUSH_URL}/key`);
  const { key } = await res.json();
  serverKey = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  return serverKey;
}

async function saveSubscription(profile, lang) {
  const uid = auth.currentUser?.uid, store = storeId();
  if (!uid || !store) return false;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await loadServerKey() });
  const json = sub.toJSON(), perms = profile?.permissions || {};
  const manager = profile?.role === "owner" || profile?.role === "branch_manager" || perms.fullManagerView === true;
  await set(ref(db, `commercial_stores/${store}/pushSubs/${uid}/${await deviceKey(json.endpoint)}`), {
    endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth, lang: lang || "ar", m: manager, updatedAt: Date.now()
  });
  return true;
}

export async function enablePush(profile, lang) {
  // iPhone: طلب الإذن لازم يكون أول إشي بعد الكبسة
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  if (!(await saveSubscription(profile, lang))) return "error";
  localStorage.setItem(FLAG, "1");
  return "ok";
}

// عند كل دخول: نجدد تسجيل الجهاز (ممكن تغيّرت الصلاحية أو اللغة)
export function syncPush(profile, lang) {
  if (pushEnabled()) saveSubscription(profile, lang).catch(() => {});
}

export async function disablePush() {
  localStorage.removeItem(FLAG);
  if (!pushSupported()) return;
  const uid = auth.currentUser?.uid, store = storeId();
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  if (uid && store) await remove(ref(db, `commercial_stores/${store}/pushSubs/${uid}/${await deviceKey(sub.endpoint)}`)).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

// ما بنستنى الرد وما بنوقف أي عملية إذا فشل الإشعار
export async function notify(type, data = {}) {
  try {
    const user = auth.currentUser, store = storeId();
    if (!user || !store) return;
    await fetch(`${PUSH_URL}/notify`, {
      method: "POST", keepalive: true,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify({ storeId: store, uid: user.uid, type, data })
    });
  } catch (_) {}
}

export function notifyLowStock(item, newQty) {
  const min = Number(item?.minStock ?? 5);
  if (Number(item?.qty || 0) > min && Number(newQty) <= min) notify("low_stock", { item: item.name, qty: Number(newQty) });
}
