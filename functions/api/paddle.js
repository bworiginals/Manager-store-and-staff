// بيستقبل إشعارات Paddle وبيفعّل الخطة بقاعدة البيانات
// الأسرار بـ Cloudflare مش هون: PADDLE_LIVE_WEBHOOK_SECRET و FIREBASE_SERVICE_ACCOUNT
const DB = "https://manager-store-and-staf-default-rtdb.europe-west1.firebasedatabase.app";
const SANDBOX = false;
const TEST_STORES = ["ST-YSPFD8"];
const PLANS = {
  team15: { staffLimit: 15, branchLimit: 3, prices: ["pri_01mb68qk49as4sj0385r188pbc", "pri_01mb68rfvc50y7k726h8gcpve7"] },
  team30: { staffLimit: 30, branchLimit: 6, prices: ["pri_01mb68v13x0mrh7xnmd1cpjw4e", "pri_01mb68vvejsyvzpvrv4s9be5j0"] },
  unlimited: { staffLimit: 9999, branchLimit: 9999, prices: ["pri_01mb68ywdpjd842ww5nj72mrqj", "pri_01mb69029yp4p9aj938seewfd9"] }
};
const enc = new TextEncoder();
const reply = (text, status = 200) => new Response(text, { status });
const b64url = data => btoa(String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function validSignature(header, body, secret) {
  const parts = (header || "").split(";").map(p => p.split("="));
  const ts = parts.find(p => p[0] === "ts")?.[1];
  const sigs = parts.filter(p => p[0] === "h1").map(p => p[1]);
  if (!ts || !sigs.length || Math.abs(Date.now() / 1000 - Number(ts)) > 3600) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const sig of sigs) {
    if (!/^[0-9a-f]{64}$/.test(sig)) continue;
    const bytes = Uint8Array.from(sig.match(/../g), h => parseInt(h, 16));
    if (await crypto.subtle.verify("HMAC", key, bytes, enc.encode(`${ts}:${body}`))) return true;
  }
  return false;
}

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

// آخر يوم مدفوع بتوقيت المتجر
const dayIn = (time, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(time));

export async function onRequestPost({ request, env }) {
  if (!env.PADDLE_LIVE_WEBHOOK_SECRET || !env.FIREBASE_SERVICE_ACCOUNT) return reply("not configured", 503);
  const body = await request.text();
  if (!(await validSignature(request.headers.get("Paddle-Signature"), body, env.PADDLE_LIVE_WEBHOOK_SECRET))) return reply("bad signature", 401);

  const event = JSON.parse(body);
  if (!String(event.event_type).startsWith("subscription.")) return reply("ignored");
  const sub = event.data || {};
  const storeId = sub.custom_data?.storeId;
  if (!/^ST-[A-Z0-9]{4,12}$/.test(storeId || "")) return reply("no store");
  if (SANDBOX && !TEST_STORES.includes(storeId)) return reply("not a test store");

  const token = await googleToken(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT));
  const url = `${DB}/commercial_stores/${storeId}/meta.json`;
  const headers = { Authorization: `Bearer ${token}` };
  const current = await fetch(url, { headers });
  if (!current.ok) throw new Error(`read ${current.status}`);
  const meta = await current.json();
  if (!meta) return reply("store not found");

  const at = Date.parse(event.occurred_at) || Date.now();
  const sameSub = meta.paddleSubscriptionId === sub.id;
  if (sameSub && at < (meta.paddleEventAt || 0)) return reply("old event");

  const timeZone = meta.timezone || "Asia/Amman";
  let changes;
  if (sub.status === "active" || sub.status === "trialing") {
    const priceId = sub.items?.[0]?.price?.id;
    const found = Object.entries(PLANS).find(([, p]) => p.prices.includes(priceId));
    const end = Date.parse(sub.current_billing_period?.ends_at);
    if (!found || !end) return reply("unknown price");
    const [plan, limits] = found;
    changes = {
      plan, staffLimit: limits.staffLimit, branchLimit: limits.branchLimit, billingStatus: "active", billingSource: "paddle",
      billingCycle: limits.prices.indexOf(priceId) === 1 ? "annual" : "monthly", nextPlan: null, nextCycle: null,
      paidUntil: dayIn(end + 2 * 86400000, timeZone), // يومين سماح لتجديد البطاقة
      autoRenew: sub.scheduled_change?.action !== "cancel",
      pendingPlan: null, pendingBillingCycle: null, pendingStaffLimit: null, pendingBranchLimit: null
    };
  } else if (!sameSub || meta.billingSource === "apple" || meta.billingSource === "google") {
    return reply("ignored");
  } else if (sub.status === "canceled") {
    const end = dayIn(Date.parse(sub.canceled_at) || at, timeZone);
    changes = { billingStatus: "canceled", autoRenew: false, paidUntil: meta.paidUntil && meta.paidUntil < end ? meta.paidUntil : end };
  } else {
    changes = { billingStatus: sub.status, autoRenew: false };
  }

  const saved = await fetch(url, {
    method: "PATCH", headers,
    body: JSON.stringify({ ...changes, paddleSubscriptionId: sub.id, paddleEnv: SANDBOX ? "sandbox" : "live", paddleEventAt: at, updatedAt: Date.now() })
  });
  if (!saved.ok) throw new Error(`write ${saved.status}`);
  return reply("ok");
}
