import { state } from "../config.js";
import { db, ref, push, set, update, onValue } from "../firebase-core.js";
import { showToast, escapeHtml, toDateKey } from "../utils.js";

const TICKETS_PATH = "platform_support_tickets";

export const SUPPORT_CATEGORIES = [
  { id: "bug", labelAr: "عطل أو خطأ في النظام", labelEn: "Bug / System Error" },
  { id: "billing", labelAr: "الاشتراكات والفوترة", labelEn: "Billing & Subscriptions" },
  { id: "permissions", labelAr: "الصلاحيات والدخول", labelEn: "Access & Permissions" },
  { id: "feature", labelAr: "اقتراح ميزة", labelEn: "Feature Request" },
  { id: "other", labelAr: "استفسار عام", labelEn: "General Inquiry" },
];

function getActiveStoreName() {
  const store = state.stores?.[state.storeId];
  if (!store) return "";
  if (typeof store === "string") return store;
  return store.name || store.title || "";
}

export async function submitSupportTicket({ category = "bug", subject, message }) {
  if (!state.user) {
    showToast(state.lang === "en" ? "Please sign in first." : "سجّل الدخول أولاً لإرسال طلب الدعم.");
    return false;
  }

  const cleanSubject = String(subject || "").trim();
  const cleanMessage = String(message || "").trim();

  if (!cleanSubject || !cleanMessage) {
    showToast(state.lang === "en" ? "Enter a subject and description." : "أدخل عنوان المشكلة والتفاصيل.");
    return false;
  }

  const ticketRef = push(ref(db, TICKETS_PATH));
  const payload = {
    ticketId: ticketRef.key,
    uid: state.user.uid,
    email: state.user.email || "",
    displayName: state.profile?.name || state.user.displayName || "",
    storeId: state.storeId || "",
    storeName: getActiveStoreName(),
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
    showToast(state.lang === "en" ? "Support ticket submitted." : "تم إرسال تذكرة الدعم بنجاح.");
    return true;
  } catch (err) {
    showToast(err?.message || (state.lang === "en" ? "Failed to send ticket." : "تعذر إرسال التذكرة."));
    return false;
  }
}

export function subscribeSupportTickets(onData) {
  const ticketsRef = ref(db, TICKETS_PATH);
  const unsub = onValue(ticketsRef, (snap) => {
    const raw = snap.val() || {};
    const list = Object.entries(raw)
      .map(([id, item]) => ({ id, ...item }))
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    onData(list);
  });
  state.unsubscribers.push(unsub);
  return unsub;
}

export async function updateSupportTicketStatus(ticketId, status, adminReply = "") {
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
    showToast(state.lang === "en" ? "Ticket updated." : "تم تحديث حالة التذكرة.");
    return true;
  } catch (err) {
    showToast(err?.message || (state.lang === "en" ? "Update failed." : "فشل تحديث التذكرة."));
    return false;
  }
}

export function renderSupportTicketFormHtml(lang = state.lang) {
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

export function renderSupportTicketsTableHtml(tickets = [], filterStatus = "all", lang = state.lang) {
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
