// تفعيل اشتراكات Google Play: من التطبيق بعد الشراء، ومن إشعارات Google (تجديد، إلغاء، استرجاع)
// ما في سر جديد: منستعمل FIREBASE_SERVICE_ACCOUNT، وإيميله لازم يكون مضاف كمستخدم بـ Play Console
const DB = "https://manager-store-and-staf-default-rtdb.europe-west1.firebasedatabase.app";
const WEB_API_KEY = "AIzaSyBdgAFyg62l6fvpKYmn4UV6LI59NIg1hrs"; // مفتاح الويب العام، مش سري
const PACKAGE = "app.tillcrew";
const PLAY = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}/purchases`;
const ORIGINS = ["https://tillcrew.app", "https://localhost"];
const PLANS = {
  team15: { staffLimit: 15, branchLimit: 3 },
  team30: { staffLimit: 30, branchLimit: 6 },
  unlimited: { staffLimit: 9999, branchLimit: 9999 }
};
const enc = new TextEncoder();
const b64url = data => btoa(String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const pem = text => Uint8Array.from(atob(text.replace(/-----[^-]+-----|\\n|\s/g, "")), c => c.charCodeAt(0));
const hex = async text => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)))].map(b => b.toString(16).padStart(2, "0")).join("");

const cors = request => {
  const origin = request.headers.get("Origin");
  return ORIGINS.includes(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "POST", Vary: "Origin" }
    : {};
};
const answer = (request, status, body) => Response.json(body, { status, headers: cors(request) });

async function jwt(header, claims, key, algorithm) {
  const part = o => b64url(enc.encode(JSON.stringify(o)));
  const unsigned = `${part(header)}.${part(claims)}`;
  return `${unsigned}.${b64url(await crypto.subtle.sign(algorithm, key, enc.encode(unsigned)))}`;
}

async function googleToken(account, scope = "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email") {
  const now = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey("pkcs8", pem(account.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const assertion = await jwt({ alg: "RS256", typ: "JWT" }, {
    iss: account.client_email, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    scope
  }, key, "RSASSA-PKCS1-v1_5");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  if (!res.ok) throw new Error(`google token ${res.status}`);
  return (await res.json()).access_token;
}

async function storeToken(storeId) {
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(`tillcrew:${storeId}`));
  const hex = [...new Uint8Array(hash).slice(0, 16)].map(b => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function database(env) {
  const headers = { Authorization: `Bearer ${await googleToken(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT))}` };
  return async (path, method = "GET", body) => {
    const res = await fetch(`${DB}/${path}.json`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (!res.ok) throw new Error(`database ${res.status}`);
    return res.json();
  };
}

// آخر يوم مدفوع بتوقيت المتجر
const dayIn = (time, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(time));

// الاتصال بـ Google Play Developer API
async function play(env) {
  const token = await googleToken(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT), "https://www.googleapis.com/auth/androidpublisher");
  return (path, options = {}) => fetch(`${PLAY}/${path}`, { ...options, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
}

async function subscription(api, purchaseToken) {
  const res = await api(`subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`);
  if ([400, 404, 410].includes(res.status)) return null;
  if (!res.ok) throw new Error(`play ${res.status}`);
  return res.json();
}

const cycleOf = item => item?.offerDetails?.basePlanId === "annual" ? "annual" : "monthly";
const planOf = productId => String(productId || "").split(".")[2];

// البند الشغال هو صاحب أبعد تاريخ انتهاء. البند اللي بلا تاريخ هو التحويل المؤجل
function items(sub) {
  const list = sub.lineItems || [];
  const current = list.filter(i => i.expiryTime).sort((a, b) => Date.parse(b.expiryTime) - Date.parse(a.expiryTime))[0];
  return { current, pending: list.find(i => !i.expiryTime) };
}

async function apply(db, api, storeId, sub, purchaseToken, fromNotice = false) {
  const meta = await db(`commercial_stores/${storeId}/meta`);
  if (!meta) return { active: false };
  const timeZone = meta.timezone || "Asia/Amman";
  const tokenHash = await hex(purchaseToken);
  const mine = meta.billingSource === "google" && meta.googleTokenHash === tokenHash;
  // إشعار عن اشتراك Google قديم ما بيغطي على اشتراك شغال من مكان تاني
  if (fromNotice && meta.billingSource && meta.billingSource !== "google" && meta.autoRenew) return { active: false };

  const { current, pending } = items(sub);
  const expiry = Date.parse(current?.expiryTime) || 0;
  const state = sub.subscriptionState;
  // الملغي بيضل شغال لآخر المدة المدفوعة
  const active = ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"].includes(state) && expiry > Date.now();
  // وقت التحويل المؤجل التجديد بيكون على البند الجديد
  const autoRenew = state !== "SUBSCRIPTION_STATE_CANCELED" && (pending || current)?.autoRenewingPlan?.autoRenewEnabled === true;
  let changes, next = null;
  if (active) {
    const plan = planOf(current.productId);
    if (!PLANS[plan]) return { active: false };
    const later = pending || (current.deferredItemReplacement ? { productId: current.deferredItemReplacement.productId } : null);
    if (later && PLANS[planOf(later.productId)]) next = { plan: planOf(later.productId), cycle: later.offerDetails ? cycleOf(later) : cycleOf(current) };
    changes = {
      billingCycle: cycleOf(current), nextPlan: next?.plan || null, nextCycle: next?.cycle || null,
      plan, ...PLANS[plan], billingStatus: "active", billingSource: "google",
      googleTokenHash: tokenHash, googleEnv: sub.testPurchase ? "test" : "live",
      paidUntil: dayIn(expiry + 2 * 86400000, timeZone), // يومين سماح للتجديد
      autoRenew,
      pendingPlan: null, pendingBillingCycle: null, pendingStaffLimit: null, pendingBranchLimit: null
    };
  } else if (!mine) {
    return { active: false };
  } else if (state === "SUBSCRIPTION_STATE_ON_HOLD" || state === "SUBSCRIPTION_STATE_PAUSED") {
    changes = { billingStatus: "past_due", autoRenew: false, nextPlan: null, nextCycle: null };
  } else {
    const end = dayIn(Math.min(expiry || Date.now(), Date.now()), timeZone);
    changes = { billingStatus: "canceled", autoRenew: false, nextPlan: null, nextCycle: null, paidUntil: meta.paidUntil && meta.paidUntil < end ? meta.paidUntil : end };
  }
  await db(`commercial_stores/${storeId}/meta`, "PATCH", { ...changes, updatedAt: Date.now() });

  // تأكيد استلام الشراء بعد التفعيل
  if (active && sub.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING") {
    const product = (pending || current).productId;
    const res = await api(`subscriptions/${product}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`, { method: "POST", body: "{}" });
    if (!res.ok) throw new Error(`acknowledge ${res.status}`);
  }
  return { active, plan: active ? changes.plan : null, next };
}

export function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cors(request) });
}

// فحص الإعداد: بنفتح /api/google بالمتصفح. ما بيرجّع أي سر
export async function onRequestGet({ env }) {
  let result;
  if (!env.FIREBASE_SERVICE_ACCOUNT) result = "ناقص: FIREBASE_SERVICE_ACCOUNT";
  else {
    try {
      const api = await play(env);
      const res = await api("subscriptionsv2/tokens/check");
      result = [400, 404, 410].includes(res.status) ? "تمام ✅ Google Play مربوط"
        : res.status === 401 || res.status === 403 ? `Google رفضت (${res.status}). تأكد إن الـ API مفعّل وإيميل الحساب مضاف بـ Play Console`
        : `Google ردّت (${res.status}). جرّب كمان شوي`;
    } catch (err) { result = `ما قدرنا نوصل لـ Google (${err.message})`; }
  }
  return new Response(result, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function onRequestPost({ request, env }) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) return answer(request, 503, { error: "not_configured" });
  const input = await request.json().catch(() => ({}));
  const validToken = t => /^[A-Za-z0-9._-]{20,1000}$/.test(t);

  // إشعار من Google (Pub/Sub): بناخد منه رمز الشراء بس، والحقيقة بنسأل عنها Google مباشرة
  if (input.message?.data) {
    let token = "";
    try {
      const notice = JSON.parse(atob(input.message.data));
      if (notice.packageName === PACKAGE) token = notice.subscriptionNotification?.purchaseToken || notice.voidedPurchaseNotification?.purchaseToken || "";
    } catch (_) {}
    if (!validToken(token)) return answer(request, 200, { ignored: true });
    const api = await play(env);
    const sub = await subscription(api, token);
    if (!sub) return answer(request, 200, { ignored: true });
    const db = await database(env);
    let storeId = await db(`google_subs/${await hex(token)}`);
    if (!storeId && sub.linkedPurchaseToken) {
      storeId = await db(`google_subs/${await hex(sub.linkedPurchaseToken)}`);
      if (storeId) await db(`google_subs/${await hex(token)}`, "PUT", storeId);
    }
    if (storeId) await apply(db, api, storeId, sub, token, true);
    return answer(request, 200, { ok: true });
  }

  const idToken = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const storeId = String(input.storeId || ""), token = String(input.purchaseToken || "");
  if (!idToken) return answer(request, 401, { error: "not_signed_in" });
  if (!/^ST-[A-Z0-9]{4,12}$/.test(storeId) || !validToken(token)) return answer(request, 400, { error: "bad_request" });
  const account = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${WEB_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://tillcrew.app/" },
    body: JSON.stringify({ idToken })
  });
  const uid = account.ok ? (await account.json()).users?.[0]?.localId : null;
  if (!uid) return answer(request, 401, { error: "not_signed_in" });
  const db = await database(env);
  if ((await db(`commercial_stores/${storeId}/members/${uid}/role`)) !== "owner") return answer(request, 403, { error: "not_owner" });

  const api = await play(env);
  const sub = await subscription(api, token);
  if (!sub) return answer(request, 404, { error: "no_subscription" });
  const key = await hex(token);
  const linked = await db(`google_subs/${key}`);
  const tokenMatches = String(sub.externalAccountIdentifiers?.obfuscatedExternalAccountId || "").toLowerCase() === await storeToken(storeId);
  // اشتراك متجر تاني ما بينتقل إلا إذا هداك المتجر انحذف
  if (!tokenMatches && linked !== storeId && (!linked || await db(`commercial_stores/${linked}/meta`)))
    return answer(request, 403, { error: "other_store" });
  if (linked && linked !== storeId) {
    const old = await db(`commercial_stores/${linked}/meta`);
    if (old?.googleTokenHash === key)
      await db(`commercial_stores/${linked}/meta`, "PATCH", { billingStatus: "canceled", autoRenew: false, paidUntil: dayIn(Date.now() - 86400000, old.timezone || "Asia/Amman"), googleTokenHash: null });
  }
  await db(`google_subs/${key}`, "PUT", storeId);
  return answer(request, 200, await apply(db, api, storeId, sub, token));
}
