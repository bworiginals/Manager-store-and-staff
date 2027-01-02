// تنظيف أي نص جاي من قاعدة البيانات قبل ما يوصل للواجهة، حتى ما ينقرأ ككود (حماية من XSS)
const STRICT = { "<": "‹", ">": "›", '"': "”", "\\": "∖", "`": "ˋ" };
const EXTRA = { "'": "’", "&": "＆" };
const KEEP = /email|url|endpoint|token/i;

export function clean(value, key = "") {
  if (typeof value === "string") {
    const out = value.replace(/[<>"\\`]/g, c => STRICT[c]);
    return KEEP.test(key) ? out : out.replace(/['&]/g, c => EXTRA[c]);
  }
  if (Array.isArray(value)) return value.map(v => clean(v, key));
  if (value && typeof value === "object") {
    // مفتاح فيه رموز غريبة ما بيطلع من التطبيق، فبنتجاهله
    return Object.fromEntries(Object.entries(value).filter(([k]) => !/[<>"'\\`&]/.test(k)).map(([k, v]) => [k, clean(v, k)]));
  }
  return value;
}

export const cleanSnap = snap => ({ key: snap.key, exists: () => snap.exists(), val: () => clean(snap.val()) });
