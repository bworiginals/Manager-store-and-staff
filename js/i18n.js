import { CURRENCIES } from "./firebase.js";

export const I18N = {
  ar: {
    appName: "المدير", appSub: "إدارة المتاجر والموظفين", iconChar: "م",
    saasBadge: "منصة سحابية متعددة المتاجر", welcomeTitle: "مرحباً بك في المدير",
    welcomeSubtitle: "أدر مخزونك، ورديات موظفيك، ومهامك اليومية من مكان واحد",
    loginTab: "تسجيل الدخول", createStoreTab: "إنشاء متجر جديد",
    storeIdLabel: "رمز المتجر (Store ID)", emailLabel: "البريد الإلكتروني",
    passwordLabel: "كلمة المرور", loginBtn: "دخول إلى المتجر",
    storeNameLabel: "اسم المتجر / الشركة", ownerNameLabel: "اسم المدير",
    currencyLabel: "العملة", createStoreBtn: "إنشاء متجر وبدء التجربة (14 يوم)",
    privacyPolicy: "سياسة الخصوصية", termsOfUse: "شروط الاستخدام",
    ownerRole: "مدير المتجر", managerAccessRole: "صلاحية مدير", staffRole: "موظف",
    jobTitleLabel: "المسمى الوظيفي", jobTitlePlaceholder: "مثال: مدير، مسؤول، كاشير...",
    navOverview: "الرئيسية", navInventory: "المخزون", navLogs: "الحركات",
    navSubscriptions: "الاشتراكات", logoutBtn: "تسجيل الخروج",
    navTimesheets: "التايم شيت", navStaff: "الموظفون", navSettings: "الإعدادات", navShift: "دوامي", navTasks: "مهامي",
    myInfo: "معلوماتي", contactUs: "تواصل معنا",
    staffTasksHeading: "مهام الموظفين", assignedToPrefix: "مهمة مسندة لـ",
    totalSkus: "إجمالي الأصناف", stockValue: "قيمة المخزون", activeStaff: "على رأس العمل",
    pendingTasks: "مهام غير منجزة", addItem: "إضافة صنف جديد",
    searchPlaceholder: "بحث بالاسم أو الباركود...", stockIn: "إدخال (+)", stockOut: "صرف / بيع (-)",
    lowStock: "مخزون منخفض", inStock: "متوفر", addStaff: "إضافة موظف", assignTask: "إسناد مهمة",
    onShift: "في الوردية", onBreak: "في استراحة", offShift: "خارج الدوام",
    trialActive: "الفترة التجريبية نشطة", deleteAccount: "حذف الحساب نهائياً",
    timeoutError: "انتهت مهلة الاتصال بالخادم (25 ثانية).", copiedStoreId: "تم نسخ رمز المتجر!",
    noData: "لا توجد بيانات حالياً", markDone: "تأكيد الإنجاز", undoDone: "إعادة فتح",
    assignedToAll: "جميع الموظفين", completedByLabel: "أنجزها",
    notDoneBadge: "غير منجزة", doneBadge: "منجزة", editTask: "تعديل", deleteTask: "حذف"
  },
  en: {
    appName: "Manager - Store & Staff", appSub: "Inventory, Shifts & Team Ops", iconChar: "M",
    saasBadge: "Multi-Tenant Cloud SaaS", welcomeTitle: "Welcome to Manager",
    welcomeSubtitle: "Control your inventory, staff shifts, and daily tasks in one place",
    loginTab: "Sign In", createStoreTab: "Create New Store",
    storeIdLabel: "Store ID", emailLabel: "Email Address", passwordLabel: "Password",
    loginBtn: "Enter Workspace", storeNameLabel: "Store / Business Name",
    ownerNameLabel: "Manager Name", currencyLabel: "Currency",
    createStoreBtn: "Create Store & Start 14-Day Trial", privacyPolicy: "Privacy Policy",
    termsOfUse: "Terms of Use", ownerRole: "Owner", managerAccessRole: "Manager Access", staffRole: "Staff",
    jobTitleLabel: "Job Title", jobTitlePlaceholder: "e.g. Manager, Supervisor, Cashier...",
    navOverview: "Home", navInventory: "Stock", navLogs: "Logs",
    navSubscriptions: "Subscriptions", logoutBtn: "Logout",
    navTimesheets: "Timesheets", navStaff: "Staff", navSettings: "Settings", navShift: "My Shift", navTasks: "Tasks",
    myInfo: "My Info", contactUs: "Contact Us",
    staffTasksHeading: "Staff Tasks", assignedToPrefix: "Assigned to",
    totalSkus: "Total SKUs", stockValue: "Stock Value", activeStaff: "Active Staff",
    pendingTasks: "Pending Tasks", addItem: "Add Product",
    searchPlaceholder: "Search name or barcode...", stockIn: "Stock In (+)", stockOut: "Stock Out (-)",
    lowStock: "Low Stock", inStock: "In Stock", addStaff: "Add Staff Member", assignTask: "Assign Task",
    onShift: "On Shift", onBreak: "On Break", offShift: "Off Shift",
    trialActive: "Free Trial Active", deleteAccount: "Delete Account Permanently",
    timeoutError: "Connection timed out (25s).", copiedStoreId: "Store ID copied!", noData: "No records yet",
    markDone: "Confirm Done", undoDone: "Reopen",
    assignedToAll: "All Staff", completedByLabel: "Completed by",
    notDoneBadge: "Not Done", doneBadge: "Done", editTask: "Edit", deleteTask: "Delete"
  },
  tr: {
    appName: "Manager - Mağaza ve Personel", appSub: "Stok, Vardiya ve Ekip Yönetimi", iconChar: "M",
    saasBadge: "Çoklu Mağaza Bulut SaaS", welcomeTitle: "Manager'a Hoş Geldiniz",
    welcomeSubtitle: "Stoklarınızı, personel vardiyalarınızı ve günlük görevlerinizi tek yerden yönetin",
    loginTab: "Giriş Yap", createStoreTab: "Yeni Mağaza Oluştur",
    storeIdLabel: "Mağaza Kodu (Store ID)", emailLabel: "E-posta Adresi", passwordLabel: "Şifre",
    loginBtn: "Çalışma Alanına Gir", storeNameLabel: "Mağaza / İşletme Adı",
    ownerNameLabel: "Yönetici Adı", currencyLabel: "Para Birimi",
    createStoreBtn: "Mağaza Oluştur ve 14 Günlük Denemeyi Başlat", privacyPolicy: "Gizlilik Politikası",
    termsOfUse: "Kullanım Koşulları", ownerRole: "Sahip", managerAccessRole: "Yönetici Erişimi", staffRole: "Personel",
    jobTitleLabel: "Unvan", jobTitlePlaceholder: "örn. Müdür, Sorumlu, Kasiyer...",
    navOverview: "Ana Sayfa", navInventory: "Stok", navLogs: "Kayıtlar",
    navSubscriptions: "Abonelikler", logoutBtn: "Çıkış Yap",
    navTimesheets: "Puantaj", navStaff: "Personel", navSettings: "Ayarlar", navShift: "Vardiyam", navTasks: "Görevler",
    myInfo: "Bilgilerim", contactUs: "Bize Ulaşın",
    staffTasksHeading: "Personel Görevleri", assignedToPrefix: "Atanan kişi",
    totalSkus: "Toplam Ürün", stockValue: "Stok Değeri", activeStaff: "Aktif Personel",
    pendingTasks: "Bekleyen Görevler", addItem: "Ürün Ekle",
    searchPlaceholder: "İsim veya barkod ara...", stockIn: "Giriş (+)", stockOut: "Çıkış (-)",
    lowStock: "Düşük Stok", inStock: "Stokta", addStaff: "Personel Ekle", assignTask: "Görev Ata",
    onShift: "Vardiyada", onBreak: "Molada", offShift: "Mesai Dışı",
    trialActive: "Ücretsiz Deneme Aktif", deleteAccount: "Hesabı Kalıcı Olarak Sil",
    timeoutError: "Bağlantı zaman aşımına uğradı (25sn).", copiedStoreId: "Mağaza kodu kopyalandı!", noData: "Henüz kayıt yok",
    markDone: "Tamamlandı", undoDone: "Yeniden Aç",
    assignedToAll: "Tüm Personel", completedByLabel: "Tamamlayan",
    notDoneBadge: "Yapılmadı", doneBadge: "Tamamlandı", editTask: "Düzenle", deleteTask: "Sil"
  },
  es: {
    appName: "Manager - Tienda y Personal", appSub: "Inventario, Turnos y Equipo", iconChar: "M",
    saasBadge: "SaaS en la Nube Multitienda", welcomeTitle: "Bienvenido a Manager",
    welcomeSubtitle: "Controla tu inventario, turnos del personal y tareas diarias en un solo lugar",
    loginTab: "Iniciar Sesión", createStoreTab: "Crear Nueva Tienda",
    storeIdLabel: "ID de Tienda", emailLabel: "Correo Electrónico", passwordLabel: "Contraseña",
    loginBtn: "Entrar al Espacio", storeNameLabel: "Nombre de Tienda / Negocio",
    ownerNameLabel: "Nombre del Gerente", currencyLabel: "Moneda",
    createStoreBtn: "Crear Tienda y Prueba de 14 Días", privacyPolicy: "Política de Privacidad",
    termsOfUse: "Términos de Uso", ownerRole: "Propietario", managerAccessRole: "Acceso Gerente", staffRole: "Personal",
    jobTitleLabel: "Cargo", jobTitlePlaceholder: "ej. Gerente, Supervisor, Cajero...",
    navOverview: "Inicio", navInventory: "Stock", navLogs: "Registros",
    navSubscriptions: "Suscripciones", logoutBtn: "Cerrar Sesión",
    navTimesheets: "Horarios", navStaff: "Personal", navSettings: "Ajustes", navShift: "Mi Turno", navTasks: "Tareas",
    myInfo: "Mi información", contactUs: "Contáctanos",
    staffTasksHeading: "Tareas del Personal", assignedToPrefix: "Asignada a",
    totalSkus: "Total SKUs", stockValue: "Valor del Stock", activeStaff: "Personal Activo",
    pendingTasks: "Tareas Pendientes", addItem: "Añadir Producto",
    searchPlaceholder: "Buscar nombre o código...", stockIn: "Entrada (+)", stockOut: "Salida (-)",
    lowStock: "Stock Bajo", inStock: "Disponible", addStaff: "Añadir Personal", assignTask: "Asignar Tarea",
    onShift: "En Turno", onBreak: "En Descanso", offShift: "Fuera de Turno",
    trialActive: "Prueba Gratuita Activa", deleteAccount: "Eliminar Cuenta Permanentemente",
    timeoutError: "Tiempo de conexión agotado (25s).", copiedStoreId: "¡ID de tienda copiado!", noData: "Sin registros aún",
    markDone: "Confirmar Hecho", undoDone: "Reabrir",
    assignedToAll: "Todo el Personal", completedByLabel: "Completada por",
    notDoneBadge: "Pendiente", doneBadge: "Hecho", editTask: "Editar", deleteTask: "Eliminar"
  },
  fr: {
    appName: "Manager - Boutique & Équipe", appSub: "Stock, Services & Opérations", iconChar: "M",
    saasBadge: "SaaS Cloud Multi-Boutiques", welcomeTitle: "Bienvenue sur Manager",
    welcomeSubtitle: "Gérez votre stock, les horaires du personnel et les tâches au même endroit",
    loginTab: "Connexion", createStoreTab: "Créer une Boutique",
    storeIdLabel: "ID Boutique", emailLabel: "Adresse E-mail", passwordLabel: "Mot de passe",
    loginBtn: "Accéder à l'Espace", storeNameLabel: "Nom de la Boutique",
    ownerNameLabel: "Nom du Gérant", currencyLabel: "Devise",
    createStoreBtn: "Créer et Démarrer l'Essai (14 Jours)", privacyPolicy: "Politique de Confidentialité",
    termsOfUse: "Conditions d'Utilisation", ownerRole: "Propriétaire", managerAccessRole: "Accès Gérant", staffRole: "Employé",
    jobTitleLabel: "Poste", jobTitlePlaceholder: "ex. Gérant, Superviseur, Caissier...",
    navOverview: "Accueil", navInventory: "Stock", navLogs: "Journal",
    navSubscriptions: "Abonnements", logoutBtn: "Déconnexion",
    navTimesheets: "Pointage", navStaff: "Équipe", navSettings: "Paramètres", navShift: "Mon Service", navTasks: "Tâches",
    myInfo: "Mes infos", contactUs: "Nous contacter",
    staffTasksHeading: "Tâches de l'Équipe", assignedToPrefix: "Assignée à",
    totalSkus: "Total Articles", stockValue: "Valeur du Stock", activeStaff: "Équipe Active",
    pendingTasks: "Tâches en Attente", addItem: "Ajouter Produit",
    searchPlaceholder: "Rechercher nom ou code-barres...", stockIn: "Entrée (+)", stockOut: "Sortie (-)",
    lowStock: "Stock Faible", inStock: "En Stock", addStaff: "Ajouter Employé", assignTask: "Assigner Tâche",
    onShift: "En Service", onBreak: "En Pause", offShift: "Hors Service",
    trialActive: "Essai Gratuit Actif", deleteAccount: "Supprimer le Compte Définitivement",
    timeoutError: "Délai de connexion dépassé (25s).", copiedStoreId: "ID boutique copié !", noData: "Aucune donnée",
    markDone: "Confirmer", undoDone: "Rouvrir",
    assignedToAll: "Toute l'Équipe", completedByLabel: "Terminée par",
    notDoneBadge: "À Faire", doneBadge: "Terminée", editTask: "Modifier", deleteTask: "Supprimer"
  }
};

export function createT(getLang) {
  return function t(key) {
    const lang = getLang();
    return (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
  };
}

export function createFormatMoney(getState, t) {
  return function formatMoney(amount) {
    const state = getState();
    const code = (state.meta && state.meta.currency) || "USD";
    const curr = CURRENCIES.find(c => c.code === code) || { symbol: code, code };
    const num = Number(amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return state.lang === "ar" ? `${num} ${curr.symbol}` : `${curr.symbol}${num}`;
  };
}
