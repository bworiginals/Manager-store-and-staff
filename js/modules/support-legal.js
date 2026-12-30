import { notify } from "../push.js";
import { ref, push, set } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const FALLBACK_SUPPORT_CATEGORIES = [
  { id: "bug", labelAr: "عطل أو خطأ في النظام", labelEn: "Bug / System Error" },
  { id: "billing", labelAr: "الاشتراكات والفوترة", labelEn: "Billing & Subscriptions" },
  { id: "permissions", labelAr: "الصلاحيات والدخول", labelEn: "Access & Permissions" },
  { id: "feature", labelAr: "اقتراح ميزة", labelEn: "Feature Request" },
  { id: "other", labelAr: "استفسار عام", labelEn: "General Inquiry" },
];

export function createSupportLegalModule(ctx) {
  const {
    auth, db, state, t, ui, isArLang, can, escapeSupportHtml,
    withTimeout, formatErr, setLoading, showToast, writeAuditLog, openModal, closeModal
  } = ctx;

  let supportModuleCache = null;
  async function loadSupportModule() {
    if (supportModuleCache) return supportModuleCache;
    try {
      supportModuleCache = await import("./support.js");
      return supportModuleCache;
    } catch (_) {
      return null;
    }
  }

  function registerWindowHandlers() {
    window.openLegalModal = type => {
      const isPrivacy = type === "privacy";
      openModal(
        isPrivacy ? t("privacyPolicy") : t("termsOfUse"),
        `<div class="space-y-3 text-xs leading-6 text-slate-600">
          <p>${isPrivacy
            ? ui("نجمع بيانات الحساب والتشغيل (الحضور، العطل، المهام، المخزون، وإعدادات الأجور) لعزل بيانات كل متجر عبر Firebase، ولا نبيع البيانات لأطراف ثالثة لأغراض إعلانية. الأذونات الاختيارية (الموقع، الكاميرا، الإشعارات) تُستخدم فقط عند تفعيلها.", "We collect account and operational data (attendance, leave, tasks, inventory, and payroll settings) to isolate each store workspace in Firebase, without selling data to third parties. Optional permissions (location, camera, notifications) are used only when enabled.")
            : ui("تُدار الحسابات والصلاحيات بمسؤولية الإدارة، ويُحظر إساءة الاستخدام أو التلاعب بالسجلات. تخضع الباقات للخطة المعتمدة، وعند تفعيل الشراء داخل التطبيق على iOS تُدار الفوترة عبر Apple ID. تقارير الرواتب أداة مساعدة تتطلب مراجعة محاسبية.", "Accounts and permissions are managed by store admins; abuse or record tampering is prohibited. Plans follow the active subscription, and iOS In-App Purchases are billed via Apple ID. Payroll reports are assistive and require accounting review.")}</p>
          ${isPrivacy ? `<a href="privacy.html" target="_blank" rel="noopener noreferrer" class="block text-center py-2.5 px-3 rounded-2xl bg-indigo-600 text-white font-bold">${ui("فتح الصفحة الكاملة", "Open Full Page")}</a>` : ""}
          ${auth.currentUser ? `<button type="button" onclick="closeModal({ forceAll: true }); openContactModal();" class="w-full py-2.5 px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold">${t("contactUs")}</button>` : ""}
        </div>`
      );
    };

    window.openContactModal = async function() {
      const user = auth.currentUser || state.user;
      if (!user) return showToast(ui("سجّل الدخول أولاً لإرسال طلب الدعم.", "Please sign in to send a support ticket."), "error");

      const mod = await loadSupportModule();
      const categories = mod?.SUPPORT_CATEGORIES || FALLBACK_SUPPORT_CATEGORIES;
      const categoryOptions = categories
        .map(c => `<option value="${escapeSupportHtml(c.id)}">${escapeSupportHtml(isArLang() ? c.labelAr : c.labelEn)}</option>`)
        .join("");

      openModal(`${t("contactUs")} — ${ui("دعم المشتركين", "Support")}`, `
        <form onsubmit="submitPlatformSupportTicket(event)" class="space-y-3 text-xs">
          <p class="text-center text-slate-600">${ui("أو راسلنا على", "Or email us at")} <a href="mailto:support@tillcrew.app" dir="ltr" class="font-bold text-indigo-700 underline">support@tillcrew.app</a></p>
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1 text-[11px] text-slate-600">
            <div>${ui("المتجر", "Store")}: <b class="text-slate-900">${escapeSupportHtml(state.meta?.storeName || state.storeId || "—")}</b></div>
            <div>${ui("الحساب", "Account")}: <b class="text-slate-900">${escapeSupportHtml(user.email || user.uid)}</b></div>
          </div>
          <div>
            <label class="block font-bold text-slate-700 mb-1">${ui("نوع المشكلة", "Category")}</label>
            <select id="ticket-category" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm">${categoryOptions}</select>
          </div>
          <div>
            <label class="block font-bold text-slate-700 mb-1">${ui("عنوان المشكلة", "Subject")}</label>
            <input type="text" id="ticket-subject" maxlength="140" required placeholder="${ui("ملخص قصير للمشكلة...", "Short summary...")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          </div>
          <div>
            <label class="block font-bold text-slate-700 mb-1">${ui("تفاصيل المشكلة", "Details")}</label>
            <textarea id="ticket-message" rows="4" maxlength="2000" required placeholder="${ui("اشرح شو صار بالضبط أو اكتب نص الخطأ...", "Describe the issue or paste the error...")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"></textarea>
          </div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">${ui("إرسال التذكرة", "Submit Ticket")}</button>
        </form>
      `);
    };

    window.submitPlatformSupportTicket = async function(e) {
      e.preventDefault();
      const user = auth.currentUser || state.user;
      if (!user) return showToast(ui("سجّل الدخول أولاً لإرسال طلب الدعم.", "Please sign in first."), "error");

      const category = document.getElementById("ticket-category")?.value || "bug";
      const subject = (document.getElementById("ticket-subject")?.value || "").trim();
      const message = (document.getElementById("ticket-message")?.value || "").trim();
      if (!subject || !message) return showToast(ui("أدخل عنوان المشكلة والتفاصيل.", "Please enter subject and details."), "error");

      setLoading(true, ui("جاري إرسال طلب الدعم...", "Sending ticket..."));
      try {
        const mod = await loadSupportModule();
        if (mod?.submitSupportTicket) {
          const ok = await mod.submitSupportTicket({ category, subject, message, user });
          if (ok) { notify("ticket", { category, subject, message }); closeModal({ forceAll: true }); }
          return;
        }
        const ticketRef = push(ref(db, "platform_support_tickets"));
        await set(ticketRef, {
          ticketId: ticketRef.key,
          uid: user.uid,
          email: user.email || "",
          displayName: state.profile?.name || user.displayName || "",
          storeId: state.storeId || "",
          storeName: state.meta?.storeName || state.storeId || "",
          category, subject, message, status: "open", adminReply: "", createdAt: Date.now(), updatedAt: Date.now(),
        });
        notify("ticket", { category, subject, message });
        showToast(ui("تم إرسال تذكرة الدعم بنجاح.", "Support ticket submitted."), "success");
        closeModal({ forceAll: true });
      } catch (err) {
        showToast(formatErr(err, ui("تعذر إرسال التذكرة.", "Failed to send ticket.")), "error");
      } finally {
        setLoading(false);
      }
    };

    window.exportStoreBackupJson = () => {
      if (!can("canManageSettings")) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), storeId: state.storeId, meta: state.meta, branches: state.branches, inventory: state.inventory, tasks: state.tasks, leaveRequests: state.leaveRequests, logs: state.logs, auditLogs: state.auditLogs }, null, 2)], { type: "application/json" }));
      const a = document.createElement("a"); a.href = url; a.download = `backup_${state.storeId}.json`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      showToast(t("savedToast"), "success");
    };

    window.importStoreBackupJson = async file => {
      if (!can("canManageSettings") || !file) return;
      try {
        const parsed = JSON.parse(await file.text());
        setLoading(true, ui("جاري استعادة النسخة الاحتياطية...", "Restoring backup..."));
        if (parsed.inventory) await set(ref(db, `commercial_stores/${state.storeId}/inventory`), parsed.inventory);
        if (parsed.tasks) await set(ref(db, `commercial_stores/${state.storeId}/tasks`), parsed.tasks);
        await writeAuditLog("backup_restore", state.storeId, file.name);
        showToast(t("savedToast"), "success");
      } catch (err) { showToast(formatErr(err, ui("ملف JSON غير صالح", "Invalid JSON")), "error"); } finally { setLoading(false); }
    };
  }

  return { registerWindowHandlers };
}
