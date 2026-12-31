// الدفع بالفيزا والماستركارد ع الموقع عن طريق Paddle (مش داخل تطبيق الآيفون)
const PADDLE = {
  env: "sandbox", // بس نصير حقيقيين: "live" مع مفتاح وأرقام أسعار جديدة
  token: "test_1b6f3739e19cc8b6a4036f0491e", // مفتاح عرض، مش سري
  testStores: ["ST-YSPFD8"], // بالوضع التجريبي الدفع ظاهر لهدول المتاجر بس
  prices: {
    team15: { monthly: "pri_01mb5z69h2yvage7jzf5w64td8", annual: "pri_01mb5z8zww6ne1rh5sgm23dtav" },
    team30: { monthly: "pri_01mb5zcdd74p3xky5npnyq1r66", annual: "pri_01mb5zdgx0tsnc5zh13zrtcs73" },
    unlimited: { monthly: "pri_01mb60ag9ehkx2v4edm6s9seq7", annual: "pri_01mb60kz2nab4rs0sd7bg9fk4v" }
  }
};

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
