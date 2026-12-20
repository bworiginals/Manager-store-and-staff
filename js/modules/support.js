import { ref, push, set, update, onValue } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db } from "../firebase.js";

const TICKETS_PATH = "platform_support_tickets";

export const SUPPORT_CATEGORIES = [
  { id: "bug", labelAr: "عطل أو خطأ في النظام", labelEn: "Bug / System Error" },
  { id: "billing", labelAr: "الاشتراكات والفوترة", labelEn: "Billing & Subscriptions" },
  { id: "permissions", labelAr: "الصلاحيات والدخول", labelEn: "Access & Permissions" },
  { id: "feature", labelAr: "اقتراح ميزة", labelEn: "Feature Request" },
  { id: "other", labelAr: "استفسار عام", labelEn: "General Inquiry" },
];

function escapeHtml(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function toDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getCurrentState() {
  return window.state || {};
}

function notifyToast(msg, type = "info") {
  if (typeof window.showToast === "function") {
    window.showToast(msg, type);
  }
}

function getActiveStoreName(state) {
  if (state.meta?.storeName) return state.meta.storeName;
  const store = state.stores?.[state.storeId];
  if (!store) return "";
  if (typeof store === "string") return store;
  return store.name || store.title || "";
}

export async function submitSupportTicket({ category = "bug", subject, message, user = null }) {
  const state = getCurrentState();
  const lang = state.lang || "ar";
  const activeUser = user || state.user || window.auth?.currentUser;

  if (!activeUser) {
    notifyToast(lang === "en" ? "Please sign in first." : "سجّل الدخول أولاً لإرسال طلب الدعم.", "error");
    return false;
  }

  const cleanSubject = String(subject || "").trim();
  const cleanMessage = String(message || "").trim();

  if (!cleanSubject || !cleanMessage) {
    notifyToast(lang === "en" ? "Enter a subject and description." : "أدخل عنوان المشكلة والتفاصيل.", "error");
    return false;
  }

  const ticketRef = push(ref(db, TICKETS_PATH));
  const payload = {
    ticketId: ticketRef.key,
    uid: activeUser.uid,
    email: activeUser.email || "",
    displayName: state.profile?.name || activeUser.displayName || "",
    storeId: state.storeId || "",
    storeName: getActiveStoreName(state),
    plan: state.meta?.plan || "",
    category,
    subject: cleanSubject,
    message: cleanMessage,
    status: "open",
    adminReply: "",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
  };

  try {
    await set(ticketRef, payload);
    notifyToast(lang === "en" ? "Support ticket submitted." : "تم إرسال تذكرة الدعم بنجاح.", "success");
    return true;
  } catch (err) {
    notifyToast(
      err?.message || (lang === "en" ? "Failed to send ticket." : "تعذر إرسال التذكرة."),
      "error"
    );
    return false;
  }
}

export function subscribeSupportTickets(onData) {
  const state = getCurrentState();
  const ticketsRef = ref(db, TICKETS_PATH);
  const unsub = onValue(ticketsRef, (snap) => {
    const raw = snap.val() || {};
    const list = Object.entries(raw)
      .map(([id, item]) => ({ id, ...item }))
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    onData(list);
  });
  if (Array.isArray(state.unsubscribers)) {
    state.unsubscribers.push(unsub);
  }
  return unsub;
}

export async function updateSupportTicketStatus(ticketId, status, adminReply = "") {
  const lang = getCurrentState().lang || "ar";
  if (!ticketId) return false;
  const updates = {
    status,
    updatedAt: Date.now(),
  };
  if (typeof adminReply === "string") {
    updates.adminReply = adminReply.trim();
  }

  try {
    await update(ref(db, `${TICKETS_PATH}/${ticketId}`), updates);
    notifyToast(lang === "en" ? "Ticket updated." : "تم تحديث حالة التذكرة.", "success");
    return true;
  } catch (err) {
    notifyToast(lang === "en" ? "Update failed." : "فشل تحديث التذكرة.", "error");
    return false;
  }
}

export function renderSupportTicketFormHtml(lang = getCurrentState().lang || "ar") {
  const isEn = lang === "en";
  const options = SUPPORT_CATEGORIES.map(
    (c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(isEn ? c.labelEn : c.labelAr)}</option>`
  ).join("");

  return `
    <form id="support-ticket-form" class="stack gap-12">
      <label class="field">
        <span>${isEn ? "Category" : "نوع المشكلة"}</span>
        <select id="ticket-category" required>${options}</select>
      </label>
      <label class="field">
        <span>${isEn ? "Subject" : "عنوان المشكلة"}</span>
        <input type="text" id="ticket-subject" maxlength="140" required placeholder="${
          isEn ? "Short summary" : "ملخص قصير للمشكلة"
        }" />
      </label>
      <label class="field">
        <span>${isEn ? "Details" : "تفاصيل المشكلة"}</span>
        <textarea id="ticket-message" rows="4" maxlength="2000" required placeholder="${
          isEn ? "Steps to reproduce, store name, error text..." : "خطوات حدوث المشكلة، اسم المتجر، أو نص الخطأ..."
        }"></textarea>
      </label>
      <button type="submit" class="btn btn-primary full">${
        isEn ? "Submit Ticket" : "إرسال التذكرة"
      }</button>
    </form>
  `;
}

export function renderSupportTicketsTableHtml(tickets = [], filterStatus = "all", lang = getCurrentState().lang || "ar") {
  const isEn = lang === "en";
  const filtered =
    filterStatus === "all" ? tickets : tickets.filter((t) => (t.status || "open") === filterStatus);

  if (!filtered.length) {
    return `<p class="muted small">${isEn ? "No support tickets found." : "لا توجد تذاكر دعم مطابقة."}</p>`;
  }

  const rows = filtered
    .map((tk) => {
      const dateStr = tk.createdAt ? toDateKey(new Date(Number(tk.createdAt))) : "-";
      const statusVal = tk.status || "open";
      const statusLabel =
        statusVal === "resolved"
          ? isEn ? "Resolved" : "محلولة"
          : isEn ? "Open" : "مفتوحة";

      return `
        <tr>
          <td>${escapeHtml(dateStr)}</td>
          <td>${escapeHtml(tk.storeName || tk.storeId || "-")}</td>
          <td>${escapeHtml(tk.email || tk.uid || "-")}</td>
          <td>${escapeHtml(tk.category || "-")}</td>
          <td>
            <div><strong>${escapeHtml(tk.subject || "")}</strong></div>
            <div class="muted small">${escapeHtml(tk.message || "")}</div>
            ${
              tk.adminReply
                ? `<div class="small" style="margin-top:4px;">${isEn ? "Reply:" : "الرد:"} ${escapeHtml(tk.adminReply)}</div>`
                : ""
            }
          </td>
          <td>${escapeHtml(statusLabel)}</td>
          <td>
            <button type="button" class="btn" data-ticket-resolve="${escapeHtml(tk.id)}">
              ${statusVal === "resolved" ? (isEn ? "Reopen" : "إعادة فتح") : (isEn ? "Resolve" : "إغلاق")}
            </button>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>${isEn ? "Date" : "التاريخ"}</th>
            <th>${isEn ? "Store" : "المتجر"}</th>
            <th>${isEn ? "Subscriber" : "المشترك"}</th>
            <th>${isEn ? "Type" : "النوع"}</th>
            <th>${isEn ? "Ticket" : "التذكرة"}</th>
            <th>${isEn ? "Status" : "الحالة"}</th>
            <th>${isEn ? "Action" : "إجراء"}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}
