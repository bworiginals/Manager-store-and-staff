// تفعيل اشتراكات App Store: من التطبيق بعد الشراء، ومن إشعارات Apple (تجديد، إلغاء، استرجاع)
// الأسرار بـ Cloudflare مش هون: APPLE_IAP_KEY و APPLE_IAP_KEY_ID و APPLE_IAP_ISSUER_ID و FIREBASE_SERVICE_ACCOUNT
const DB = "https://manager-store-and-staf-default-rtdb.europe-west1.firebasedatabase.app";
const WEB_API_KEY = "AIzaSyBdgAFyg62l6fvpKYmn4UV6LI59NIg1hrs"; // مفتاح الويب العام، مش سري
const BUNDLE_ID = "app.tillcrew";
const APPLE_HOSTS = ["https://api.storekit.itunes.apple.com", "https://api.storekit-sandbox.itunes.apple.com"];
const ORIGINS = ["https://tillcrew.app", "capacitor://localhost"];
const PLANS = {
  team15: { staffLimit: 15, branchLimit: 3 },
  team30: { staffLimit: 30, branchLimit: 6 },
  unlimited: { staffLimit: 9999, branchLimit: 9999 }
};
const enc = new TextEncoder();
const b64url = data => btoa(String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
// محتوى رسالة Apple الموقّعة. ما بنعتمد عليها إلا إذا جاي من Apple مباشرة
const payload = jws => JSON.parse(new TextDecoder().decode(fromB64url(String(jws).split(".")[1])));
const pem = text => Uint8Array.from(atob(text.replace(/-----[^-]+-----|\\n|\s/g, "")), c => c.charCodeAt(0));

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

async function googleToken(account) {
  const now = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey("pkcs8", pem(account.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const assertion = await jwt({ alg: "RS256", typ: "JWT" }, {
    iss: account.client_email, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    scope: "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email"
  }, key, "RSASSA-PKCS1-v1_5");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  if (!res.ok) throw new Error(`google token ${res.status}`);
  return (await res.json()).access_token;
}

async function appleToken(env) {
  const now = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey("pkcs8", pem(env.APPLE_IAP_KEY), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return jwt({ alg: "ES256", kid: env.APPLE_IAP_KEY_ID.trim(), typ: "JWT" },
    { iss: env.APPLE_IAP_ISSUER_ID.trim(), iat: now, exp: now + 600, aud: "appstoreconnect-v1", bid: BUNDLE_ID },
    key, { name: "ECDSA", hash: "SHA-256" });
}

// حالة الاشتراك من Apple. شراء TestFlight ومراجعة Apple بيكون على الـ sandbox
async function appleSubscription(env, transactionId) {
  const headers = { Authorization: `Bearer ${await appleToken(env)}` };
  let status = 0;
  for (const host of APPLE_HOSTS) {
    const res = await fetch(`${host}/inApps/v1/subscriptions/${transactionId}`, { headers });
    status = res.status;
    if (res.ok) {
      const data = await res.json();
      if (data.bundleId !== BUNDLE_ID) return null;
      const items = (data.data || []).flatMap(group => group.lastTransactions || []).map(item => ({
        id: item.originalTransactionId, status: item.status,
        tx: payload(item.signedTransactionInfo), renewal: item.signedRenewalInfo ? payload(item.signedRenewalInfo) : {}
      }));
      // الشغال أولاً، وإذا ما في فالأحدث
      const rank = item => (item.status === 1 || item.status === 4 ? 1e15 : 0) + (item.tx.expiresDate || 0);
      const best = items.sort((a, b) => rank(b) - rank(a))[0];
      return best ? { ...best, environment: data.environment } : null;
    }
    // 401 من الإنتاج طبيعي قبل ما ينزل التطبيق على المتجر
    if (status !== 404 && status !== 401) break;
  }
  if (status === 404) return null;
  throw new Error(`apple ${status}`);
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

async function apply(db, storeId, sub) {
  const meta = await db(`commercial_stores/${storeId}/meta`);
  if (!meta) return { active: false };
  const timeZone = meta.timezone || "Asia/Amman";
  const mine = meta.billingSource === "apple" && meta.appleOriginalTransactionId === sub.id;
  const plan = String(sub.tx.productId || "").split(".")[2];
  const active = (sub.status === 1 || sub.status === 4) && !sub.tx.revocationDate;
  let changes, next = null;
  if (active) {
    const end = Math.max(sub.tx.expiresDate || 0, sub.renewal.gracePeriodExpiresDate || 0);
    if (!PLANS[plan] || !end) return { active: false };
    // تحويل مؤجل: Apple بتطبقه عند التجديد (تنزيل الخطة أو تغيير المدة)
    const cycleOf = id => String(id).endsWith(".annual") ? "annual" : "monthly";
    const nextId = sub.renewal.autoRenewStatus === 1 ? sub.renewal.autoRenewProductId : null;
    if (nextId && nextId !== sub.tx.productId && PLANS[nextId.split(".")[2]]) next = { plan: nextId.split(".")[2], cycle: cycleOf(nextId) };
    changes = {
      billingCycle: cycleOf(sub.tx.productId), nextPlan: next?.plan || null, nextCycle: next?.cycle || null,
      plan, ...PLANS[plan], billingStatus: "active", billingSource: "apple",
      appleOriginalTransactionId: sub.id, appleEnv: sub.environment,
      paidUntil: dayIn(end + 2 * 86400000, timeZone), // يومين سماح للتجديد
      autoRenew: sub.renewal.autoRenewStatus === 1,
      pendingPlan: null, pendingBillingCycle: null, pendingStaffLimit: null, pendingBranchLimit: null
    };
  } else if (!mine) {
    return { active: false };
  } else if (sub.status === 3) {
    changes = { billingStatus: "past_due", autoRenew: false, nextPlan: null, nextCycle: null };
  } else {
    // منتهي أو مسترجع
    const end = dayIn(sub.tx.revocationDate ? Date.now() - 86400000 : sub.tx.expiresDate || Date.now(), timeZone);
    changes = { billingStatus: "canceled", autoRenew: false, nextPlan: null, nextCycle: null, paidUntil: meta.paidUntil && meta.paidUntil < end ? meta.paidUntil : end };
  }
  await db(`commercial_stores/${storeId}/meta`, "PATCH", { ...changes, updatedAt: Date.now() });
  return { active, plan: active ? plan : null, next };
}

export function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cors(request) });
}

// فحص المفتاح: بنفتح /api/apple بالمتصفح. ما بيرجّع أي سر
export async function onRequestGet({ env }) {
  const names = ["APPLE_IAP_KEY", "APPLE_IAP_KEY_ID", "APPLE_IAP_ISSUER_ID", "FIREBASE_SERVICE_ACCOUNT"];
  const missing = names.filter(name => !env[name]);
  let result;
  if (missing.length) result = `ناقص: ${missing.join(", ")}`;
  else {
    // معلومات عن شكل القيمة بس (الطول وأولها وآخرها)، مش محتواها
    const value = String(env.APPLE_IAP_KEY).trim();
    const shape = `الطول ${value.length}، BEGIN ${value.includes("BEGIN PRIVATE KEY") ? "✅" : "❌"}، END ${value.includes("END PRIVATE KEY") ? "✅" : "❌"}`;
    let token;
    try { token = await appleToken(env); } catch (err) { result = `نص APPLE_IAP_KEY ما انقرأ (${err.name}). ${shape}`; }
    if (token) {
      try {
        const res = await fetch(`${APPLE_HOSTS[1]}/inApps/v1/subscriptions/1`, { headers: { Authorization: `Bearer ${token}` } });
        result = res.status === 401 ? "Apple رفضت المفتاح. تأكد من التلات قيم"
          : res.status < 500 ? "تمام ✅ المفتاح شغال" : `Apple ما ردّت (${res.status}). جرّب كمان شوي`;
      } catch (err) { result = `ما قدرنا نوصل لـ Apple (${err.name}). جرّب كمان شوي`; }
    }
  }
  return new Response(result, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function onRequestPost({ request, env }) {
  if (!env.APPLE_IAP_KEY || !env.APPLE_IAP_KEY_ID || !env.APPLE_IAP_ISSUER_ID || !env.FIREBASE_SERVICE_ACCOUNT)
    return answer(request, 503, { error: "not_configured" });
  const input = await request.json().catch(() => ({}));

  // إشعار من Apple: بناخد منه رقم العملية بس، والحقيقة بنسأل عنها Apple مباشرة
  if (input.signedPayload) {
    let id;
    try { id = payload(payload(input.signedPayload).data.signedTransactionInfo).originalTransactionId; } catch (_) {}
    if (!/^\d{1,30}$/.test(id || "")) return answer(request, 200, { ignored: true });
    const sub = await appleSubscription(env, id);
    if (!sub) return answer(request, 200, { ignored: true });
    const db = await database(env);
    const storeId = await db(`apple_subs/${sub.id}`);
    if (storeId) await apply(db, storeId, sub);
    return answer(request, 200, { ok: true });
  }

  const idToken = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const storeId = String(input.storeId || ""), transactionId = String(input.transactionId || "");
  if (!idToken) return answer(request, 401, { error: "not_signed_in" });
  if (!/^ST-[A-Z0-9]{4,12}$/.test(storeId) || !/^\d{1,30}$/.test(transactionId)) return answer(request, 400, { error: "bad_request" });
  const account = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${WEB_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://tillcrew.app/" },
    body: JSON.stringify({ idToken })
  });
  const uid = account.ok ? (await account.json()).users?.[0]?.localId : null;
  if (!uid) return answer(request, 401, { error: "not_signed_in" });
  const db = await database(env);
  if ((await db(`commercial_stores/${storeId}/members/${uid}/role`)) !== "owner") return answer(request, 403, { error: "not_owner" });

  const sub = await appleSubscription(env, transactionId);
  if (!sub) return answer(request, 404, { error: "no_subscription" });
  const linked = await db(`apple_subs/${sub.id}`);
  const tokenMatches = String(sub.tx.appAccountToken || "").toLowerCase() === await storeToken(storeId);
  // اشتراك متجر تاني ما بينتقل إلا إذا هداك المتجر انحذف
  if (!tokenMatches && linked !== storeId && (!linked || await db(`commercial_stores/${linked}/meta`)))
    return answer(request, 403, { error: "other_store" });
  if (linked && linked !== storeId) {
    const old = await db(`commercial_stores/${linked}/meta`);
    if (old?.appleOriginalTransactionId === sub.id)
      await db(`commercial_stores/${linked}/meta`, "PATCH", { billingStatus: "canceled", autoRenew: false, paidUntil: dayIn(Date.now() - 86400000, old.timezone || "Asia/Amman"), appleOriginalTransactionId: null });
  }
  await db(`apple_subs/${sub.id}`, "PUT", storeId);
  return answer(request, 200, await apply(db, storeId, sub));
}