import { ref, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { planForLimit, daysLeft } from "../firebase.js";
import { notify } from "../push.js";
import { paddleAvailable, openPaddleCheckout, autoRenewing, canCancel, cancelSubscription } from "../paddle.js";
import { isIosApp, applePrice, loadApplePrices, buyApple, syncApple, restoreApple, manageApple } from "../apple.js";
import { isAndroidApp, googlePrice, loadGooglePrices, buyGoogle, syncGoogle, restoreGoogle, manageGoogle } from "../google.js";

export function createBillingUiModule(ctx) {
  const {
    db, billingConfig, state, t, isArLang, isStoreOwner,
    getStaffLimitByPlan, getStaffCount, escapeSupportHtml,
    withTimeout, formatErr, setLoading, showToast, writeAuditLog,
    openModal, closeModal, renderApp
  } = ctx;

  const L = (ar, en) => isArLang() ? ar : en;
  // متجر التطبيقات تبع الجهاز: App Store بالآيفون، Google Play بالأندرويد، ولا إشي بالمتصفح
  const appStore = () => isIosApp() ? { source: "apple", name: "App Store", price: applePrice, load: loadApplePrices, sync: syncApple, restore: restoreApple, manage: manageApple }
    : isAndroidApp() ? { source: "google", name: "Google Play", price: googlePrice, load: loadGooglePrices, sync: syncGoogle, restore: restoreGoogle, manage: manageGoogle }
    : null;
  const fromAppStore = meta => meta?.billingSource === "apple" || meta?.billingSource === "google";
  const plans = () => billingConfig.plans;
  const currentPlan = () => planForLimit(getStaffLimitByPlan(state.meta || {}));
  const planName = p => L(`الخطة ${p.nameAr}`, `${p.nameEn} plan`);
  const staffText = p => p.staffLimit >= 9999 ? L("موظفين بلا حدود", "Unlimited staff") : L(`لحد ${p.staffLimit} موظف`, `Up to ${p.staffLimit} staff`);
  const branchText = p => p.branchLimit >= 9999 ? L("فروع بلا حدود", "Unlimited branches") : p.branchLimit === 1 ? L("فرع واحد", "1 branch") : L(`لحد ${p.branchLimit} فروع`, `Up to ${p.branchLimit} branches`);
  const priceText = (p, cycle) => !p.monthlyUsd ? L("مجاناً", "Free")
    : appStore()?.price(p.id, cycle) ? `${appStore().price(p.id, cycle)} / ${cycle === "annual" ? L("سنة", "year") : L("شهر", "month")}` : cycle === "annual" ? L(`$${p.annualUsd} / سنة`, `$${p.annualUsd}/yr`) : L(`$${p.monthlyUsd} / شهر`, `$${p.monthlyUsd}/mo`);
  const billingCycle = () => (state.billingCycle || state.meta?.billingCycle) === "annual" ? "annual" : "monthly";
  const legalLinks = () => `<a href="https://tillcrew.app/privacy.html" target="_blank" rel="noopener noreferrer" class="underline hover:text-indigo-700">${L("سياسة الخصوصية", "Privacy Policy")}</a><a href="https://tillcrew.app/terms.html" target="_blank" rel="noopener noreferrer" class="underline hover:text-indigo-700">${L("شروط الاستخدام", "Terms of Use")}</a>`;

  const expiringSoon = () => { const d = daysLeft(state.meta); return d !== null && d >= 0 && d <= 5 && !autoRenewing(state.meta); };

  // جوّا التطبيق: أسعار المتجر، ومزامنة الاشتراك مرة بكل فتحة
  let synced = "";
  function prepareStore() {
    const store = appStore();
    if (!store || !isStoreOwner() || !state.storeId) return;
    store.load().then(changed => changed && renderApp()).catch(() => {});
    if (synced === state.storeId || !navigator.onLine) return;
    synced = state.storeId;
    store.sync(state.storeId).catch(() => {});
  }

  function renderExpiryBanner() {
    prepareStore();
    const d = daysLeft(state.meta);
    if (!isStoreOwner() || d === null || d > 5 || (d >= 0 && autoRenewing(state.meta))) return "";
    const text = d < 0
      ? L("انتهى اشتراكك ورجعت للخطة المجانية. الفرع الرئيسي بس شغال، وأقدم 5 موظفين فيه بقدروا يسجلوا دوام. بياناتك محفوظة.", "Your subscription ended and you are on the free plan. Only the main branch works: its 5 longest-standing staff can clock in. Your data is safe.")
      : d === 0 ? L("اشتراكك بينتهي اليوم. جدّده عشان ما يتوقف إشي.", "Your subscription ends today. Renew to keep everything running.")
      : L(`باقي على انتهاء اشتراكك ${d === 1 ? "يوم واحد" : d === 2 ? "يومين" : `${d} أيام`}. جدّده عشان ما يتوقف إشي.`, `Your subscription ends in ${d} day(s). Renew to keep everything running.`);
    return `<button type="button" onclick="switchTab('subscriptions')" class="w-full text-start p-3.5 mb-3 rounded-2xl border text-xs font-bold ${d < 0 ? "bg-rose-50 border-rose-200 text-rose-900" : "bg-amber-50 border-amber-200 text-amber-900"}">${text}</button>`;
  }

  const cycleName = c => c === "annual" ? L("سنوي", "yearly") : L("شهري", "monthly");

  // تحت "خطتك الحالية": المدة المشترك فيها، وزر التحويل للمدة التانية
  function currentPlanActions(p, cycle) {
    const meta = state.meta || {};
    const viaStore = fromAppStore(meta) && meta.billingStatus === "active" && !!meta.billingCycle;
    const label = `<p class="text-center py-2 rounded-xl bg-slate-800 text-white text-xs font-extrabold">${L("خطتك الحالية", "Your current plan")}${viaStore ? ` (${cycleName(meta.billingCycle)})` : ""}</p>`;
    const button = text => `<button type="button" onclick="prepareSubscriptionPlan('${p.id}')" class="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">${text}</button>`;
    if (viaStore && appStore()?.source === meta.billingSource && cycle !== meta.billingCycle && !(meta.nextPlan === p.id && meta.nextCycle === cycle))
      return label + button(cycle === "annual" ? L("حوّل للسنوي", "Switch to yearly") : L("حوّل للشهري", "Switch to monthly"));
    return label + (p.monthlyUsd && expiringSoon() ? button(L("تجديد الاشتراك", "Renew")) : "");
  }

  function renderSubscriptionsSection() {
    if (!isStoreOwner()) return "";
    const cycle = billingCycle(), current = currentPlan();
    const limit = getStaffLimitByPlan(state.meta || {});
    const pending = plans().find(p => p.id === state.meta?.pendingPlan && p.id !== current.id);
    const tab = (id, label) => `<button type="button" onclick="window.setBillingCycle('${id}')" class="py-2 rounded-xl text-xs font-extrabold ${cycle === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}">${label}</button>`;

    return `${renderExpiryBanner()}
      <div class="bg-white rounded-3xl border border-slate-100 p-5 shadow-sm space-y-4">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">${t("navSubscriptions")}</h3>
          <p class="text-[11px] text-slate-500 mt-0.5">${planName(current)} • ${t("navStaff")}: <span class="font-mono">${getStaffCount()}/${limit >= 9999 ? "∞" : limit}</span></p>
        </div>
        <div class="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100">
          ${tab("monthly", L("شهري", "Monthly"))}
          ${tab("annual", L("سنوي (شهرين ببلاش)", "Annual (2 months free)"))}
        </div>
        ${pending ? `<div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-bold">${L("طلبك قيد المتابعة", "Request in progress")}: ${planName(pending)}</div>` : ""}
        ${fromAppStore(state.meta) && state.meta.nextPlan ? `<div class="p-3 rounded-2xl bg-sky-50 border border-sky-200 text-xs text-sky-900 font-bold">${L("عند التجديد الجاي رح تتحول لـ", "At your next renewal you will switch to")} ${planName(plans().find(p => p.id === state.meta.nextPlan) || current)} (${cycleName(state.meta.nextCycle)})</div>` : ""}
        <p class="text-[11px] text-slate-600">${L("كل الميزات مفتوحة بكل الخطط.", "Every feature is included in every plan.")}</p>
        <div class="grid grid-cols-1 gap-3">
          ${plans().map(p => `
            <div class="p-4 rounded-2xl border ${p.id === current.id ? "border-indigo-500 bg-indigo-50/40" : "border-slate-200 bg-slate-50/60"} space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div class="space-y-1">
                  <p class="text-sm font-extrabold text-slate-900">${planName(p)}</p>
                  <p class="text-[11px] text-slate-600">${staffText(p)} • ${branchText(p)}</p>
                </div>
                <span class="text-xs font-extrabold text-indigo-700 shrink-0">${priceText(p, cycle)}</span>
              </div>
              ${p.id === current.id
                ? currentPlanActions(p, cycle)
                : p.monthlyUsd ? `<button type="button" onclick="prepareSubscriptionPlan('${p.id}')" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">${L("اختيار الخطة", "Choose plan")}</button>` : ""}
            </div>`).join("")}
        </div>
        ${canCancel(state.meta)
          ? `<button type="button" onclick="openCancelSubscription()" class="w-full py-3 rounded-2xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-extrabold">${L("إلغاء الاشتراك", "Cancel subscription")}</button>`
          : state.meta?.paddleSubscriptionId && state.meta.billingStatus === "active" && !state.meta.autoRenew
            ? `<p class="p-3 rounded-2xl bg-slate-100 text-slate-700 text-xs font-bold">${L("التجديد ملغي. خطتك شغالة لآخر المدة المدفوعة.", "Renewal is cancelled. Your plan stays active until the end of the paid period.")}</p>` : ""}
        ${fromAppStore(state.meta) && state.meta.billingStatus !== "canceled"
          ? appStore()?.source === state.meta.billingSource
            ? `<button type="button" onclick="manageStoreSubscription()" class="w-full py-3 rounded-2xl border border-slate-200 bg-slate-50 text-slate-800 text-xs font-extrabold">${L("إدارة أو إلغاء الاشتراك", "Manage or cancel subscription")}</button>`
            : `<p class="p-3 rounded-2xl bg-slate-100 text-slate-700 text-xs font-bold">${state.meta.billingSource === "apple"
              ? L("اشتراكك من App Store. بتديره أو بتلغيه من إعدادات الآيفون.", "Your subscription is through the App Store. Manage or cancel it in your iPhone settings.")
              : L("اشتراكك من Google Play. بتديره أو بتلغيه من تطبيق Google Play.", "Your subscription is through Google Play. Manage or cancel it in the Google Play app.")}</p>` : ""}
        ${appStore() ? `<button type="button" onclick="restoreStorePurchases()" class="w-full py-2.5 rounded-2xl text-indigo-700 text-xs font-extrabold underline">${L("استعادة المشتريات", "Restore purchases")}</button>
        <p class="text-[10px] leading-5 text-slate-500">${isIosApp()
          ? L("الدفع من حساب Apple تبعك. الاشتراك بيتجدد تلقائياً بنفس المدة والسعر، إلا إذا ألغيته قبل نهاية المدة بـ 24 ساعة على الأقل. بتديره وبتلغيه من إعدادات حسابك بـ App Store.", "Payment is charged to your Apple Account. The subscription renews automatically for the same period and price unless cancelled at least 24 hours before the end of the period. Manage or cancel it in your App Store account settings.")
          : L("الدفع من حسابك بـ Google Play. الاشتراك بيتجدد تلقائياً بنفس المدة والسعر لحد ما تلغيه من اشتراكاتك بـ Google Play، والإلغاء بيوقف التجديد الجاي.", "Payment is charged to your Google Play account. The subscription renews automatically for the same period and price until you cancel it in your Google Play subscriptions; cancelling stops the next renewal.")}</p>` : ""}
        <div class="pt-2 border-t border-slate-100 flex items-center justify-center gap-4 text-[11px] font-bold text-slate-600">
          ${legalLinks()}
          <button type="button" onclick="openContactModal()" class="underline hover:text-indigo-700">${t("contactUs")}</button>
        </div>
      </div>
    `;
  }

  async function payByCard(plan) {
    // ما نفتح اشتراك تاني فوق اشتراك شغال، عشان ما ينسحب من الزبون مرتين
    if (autoRenewing(state.meta) && (daysLeft(state.meta) ?? -1) >= 0) {
      showToast(L("عندك اشتراك شغال. لتغيير الخطة تواصل معنا.", "You already have an active subscription. Contact us to change plans."), "info");
      return window.openContactModal?.();
    }
    setLoading(true);
    try {
      await openPaddleCheckout({
        planId: plan.id, cycle: billingCycle(), storeId: state.storeId, email: state.profile?.email || "",
        locale: isArLang() ? "ar" : "en",
        onCompleted: () => showToast(L("تم الدفع، خطتك بتتفعل خلال دقيقة", "Payment received. Your plan activates within a minute."), "success")
      });
    } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
  }

  async function payByStore(plan) {
    // اشتراك شغال من مكان تاني: ما نسحب من الزبون مرتين
    const store = appStore();
    if (state.meta?.billingSource !== store.source && autoRenewing(state.meta) && (daysLeft(state.meta) ?? -1) >= 0) {
      showToast(L("عندك اشتراك شغال. لتغيير الخطة تواصل معنا.", "You already have an active subscription. Contact us to change plans."), "info");
      return window.openContactModal?.();
    }
    setLoading(true);
    try {
      const request = { planId: plan.id, cycle: billingCycle(), storeId: state.storeId };
      const result = store.source === "apple" ? await buyApple(request)
        : await buyGoogle({ ...request, currentPlanId: state.meta?.plan, currentCycle: state.meta?.billingCycle });
      showToast(result?.next ? L("تم. التحويل بيصير عند التجديد الجاي", "Done. The change applies at your next renewal.") : L("تم الاشتراك", "Subscribed"), "success");
    } catch (err) {
      if (!/cancel/i.test(err?.message || "")) showToast(L("ما اكتملت العملية. إذا انسحب المبلغ اكبس «استعادة المشتريات».", "The purchase did not complete. If you were charged, tap Restore purchases.") + ` (${err?.message || err})`, "error");
    } finally { setLoading(false); }
  }

  function registerWindowHandlers() {
    window.manageStoreSubscription = () => appStore()?.manage()?.catch(err => showToast(formatErr(err), "error"));
    window.restoreStorePurchases = async () => {
      if (!isStoreOwner() || !appStore()) return;
      setLoading(true);
      try {
        const found = await appStore().restore(state.storeId);
        showToast(found ? L("رجع اشتراكك", "Subscription restored") : L("ما لقينا اشتراك لهاد المتجر", "No subscription found for this store"), found ? "success" : "info");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
    window.setBillingCycle = function(cycle) {
      state.billingCycle = cycle === "annual" ? "annual" : "monthly";
      renderApp();
    };

    window.openCancelSubscription = () => {
      if (!isStoreOwner() || !canCancel(state.meta)) return;
      openModal(L("إلغاء الاشتراك", "Cancel subscription"), `
        <div class="space-y-3 text-xs">
          <p class="text-slate-700 leading-6">${L("ما رح ينسحب منك إشي بعد هيك. خطتك بتضل شغالة لآخر المدة المدفوعة، وبعدها بترجع للمجانية وبياناتك محفوظة.", "You will not be charged again. Your plan stays active until the end of the paid period, then you move to the free plan. Your data is kept.")}</p>
          <button type="button" onclick="confirmCancelSubscription()" class="w-full py-3 rounded-2xl bg-rose-600 text-white font-extrabold text-sm">${L("تأكيد الإلغاء", "Confirm cancellation")}</button>
        </div>`);
    };

    window.confirmCancelSubscription = async () => {
      if (!isStoreOwner()) return;
      setLoading(true);
      try {
        await withTimeout(cancelSubscription({ storeId: state.storeId }), 30000);
        state.meta = { ...(state.meta || {}), autoRenew: false };
        writeAuditLog("subscription_cancel", state.storeId, "billing").catch(() => {});
        closeModal({ forceAll: true });
        showToast(L("تم إلغاء الاشتراك", "Subscription cancelled"), "success");
        renderApp();
      } catch (err) {
        showToast(L("ما قدرنا نلغي الاشتراك. جرّب كمان شوي أو تواصل معنا.", "Could not cancel. Try again shortly or contact us.") + ` (${err.message})`, "error");
      } finally { setLoading(false); }
    };

    window.prepareSubscriptionPlan = planId => {
      if (!isStoreOwner()) return;
      const plan = plans().find(p => p.id === planId);
      if (!plan) return;
      if (appStore()) return payByStore(plan);
      if (state.meta?.billingSource === "google" && autoRenewing(state.meta)) return showToast(L("اشتراكك من Google Play. غيّر الخطة من تطبيق الأندرويد.", "Your subscription is through Google Play. Change plans in the Android app."), "info");
      if (state.meta?.billingSource === "apple" && autoRenewing(state.meta)) return showToast(L("اشتراكك من App Store. غيّر الخطة من تطبيق الآيفون.", "Your subscription is through the App Store. Change plans in the iPhone app."), "info");
      if (paddleAvailable(state.storeId)) return payByCard(plan);
      openModal(planName(plan), `
        <form onsubmit="confirmSubscriptionCheckout(event, '${plan.id}')" class="space-y-3 text-xs">
          <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
            <p class="font-extrabold text-indigo-700 text-sm">${priceText(plan, billingCycle())}</p>
            <p class="text-slate-700">${staffText(plan)} • ${branchText(plan)}</p>
          </div>
          <p class="text-slate-600 leading-5">${L("الدفع من داخل التطبيق لسا مش مفعّل. ابعث الطلب ومنتواصل معك على إيميلك لتفعيل الخطة.", "In-app payment is not available yet. Send the request and we will email you to activate the plan.")}</p>
          <div class="flex items-center gap-3 text-[11px] font-bold text-indigo-700">${legalLinks()}</div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-extrabold text-sm">${L("إرسال الطلب", "Send request")}</button>
        </form>`);
    };

    window.confirmSubscriptionCheckout = async (e, planId) => {
      e.preventDefault();
      if (!isStoreOwner()) return;
      const plan = plans().find(p => p.id === planId);
      if (!plan) return;
      const cycle = billingCycle();
      setLoading(true);
      try {
        const updates = { pendingPlan: plan.id, pendingBillingCycle: cycle, pendingStaffLimit: plan.staffLimit, pendingBranchLimit: plan.branchLimit, updatedAt: Date.now() };
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), updates));
        state.meta = { ...(state.meta || {}), ...updates };
        await writeAuditLog("plan_select", plan.id, `cycle:${cycle}`);
        notify("ticket", { category: "subscription", subject: `طلب اشتراك: الخطة ${plan.nameAr}`, message: `المتجر: ${state.meta.storeName || ""}\nالخطة: ${plan.id} (${cycle})\nحد الموظفين: ${plan.staffLimit}` });
        closeModal({ forceAll: true });
        showToast(L("تم إرسال طلبك", "Request sent"), "success");
        renderApp();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
  }

  return { renderSubscriptionsSection, renderExpiryBanner, registerWindowHandlers };
}
