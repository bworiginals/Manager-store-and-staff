import { ref, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const PLAN_CATALOG_FALLBACK = [
  {
    id: "starter",
    nameAr: "فريق صغير",
    nameEn: "Starter",
    badgeAr: "أساسي",
    badgeEn: "Starter",
    monthlyUsd: 19,
    annualUsd: 190,
    staffLimit: 5,
    branchLimit: 1,
    featuresAr: ["فرع واحد", "حضور وانصراف وتايم شيت", "إجازات ومهام", "مخزون كامل وباركود"],
    featuresEn: ["1 branch", "Attendance & timesheets", "Leave & tasks", "Full inventory & barcode"],
  },
  {
    id: "growth",
    nameAr: "فريق متوسط",
    nameEn: "Growth",
    badgeAr: "الأكثر شيوعاً",
    badgeEn: "Popular",
    monthlyUsd: 49,
    annualUsd: 490,
    staffLimit: 15,
    branchLimit: 3,
    featuresAr: ["حتى 3 فروع ومديرو فروع", "حساب الرواتب وتصدير CSV", "تقييد الموقع (GPS)", "سجل حركات كامل"],
    featuresEn: ["Up to 3 branches & managers", "Payroll & CSV export", "GPS geofencing", "Full activity logs"],
  },
  {
    id: "scale",
    nameAr: "فريق كبير",
    nameEn: "Scale",
    badgeAr: "مؤسسات",
    badgeEn: "Enterprise",
    monthlyUsd: 99,
    annualUsd: 990,
    staffLimit: 9999,
    branchLimit: 9999,
    featuresAr: ["موظفون وفروع غير محدودة", "صلاحيات متقدمة", "سجل تدقيق ونسخ احتياطي", "دعم أولوية"],
    featuresEn: ["Unlimited staff & branches", "Advanced RBAC", "Audit log & backups", "Priority support"],
  },
];

export function createBillingUiModule(ctx) {
  const {
    db, billingConfig, state, t, isArLang, isStoreOwner,
    getStaffLimitByPlan, getStaffCount, escapeSupportHtml,
    withTimeout, formatErr, setLoading, showToast, writeAuditLog,
    openModal, closeModal, renderApp
  } = ctx;

  function getMergedSubscriptionPlans() {
    const rawPlans = Array.isArray(billingConfig?.plans) && billingConfig.plans.length
      ? billingConfig.plans
      : PLAN_CATALOG_FALLBACK;
    return rawPlans.map(p => {
      const fallback = PLAN_CATALOG_FALLBACK.find(f => f.id === p.id) || {};
      return {
        ...fallback,
        ...p,
        staffLimit: typeof p.staffLimit === "number" ? p.staffLimit : (fallback.staffLimit ?? 5),
        branchLimit: typeof p.branchLimit === "number" ? p.branchLimit : (fallback.branchLimit ?? 1),
      };
    });
  }

  function getPlanPriceLabel(planObj, cycle = "monthly", isAr = true) {
    const discountMonths = Number(billingConfig?.annualDiscountMonths ?? 2);
    if (cycle === "annual") {
      if (planObj.priceAnnualLabel) return planObj.priceAnnualLabel;
      if (typeof planObj.annualUsd === "number") {
        const perMonth = Math.round(planObj.annualUsd / 12);
        return isAr
          ? `$${planObj.annualUsd} / سنة (~$${perMonth}/شهر)`
          : `$${planObj.annualUsd}/yr (~$${perMonth}/mo)`;
      }
      return isAr ? `${Math.max(1, 12 - discountMonths)} أشهر بدل 12` : `${Math.max(1, 12 - discountMonths)}m for 12`;
    }
    if (planObj.priceMonthlyLabel || planObj.priceLabel) return planObj.priceMonthlyLabel || planObj.priceLabel;
    if (typeof planObj.monthlyUsd === "number") {
      return isAr ? `$${planObj.monthlyUsd} / شهر` : `$${planObj.monthlyUsd}/mo`;
    }
    return isAr ? "يُحدّد عند التفعيل" : "Set at checkout";
  }

  function renderSubscriptionsSection() {
    if (!isStoreOwner()) return `<div class="bg-white rounded-3xl p-8 text-center text-xs text-rose-600 font-bold">${t("noPermission")}</div>`;
    const isAr = isArLang();
    const currentPlan = state.meta?.plan || "trial";
    const pendingPlan = state.meta?.pendingPlan || "";
    const pendingCycle = state.meta?.pendingBillingCycle || "";
    const pendingMethod = state.meta?.pendingPaymentMethod || "";
    const cycle = state.billingCycle === "annual" ? "annual" : "monthly";
    const discountMonths = Number(billingConfig?.annualDiscountMonths ?? 2);
    const staffLimit = getStaffLimitByPlan(state.meta || {});
    const staffCount = getStaffCount();
    const branchCount = Object.keys(state.branches || {}).length + 1;
    const plans = getMergedSubscriptionPlans();

    return `
      <div class="bg-white rounded-3xl border border-slate-100 p-5 shadow-sm space-y-4">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="text-sm font-extrabold text-slate-900">${t("navSubscriptions")}</h3>
            <p class="text-[11px] text-slate-500 mt-0.5">${t("storeIdLabel")}: <span class="font-mono">${escapeSupportHtml(state.storeId)}</span> • ${t("navStaff")}: <span class="font-mono">${staffLimit >= 9999 ? "∞" : `${staffCount} / ${staffLimit}`}</span> • ${isAr ? "الفروع" : "Branches"}: <span class="font-mono">${branchCount}</span></p>
          </div>
          <span class="px-3 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 uppercase shrink-0">${escapeSupportHtml(currentPlan)}</span>
        </div>

        <div class="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100">
          <button type="button" onclick="window.setBillingCycle('monthly')" class="py-2 rounded-xl text-xs font-extrabold transition ${cycle === "monthly" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}">
            ${isAr ? "شهري" : "Monthly"}
          </button>
          <button type="button" onclick="window.setBillingCycle('annual')" class="py-2 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1.5 ${cycle === "annual" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600"}">
            <span>${isAr ? "سنوي" : "Annual"}</span>
            <span class="px-1.5 py-0.5 rounded-full text-[9px] font-bold ${cycle === "annual" ? "bg-amber-300 text-slate-900" : "bg-emerald-100 text-emerald-700"}">${isAr ? `وفّر ${discountMonths} شهر` : `Save ${discountMonths}m`}</span>
          </button>
        </div>

        ${pendingPlan ? `<div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-bold">${isAr ? `الباقة المحددة حالياً: ${pendingPlan} (${pendingCycle === "annual" ? "سنوي" : "شهري"}${pendingMethod ? ` • ${pendingMethod}` : ""}) — بانتظار التفعيل` : `Selected: ${pendingPlan} (${pendingCycle || "monthly"}${pendingMethod ? ` • ${pendingMethod}` : ""}) — pending activation`}</div>` : ""}

        <div class="grid grid-cols-1 gap-3">
          ${plans.map(p => {
            const name = (isAr ? p.nameAr : p.nameEn) || p.id;
            const badge = (isAr ? p.badgeAr : p.badgeEn) || "";
            const features = (isAr ? p.featuresAr : p.featuresEn) || [];
            const staffText = (p.staffLimit >= 9999 || !p.staffLimit)
              ? (isAr ? "موظفون غير محدودين" : "Unlimited staff")
              : (isAr ? `حتى ${p.staffLimit} موظفين` : `Up to ${p.staffLimit} staff`);
            const branchText = (p.branchLimit >= 9999 || !p.branchLimit)
              ? (isAr ? "فروع غير محدودة" : "Unlimited branches")
              : (isAr ? `حتى ${p.branchLimit} ${p.branchLimit === 1 ? "فرع" : "فروع"}` : `Up to ${p.branchLimit} ${p.branchLimit === 1 ? "branch" : "branches"}`);
            const priceText = getPlanPriceLabel(p, cycle, isAr);
            const isCurrent = currentPlan === p.id;
            const isPending = pendingPlan === p.id && (!pendingCycle || pendingCycle === cycle);

            return `
              <div class="p-4 rounded-2xl border ${isCurrent ? "border-indigo-500 bg-indigo-50/40" : "border-slate-200 bg-slate-50/60"} space-y-3">
                <div class="flex items-start justify-between gap-2">
                  <div class="space-y-1">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <p class="text-sm font-extrabold text-slate-900">${escapeSupportHtml(name)}</p>
                      ${badge ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 text-slate-700">${escapeSupportHtml(badge)}</span>` : ""}
                      ${isCurrent ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-600 text-white">${isAr ? "الباقة الحالية" : "Current"}</span>` : ""}
                      ${isPending && !isCurrent ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">${isAr ? "محددة" : "Selected"}</span>` : ""}
                    </div>
                    <p class="text-[11px] font-mono text-slate-600">${escapeSupportHtml(staffText)} • ${escapeSupportHtml(branchText)}</p>
                  </div>
                  <div class="text-end shrink-0">
                    <span class="block text-xs font-extrabold text-indigo-700">${escapeSupportHtml(priceText)}</span>
                    ${cycle === "annual" ? `<span class="block text-[10px] font-bold text-emerald-600">${isAr ? `خصم ${discountMonths} شهر` : `${discountMonths}m free`}</span>` : ""}
                  </div>
                </div>
                ${features.length ? `<ul class="space-y-1 text-[11px] text-slate-700">${features.map(f => `<li class="flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0"></span><span>${escapeSupportHtml(f)}</span></li>`).join("")}</ul>` : ""}
                <button type="button" onclick="prepareSubscriptionPlan('${escapeSupportHtml(p.id)}')" class="w-full py-2.5 rounded-xl ${isCurrent ? "bg-slate-800 text-white" : "bg-indigo-600 hover:bg-indigo-700 text-white"} text-xs font-extrabold transition">
                  ${isCurrent ? (isAr ? "الباقة مفعّلة" : "Active Plan") : (isAr ? (cycle === "annual" ? "اختيار الباقة والدفع (سنوي)" : "اختيار الباقة والدفع (شهري)") : (cycle === "annual" ? "Select & Pay (Annual)" : "Select & Pay (Monthly)"))}
                </button>
              </div>
            `;
          }).join("")}
        </div>

        <div class="pt-2 border-t border-slate-100 flex items-center justify-center gap-4 text-[11px] font-bold text-slate-600">
          <a href="privacy.html" target="_blank" rel="noopener noreferrer" class="underline hover:text-indigo-700">${isAr ? "سياسة الخصوصية" : "Privacy Policy"}</a>
          <a href="terms.html" target="_blank" rel="noopener noreferrer" class="underline hover:text-indigo-700">${isAr ? "شروط الاستخدام" : "Terms of Use"}</a>
          <button type="button" onclick="openContactModal()" class="underline hover:text-indigo-700">${t("contactUs")}</button>
        </div>
      </div>
    `;
  }

  function registerWindowHandlers() {
    window.setBillingCycle = function(cycle) {
      state.billingCycle = cycle === "annual" ? "annual" : "monthly";
      renderApp();
    };

    window.prepareSubscriptionPlan = planId => {
      if (!isStoreOwner()) return;
      const planObj = getMergedSubscriptionPlans().find(p => p.id === planId);
      if (!planObj) return;
      const isAr = isArLang();
      const cycle = state.billingCycle === "annual" ? "annual" : "monthly";
      const planName = (isAr ? planObj.nameAr : planObj.nameEn) || planObj.id;
      const priceText = getPlanPriceLabel(planObj, cycle, isAr);
      const features = (isAr ? planObj.featuresAr : planObj.featuresEn) || [];
      const defaultMethod = state.meta?.pendingPaymentMethod || "apple_iap";

      openModal(
        isAr ? `تفاصيل الباقة والدفع — ${planName}` : `Plan Details & Payment — ${planName}`,
        `
          <form onsubmit="confirmSubscriptionCheckout(event, '${escapeSupportHtml(planObj.id)}')" class="space-y-3 text-xs">
            <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="font-extrabold text-slate-900 text-sm">${escapeSupportHtml(planName)}</span>
                <span class="font-extrabold text-indigo-700">${escapeSupportHtml(priceText)}</span>
              </div>
              <p class="text-[11px] text-slate-500">${isAr ? "الفوترة" : "Billing"}: <b>${cycle === "annual" ? (isAr ? "سنوي" : "Annual") : (isAr ? "شهري" : "Monthly")}</b> • ${isAr ? "رمز المتجر" : "Store"}: <span class="font-mono">${escapeSupportHtml(state.storeId)}</span></p>
              ${features.length ? `<ul class="pt-1 space-y-1 text-[11px] text-slate-700">${features.map(f => `<li>• ${escapeSupportHtml(f)}</li>`).join("")}</ul>` : ""}
            </div>
            <div class="space-y-1.5">
              <label class="block font-extrabold text-slate-800">${isAr ? "اختر طريقة الدفع" : "Payment Method"}</label>
              <div class="space-y-1.5">
                ${[
                  { id: "apple_iap", ar: "Apple App Store (شراء داخل التطبيق)", en: "Apple App Store (IAP)" },
                  { id: "google_play", ar: "Google Play Billing", en: "Google Play Billing" },
                  { id: "card_transfer", ar: "بطاقة / تحويل بنكي أو Reflect / CliQ", en: "Card / Bank Transfer" },
                  { id: "invoice_support", ar: "طلب تفعيل وفاتورة عبر الدعم", en: "Invoice via Support" },
                ].map(m => `<label class="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-white cursor-pointer"><input type="radio" name="sub-payment-method" value="${m.id}" ${defaultMethod === m.id ? "checked" : ""} class="accent-indigo-600" /><span class="font-bold text-slate-800">${isAr ? m.ar : m.en}</span></label>`).join("")}
              </div>
            </div>
            <div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2">
              <p class="font-extrabold text-amber-900">${isAr ? "تفاصيل إضافية وسياسات الخصوصية" : "Details & Privacy"}</p>
              <p class="text-[11px] text-slate-700 leading-5">${isAr ? "يتجدد الاشتراك تلقائياً حسب الدورة المختارة ما لم يُلغَ قبل الموعد. تُعالج المدفوعات عبر مزود المتجر أو البوابة ولا نُخزّن أرقام البطاقات." : "Subscriptions auto-renew unless canceled beforehand. Payments are processed by the store/gateway; card numbers are not stored."}</p>
              <div class="flex items-center gap-3 text-[11px] font-bold">
                <a href="privacy.html" target="_blank" rel="noopener noreferrer" class="text-indigo-700 underline">${isAr ? "سياسة الخصوصية" : "Privacy Policy"}</a>
                <a href="terms.html" target="_blank" rel="noopener noreferrer" class="text-indigo-700 underline">${isAr ? "شروط الاستخدام" : "Terms of Use"}</a>
                <button type="button" onclick="closeModal({ forceAll: true }); openContactModal();" class="text-slate-700 underline">${t("contactUs")}</button>
              </div>
              <label class="flex items-center gap-2 pt-1 cursor-pointer"><input type="checkbox" id="sub-accept-policy" required class="w-4 h-4 accent-indigo-600" /><span class="font-bold text-slate-800">${isAr ? "أوافق على سياسة الخصوصية وشروط الاشتراك" : "I agree to the Privacy Policy & Terms"}</span></label>
            </div>
            <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">${isAr ? "تأكيد ومتابعة الطلب" : "Confirm & Continue"}</button>
          </form>
        `
      );
    };

    window.confirmSubscriptionCheckout = async (e, planId) => {
      e.preventDefault();
      if (!isStoreOwner()) return;
      const planObj = getMergedSubscriptionPlans().find(p => p.id === planId);
      if (!planObj) return;
      const cycle = state.billingCycle === "annual" ? "annual" : "monthly";
      const paymentMethod = document.querySelector('input[name="sub-payment-method"]:checked')?.value || "apple_iap";
      const productIdIos = cycle === "annual" ? (planObj.productIdIosAnnual || planObj.productIdIos || "") : (planObj.productIdIos || "");
      const productIdAndroid = cycle === "annual" ? (planObj.productIdAndroidAnnual || planObj.productIdAndroid || "") : (planObj.productIdAndroid || "");

      setLoading(true);
      try {
        const updates = {
          pendingPlan: planObj.id,
          pendingBillingCycle: cycle,
          pendingPaymentMethod: paymentMethod,
          pendingProductIdIos: productIdIos,
          pendingProductIdAndroid: productIdAndroid,
          pendingStaffLimit: planObj.staffLimit ?? 9999,
          pendingBranchLimit: planObj.branchLimit ?? 9999,
          billingProvider: paymentMethod,
          updatedAt: Date.now(),
        };
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), updates));
        state.meta = { ...(state.meta || {}), ...updates };
        await writeAuditLog("plan_select", planObj.id, `cycle:${cycle},method:${paymentMethod}`);
        closeModal({ forceAll: true });
        showToast(isArLang() ? `تم حفظ طلب باقة ${planObj.nameAr} (${paymentMethod})` : `Saved ${planObj.nameEn} request`, "success");
        renderApp();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
  }

  return { renderSubscriptionsSection, registerWindowHandlers };
}
