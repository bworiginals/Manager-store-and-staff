import { ref, push, set, update, remove } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const OFF_DAY_NAMES_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const OFF_DAY_NAMES_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function normalizeOffDaysList(val) {
  if (!Array.isArray(val)) return [];
  return [...new Set(val.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))];
}

export function formatStoreOffDaysLabel(weeklyOffDays, isAr = true) {
  const days = normalizeOffDaysList(weeklyOffDays);
  if (!days.length) return isAr ? "لا يوجد أيام عطلة محددة للإدارة" : "No store off days set";
  const names = isAr ? OFF_DAY_NAMES_AR : OFF_DAY_NAMES_EN;
  return days.map(d => names[d]).join("، ");
}
import { planForLimit, isExpired } from "../firebase.js";

export function createBranchesModule(ctx) {
  const {
    db, state, t, ui, isArLang, isStoreOwner, can, escapeSupportHtml,
    getMainBranchName, getMyBranchId, setBranchFilter, withTimeout, formatErr,
    setLoading, showToast, writeAuditLog, openModal, closeModal, renderApp
  } = ctx;

  function canManageBranches() {
    return Boolean(typeof isStoreOwner === "function" && isStoreOwner());
  }

  function registerWindowHandlers() {
    window.openBranchesModal = function() {
      if (!canManageBranches() || !can("canManageSettings")) return showToast(t("noPermission"), "error");
      const list = Object.entries(state.branches || {});
      const allMembers = Object.values(state.members || {}).filter(m => m.role !== "owner");
      const mainCount = allMembers.filter(m => !(m.branchId || "")).length;
      const mainName = getMainBranchName();
      const encodedMainName = encodeURIComponent(mainName);

      openModal(ui("إدارة الفروع", "Branches"), `
        <div class="space-y-3 text-xs">
          <form onsubmit="addBranch(event)" class="flex gap-2">
            <input type="text" id="new-branch-name" required placeholder="${ui("اسم الفرع (مثلاً: فرع إربد)", "Branch name...")}" class="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-sm" />
            <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold">${ui("إضافة", "Add")}</button>
          </form>
          <div class="space-y-2 max-h-80 overflow-y-auto">
            <div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 flex items-center justify-between gap-2 cursor-pointer" onclick="openBranchStaff('')">
              <div class="min-w-0">
                <p class="font-extrabold text-slate-900 truncate">${escapeSupportHtml(mainName)}</p>
                <p class="text-[10px] text-slate-600 font-mono">${ui("عدد الموظفين", "Staff")}: ${mainCount} • MAIN</p>
              </div>
              <button type="button" onclick="event.stopPropagation(); renameMainBranch('${encodedMainName}')" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-bold shrink-0">${ui("تعديل", "Edit")}</button>
            </div>
            ${list.map(([id, b]) => {
              const count = allMembers.filter(m => (m.branchId || "") === id).length;
              const encodedName = encodeURIComponent(b.name || id);
              return `
                <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-100/80 transition" onclick="openBranchStaff('${id}')">
                  <div class="min-w-0">
                    <p class="font-extrabold text-slate-900 truncate">${escapeSupportHtml(b.name || id)}</p>
                    <p class="text-[10px] text-slate-500 font-mono">${ui("عدد الموظفين", "Staff")}: ${count} • ${id}</p>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0" onclick="event.stopPropagation()">
                    <button type="button" onclick="renameBranch('${id}', '${encodedName}')" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-bold">${ui("تعديل", "Edit")}</button>
                    <button type="button" onclick="deleteBranch('${id}', '${encodedName}')" class="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 text-[11px] font-bold">${ui("حذف", "Delete")}</button>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `);
    };

    window.renameMainBranch = async function(encodedOldName = "") {
      if (!canManageBranches() || !can("canManageSettings")) return showToast(t("noPermission"), "error");
      const oldName = decodeURIComponent(encodedOldName || "");
      const newName = (prompt(ui("أدخل الاسم الجديد للفرع الرئيسي:", "Enter new main branch name:"), oldName) || "").trim();
      if (!newName || newName === oldName) return;
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), { mainBranchName: newName, updatedAt: Date.now() }));
        state.meta = { ...(state.meta || {}), mainBranchName: newName };
        await writeAuditLog("main_branch_rename", newName, `${oldName} -> ${newName}`);
        showToast(t("savedToast"), "success");
        window.openBranchesModal();
        renderApp();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.addBranch = async function(e) {
      e.preventDefault();
      if (!canManageBranches() || !can("canManageSettings")) return showToast(t("noPermission"), "error");
      const name = (document.getElementById("new-branch-name")?.value || "").trim();
      if (!name) return;
      const plan = planForLimit(isExpired(state.meta) ? 5 : state.meta?.staffLimit ?? 5);
      // +1 للفرع الرئيسي
      if (Object.keys(state.branches || {}).length + 1 >= plan.branchLimit) return showToast(state.lang === "ar" ? `خطتك بتسمح ${plan.branchLimit === 1 ? "بفرع واحد" : `بـ ${plan.branchLimit} فروع`}. رقّي الخطة لتضيف أكثر` : `Your plan allows ${plan.branchLimit} branch(es). Upgrade to add more`, "error");
      setLoading(true);
      try {
        const newRef = push(ref(db, `commercial_stores/${state.storeId}/branches`));
        const branchObj = { id: newRef.key, name, createdAt: Date.now() };
        await withTimeout(set(newRef, branchObj));
        state.branches = { ...(state.branches || {}), [newRef.key]: branchObj };
        await writeAuditLog("branch_add", name, newRef.key);
        showToast(t("savedToast"), "success");
        window.openBranchesModal();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openBranchStaff = function(branchId) {
      const targetBranch = branchId || "";
      if (!canManageBranches()) {
        const myBranch = typeof getMyBranchId === "function" ? (getMyBranchId() || "") : "";
        if (targetBranch !== myBranch) return showToast(t("noPermission"), "error");
      }
      setBranchFilter(targetBranch);
      state.activeTab = "staff";
      closeModal({ forceAll: true });
      renderApp();
    };

    window.renameBranch = async function(branchId, encodedOldName = "") {
      if (!canManageBranches() || !can("canManageSettings")) return showToast(t("noPermission"), "error");
      const oldName = decodeURIComponent(encodedOldName || "");
      const newName = (prompt(ui("أدخل الاسم الجديد للفرع:", "Enter new branch name:"), oldName) || "").trim();
      if (!newName || newName === oldName) return;
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/branches/${branchId}`), { name: newName, updatedAt: Date.now() }));
        if (state.branches?.[branchId]) state.branches[branchId] = { ...state.branches[branchId], name: newName };
        await writeAuditLog("branch_rename", newName, `${oldName} -> ${newName}`);
        showToast(t("savedToast"), "success");
        window.openBranchesModal();
        renderApp();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.deleteBranch = async function(branchId, encodedBranchName = "") {
      if (!canManageBranches() || !can("canManageSettings")) return showToast(t("noPermission"), "error");
      const branchName = decodeURIComponent(encodedBranchName || branchId);
      if (!confirm(ui(`هل تريد حذف "${branchName}"؟ سيتم نقل موظفي هذا الفرع إلى (${getMainBranchName()}).`, `Delete "${branchName}"? Staff will move to main branch.`))) return;
      setLoading(true);
      try {
        const memberOps = Object.values(state.members || {})
          .filter(m => (m.branchId || "") === branchId)
          .map(m => update(ref(db, `commercial_stores/${state.storeId}/members/${m.uid}`), { branchId: "" }));
        await withTimeout(Promise.all([
          ...memberOps,
          remove(ref(db, `commercial_stores/${state.storeId}/branches/${branchId}`))
        ]));
        const nextBranches = { ...(state.branches || {}) };
        delete nextBranches[branchId];
        state.branches = nextBranches;
        if (state.selectedBranchFilter === branchId) setBranchFilter("all");
        await writeAuditLog("branch_delete", branchName, branchId);
        showToast(t("deletedToast"), "info");
        window.openBranchesModal();
        renderApp();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openStoreOffDaysModal = function() {
      if (!canManageBranches() || !can("canManageSettings")) return showToast(t("noPermission"), "error");
      const isAr = isArLang();
      const names = isAr ? OFF_DAY_NAMES_AR : OFF_DAY_NAMES_EN;
      const current = new Set(normalizeOffDaysList(state.meta?.weeklyOffDays ?? [5]));
      openModal(isAr ? "أيام عطلة الإدارة" : "Admin Off Days", `
        <form onsubmit="saveStoreOffDays(event)" class="space-y-3 text-xs">
          <p class="text-slate-600">${isAr ? "تُطبّق هذه الأيام على الموظفين المختارين لخيار «يتبع عطلة الإدارة»." : "Applied to staff set to inherit admin off days."}</p>
          <div class="grid grid-cols-2 gap-2">
            ${names.map((label, idx) => `
              <label class="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 font-bold cursor-pointer">
                <input type="checkbox" class="store-off-day-cb w-4 h-4 accent-indigo-600" value="${idx}" ${current.has(idx) ? "checked" : ""} />
                <span>${label}</span>
              </label>
            `).join("")}
          </div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-extrabold text-sm">${t("saveBtn")}</button>
        </form>
      `);
    };

    window.saveStoreOffDays = async function(e) {
      e.preventDefault();
      if (!canManageBranches() || !can("canManageSettings")) return showToast(t("noPermission"), "error");
      const weeklyOffDays = normalizeOffDaysList(Array.from(document.querySelectorAll(".store-off-day-cb:checked")).map(cb => cb.value));
      setLoading(true);
      try {
        // Firebase يحذف القائمة الفارغة، فنحفظ -1 بمعنى "لا يوجد عطلة"
        const storedDays = weeklyOffDays.length ? weeklyOffDays : [-1];
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/meta`), { weeklyOffDays: storedDays, updatedAt: Date.now() }));
        state.meta = { ...(state.meta || {}), weeklyOffDays: storedDays };
        await writeAuditLog("store_off_days", state.storeId, weeklyOffDays.join(","));
        closeModal({ forceAll: true });
        showToast(t("savedToast"), "success");
        renderApp();
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
  }

  return { registerWindowHandlers };
}
