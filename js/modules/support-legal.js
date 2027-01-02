import { notify } from "../push.js";
import { saveFile } from "../attendance.js";
import { ref, push, set, get } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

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
            : ui("تُدار الحسابات والصلاحيات بمسؤولية الإدارة، ويُحظر إساءة الاستخدام أو التلاعب بالسجلات. تخضع الباقات للخطة المعتمدة، والاشتراك من داخل التطبيق بتتم فوترته عبر Apple أو Google Play. تقارير الرواتب أداة مساعدة تتطلب مراجعة محاسبية.", "Accounts and permissions are managed by store admins; abuse or record tampering is prohibited. Plans follow the active subscription, and in-app purchases are billed by Apple or Google Play. Payroll reports are assistive and require accounting review.")}</p>
          <a href="https://tillcrew.app/${isPrivacy ? "privacy" : "terms"}.html" target="_blank" rel="noopener noreferrer" class="block text-center py-2.5 px-3 rounded-2xl bg-indigo-600 text-white font-bold">${ui("فتح الصفحة الكاملة", "Open Full Page")}</a>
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
          <p class="p-3 rounded-2xl bg-indigo-50 border border-indigo-100 text-center font-bold text-indigo-900 leading-relaxed">${ui("إذا واجهت أي مشكلة أو عندك تعديل، احكيلنا شو المشكلة أو التعديل، وبتقدر ترفق صور أو فيديوهات.", "If you have a problem or a change you'd like, tell us about it. You can attach photos or videos.")}</p>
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
            <label class="block font-bold text-slate-700 mb-1">${ui("عنوان المشكلة أو التعديل", "Subject")}</label>
            <input type="text" id="ticket-subject" maxlength="140" required placeholder="${ui("ملخص قصير للمشكلة...", "Short summary...")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          </div>
          <div>
            <label class="block font-bold text-slate-700 mb-1">${ui("شو المشكلة أو التعديل؟", "What is the problem or change?")}</label>
            <textarea id="ticket-message" rows="4" maxlength="2000" required placeholder="${ui("اشرح شو صار بالضبط أو اكتب نص الخطأ...", "Describe the issue or paste the error...")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"></textarea>
          </div>
          <div>
            <label class="block w-full py-3 rounded-2xl border-2 border-dashed border-slate-300 text-center font-bold text-slate-700 cursor-pointer">📎 ${ui("إرفاق صور أو فيديو", "Attach photos or video")}<input type="file" id="ticket-files" accept="image/*,video/*" multiple class="hidden" onchange="showTicketFiles()" /></label>
            <p id="ticket-files-list" class="mt-1 text-[11px] text-slate-500 text-center">${ui("لحد 5 ملفات، ومجموعها 15 ميجا", "Up to 5 files, 15 MB in total")}</p>
          </div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">${ui("إرسال", "Send")}</button>
        </form>
      `);
    };

    window.showTicketFiles = function() {
      const files = Array.from(document.getElementById("ticket-files")?.files || []), list = document.getElementById("ticket-files-list");
      if (list) list.textContent = files.length ? files.map(f => f.name).join("، ") : "";
    };

    // الصور بنصغرها قبل الإرسال، والفيديو بينبعت زي ما هو
    async function shrinkImage(file) {
      if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
      try {
        const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        const canvas = document.createElement("canvas"); canvas.width = Math.round(bmp.width * k); canvas.height = Math.round(bmp.height * k);
        canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.8));
        return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
      } catch (_) { return file; }
    }
    const toBase64 = file => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(",")[1]); r.onerror = () => reject(r.error); r.readAsDataURL(file); });

    async function sendTicketEmail(user, data) {
      const res = await fetch("https://push.tillcrew.app/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ storeId: state.storeId, uid: user.uid, type: "ticket", data })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }

    window.submitPlatformSupportTicket = async function(e) {
      e.preventDefault();
      const user = auth.currentUser || state.user;
      if (!user) return showToast(ui("سجّل الدخول أولاً لإرسال طلب الدعم.", "Please sign in first."), "error");

      const category = document.getElementById("ticket-category")?.value || "bug";
      const subject = (document.getElementById("ticket-subject")?.value || "").trim();
      const message = (document.getElementById("ticket-message")?.value || "").trim();
      if (!subject || !message) return showToast(ui("أدخل عنوان المشكلة والتفاصيل.", "Please enter subject and details."), "error");
      const picked = Array.from(document.getElementById("ticket-files")?.files || []);
      if (picked.length > 5) return showToast(ui("أقصى إشي 5 ملفات", "5 files at most"), "error");

      setLoading(true, ui("جاري الإرسال...", "Sending..."));
      try {
        const files = [];
        for (const f of picked) files.push(await shrinkImage(f));
        if (files.reduce((sum, f) => sum + f.size, 0) > 15 * 1024 * 1024) return showToast(ui("المرفقات أكبر من 15 ميجا. جرّب فيديو أقصر", "Attachments are over 15 MB. Try a shorter video"), "error");
        const attachments = [];
        for (const f of files) attachments.push({ filename: f.name, type: f.type, content: await toBase64(f) });

        let result;
        try { result = await sendTicketEmail(user, { category, subject, message, attachments }); }
        catch (err) { return showToast(ui("ما انبعتت الرسالة. تأكد من النت وجرّب كمان مرة", "Not sent. Check your connection and try again"), "error"); }

        // نسخة نصية بقاعدة البيانات (المرفقات بتوصل بالإيميل بس)
        try {
          const ticketRef = push(ref(db, "platform_support_tickets"));
          await set(ticketRef, {
            ticketId: ticketRef.key, uid: user.uid, email: user.email || "",
            displayName: state.profile?.name || user.displayName || "",
            storeId: state.storeId || "", storeName: state.meta?.storeName || state.storeId || "",
            category, subject, message, status: "open", adminReply: "", createdAt: Date.now(), updatedAt: Date.now(),
          });
        } catch (_) {}
        closeModal({ forceAll: true });
        if (attachments.length && result?.attached !== attachments.length) showToast(ui("وصلت الرسالة بس بدون المرفقات", "Message sent, but without the attachments"), "error");
        else showToast(ui("وصلتنا رسالتك، شكراً إلك", "We got your message, thank you"), "success");
      } catch (err) {
        showToast(formatErr(err, ui("تعذر الإرسال.", "Failed to send.")), "error");
      } finally {
        setLoading(false);
      }
    };

    window.exportStoreBackupJson = async () => {
      if (!can("canManageSettings")) return;
      setLoading(true, ui("جاري تجهيز النسخة...", "Preparing backup..."));
      // نسخة كاملة من السيرفر، وكل قسم لحاله حتى لو قسم ممنوع ما تفشل النسخة كلها
      const names = ["meta", "branches", "members", "formerMembers", "attendance", "leaveRequests", "inventory", "tasks", "logs", "auditLogs"];
      const results = await Promise.allSettled(names.map(n => withTimeout(get(ref(db, `commercial_stores/${state.storeId}/${n}`)), 60000)));
      setLoading(false);
      const data = {}, missing = [];
      results.forEach((r, i) => { if (r.status === "fulfilled") data[names[i]] = r.value.val(); else missing.push(names[i]); });
      if (missing.length && !confirm(ui(`ما قدرنا نقرأ: ${missing.join("، ")}. تنزّل النسخة بدونهم؟`, `Could not read: ${missing.join(", ")}. Download without them?`))) return;
      const backup = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), storeId: state.storeId, ...data }, null, 2)], { type: "application/json" });
      try {
        if (!await saveFile(backup, `backup_${state.storeId}.json`)) return;
      } catch (err) { return showToast(String(err?.message || err), "error"); }
      showToast(t("savedToast"), "success");
    };

    window.importStoreBackupJson = async file => {
      if (!can("canManageSettings") || !file) return;
      try {
        const parsed = JSON.parse(await file.text());
      if (!parsed.inventory && !parsed.tasks) return showToast(ui("الملف ما فيه مخزون ولا مهام", "No inventory or tasks in this file"), "error");
      const count = node => Object.keys(node || {}).length;
      if (!confirm(ui(`رح ينمسح المخزون والمهام الحاليين وينحط مكانهم اللي بالملف (${count(parsed.inventory)} صنف، ${count(parsed.tasks)} مهمة). الموظفين والدوام ما بيتغيروا. متأكد؟`, `Current inventory and tasks will be replaced with the file (${count(parsed.inventory)} items, ${count(parsed.tasks)} tasks). Staff and attendance are not changed. Continue?`))) return;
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
