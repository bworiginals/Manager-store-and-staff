export function createUiShellModule(ctx) {
  const { state, t, ui, can, isStoreOwner, hasManagerAccess, isBranchManager, getBranchName, getMyBranchId, stopBarcodeScanner } = ctx;
  let drawerCloseTimer = null;
  const modalStack = [];
  let currentModalState = null;
  let isRestoringModal = false;

  function applyDrawerPosition(drawer, isOpen) {
    drawer.style.left = "0";
    drawer.style.right = "auto";
    drawer.style.transform = isOpen ? "translateX(0)" : "translateX(-100%)";
  }

  function syncDrawerPermissions() {
    const ownerStore = isStoreOwner(), logsBtn = document.getElementById("drawer-logs-btn"), subsBtn = document.getElementById("drawer-subs-btn"), settingsBtn = document.getElementById("drawer-settings-btn");
    if (logsBtn) logsBtn.classList.toggle("hidden", !can("canViewLogs"));
    if (subsBtn) subsBtn.classList.toggle("hidden", !ownerStore);
    if (settingsBtn) { settingsBtn.classList.remove("hidden"); settingsBtn.classList.remove("is-locked"); /* كل مستخدم إله إعدادات حسابه */ settingsBtn.classList.toggle("bg-indigo-50", state.activeTab === "settings"); settingsBtn.classList.toggle("text-indigo-700", state.activeTab === "settings"); }
  }

  function showToast(msg, type = "info") {
    const el = document.createElement("div");
    const colors = { success: "bg-emerald-600 text-white", error: "bg-rose-600 text-white", info: "bg-slate-900 text-white" };
    el.className = `${colors[type] || colors.info} px-4 py-3 rounded-2xl shadow-xl text-xs font-bold max-w-sm w-full text-center pointer-events-auto transition-all`;
    el.textContent = msg;
    document.getElementById("toast-container").appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 300); }, 3600);
  }

  function setLoading(show, text = "") {
    const overlay = document.getElementById("loading-overlay");
    if (text) document.getElementById("loading-text").textContent = text;
    overlay.classList.toggle("hidden", !show); overlay.classList.toggle("flex", show);
  }

  function openModal(title, htmlContent, { resetStack = false } = {}) {
    stopBarcodeScanner();
    const backdrop = document.getElementById("modal-backdrop");
    const isAlreadyOpen = backdrop && !backdrop.classList.contains("hidden");
    if (resetStack) modalStack.length = 0;
    else if (!isRestoringModal && isAlreadyOpen && currentModalState) modalStack.push(currentModalState);
    currentModalState = { title, htmlContent };
    document.getElementById("modal-title").textContent = title;
    document.getElementById("modal-body").innerHTML = htmlContent;
    if (backdrop) { backdrop.classList.remove("hidden"); backdrop.classList.add("flex"); }
    lucide.createIcons();
  }

  function closeModal({ forceAll = false } = {}) {
    stopBarcodeScanner();
    const backdrop = document.getElementById("modal-backdrop");
    if (!forceAll && modalStack.length > 0) {
      const prev = modalStack.pop();
      isRestoringModal = true;
      currentModalState = prev;
      document.getElementById("modal-title").textContent = prev.title;
      document.getElementById("modal-body").innerHTML = prev.htmlContent;
      if (backdrop) { backdrop.classList.remove("hidden"); backdrop.classList.add("flex"); }
      lucide.createIcons();
      isRestoringModal = false;
      return;
    }
    modalStack.length = 0;
    currentModalState = null;
    if (backdrop) { backdrop.classList.add("hidden"); backdrop.classList.remove("flex"); }
  }

  function registerWindowHandlers() {
    window.showToast = showToast;
    window.setLoading = setLoading;
    window.openModal = openModal;
    window.closeModal = closeModal;

    window.openDrawer = function() {
      clearTimeout(drawerCloseTimer);
      const backdrop = document.getElementById("drawer-backdrop"), drawer = document.getElementById("side-drawer");
      if (!backdrop || !drawer) return;
      syncDrawerPermissions();
      const branchTag = isBranchManager() ? ` • ${getBranchName(getMyBranchId())}` : "";
      const roleLabel = isStoreOwner() ? t("ownerRole") : (hasManagerAccess() ? t("managerAccessRole") : t("staffRole"));
      document.getElementById("drawer-store-name").textContent = state.meta?.storeName || state.storeId;
      document.getElementById("drawer-user-info").textContent = `${state.profile?.name || ""} • ${roleLabel}${branchTag}${state.profile?.jobTitle ? ` • ${state.profile.jobTitle}` : ""}`;
      backdrop.classList.remove("hidden"); drawer.classList.remove("hidden");
      applyDrawerPosition(drawer, false); requestAnimationFrame(() => applyDrawerPosition(drawer, true));
      lucide.createIcons();
    };

    window.closeDrawer = function() {
      const backdrop = document.getElementById("drawer-backdrop"), drawer = document.getElementById("side-drawer");
      if (!backdrop || !drawer) return;
      applyDrawerPosition(drawer, false); backdrop.classList.add("hidden");
      clearTimeout(drawerCloseTimer);
      drawerCloseTimer = setTimeout(() => { if (backdrop.classList.contains("hidden")) drawer.classList.add("hidden"); }, 210);
    };
  }

  return { applyDrawerPosition, syncDrawerPermissions, showToast, setLoading, openModal, closeModal, registerWindowHandlers };
}
