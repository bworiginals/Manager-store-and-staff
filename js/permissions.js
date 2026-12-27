export const PERMISSION_KEYS = [
  "fullManagerView",
  "canViewTimesheets",
  "canEditAttendance",
  "canManageStaff",
  "canViewLogs",
  "canViewPayroll",
  "canManageSettings",
  "canManageInventory"
];

export function buildPermissionsPreset(preset = "basic", canAccessInventory = false) {
  if (preset === "full_manager") {
    return {
      fullManagerView: true, canViewTimesheets: true, canEditAttendance: true,
      canManageStaff: true, canViewLogs: true, canViewPayroll: true,
      canManageSettings: true, canManageInventory: true
    };
  }
  if (preset === "supervisor") {
    return {
      fullManagerView: false, canViewTimesheets: true, canEditAttendance: false,
      canManageStaff: false, canViewLogs: true, canViewPayroll: false,
      canManageSettings: false, canManageInventory: true
    };
  }
  return {
    fullManagerView: false, canViewTimesheets: false, canEditAttendance: false,
    canManageStaff: false, canViewLogs: false, canViewPayroll: false,
    canManageSettings: false, canManageInventory: Boolean(canAccessInventory)
  };
}

export function normalizeMemberPermissions(member = {}) {
  if (member.role === "owner") return buildPermissionsPreset("full_manager", true);
  const base = buildPermissionsPreset("basic", Boolean(member.canAccessInventory));
  const raw = member.permissions || {};
  const perms = { ...base };
  PERMISSION_KEYS.forEach(k => {
    if (typeof raw[k] === "boolean") perms[k] = raw[k];
  });
  if (perms.canEditAttendance) perms.canViewTimesheets = true;
  if (perms.fullManagerView) {
    PERMISSION_KEYS.forEach(k => { perms[k] = true; });
  }
  return perms;
}

export function createPermissionHelpers(getState) {
  const isStoreOwner = () => getState().profile?.role === "owner";
  const hasManagerAccess = () => {
    const p = getState().profile;
    if (!p) return false;
    if (isStoreOwner()) return true;
    const perms = normalizeMemberPermissions(p);
    return Boolean(
      perms.fullManagerView ||
      perms.canViewTimesheets ||
      perms.canEditAttendance ||
      perms.canManageStaff ||
      perms.canViewPayroll ||
      perms.canManageSettings ||
      perms.canViewLogs
    );
  };
  const can = (permKey) => {
    const p = getState().profile;
    if (!p) return false;
    if (isStoreOwner()) return true;
    const perms = normalizeMemberPermissions(p);
    if (perms.fullManagerView) return true;
    if (permKey === "canManageInventory") return Boolean(perms.canManageInventory || p.canAccessInventory);
    return Boolean(perms[permKey]);
  };
  const isOwner = () => hasManagerAccess();
  const hasInventoryAccess = () => Boolean(getState().profile) && (hasManagerAccess() || can("canManageInventory"));
  return { isStoreOwner, hasManagerAccess, can, isOwner, hasInventoryAccess };
}
