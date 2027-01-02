import { cleanSnap } from "./safe.js";
import { onValue as fbOnValue } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
const pending = new Set(); let timer;
const ar = () => document.documentElement.lang === "ar";
function banner(msg, retry) {
  let b = document.getElementById("net-banner");
  if (!msg) { b?.remove(); return; }
  if (!b) { b = document.createElement("div"); b.id = "net-banner";
    b.style.cssText = "position:fixed;left:12px;right:12px;bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:9999;background:#0f172a;color:#fff;padding:12px;border-radius:14px;text-align:center;font-size:13px";
    document.body.appendChild(b); }
  b.textContent = msg;
  if (retry) { const x = document.createElement("button"); x.textContent = ar() ? "إعادة المحاولة" : "Retry";
    x.style.cssText = "margin-inline-start:12px;font-weight:700;text-decoration:underline"; x.onclick = () => location.reload(); b.appendChild(x); }
}
export function resetNet() { pending.clear(); clearTimeout(timer); banner(); }
export function onValue(r, cb) {
  const key = r.toString(); pending.add(key);
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!pending.size) return;
    banner(ar() ? "الاتصال ضعيف، قد تكون البيانات غير محدثة" : "Weak connection, data may be out of date", true);
    setTimeout(() => pending.size && banner(), 6000);
  }, 12000);
  return fbOnValue(r, snap => { if (pending.delete(key) && !pending.size) { clearTimeout(timer); banner(); } cb(cleanSnap(snap)); },
    err => { console.error(key, err); pending.delete(key); banner((ar() ? "تعذر تحميل بعض البيانات: " : "Some data failed to load: ") + (err.code || err.message), true); });
}
