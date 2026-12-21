import { ref, push, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db } from "./firebase.js";

export function getLeaveInfo(member = {}) {
  const lc = member.leaveConfig || {};
  const mode = lc.mode || "monthly";
  const monthlyAllowance = Number(lc.monthlyAllowance ?? 0);
  const monthlyUsed = Number(lc.monthlyUsed ?? 0);
  const annualAllowance = Number(lc.annualAllowance ?? 0);
  const annualUsed = Number(lc.annualUsed ?? 0);
  const allowance = mode === "annual" ? annualAllowance : monthlyAllowance;
  const used = mode === "annual" ? annualUsed : monthlyUsed;
  return {
    mode,
    monthlyAllowance,
    monthlyUsed,
    annualAllowance,
    annualUsed,
    allowance,
    used,
    remaining: Math.max(0, Number((allowance - used).toFixed(2)))
  };
}

const FALLBACK = {
  leaveRequests: { ar: "طلبات العطل", en: "Leave Requests", tr: "İzin Talepleri", es: "Solicitudes de baja", fr: "Demandes de congé" },
  leaveApproved: { ar: "مقبولة", en: "Approved", tr: "Onaylandı", es: "Aprobada", fr: "Approuvée" },
  leaveRejected: { ar: "مرفوضة", en: "Rejected", tr: "Reddedildi", es: "Rechazada", fr: "Refusée" },
  leavePending: { ar: "قيد الانتظار", en: "Pending", tr: "Beklemede", es: "Pendiente", fr: "En attente" },
  annualShort: { ar: "سنوية", en: "Annual", tr: "Yıllık", es: "Anual", fr: "Annuel" },
  monthlyShort: { ar: "شهرية", en: "Monthly", tr: "Aylık", es: "Mensual", fr: "Mensuel" },
  dayUnit: { ar: "يوم", en: "d", tr: "gün", es: "d", fr: "j" },
  leaveBalance: { ar: "رصيد العطل", en: "Leave Balance", tr: "İzin Bakiyesi", es: "Saldo de bajas", fr: "Solde de congés" },
  remaining: { ar: "المتبقي", en: "Remaining", tr: "Kalan", es: "Restante", fr: "Restant" },
  used: { ar: "مستخدم", en: "Used", tr: "Kullanılan", es: "Usado", fr: "Utilisé" },
  requestLeave: { ar: "طلب عطلة", en: "Request Leave", tr: "İzin Talep Et", es: "Solicitar baja", fr: "Demander un congé" },
  pendingReview: { ar: "بانتظار المراجعة", en: "pending", tr: "beklemede", es: "pendiente", fr: "en attente" },
  noLeaveRequests: { ar: "لا توجد طلبات عطل حالياً", en: "No leave requests", tr: "İzin talebi yok", es: "Sin solicitudes", fr: "Aucune demande" },
  approveDeduct: { ar: "اعتماد وخصم الرصيد", en: "Approve & Deduct", tr: "Onayla ve Düş", es: "Aprobar y descontar", fr: "Approuver et déduire" },
  reject: { ar: "رفض", en: "Reject", tr: "Reddet", es: "Rechazar", fr: "Refuser" },
  dailyRepeat: { ar: "يومي", en: "Daily", tr: "Günlük", es: "Diario", fr: "Quotidien" },
  weeklyRepeat: { ar: "أسبوعي", en: "Weekly", tr: "Hebdomadaire", es: "Semanal", fr: "Hebdomadaire" },
  onceRepeat: { ar: "مرة واحدة", en: "Once", tr: "Tek seferlik", es: "Una vez", fr: "Une fois" },
  dueLabel: { ar: "استحقاق", en: "Due", tr: "Son tarih", es: "Vence", fr: "Échéance" },
  fromDate: { ar: "من تاريخ", en: "From", tr: "Başlangıç", es: "Desde", fr: "Du" },
  toDate: { ar: "إلى تاريخ", en: "To", tr: "Bitiş", es: "Hasta", fr: "Au" },
  daysCount: { ar: "عدد الأيام", en: "Days", tr: "Gün sayısı", es: "Días", fr: "Jours" },
  reason: { ar: "السبب", en: "Reason", tr: "Sebep", es: "Motivo", fr: "Motif" },
  submitRequest: { ar: "إرسال الطلب", en: "Submit Request", tr: "Talep Gönder", es: "Enviar solicitud", fr: "Envoyer" },
  leaveSubmitted: { ar: "تم إرسال طلب العطلة للإدارة", en: "Leave request submitted", tr: "İzin talebi gönderildi", es: "Solicitud enviada", fr: "Demande envoyée" },
  leaveApprovedToast: { ar: "تم اعتماد العطلة وخصم الرصيد", en: "Leave approved", tr: "İzin onaylandı", es: "Baja aprobada", fr: "Congé approuvé" },
  leaveRejectedToast: { ar: "تم رفض طلب العطلة", en: "Leave rejected", tr: "İzin reddedildi", es: "Baja rechazada", fr: "Congé refusé" },
  confirmTaskDone: { ar: "تأكيد إنجاز المهمة", en: "Complete Task", tr: "Görevi Tamamla", es: "Completar tarea", fr: "Valider la tâche" },
  proofNoteOptional: { ar: "ملاحظة إثبات (اختياري)", en: "Proof note (optional)", tr: "Kanıt notu (isteğe bağlı)", es: "Nota opcional", fr: "Note (optionnel)" },
  assignTo: { ar: "إسناد إلى", en: "Assign to", tr: "Atanan kişi", es: "Asignar a", fr: "Assigner à" },
  repeatLabel: { ar: "التكرار", en: "Repeat", tr: "Tekrar", es: "Repetir", fr: "Répétition" },
  dueDateLabel: { ar: "موعد التسليم", en: "Due date", tr: "Teslim tarihi", es: "Fecha límite", fr: "Date limite" },
  taskTitlePlaceholder: { ar: "عنوان المهمة...", en: "Task title...", tr: "Görev başlığı...", es: "Título...", fr: "Titre..." },
  taskLabel: { ar: "المهمة", en: "Task", tr: "Görev", es: "Tarea", fr: "Tâche" },
  taskCompletedToast: { ar: "تم تسجيل إنجاز المهمة", en: "Task completed", tr: "Görev tamamlandı", es: "Tarea completada", fr: "Tâche terminée" },
  taskReopenedToast: { ar: "تمت إعادة فتح المهمة", en: "Task reopened", tr: "Görev yeniden açıldı", es: "Tarea reabierta", fr: "Tâche rouverte" },
  invalidDateRange: { ar: "تاريخ النهاية يجب أن يكون بعد أو مساوياً لتاريخ البداية", en: "End date must be on or after start date", tr: "Bitiş tarihi başlangıçtan önce olamaz", es: "La fecha final debe ser igual o posterior", fr: "La date de fin doit être postérieure ou égale" },
  invalidDaysCount: { ar: "أدخل عدد أيام صحيح أكبر من 0", en: "Enter a valid number of days greater than 0", tr: "0'dan büyük geçerli bir gün sayısı girin", es: "Ingrese un número de días válido", fr: "Entrez un nombre de jours valide" },
};

