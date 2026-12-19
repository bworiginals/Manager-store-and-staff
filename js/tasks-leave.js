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
    mode, monthlyAllowance, monthlyUsed, annualAllowance, annualUsed,
    allowance, used, remaining: Math.max(0, allowance - used)
  };
}

export function createTasksLeaveModule(ctx) {
  const { state, t, formatTimeAMPM, formatErr, withTimeout, setLoading, showToast, writeAuditLog, openModal, closeModal, hasManagerAccess, can } = ctx;

  function renderEmployeeLeaveCard(member = {}) {
    const info = getLeaveInfo(member);
    const modeLabel = info.mode === "annual" ? "عطل سنوية" : "عطل شهرية";
    const myReqs = Object.entries(state.leaveRequests || {})
      .map(([id, v]) => ({ id, ...v }))
      .filter(r => r.uid === member.uid)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    return `
      <div class="bg-white rounded-3xl p-4 border border-slate-100 shadow-sm space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h3 class="text-xs font-extrabold text-slate-900">رصيد العطل (${modeLabel})</h3>
            <p class="text-[11px] text-slate-500 mt-0.5">المتبقي: <b class="text-indigo-700">${info.remaining}</b> من <b>${info.allowance}</b> يوم (مستخدم: ${info.used})</p>
          </div>
          <button type="button" onclick="openLeaveRequestModal()" class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0">طلب عطلة</button>
        </div>
        ${myReqs.length > 0 ? `
          <div class="space-y-1.5 pt-2 border-t border-slate-100">
            ${myReqs.slice(0, 5).map(r => {
              const badge = r.status === "approved"
                ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">مقبولة</span>`
                : r.status === "rejected"
                ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">مرفوضة</span>`
                : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">قيد الانتظار</span>`;
              return `
                <div class="p-2.5 rounded-xl bg-slate-50 flex items-center justify-between gap-2 text-[11px]">
                  <div class="min-w-0">
                    <span class="font-mono font-bold text-slate-800" dir="ltr">${r.fromDate} → ${r.toDate}</span>
                    <span class="text-slate-500 ms-1">(${r.days} يوم)</span>
                    ${r.reason ? `<p class="text-[10px] text-slate-400 truncate">${r.reason}</p>` : ""}
                  </div>
                  ${badge}
                </div>
              `;
            }).join("")}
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
            <h3 class="font-extrabold text-xs text-slate-800">طلبات العطل (${reqs.length})</h3>
            ${pendingCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${pendingCount} بانتظار المراجعة</span>` : ""}
          </div>
        </div>
        ${reqs.length === 0 ? `<p class="text-xs text-slate-400 text-center py-3">لا توجد طلبات عطل حالياً</p>` : reqs.map(r => {
          const name = r.memberName || state.members?.[r.uid]?.name || "موظف";
          const modeLabel = r.mode === "annual" ? "سنوية" : "شهرية";
          const badge = r.status === "approved"
            ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">مقبولة</span>`
            : r.status === "rejected"
            ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">مرفوضة</span>`
            : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">قيد الانتظار</span>`;
          return `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-2 text-xs">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-bold text-slate-900">${name} <span class="text-[10px] font-normal text-slate-500">• ${r.days} يوم (${modeLabel})</span></p>
                  <p class="text-[11px] font-mono text-slate-500 mt-0.5" dir="ltr">${r.fromDate} → ${r.toDate}</p>
                  ${r.reason ? `<p class="text-[11px] text-slate-600 mt-0.5">${r.reason}</p>` : ""}
                </div>
                ${badge}
              </div>
              ${r.status === "pending" ? `
                <div class="flex gap-2 pt-1">
                  <button type="button" onclick="reviewLeaveRequest('${r.id}', true)" class="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]">اعتماد وخصم الرصيد</button>
                  <button type="button" onclick="reviewLeaveRequest('${r.id}', false)" class="px-4 py-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 font-bold text-[11px]">رفض</button>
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
            <h3 class="font-extrabold text-xs">${headingLabel} (${tasks.length})</h3>
            <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${openCount} ${t("notDoneBadge")}</span>
          </div>
          ${mgrMode ? `<button type="button" onclick="openAssignTaskModal()" class="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold">+ ${t("assignTask")}</button>` : ""}
        </div>
        ${tasks.length === 0 ? `<p class="text-xs text-slate-400 text-center py-4">${t("noData")}</p>` : tasks.map(tk => {
          const memberName = tk.assignedTo && tk.assignedTo !== "all"
            ? (state.members?.[tk.assignedTo]?.name || (tk.assignedTo === myUid ? state.profile?.name : "موظف"))
            : t("assignedToAll");
          const assigneeLabel = `${t("assignedToPrefix")} ${memberName}`;
          const statusBadge = tk.done
            ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">${t("doneBadge")}</span>`
            : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${t("notDoneBadge")}</span>`;
          const repeatBadge = tk.repeat && tk.repeat !== "none"
            ? `<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">${tk.repeat === "daily" ? "يومي" : "أسبوعي"}</span>`
            : "";
          const completedInfo = tk.done && tk.completedByName
            ? `<span class="text-[10px] text-emerald-700 font-bold block mt-0.5">${t("completedByLabel")}: ${tk.completedByName} • ${formatTimeAMPM(tk.completedAt)}${tk.proofNote ? " — " + tk.proofNote : ""}</span>`
            : "";

          return `
            <div class="p-3.5 rounded-2xl border ${tk.done ? "border-emerald-200/70 bg-emerald-50/30" : "border-amber-200/70 bg-amber-50/20"} flex flex-col gap-2.5">
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <p class="text-xs font-extrabold ${tk.done ? "line-through text-slate-400" : "text-slate-900"}">${tk.title}</p>
                    ${statusBadge}
                    ${repeatBadge}
                  </div>
                  <p class="text-[10px] text-slate-500 mt-0.5">${assigneeLabel}${tk.dueDate ? ` • استحقاق: <span class="font-mono">${tk.dueDate}</span>` : ""}</p>
                  ${completedInfo}
                </div>
                <button type="button" onclick="${tk.done ? `toggleTask('${tk.id}', false)` : `openTaskCompleteModal('${tk.id}')`}" class="px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0 transition ${tk.done ? "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100" : "bg-white border border-emerald-600 text-emerald-700 hover:bg-emerald-50"}">
                  ${tk.done ? t("undoDone") : t("markDone")}
                </button>
              </div>
              ${mgrMode ? `
                <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/60">
                  <button type="button" onclick="openEditTaskModal('${tk.id}')" class="px-3 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-bold hover:bg-slate-50">${t("editTask")}</button>
                  <button type="button" onclick="deleteTask('${tk.id}')" class="px-3 py-1 rounded-lg bg-rose-50 text-rose-600 text-[11px] font-bold hover:bg-rose-100">${t("deleteTask")}</button>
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
      openModal("طلب عطلة", `
        <form onsubmit="submitLeaveRequest(event)" class="space-y-3 text-xs">
          <div class="grid grid-cols-2 gap-2.5">
            <div><label class="block font-bold mb-1">من تاريخ</label><input type="date" id="leave-from" value="${today}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
            <div><label class="block font-bold mb-1">إلى تاريخ</label><input type="date" id="leave-to" value="${today}" required class="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
          </div>
          <div><label class="block font-bold mb-1">عدد الأيام</label><input type="number" step="0.5" min="0.5" id="leave-days" value="1" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono" dir="ltr" /></div>
          <div><label class="block font-bold mb-1">السبب</label><input type="text" id="leave-reason" placeholder="ظرف عائلي / راحة..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-extrabold text-sm">إرسال الطلب</button>
        </form>
      `);
    };

    window.submitLeaveRequest = async function(e) {
      e.preventDefault();
      const uid = state.profile?.uid;
      if (!uid) return;
      const info = getLeaveInfo(state.profile);
      const days = Number(document.getElementById("leave-days").value || 0);
      setLoading(true);
      try {
        await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/leaveRequests`), {
          uid, memberName: state.profile.name || "", mode: info.mode, days,
          fromDate: document.getElementById("leave-from").value,
          toDate: document.getElementById("leave-to").value,
          reason: document.getElementById("leave-reason").value.trim(),
          status: "pending", createdAt: Date.now()
        }));
        closeModal(); showToast("تم إرسال طلب العطلة للإدارة", "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.reviewLeaveRequest = async function(reqId, approve) {
      if (!can("canViewTimesheets")) return;
      const reqObj = state.leaveRequests?.[reqId];
      if (!reqObj || reqObj.status !== "pending") return;
      const member = state.members?.[reqObj.uid] || {};
      const info = getLeaveInfo(member);
      const days = Number(reqObj.days || 0);
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/leaveRequests/${reqId}`), {
          status: approve ? "approved" : "rejected", reviewedBy: state.profile.name, reviewedAt: Date.now()
        }));
        if (approve) {
          const nextConfig = {
            mode: info.mode, monthlyAllowance: info.monthlyAllowance, annualAllowance: info.annualAllowance,
            monthlyUsed: reqObj.mode === "monthly" ? info.monthlyUsed + days : info.monthlyUsed,
            annualUsed: reqObj.mode === "annual" ? info.annualUsed + days : info.annualUsed
          };
          await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/members/${reqObj.uid}`), { leaveConfig: nextConfig }));
        }
        await writeAuditLog(approve ? "leave_approved" : "leave_rejected", reqObj.memberName || reqObj.uid, `${days} يوم`);
        showToast(approve ? "تم اعتماد العطلة وخصم الرصيد" : "تم رفض طلب العطلة", "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openTaskCompleteModal = function(taskId) {
      const tk = state.tasks?.[taskId]; if (!tk) return;
      openModal("تأكيد إنجاز المهمة", `
        <form onsubmit="submitTaskComplete(event, '${taskId}')" class="space-y-3 text-xs">
          <p class="font-bold text-slate-800">${tk.title}</p>
          <div><label class="block font-bold mb-1">ملاحظة إثبات (اختياري)</label><input type="text" id="task-proof-note" placeholder="مثال: تم ترتيب الرفوف..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200" /></div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm">${t("markDone")}</button>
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
      const staffOptions = Object.values(state.members || {}).filter(m => m.role !== "owner").map(m => `<option value="${m.uid}">${m.name}${m.jobTitle ? " (" + m.jobTitle + ")" : ""}</option>`).join("");
      const today = new Date().toISOString().slice(0, 10);
      openModal(t("assignTask"), `
        <form onsubmit="createTask(event)" class="space-y-3 text-xs">
          <input type="text" id="task-title" required placeholder="عنوان المهمة..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <div class="grid grid-cols-2 gap-2.5">
            <div><label class="block font-bold text-slate-700 mb-1">إسناد إلى</label><select id="task-assignee" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="all">${t("assignedToAll")}</option>${staffOptions}</select></div>
            <div><label class="block font-bold text-slate-700 mb-1">التكرار</label><select id="task-repeat" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="none">مرة واحدة</option><option value="daily">يومي</option><option value="weekly">أسبوعي</option></select></div>
          </div>
          <div><label class="block font-bold text-slate-700 mb-1">موعد التسليم</label><input type="date" id="task-due" value="${today}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" /></div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-slate-900 text-white font-bold text-sm">حفظ المهمة</button>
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
          done: false, createdBy: state.profile?.uid || "", createdAt: Date.now()
        }));
        closeModal(); showToast("تمت إضافة وإسناد المهمة", "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openEditTaskModal = function(taskId) {
      if (!hasManagerAccess()) return;
      const tk = state.tasks?.[taskId]; if (!tk) return;
      const staffOptions = Object.values(state.members || {}).filter(m => m.role !== "owner").map(m => `<option value="${m.uid}" ${tk.assignedTo === m.uid ? "selected" : ""}>${m.name}${m.jobTitle ? " (" + m.jobTitle + ")" : ""}</option>`).join("");
      openModal(`${t("editTask")} — المهمة`, `
        <form onsubmit="saveTaskEdit(event, '${taskId}')" class="space-y-3 text-xs">
          <input type="text" id="edit-task-title" value="${(tk.title || "").replace(/"/g, "&quot;")}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <div class="grid grid-cols-2 gap-2.5">
            <select id="edit-task-assignee" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="all" ${!tk.assignedTo || tk.assignedTo === "all" ? "selected" : ""}>${t("assignedToAll")}</option>${staffOptions}</select>
            <select id="edit-task-repeat" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="none" ${(tk.repeat || "none") === "none" ? "selected" : ""}>مرة واحدة</option><option value="daily" ${tk.repeat === "daily" ? "selected" : ""}>يومي</option><option value="weekly" ${tk.repeat === "weekly" ? "selected" : ""}>أسبوعي</option></select>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <input type="date" id="edit-task-due" value="${tk.dueDate || ""}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" dir="ltr" />
            <select id="edit-task-status" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"><option value="open" ${!tk.done ? "selected" : ""}>${t("notDoneBadge")}</option><option value="done" ${tk.done ? "selected" : ""}>${t("doneBadge")}</option></select>
          </div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">حفظ التعديلات</button>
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
        closeModal(); showToast("تم تحديث المهمة", "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.deleteTask = async function(taskId) {
      if (!hasManagerAccess()) return;
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/tasks`), { [taskId]: null }));
        delete state.tasks[taskId];
        showToast("تم حذف المهمة", "info"); ctx.syncTasksSectionUI();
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
            title: tk.title, assignedTo: tk.assignedTo || "all", repeat: tk.repeat,
            dueDate: baseDate.toISOString().slice(0, 10), done: false, createdBy: state.profile?.uid || "", createdAt: now
          });
        }
        showToast(done ? "تم تسجيل إنجاز المهمة" : "تمت إعادة فتح المهمة", "success");
      } catch (err) { showToast(formatErr(err), "error"); }
    };
  }

  return { renderEmployeeLeaveCard, renderOwnerLeaveRequestsSection, renderTasksSection, registerWindowHandlers };
}
