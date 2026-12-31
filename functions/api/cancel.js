// إلغاء اشتراك Paddle من داخل التطبيق (لصاحب المتجر بس)
// الأسرار بـ Cloudflare مش هون: PADDLE_API_KEY و FIREBASE_SERVICE_ACCOUNT
const DB = "https://manager-store-and-staf-default-rtdb.europe-west1.firebasedatabase.app";
const WEB_API_KEY = "AIzaSyBdgAFyg62l6fvpKYmn4UV6LI59NIg1hrs"; // مفتاح الويب العام، مش سري
const PADDLE_API = "https://api.paddle.com";
const ORIGINS = ["https://tillcrew.app", "capacitor://localhost", "https://localhost"];
const enc = new TextEncoder();
const b64url = data => btoa(String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const cors = request => {
  const origin = request.headers.get("Origin");
  return ORIGINS.includes(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "POST", Vary: "Origin" }
    : {};
};
const answer = (request, status, body) => Response.json(body, { status, headers: cors(request) });

async function googleToken(account) {
  const now = Math.floor(Date.now() / 1000);
  const part = o => b64url(enc.encode(JSON.stringify(o)));
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({
    iss: account.client_email, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    scope: "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email"
  })}`;
  const der = Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----|\s/g, "")), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const jwt = `${unsigned}.${b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(unsigned)))}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt })
  });
  if (!res.ok) throw new Error(`google token ${res.status}`);
  return (await res.json()).access_token;
}

// مين المستخدم؟ بنتأكد من رمز الدخول عند Firebase
async function userId(idToken) {
  if (!idToken) return null;
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${WEB_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://tillcrew.app/" },
    body: JSON.stringify({ idToken })
  });
  if (!res.ok) return null;
  return (await res.json()).users?.[0]?.localId || null;
}

export function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cors(request) });
}

export async function onRequestPost({ request, env }) {
  if (!env.PADDLE_API_KEY || !env.FIREBASE_SERVICE_ACCOUNT) return answer(request, 503, { error: "not_configured" });
  const uid = await userId((request.headers.get("Authorization") || "").replace(/^Bearer /, ""));
  if (!uid) return answer(request, 401, { error: "not_signed_in" });
  const input = await request.json().catch(() => ({}));
  const storeId = String(input.storeId || "");
  if (!/^ST-[A-Z0-9]{4,12}$/.test(storeId)) return answer(request, 400, { error: "bad_store" });

  const headers = { Authorization: `Bearer ${await googleToken(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT))}` };
  const read = async path => {
    const res = await fetch(`${DB}/commercial_stores/${storeId}/${path}.json`, { headers });
    if (!res.ok) throw new Error(`read ${res.status}`);
    return res.json();
  };
  if ((await read(`members/${uid}/role`)) !== "owner") return answer(request, 403, { error: "not_owner" });
  const meta = await read("meta");
  const id = meta?.paddleSubscriptionId;
  if (meta?.paddleEnv !== "live" || !/^sub_[a-z0-9]+$/.test(id || "")) return answer(request, 409, { error: "no_subscription" });

  const paddle = (path, options = {}) => fetch(`${PADDLE_API}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${env.PADDLE_API_KEY}`, "Content-Type": "application/json" }
  });
  const found = await paddle(`/subscriptions/${id}`);
  if (!found.ok) return answer(request, 502, { error: `paddle_${found.status}` });
  const sub = (await found.json()).data;
  // رقم الاشتراك محفوظ بمكان المالك بقدر يعدّله، فبنتأكد إنه فعلاً لهاد المتجر
  if (sub?.custom_data?.storeId !== storeId) return answer(request, 403, { error: "not_your_subscription" });

  const now = input.now === true;
  const done = sub.status === "canceled" || (!now && sub.scheduled_change?.action === "cancel");
  if (!done) {
    const res = await paddle(`/subscriptions/${id}/cancel`, { method: "POST", body: JSON.stringify({ effective_from: now ? "immediately" : "next_billing_period" }) });
    if (!res.ok) return answer(request, 502, { error: `paddle_${res.status}` });
  }
  const saved = await fetch(`${DB}/commercial_stores/${storeId}/meta.json`, { method: "PATCH", headers, body: JSON.stringify({ autoRenew: false, updatedAt: Date.now() }) });
  if (!saved.ok) throw new Error(`write ${saved.status}`);
  return answer(request, 200, { ok: true });
}