export function createTasksLeaveModule(ctx) {
  const { state, t, formatTimeAMPM, formatErr, withTimeout, setLoading, showToast, writeAuditLog, openModal, closeModal, hasManagerAccess, can } = ctx;

  const tr = (key) => {
    const val = t(key);
    if (val && val !== key) return val;
    const lang = state.lang || "en";
    return FALLBACK[key]?.[lang] || FALLBACK[key]?.en || key;
  };

  const escapeAttr = v => String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;");

  function renderStatusBadge(status) {
    if (status === "approved") {
      return `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">${escapeAttr(tr("leaveApproved"))}</span>`;
    }
    if (status === "rejected") {
      return `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">${escapeAttr(tr("leaveRejected"))}</span>`;
    }
    return `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${escapeAttr(tr("leavePending"))}</span>`;
  }

  function renderEmployeeLeaveCard(member = {}) {
    const info = getLeaveInfo(member);
    const modeLabel = info.mode === "annual" ? tr("annualShort") : tr("monthlyShort");
    const myReqs = Object.entries(state.leaveRequests || {})
      .map(([id, v]) => ({ id, ...v }))
      .filter(r => r.uid === member.uid)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    return `
      <div class="bg-white rounded-3xl p-4 border border-slate-100 shadow-sm space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h3 class="text-xs font-extrabold text-slate-900">${escapeAttr(tr("leaveBalance"))} (${escapeAttr(modeLabel)})</h3>
            <p class="text-[11px] text-slate-500 mt-0.5">${escapeAttr(tr("remaining"))}: <b class="text-indigo-700">${info.remaining}</b> / <b>${info.allowance}</b> (${escapeAttr(tr("used"))}: ${info.used})</p>
          </div>
          <button type="button" onclick="openLeaveRequestModal()" class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0">${escapeAttr(tr("requestLeave"))}</button>
        </div>
        ${myReqs.length > 0 ? `
          <div class="space-y-1.5 pt-2 border-t border-slate-100">
            ${myReqs.slice(0, 5).map(r => `
              <div class="p-2.5 rounded-xl bg-slate-50 flex items-center justify-between gap-2 text-[11px]">
                <div class="min-w-0">
                  <span class="font-mono font-bold text-slate-800" dir="ltr">${escapeAttr(r.fromDate)} → ${escapeAttr(r.toDate)}</span>
                  <span class="text-slate-500 ms-1">(${escapeAttr(r.days)} ${escapeAttr(tr("dayUnit"))})</span>
                  ${r.reason ? `<p class="text-[10px] text-slate-400 truncate">${escapeAttr(r.reason)}</p>` : ""}
                </div>
                ${renderStatusBadge(r.status)}
              </div>
            `).join("")}
          </div>
        ` : ""}
      </div>
    `;
  }

  function renderOwnerLeaveRequestsSection() {
    const reqs = Object.entries(state.leaveRequests || {})
      .map(([id, v]) => ({ id, ...v }))
      .sort((a, b) => (a.status === "pending" ? -1 : 1) - (b.status === "pending" ? -1 : 1) || (b.createdAt || 0) - (a.createdAt || 0));
    const pendingCount = reqs.filter(r => r.status === "pending").length;

    return `
      <div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <h3 class="font-extrabold text-xs text-slate-800">${escapeAttr(tr("leaveRequests"))} (${reqs.length})</h3>
            ${pendingCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${pendingCount} ${escapeAttr(tr("pendingReview"))}</span>` : ""}
          </div>
        </div>
        ${reqs.length === 0 ? `<p class="text-xs text-slate-400 text-center py-3">${escapeAttr(tr("noLeaveRequests"))}</p>` : reqs.map(r => {
          const name = r.memberName || state.members?.[r.uid]?.name || t("staffRole");
          const modeLabel = r.mode === "annual" ? tr("annualShort") : tr("monthlyShort");
          return `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-2 text-xs">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-bold text-slate-900">${escapeAttr(name)} <span class="text-[10px] font-normal text-slate-500">• ${escapeAttr(r.days)} ${escapeAttr(tr("dayUnit"))} (${escapeAttr(modeLabel)})</span></p>
                  <p class="text-[11px] font-mono text-slate-500 mt-0.5" dir="ltr">${escapeAttr(r.fromDate)} → ${escapeAttr(r.toDate)}</p>
                  ${r.reason ? `<p class="text-[11px] text-slate-600 mt-0.5">${escapeAttr(r.reason)}</p>` : ""}
                </div>
                ${renderStatusBadge(r.status)}
              </div>
              ${r.status === "pending" ? `
                <div class="flex gap-2 pt-1">
                  <button type="button" onclick="reviewLeaveRequest('${escapeAttr(r.id)}', true)" class="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]">${escapeAttr(tr("approveDeduct"))}</button>
                  <button type="button" onclick="reviewLeaveRequest('${escapeAttr(r.id)}', false)" class="px-4 py-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 font-bold text-[11px]">${escapeAttr(tr("reject"))}</button>
                </div>
              ` : ""}
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function renderTasksSection(mgrMode) {
    const myUid = state.profile?.uid;
    const tasks = Object.entries(state.tasks || {})
      .map(([id, v]) => ({ id, ...v }))
      .filter(tk => mgrMode || !tk.assignedTo || tk.assignedTo === "all" || tk.assignedTo === myUid)
      .sort((a, b) => Number(a.done) - Number(b.done) || (b.createdAt || 0) - (a.createdAt || 0));
    const openCount = tasks.filter(tk => !tk.done).length;
    const headingLabel = mgrMode ? t("staffTasksHeading") : t("navTasks");

    return `
      <div class="bg-white rounded-3xl p-4 border border-slate-100 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h3 class="font-extrabold text-xs">${escapeAttr(headingLabel)} (${tasks.length})</h3>
            <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${openCount} ${escapeAttr(t("notDoneBadge"))}</span>
          </div>
          ${mgrMode ? `<button type="button" onclick="openAssignTaskModal()" class="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold">+ ${escapeAttr(t("assignTask"))}</button>` : ""}
        </div>
        ${tasks.length === 0 ? `<p class="text-xs text-slate-400 text-center py-4">${escapeAttr(t("noData"))}</p>` : tasks.map(tk => {
          const memberName = tk.assignedTo && tk.assignedTo !== "all"
            ? (state.members?.[tk.assignedTo]?.name || (tk.assignedTo === myUid ? state.profile?.name : t("staffRole")))
            : t("assignedToAll");
          const assigneeLabel = `${t("assignedToPrefix")} ${memberName}`;
          const statusBadge = tk.done
            ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">${escapeAttr(t("doneBadge"))}</span>`
            : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${escapeAttr(t("notDoneBadge"))}</span>`;
          const repeatBadge = tk.repeat && tk.repeat !== "none"
            ? `<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">${escapeAttr(tk.repeat === "daily" ? tr("dailyRepeat") : tr("weeklyRepeat"))}</span>`
            : "";
          const completedInfo = tk.done && tk.completedByName
            ? `<span class="text-[10px] text-emerald-700 font-bold block mt-0.5">${escapeAttr(t("completedByLabel"))}: ${escapeAttr(tk.completedByName)} • ${escapeAttr(formatTimeAMPM(tk.completedAt))}${tk.proofNote ? " — " + escapeAttr(tk.proofNote) : ""}</span>`
            : "";

          return `
            <div class="p-3.5 rounded-2xl border ${tk.done ? "border-emerald-200/70 bg-emerald-50/30" : "border-amber-200/70 bg-amber-50/20"} flex flex-col gap-2.5">
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <p class="text-xs font-extrabold ${tk.done ? "line-through text-slate-400" : "text-slate-900"}">${escapeAttr(tk.title)}</p>
                    ${statusBadge}
                    ${repeatBadge}
                  </div>
                  <p class="text-[10px] text-slate-500 mt-0.5">${escapeAttr(assigneeLabel)}${tk.dueDate ? ` • ${escapeAttr(tr("dueLabel"))}: <span class="font-mono">${escapeAttr(tk.dueDate)}</span>` : ""}</p>
                  ${completedInfo}
                </div>
                <button type="button" onclick="${tk.done ? `toggleTask('${escapeAttr(tk.id)}', false)` : `openTaskCompleteModal('${escapeAttr(tk.id)}')`}" class="px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0 transition ${tk.done ? "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100" : "bg-white border border-emerald-600 text-emerald-700 hover:bg-emerald-50"}">
                  ${escapeAttr(tk.done ? t("undoDone") : t("markDone"))}
                </button>
              </div>
              ${mgrMode ? `
                <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/60">
                  <button type="button" onclick="openEditTaskModal('${escapeAttr(tk.id)}')" class="px-3 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-bold hover:bg-slate-50">${escapeAttr(t("editTask"))}</button>
                  <button type="button" onclick="deleteTask('${escapeAttr(tk.id)}')" class="px-3 py-1 rounded-lg bg-rose-50 text-rose-600 text-[11px] font-bold hover:bg-rose-100">${escapeAttr(t("deleteTask"))}</button>
                </div>
              ` : ""}
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function registerWindowHandlers() {
    window.openLeaveRequestModal = function() {
      const today = new Date().toISOString().slice(0, 10);
      openModal(tr("requestLeave"), `
        <form onsubmit="submitLeaveRequest(event)" class="space-y-3 text-xs">
          <div class="grid grid-cols-2 gap-2.5">
            <div><label class="block font-bold mb-1">${escapeAttr(tr("fromDate"))}</label><input type="date" id="leave-from" value="${today}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
            <div><label class="block font-bold mb-1">${escapeAttr(tr("toDate"))}</label><input type="date" id="leave-to" value="${today}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
          </div>
          <div><label class="block font-bold mb-1">${escapeAttr(tr("daysCount"))}</label><input type="number" step="0.5" min="0.5" id="leave-days" value="1" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
          <div><label class="block font-bold mb-1">${escapeAttr(tr("reason"))}</label><input type="text" id="leave-reason" placeholder="${escapeAttr(tr("reasonOptional"))}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-extrabold text-sm">${escapeAttr(tr("submitRequest"))}</button>
        </form>
      `);
    };

    window.submitLeaveRequest = async function(e) {
      e.preventDefault();
      const uid = state.profile?.uid;
      if (!uid) return;
      const fromDate = document.getElementById("leave-from")?.value || "";
      const toDate = document.getElementById("leave-to")?.value || "";
      const days = Number(document.getElementById("leave-days")?.value || 0);
      if (fromDate && toDate && toDate < fromDate) {
        return showToast(tr("invalidDateRange"), "error");
      }
      if (!Number.isFinite(days) || days <= 0) {
        return showToast(tr("invalidDaysCount"), "error");
      }
      const info = getLeaveInfo(state.profile);
      setLoading(true);
      try {
        await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/leaveRequests`), {
          uid,
          memberName: state.profile.name || "",
          mode: info.mode,
          days,
          fromDate,
          toDate,
          reason: document.getElementById("leave-reason")?.value?.trim() || "",
          status: "pending",
          createdAt: Date.now()
        }));
        closeModal();
        showToast(tr("leaveSubmitted"), "success");
        ctx.renderApp?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.reviewLeaveRequest = async function(reqId, approve) {
      if (!can("canViewTimesheets")) return;
      const reqObj = state.leaveRequests?.[reqId];
      if (!reqObj || reqObj.status !== "pending") return;
      const member = state.members?.[reqObj.uid] || {};
      const info = getLeaveInfo(member);
      const days = Math.max(0, Number(reqObj.days || 0));
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/leaveRequests/${reqId}`), {
          status: approve ? "approved" : "rejected",
          reviewedBy: state.profile.name,
          reviewedAt: Date.now()
        }));
        if (approve) {
          const nextConfig = {
            mode: info.mode,
            monthlyAllowance: info.monthlyAllowance,
            annualAllowance: info.annualAllowance,
            monthlyUsed: reqObj.mode === "monthly" ? Number((info.monthlyUsed + days).toFixed(2)) : info.monthlyUsed,
            annualUsed: reqObj.mode === "annual" ? Number((info.annualUsed + days).toFixed(2)) : info.annualUsed
          };
          await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${reqObj.uid}`), { leaveConfig: nextConfig }));
          if (state.members?.[reqObj.uid]) state.members[reqObj.uid].leaveConfig = nextConfig;
        }
        try { await writeAuditLog(approve ? "leave_approved" : "leave_rejected", reqObj.memberName || reqObj.uid, `${days}${tr("dayUnit")}`); } catch (_) {}
        showToast(approve ? tr("leaveApprovedToast") : tr("leaveRejectedToast"), "success");
        ctx.renderApp?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openTaskCompleteModal = function(taskId) {
      const tk = state.tasks?.[taskId]; if (!tk) return;
      openModal(tr("confirmTaskDone"), `
        <form onsubmit="submitTaskComplete(event, '${escapeAttr(taskId)}')" class="space-y-3 text-xs">
          <p class="font-bold text-slate-800">${escapeAttr(tk.title)}</p>
          <div><label class="block font-bold mb-1">${escapeAttr(tr("proofNoteOptional"))}</label><input type="text" id="task-proof-note" placeholder="${escapeAttr(t("notePlaceholder"))}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm">${escapeAttr(t("markDone"))}</button>
        </form>
      `);
    };

    window.submitTaskComplete = async function(e, taskId) {
      e.preventDefault();
      const proofNote = document.getElementById("task-proof-note")?.value?.trim() || "";
      closeModal();
      await window.toggleTask(taskId, true, proofNote);
    };

    window.openAssignTaskModal = function() {
      const staffOptions = Object.values(state.members || {}).filter(m => m.role !== "owner").map(m => `<option value="${escapeAttr(m.uid)}">${escapeAttr(m.name)}${m.jobTitle ? " (" + escapeAttr(m.jobTitle) + ")" : ""}</option>`).join("");
      const today = new Date().toISOString().slice(0, 10);
      openModal(t("assignTask"), `
        <form onsubmit="createTask(event)" class="space-y-3 text-xs">
          <input type="text" id="task-title" required placeholder="${escapeAttr(tr("taskTitlePlaceholder"))}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <div class="grid grid-cols-2 gap-2.5">
            <div><label class="block font-bold text-slate-700 mb-1">${escapeAttr(tr("assignTo"))}</label><select id="task-assignee" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="all">${escapeAttr(t("assignedToAll"))}</option>${staffOptions}</select></div>
            <div><label class="block font-bold text-slate-700 mb-1">${escapeAttr(tr("repeatLabel"))}</label><select id="task-repeat" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="none">${escapeAttr(tr("onceRepeat"))}</option><option value="daily">${escapeAttr(tr("dailyRepeat"))}</option><option value="weekly">${escapeAttr(tr("weeklyRepeat"))}</option></select></div>
          </div>
          <div><label class="block font-bold text-slate-700 mb-1">${escapeAttr(tr("dueDateLabel"))}</label><input type="date" id="task-due" value="${today}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" /></div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-slate-900 text-white font-bold text-sm">${escapeAttr(t("saveBtn"))}</button>
        </form>
      `);
    };

    window.createTask = async function(e) {
      e.preventDefault();
      setLoading(true);
      try {
        await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/tasks`), {
          title: document.getElementById("task-title").value.trim(),
          assignedTo: document.getElementById("task-assignee")?.value || "all",
          repeat: document.getElementById("task-repeat")?.value || "none",
          dueDate: document.getElementById("task-due")?.value || "",
          done: false,
          createdBy: state.profile?.uid || "",
          createdAt: Date.now()
        }));
        closeModal();
        showToast(t("savedToast"), "success");
        ctx.syncTasksSectionUI?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openEditTaskModal = function(taskId) {
      if (!hasManagerAccess()) return;
      const tk = state.tasks?.[taskId]; if (!tk) return;
      const staffOptions = Object.values(state.members || {}).filter(m => m.role !== "owner").map(m => `<option value="${escapeAttr(m.uid)}" ${tk.assignedTo === m.uid ? "selected" : ""}>${escapeAttr(m.name)}${m.jobTitle ? " (" + escapeAttr(m.jobTitle) + ")" : ""}</option>`).join("");
      openModal(`${t("editTask")} — ${tr("taskLabel")}`, `
        <form onsubmit="saveTaskEdit(event, '${escapeAttr(taskId)}')" class="space-y-3 text-xs">
          <input type="text" id="edit-task-title" value="${escapeAttr(tk.title || "")}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <div class="grid grid-cols-2 gap-2.5">
            <select id="edit-task-assignee" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="all" ${!tk.assignedTo || tk.assignedTo === "all" ? "selected" : ""}>${escapeAttr(t("assignedToAll"))}</option>${staffOptions}</select>
            <select id="edit-task-repeat" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="none" ${(tk.repeat || "none") === "none" ? "selected" : ""}>${escapeAttr(tr("onceRepeat"))}</option><option value="daily" ${tk.repeat === "daily" ? "selected" : ""}>${escapeAttr(tr("dailyRepeat"))}</option><option value="weekly" ${tk.repeat === "weekly" ? "selected" : ""}>${escapeAttr(tr("weeklyRepeat"))}</option></select>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <input type="date" id="edit-task-due" value="${escapeAttr(tk.dueDate || "")}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" />
            <select id="edit-task-status" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="open" ${!tk.done ? "selected" : ""}>${escapeAttr(t("notDoneBadge"))}</option><option value="done" ${tk.done ? "selected" : ""}>${escapeAttr(t("doneBadge"))}</option></select>
          </div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">${escapeAttr(t("saveBtn"))}</button>
        </form>
      `);
    };

    window.saveTaskEdit = async function(e, taskId) {
      e.preventDefault();
      if (!hasManagerAccess()) return;
      const tk = state.tasks?.[taskId] || {};
      const title = document.getElementById("edit-task-title").value.trim();
      const assignedTo = document.getElementById("edit-task-assignee")?.value || "all";
      const repeat = document.getElementById("edit-task-repeat")?.value || "none";
      const dueDate = document.getElementById("edit-task-due")?.value || "";
      const done = document.getElementById("edit-task-status")?.value === "done";
      const now = Date.now();
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/tasks/${taskId}`), done
          ? { title, assignedTo, repeat, dueDate, done: true, completedBy: tk.completedBy || state.profile?.uid || "", completedByName: tk.completedByName || state.profile?.name || "", completedAt: tk.completedAt || now }
          : { title, assignedTo, repeat, dueDate, done: false, completedBy: null, completedByName: null, completedAt: null }
        ));
        closeModal();
        showToast(t("savedToast"), "success");
        ctx.syncTasksSectionUI?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.deleteTask = async function(taskId) {
      if (!hasManagerAccess()) return;
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/tasks`), { [taskId]: null }));
        state.tasks = state.tasks || {};
        delete state.tasks[taskId];
        showToast(t("deletedToast"), "info");
        ctx.syncTasksSectionUI?.();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.toggleTask = async function(taskId, done, proofNote = "") {
      const now = Date.now();
      const tk = state.tasks?.[taskId] || {};
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/tasks/${taskId}`), done
          ? { done: true, proofNote, completedBy: state.profile?.uid || "", completedByName: state.profile?.name || "", completedAt: now }
          : { done: false, proofNote: null, completedBy: null, completedByName: null, completedAt: null }
        ));
        if (done && (tk.repeat === "daily" || tk.repeat === "weekly")) {
          const baseDate = tk.dueDate ? new Date(`${tk.dueDate}T12:00:00`) : new Date(now);
          baseDate.setDate(baseDate.getDate() + (tk.repeat === "daily" ? 1 : 7));
          await push(ref(db, `commercial_stores/${state.storeId}/tasks`), {
            title: tk.title,
            assignedTo: tk.assignedTo || "all",
            repeat: tk.repeat,
            dueDate: baseDate.toISOString().slice(0, 10),
            done: false,
            createdBy: state.profile?.uid || "",
            createdAt: now
          });
        }
        showToast(done ? tr("taskCompletedToast") : tr("taskReopenedToast"), "success");
        ctx.syncTasksSectionUI?.();
      } catch (err) { showToast(formatErr(err), "error"); }
    };
  }

  return { renderEmployeeLeaveCard, renderOwnerLeaveRequestsSection, renderTasksSection, registerWindowHandlers };
}
