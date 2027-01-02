import { ref, push, update, remove } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db } from "./firebase.js";
import { notifyLowStock } from "./push.js";
import { saveFile } from "./attendance.js";

export function createInventoryModule(ctx) {
  const { state, t, formatMoney, formatErr, withTimeout, setLoading, showToast, writeAuditLog, openModal, closeModal, renderApp, can, stopBarcodeScanner, setBarcodeScannerRefs } = ctx;

  const isAr = () => state.lang === "ar";
  const ui = (ar, en) => (isAr() ? ar : en);

  function escapeCsvCell(v) { return `"${String(v ?? "").replace(/"/g, '""')}"`; }
  function escapeAttr(v) { return String(v ?? "").replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;"); }

  function findInventoryEntryByBarcode(code) {
    const clean = String(code || "").trim().toLowerCase();
    if (!clean) return null;
    const found = Object.entries(state.inventory || {}).find(([, item]) => {
      const bc = String(item?.barcode || "").trim().toLowerCase();
      const sku = String(item?.sku || "").trim().toLowerCase();
      return (bc && bc === clean) || (sku && sku === clean);
    });
    return found ? { id: found[0], ...found[1] } : null;
  }

  async function startBarcodeCamera(mode) {
    stopBarcodeScanner();
    const statusEl = document.getElementById("barcode-status-msg");
    const videoEl = document.getElementById("barcode-video");
    if (!navigator.mediaDevices?.getUserMedia || !videoEl) {
      if (statusEl) statusEl.textContent = ui("الكاميرا غير مدعومة هنا؛ استخدم الإدخال اليدوي.", "Camera unavailable; enter barcode manually.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      setBarcodeScannerRefs({ stream });
      videoEl.srcObject = stream;
      await videoEl.play();

      if ("BarcodeDetector" in window) {
        const detector = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"] });
        if (statusEl) statusEl.textContent = ui("جاري المسح (BarcodeDetector)...", "Scanning (BarcodeDetector)...");
        const timer = setInterval(async () => {
          if (!videoEl || videoEl.readyState < 2) return;
          try {
            const codes = await detector.detect(videoEl);
            if (codes?.[0]?.rawValue) {
              stopBarcodeScanner();
              await handleScannedBarcode(String(codes[0].rawValue).trim(), mode);
            }
          } catch (_) {}
        }, 350);
        setBarcodeScannerRefs({ timer });
        return;
      }

      if (!window.ZXing) await new Promise(done => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js"; s.crossOrigin = "anonymous"; s.onload = s.onerror = done; document.head.appendChild(s); });
      if (window.ZXing?.BrowserMultiFormatReader) {
        const reader = new window.ZXing.BrowserMultiFormatReader();
        setBarcodeScannerRefs({ reader });
        if (statusEl) statusEl.textContent = ui("جاري المسح عبر ZXing (iOS/Safari)...", "Scanning via ZXing (iOS/Safari)...");
        reader.decodeFromVideoElementContinuously(videoEl, async (result) => {
          if (result?.getText) {
            const code = String(result.getText()).trim();
            stopBarcodeScanner();
            await handleScannedBarcode(code, mode);
          }
        });
        return;
      }

      if (statusEl) statusEl.textContent = ui("المتصفح لا يدعم قراءة الباركود تلقائياً؛ استخدم الإدخال اليدوي.", "Auto scan unsupported; enter barcode manually.");
    } catch (_) {
      if (statusEl) statusEl.textContent = ui("تعذر فتح الكاميرا (تحقق من الصلاحية). يمكنك الإدخال يدوياً.", "Camera access failed. Enter barcode manually.");
    }
  }

  async function handleScannedBarcode(code, mode) {
    const existing = findInventoryEntryByBarcode(code);
    const canManageInv = can("canManageInventory");
    const safeCode = escapeAttr(code);
    if (mode === "delete") {
      if (!canManageInv) return showToast(t("noPermission"), "error");
      if (!existing) return showToast(ui(`لا يوجد صنف بالباركود: ${code}`, `No item found for barcode: ${code}`), "error");
      openModal(ui("تأكيد حذف الصنف بالباركود", "Confirm Barcode Delete"), `
        <div class="space-y-3 text-xs">
          <p class="text-slate-700">${ui("هل تريد حذف الصنف", "Delete item")} <b>${escapeAttr(existing.name)}</b> (${ui("الباركود", "Barcode")}: <span class="font-mono">${safeCode}</span>، ${ui("الكمية", "Qty")}: <b>${existing.qty || 0}</b>)؟</p>
          <div class="flex gap-2">
            <button type="button" onclick="confirmDeleteByBarcode('${existing.id}', '${safeCode}')" class="flex-1 py-3 rounded-2xl bg-rose-600 text-white font-bold">${ui("حذف نهائي", "Delete")}</button>
            <button type="button" onclick="closeModal()" class="px-4 py-3 rounded-2xl bg-slate-100 text-slate-700 font-bold">${t("cancelBtn")}</button>
          </div>
        </div>
      `);
      return;
    }
    if (mode === "out") {
      if (!existing) return showToast(ui(`لا يوجد صنف بالباركود: ${code}`, `No item found for barcode: ${code}`), "error");
      window.openStockAdjustModal(existing.id, "out");
      return;
    }
    if (existing) window.openStockAdjustModal(existing.id, "in");
    else if (canManageInv) { showToast(ui(`باركود جديد (${code}) — أضف الصنف الآن`, `New barcode (${code}) — add item`), "info"); window.openProductModal(code); }
    else showToast(ui(`لا يوجد صنف بالباركود: ${code}`, `No item found for barcode: ${code}`), "error");
  }

  function renderInventorySection(canManageInv) {
    const q = (state.searchQuery || "").toLowerCase();
    const items = Object.entries(state.inventory)
      .map(([id, val]) => ({ id, ...val }))
      .filter(item => !q || (item.name || "").toLowerCase().includes(q) || (item.sku || "").toLowerCase().includes(q) || (item.barcode || "").toLowerCase().includes(q));

    return `
      <div class="flex items-center gap-2 flex-wrap">
        <input type="text" value="${escapeAttr(state.searchQuery)}" oninput="state.searchQuery=this.value; renderApp();" placeholder="${t("searchPlaceholder")}" class="flex-1 min-w-[180px] px-4 py-3 rounded-2xl bg-white border border-slate-200 text-xs" />
        <button type="button" onclick="openBarcodeScannerModal('auto')" class="px-3.5 py-3 rounded-2xl bg-slate-900 text-white font-bold text-xs shrink-0 flex items-center gap-1.5"><i data-lucide="scan-barcode" class="w-4 h-4"></i><span>${ui("مسح باركود", "Scan")}</span></button>
        ${canManageInv ? `
          <button type="button" onclick="openQuickStocktakeModal()" class="px-3 py-3 rounded-2xl bg-amber-500 text-white font-bold text-xs shrink-0">${ui("جرد سريع", "Stocktake")}</button>
          <button type="button" onclick="openRestockListModal()" class="px-3 py-3 rounded-2xl bg-emerald-600 text-white font-bold text-xs shrink-0">${ui("توريد", "Restock")}</button>
          <button type="button" onclick="openProductModal()" class="px-4 py-3 rounded-2xl bg-indigo-600 text-white font-bold text-xs shrink-0">+ ${t("addItem")}</button>
        ` : ""}
      </div>
      <div class="space-y-2.5">
        ${items.length === 0 ? `<div class="bg-white rounded-3xl p-8 text-center text-xs text-slate-400">${t("noData")}</div>` : items.map(item => {
          const code = item.barcode || item.sku || "";
          const isOpen = state.expandedInventoryId === item.id;
          return `
            <div class="bg-white rounded-2xl border ${isOpen ? "border-indigo-300 shadow-md" : "border-slate-100 shadow-sm"} overflow-hidden transition">
              <button type="button" onclick="toggleInventoryMenu('${item.id}')" class="w-full p-4 flex items-start justify-between text-start hover:bg-slate-50/70 transition">
                <div>
                  <div class="flex items-center gap-1.5"><h3 class="font-bold text-sm text-slate-900">${escapeAttr(item.name)}</h3><i data-lucide="${isOpen ? "chevron-up" : "chevron-down"}" class="w-4 h-4 text-slate-400"></i></div>
                  ${code ? `<p class="text-[11px] font-mono text-slate-400 mt-0.5">${ui("باركود", "Barcode")}: ${escapeAttr(code)}</p>` : ""}
                </div>
                <div class="text-end"><span class="text-lg font-extrabold text-slate-900">${item.qty || 0}</span><span class="block text-[11px] font-bold text-indigo-600">${formatMoney(item.sellPrice || item.cost || 0)}</span></div>
              </button>
              ${isOpen ? `
                <div class="px-4 pb-4 pt-2.5 border-t border-slate-100 bg-slate-50/70 space-y-2">
                  <div class="grid grid-cols-2 gap-2">
                    ${canManageInv ? `<button type="button" onclick="openStockAdjustModal('${item.id}', 'in')" class="py-2.5 px-3 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="plus" class="w-4 h-4"></i><span>${t("stockIn")}</span></button>` : ""}
                    <button type="button" onclick="openStockAdjustModal('${item.id}', 'out')" class="${canManageInv ? "" : "col-span-2"} py-2.5 px-3 rounded-xl bg-amber-500 text-white font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="minus" class="w-4 h-4"></i><span>${t("stockOut")}</span></button>
                  </div>
                  ${canManageInv ? `
                    <div class="grid grid-cols-2 gap-2">
                      <button type="button" onclick="openEditProductModal('${item.id}')" class="py-2.5 px-3 rounded-xl bg-white border border-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-100"><i data-lucide="pencil" class="w-3.5 h-3.5"></i><span>${ui("تعديل الصنف", "Edit")}</span></button>
                      <button type="button" onclick="confirmDeleteProduct('${item.id}')" class="py-2.5 px-3 rounded-xl bg-rose-50 text-rose-600 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-rose-100"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i><span>${t("deleteTask")}</span></button>
                    </div>
                  ` : ""}
                </div>
              ` : ""}
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function registerWindowHandlers() {
    window.openBarcodeScannerModal = async function(mode = "auto") {
      const canManageInv = can("canManageInventory");
      openModal(ui("مسح الباركود بالكاميرا", "Barcode Scanner"), `
        <div class="space-y-3">
          <div class="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-2xl text-xs font-bold">
            <button type="button" onclick="openBarcodeScannerModal('auto')" class="py-2 rounded-xl ${mode === "auto" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600"}">${ui("تلقائي", "Auto")}</button>
            <button type="button" onclick="openBarcodeScannerModal('in')" class="py-2 rounded-xl ${mode === "in" ? "bg-white text-emerald-700 shadow-sm" : "text-slate-600"}">${ui("إدخال (+)", "In (+)")}</button>
            ${canManageInv ? `<button type="button" onclick="openBarcodeScannerModal('delete')" class="py-2 rounded-xl ${mode === "delete" ? "bg-white text-rose-700 shadow-sm" : "text-slate-600"}">${ui("حذف صنف", "Delete")}</button>` : `<button type="button" onclick="openBarcodeScannerModal('out')" class="py-2 rounded-xl ${mode === "out" ? "bg-white text-amber-700 shadow-sm" : "text-slate-600"}">${ui("صرف (-)", "Out (-)")}</button>`}
          </div>
          <div class="relative rounded-2xl overflow-hidden bg-slate-950 aspect-video flex items-center justify-center">
            <video id="barcode-video" autoplay playsinline muted class="w-full h-full object-cover"></video>
            <div class="pointer-events-none absolute inset-x-8 h-0.5 bg-emerald-400/80 shadow-[0_0_12px_#34d399]"></div>
          </div>
          <form onsubmit="handleManualBarcodeSubmit(event, '${mode}')" class="flex gap-2">
            <input type="text" id="manual-barcode-input" placeholder="${ui("أو اكتب الباركود يدوياً...", "Or enter barcode manually...")}" class="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono" dir="ltr" />
            <button type="submit" class="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold">${ui("تنفيذ", "Go")}</button>
          </form>
          <p id="barcode-status-msg" class="text-[11px] text-slate-500 text-center">${ui("وجّه الكاميرا نحو الباركود...", "Point camera at barcode...")}</p>
        </div>
      `);
      await startBarcodeCamera(mode);
    };

    window.handleManualBarcodeSubmit = async function(e, mode) {
      e.preventDefault();
      const code = document.getElementById("manual-barcode-input")?.value?.trim();
      if (!code) return;
      stopBarcodeScanner();
      await handleScannedBarcode(code, mode);
    };

    window.confirmDeleteByBarcode = async function(itemId, code) {
      const item = state.inventory?.[itemId];
      setLoading(true);
      try {
        await withTimeout(remove(ref(db, `commercial_stores/${state.storeId}/inventory/${itemId}`)));
        if (state.expandedInventoryId === itemId) state.expandedInventoryId = null;
        await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "delete_barcode", itemName: item?.name || code, user: state.profile?.name || "", note: `barcode ${code}`, ts: Date.now() }));
        await writeAuditLog("inventory_delete_barcode", item?.name || code, code);
        closeModal(); showToast(t("deletedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.toggleInventoryMenu = function(itemId) {
      state.expandedInventoryId = state.expandedInventoryId === itemId ? null : itemId;
      renderApp();
    };

    window.openQuickStocktakeModal = function() {
      if (!can("canManageInventory")) return;
      const entries = Object.entries(state.inventory || {});
      openModal(ui("الجرد السريع (Quick Stocktake)", "Quick Stocktake"), `
        <form onsubmit="applyQuickStocktake(event)" class="space-y-3 text-xs">
          <div class="max-h-72 overflow-y-auto space-y-2">
            ${entries.map(([id, item]) => `
              <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div class="min-w-0"><p class="font-bold text-slate-900 truncate">${escapeAttr(item.name)}</p><p class="text-[10px] font-mono text-slate-500">${ui("الحالي", "Current")}: ${item.qty || 0}</p></div>
                <input type="number" min="0" data-stocktake-id="${id}" value="${item.qty || 0}" class="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-center" dir="ltr" />
              </div>
            `).join("") || `<p class="text-center text-slate-400 py-4">${t("noData")}</p>`}
          </div>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-extrabold text-sm">${ui("اعتماد الجرد وتحديث المخزون", "Apply Stocktake")}</button>
        </form>
      `);
    };

    window.applyQuickStocktake = async function(e) {
      e.preventDefault();
      if (!can("canManageInventory")) return;
      const inputs = Array.from(document.querySelectorAll("[data-stocktake-id]"));
      const diffs = [];
      setLoading(true);
      try {
        for (const inp of inputs) {
          const id = inp.getAttribute("data-stocktake-id");
          const item = state.inventory?.[id]; if (!item) continue;
          const actualQty = Math.max(0, Number(inp.value || 0));
          const oldQty = Number(item.qty || 0);
          if (actualQty !== oldQty) {
            const diff = actualQty - oldQty;
            diffs.push(`${item.name} (${diff > 0 ? "+" : ""}${diff})`);
            await update(ref(db, `commercial_stores/${state.storeId}/inventory/${id}`), { qty: actualQty, updatedAt: Date.now() });
            notifyLowStock(item, actualQty);
            await push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "stocktake", itemName: item.name, delta: diff, user: state.profile?.name || "", note: `${oldQty} -> ${actualQty}`, ts: Date.now() });
          }
        }
        if (diffs.length > 0) await writeAuditLog("stocktake", "inventory", diffs.slice(0, 10).join(", "));
        closeModal(); showToast(diffs.length ? ui(`تم اعتماد الجرد (${diffs.length} صنف متغير)`, `Stocktake applied (${diffs.length} items)`) : ui("لا توجد فروقات في الجرد", "No stock differences"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openRestockListModal = function() {
      const lowItems = Object.entries(state.inventory || {}).map(([id, v]) => ({ id, ...v })).filter(i => Number(i.qty || 0) <= Number(i.minStock ?? 5));
      openModal(`${ui("قائمة التوريد", "Restock List")} (${lowItems.length})`, `
        <div class="space-y-3 text-xs">
          ${lowItems.length === 0 ? `<p class="text-center text-slate-400 py-4">${ui("جميع الأصناف فوق الحد الأدنى", "All items above minimum stock")}</p>` : `
            <div class="space-y-1.5 max-h-64 overflow-y-auto">${lowItems.map(i => `<div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex justify-between items-center"><span class="font-bold text-slate-900">${escapeAttr(i.name)} (${i.qty || 0})</span><span class="font-mono font-bold text-amber-800">+${Math.max(10, Number(i.minStock ?? 5) * 2 - Number(i.qty || 0))}</span></div>`).join("")}</div>
            <button type="button" onclick="exportRestockCSV()" class="w-full py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm">${ui("تنزيل قائمة التوريد CSV", "Export Restock CSV")}</button>
          `}
        </div>
      `);
    };

    window.exportRestockCSV = async function() {
      const lowItems = Object.values(state.inventory || {}).filter(i => Number(i.qty || 0) <= Number(i.minStock ?? 5));
      const headers = ["Name", "Barcode", "Current Qty", "Min Stock", "Suggested Order"];
      const rows = lowItems.map(i => [i.name || "", i.barcode || i.sku || "", i.qty || 0, i.minStock ?? 5, Math.max(10, Number(i.minStock ?? 5) * 2 - Number(i.qty || 0))].map(escapeCsvCell).join(","));
      const csv = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\n");
      try {
        if (!await saveFile(new Blob([csv], { type: "text/csv;charset=utf-8;" }), `restock_${state.storeId}_${new Date().toISOString().slice(0, 10)}.csv`)) return;
      } catch (err) { return showToast(formatErr(err), "error"); }
      showToast(t("savedToast"), "success");
    };

    window.openProductModal = function(prefillBarcode = "") {
      if (!can("canManageInventory")) return showToast(t("noPermission"), "error");
      openModal(t("addItem"), `
        <form onsubmit="saveProduct(event)" class="space-y-3">
          ${ctx.isStoreOwner() && Object.keys(state.branches || {}).length ? `<label class="block text-[11px] font-bold text-slate-600"><span class="block mb-1">${ui("الفرع", "Branch")}</span><select id="prod-branch" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold">${ctx.getBranchOptionsHtml(ctx.viewBranch() === "all" ? "" : ctx.viewBranch(), false, ctx.isArLang())}</select></label>` : ""}
          <input type="text" id="prod-name" required placeholder="${ui("اسم الصنف", "Item name")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <div class="grid grid-cols-2 gap-2.5">
            <input type="text" id="prod-sku" value="${escapeAttr(prefillBarcode)}" placeholder="${ui("باركود (اختياري)", "Barcode (optional)")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" />
            <input type="text" id="prod-cat" placeholder="${ui("القسم", "Category")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          </div>
          <div class="grid grid-cols-3 gap-2">
            <label class="flex flex-col justify-end text-[11px] font-bold text-slate-600"><span class="mb-1">${ui("الكمية", "Quantity")}</span><input type="number" id="prod-qty" required min="0" placeholder="0" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></label>
            <label class="flex flex-col justify-end text-[11px] font-bold text-slate-600"><span class="mb-1">${ui("سعر التكلفة", "Cost price")}</span><input type="number" step="0.01" id="prod-cost" min="0" placeholder="0" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></label>
            <label class="flex flex-col justify-end text-[11px] font-bold text-slate-600"><span class="mb-1">${ui("سعر البيع", "Selling price")}</span><input type="number" step="0.01" id="prod-sell" min="0" placeholder="0" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></label>
          </div>
          <label class="block text-[11px] font-bold text-slate-600"><span class="block mb-1">${ui("نبّهني لما توصل الكمية", "Alert me when quantity reaches")}</span><input type="number" min="0" id="prod-min" value="5" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></label>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">${t("saveBtn")}</button>
        </form>
      `);
    };

    window.saveProduct = async function(e) {
      e.preventDefault();
      if (!can("canManageInventory")) return;
      const skuOrBarcode = (document.getElementById("prod-sku")?.value || "").trim();
      setLoading(true);
      try {
        await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/inventory`), {
          name: document.getElementById("prod-name").value.trim(), sku: skuOrBarcode, barcode: skuOrBarcode,
          category: document.getElementById("prod-cat").value.trim() || "General",
          qty: Number(document.getElementById("prod-qty").value || 0), cost: Number(document.getElementById("prod-cost").value || 0),
          sellPrice: Number(document.getElementById("prod-sell").value || 0), minStock: Math.max(0, Number(document.getElementById("prod-min").value || 0)), updatedAt: Date.now(),
          branchId: document.getElementById("prod-branch")?.value ?? (ctx.viewBranch() === "all" ? "" : ctx.viewBranch())
        }));
        closeModal(); showToast(t("savedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.openEditProductModal = function(itemId) {
      if (!can("canManageInventory")) return;
      const item = state.inventory?.[itemId]; if (!item) return;
      openModal(ui("تعديل الصنف", "Edit Item"), `
        <form onsubmit="saveProductEdit(event, '${itemId}')" class="space-y-3">
          ${ctx.isStoreOwner() && Object.keys(state.branches || {}).length ? `<label class="block text-[11px] font-bold text-slate-600"><span class="block mb-1">${ui("الفرع", "Branch")}</span><select id="edit-prod-branch" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold">${ctx.getBranchOptionsHtml(item.branchId || "", false, ctx.isArLang())}</select></label>` : ""}
          <input type="text" id="edit-prod-name" value="${escapeAttr(item.name || "")}" required class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <div class="grid grid-cols-2 gap-2.5">
            <input type="text" id="edit-prod-sku" value="${escapeAttr(item.barcode || item.sku || "")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono" />
            <input type="text" id="edit-prod-cat" value="${escapeAttr(item.category || "General")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          </div>
          <div class="grid grid-cols-3 gap-2">
            <label class="flex flex-col justify-end text-[11px] font-bold text-slate-600"><span class="mb-1">${ui("الكمية", "Quantity")}</span><input type="number" id="edit-prod-qty" required min="0" value="${item.qty || 0}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></label>
            <label class="flex flex-col justify-end text-[11px] font-bold text-slate-600"><span class="mb-1">${ui("سعر التكلفة", "Cost price")}</span><input type="number" step="0.01" id="edit-prod-cost" required min="0" value="${item.cost || 0}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></label>
            <label class="flex flex-col justify-end text-[11px] font-bold text-slate-600"><span class="mb-1">${ui("سعر البيع", "Selling price")}</span><input type="number" step="0.01" id="edit-prod-sell" required min="0" value="${item.sellPrice || 0}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></label>
          </div>
          <label class="block text-[11px] font-bold text-slate-600"><span class="block mb-1">${ui("نبّهني لما توصل الكمية", "Alert me when quantity reaches")}</span><input type="number" min="0" id="edit-prod-min" value="${item.minStock ?? 5}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></label>
          <button type="submit" class="w-full py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm">${t("saveBtn")}</button>
        </form>
      `);
    };

    window.saveProductEdit = async function(e, itemId) {
      e.preventDefault();
      if (!can("canManageInventory")) return;
      const name = document.getElementById("edit-prod-name").value.trim();
      const skuOrBarcode = (document.getElementById("edit-prod-sku")?.value || "").trim();
      const qty = Number(document.getElementById("edit-prod-qty").value || 0);
      const before = { ...(state.inventory?.[itemId] || {}), name, minStock: Math.max(0, Number(document.getElementById("edit-prod-min").value || 0)) };
      setLoading(true);
      try {
        await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/inventory/${itemId}`), {
          name, sku: skuOrBarcode, barcode: skuOrBarcode, category: document.getElementById("edit-prod-cat").value.trim() || "General",
          qty, minStock: Math.max(0, Number(document.getElementById("edit-prod-min").value || 0)), cost: Number(document.getElementById("edit-prod-cost").value || 0), sellPrice: Number(document.getElementById("edit-prod-sell").value || 0), updatedAt: Date.now(),
          ...(document.getElementById("edit-prod-branch") ? { branchId: document.getElementById("edit-prod-branch").value } : {})
        }));
        notifyLowStock(before, qty);
        await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), { type: "edit_item", itemName: name, user: state.profile?.name || "", note: `qty=${qty}`, ts: Date.now() }));
        closeModal(); showToast(t("savedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.confirmDeleteProduct = function(itemId) {
      if (!can("canManageInventory")) return;
      const item = state.inventory?.[itemId]; if (!item) return;
      openModal(ui("تأكيد حذف الصنف", "Confirm Delete"), `<div class="space-y-3 text-xs"><p class="text-slate-700">${ui("هل تريد حذف الصنف", "Delete")} <b>${escapeAttr(item.name)}</b>؟</p><div class="flex gap-2"><button type="button" onclick="deleteProduct('${itemId}'); closeModal();" class="flex-1 py-3 rounded-2xl bg-rose-600 text-white font-bold">${ui("حذف نهائي", "Delete")}</button><button type="button" onclick="closeModal()" class="px-4 py-3 rounded-2xl bg-slate-100 text-slate-700 font-bold">${t("cancelBtn")}</button></div></div>`);
    };

    window.openStockAdjustModal = function(itemId, type) {
      const item = state.inventory[itemId]; if (!item) return;
      openModal(`${type === "in" ? t("stockIn") : t("stockOut")} — ${escapeAttr(item.name)}`, `<form onsubmit="submitStockAdjust(event, '${itemId}', '${type}')" class="space-y-3"><input type="number" id="adj-qty" required min="1" value="1" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><input type="text" id="adj-note" placeholder="${ui("ملاحظة", "Note")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /><button type="submit" class="w-full py-3 rounded-2xl ${type === "in" ? "bg-emerald-600" : "bg-amber-600"} text-white font-bold text-sm">${ui("تأكيد", "Confirm")}</button></form>`);
    };

    window.submitStockAdjust = async function(e, itemId, type) {
      e.preventDefault();
      const item = state.inventory[itemId];
      const delta = Number(document.getElementById("adj-qty").value || 0);
      setLoading(true);
      try {
        if (can("canManageInventory")) {
          const nextQty = type === "in" ? Number(item.qty || 0) + delta : Math.max(0, Number(item.qty || 0) - delta);
          const before = { ...item };
          await withTimeout(update(ref(db, `commercial_stores/${state.storeId}/inventory/${itemId}`), { qty: nextQty, updatedAt: Date.now() }));
          notifyLowStock(before, nextQty);
        }
        await withTimeout(push(ref(db, `commercial_stores/${state.storeId}/logs`), { type, itemName: item.name, delta, user: state.profile.name, note: document.getElementById("adj-note").value.trim(), ts: Date.now() }));
        closeModal(); showToast(t("savedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };

    window.deleteProduct = async function(itemId) {
      if (!can("canManageInventory")) return;
      setLoading(true);
      try {
        await withTimeout(remove(ref(db, `commercial_stores/${state.storeId}/inventory/${itemId}`)));
        if (state.expandedInventoryId === itemId) state.expandedInventoryId = null;
        showToast(t("deletedToast"), "success");
      } catch (err) { showToast(formatErr(err), "error"); } finally { setLoading(false); }
    };
  }

  return { renderInventorySection, registerWindowHandlers };
}
