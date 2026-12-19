/**
 * Role Permissions Configuration - Enterprise SaaS Standard
 * Defines access levels for each user role
 *
 * Benefits:
 * - Single source of truth for role-based access
 * - Easy to modify permissions without touching components
 * - Future-proof for feature-level permissions
 * - Can be used to filter navigation or protect routes
 */

/**
 * Role permissions definition
 * @typedef {Object} RolePermissions
 * @property {string[]} canAccess - Section IDs the role can access
 * @property {string[]} canCreate - Sections where role can create items
 * @property {string[]} canEdit - Sections where role can edit items
 * @property {string[]} canDelete - Sections where role can delete items
 */

export const rolePermissions = {
  /**
   * SUPER_ADMIN
   * Full system access - manages all colleges
   */
  SUPER_ADMIN: {
    displayName: "System Administrator",
    canAccess: ["all"],
    canCreate: ["all"],
    canEdit: ["all"],
    canDelete: ["all"],
    canManageUsers: true,
    canManageColleges: true,
    canViewSystemReports: true,
    canManageSystemSettings: true,
  },

  /**
   * COLLEGE_ADMIN
   * Full access within their own college
   */
  COLLEGE_ADMIN: {
    displayName: "College Administrator",
    canAccess: [
      "college",
      "departments",
      "courses",
      "subjects",
      "teachers",
      "students",
      "fee-structure",
      "reports",
      "notifications",
      "system-settings",
    ],
    canCreate: [
      "departments",
      "courses",
      "subjects",
      "teachers",
      "students",
      "fee-structure",
      "notifications",
    ],
    canEdit: [
      "college",
      "departments",
      "courses",
      "subjects",
      "teachers",
      "students",
      "fee-structure",
      "system-settings",
    ],
    canDelete: [
      "departments",
      "courses",
      "subjects",
      "teachers",
      "students",
      "fee-structure",
      "notifications",
    ],
    canManageUsers: false,
    canManageColleges: false,
    canViewSystemReports: false,
    canManageSystemSettings: false,
  },

  /**
   * PRINCIPAL
   * Read-only access to all college data
   */
  PRINCIPAL: {
    displayName: "Principal",
    canAccess: [
      "college-view",
      "departments-view",
      "courses-view",
      "subjects-view",
      "teachers-view",
      "students-view",
      "fees-view",
      "reports-view",
    ],
    canCreate: [],
    canEdit: [],
    canDelete: [],
    canManageUsers: false,
    canManageColleges: false,
    canViewSystemReports: true,
    canManageSystemSettings: false,
  },

  /**
   * TEACHER
   * Access to teaching-related features
   */
  TEACHER: {
    displayName: "Teacher",
    canAccess: [
      "profile-teacher",
      "timetable-teacher",
      "sessions-teacher",
      "attendance-teacher",
      "notifications-teacher",
    ],
    canCreate: [
      "timetable-teacher",
      "sessions-teacher",
      "notifications-teacher",
    ],
    canEdit: ["profile-teacher"],
    canDelete: [],
    canManageUsers: false,
    canManageColleges: false,
    canViewSystemReports: false,
    canManageSystemSettings: false,
  },

  /**
   * STUDENT
   * View-only access to personal information
   */
  STUDENT: {
    displayName: "Student",
    canAccess: [
      "profile-student",
      "timetable-student",
      "fees-student",
      "attendance-student",
      "results-student",
      "notifications-student",
    ],
    canCreate: [],
    canEdit: ["profile-student"],
    canDelete: [],
    canManageUsers: false,
    canManageColleges: false,
    canViewSystemReports: false,
    canManageSystemSettings: false,
  },

  /**
   * PLATFORM_SUPPORT
   * System health monitoring, audit logs, support tickets
   */
  PLATFORM_SUPPORT: {
    displayName: "Platform Support",
    canAccess: [
      "platform-support",
      "platform-support-health",
      "platform-support-audit-logs",
      "platform-support-system-logs",
      "platform-support-integrations",
      "platform-support-tickets",
      "platform-support-errors",
      "platform-support-colleges",
      "platform-support-database",
      "platform-support-config",
    ],
    canCreate: ["platform-support-tickets", "platform-support-broadcast"],
    canEdit: [],
    canDelete: [],
    canManageUsers: false,
    canManageColleges: false,
    canViewSystemReports: true,
    canManageSystemSettings: false,
  },

  /**
   * ACCOUNTANT
   * Manages fee collection, payments, receipts, and financial reports
   * Full access to fee structures and payment management
   */
  ACCOUNTANT: {
    displayName: "Accountant",
    canAccess: [
      "accountant-fees",
      "fee-structure",
      "payments",
      "receipts",
      "financial-reports",
    ],
    canCreate: [
      "fee-structure",
      "payments",
      "receipts",
    ],
    canEdit: [
      "fee-structure",
      "payments",
    ],
    canDelete: [
      "fee-structure",
      "payments",
    ],
    canManageUsers: false,
    canManageColleges: false,
    canViewSystemReports: true,
    canManageSystemSettings: false,
  },

   /**
    * EXAM_COORDINATOR
    * Exam management and planning
    */
   EXAM_COORDINATOR: {
    displayName: "Exam Coordinator",
    canAccess: ["exam", "exam-results"],
    canCreate: ["exam"],
    canEdit: ["exam"],
    canDelete: ["exam"],
    canManageUsers: false,
    canManageColleges: false,
    canViewSystemReports: false,
    canManageSystemSettings: false,
  },

   /**
    * ADMISSION_OFFICER
    * Manages student admissions lifecycle (view, approve, reject, bulk actions)
    * Access mirrors College Admin for student admission-related sections only
    */
   ADMISSION_OFFICER: {
    displayName: "Admission Officer",
    canAccess: ["admission"],
    canCreate: [],
    canEdit: ["students"],
    canDelete: [],
    canManageUsers: false,
    canManageColleges: false,
    canViewSystemReports: false,
    canManageSystemSettings: false,
  },
};

/**
 * Check if a role has access to a specific section
 * @param {string} role - User role
 * @param {string} sectionId - Section ID to check
 * @returns {boolean} True if role has access
 */
export const hasAccess = (role, sectionId) => {
  const permissions = rolePermissions[role];
  if (!permissions) return false;

  // Super admin has access to everything
  if (permissions.canAccess.includes("all")) return true;

  return permissions.canAccess.includes(sectionId);
};

/**
 * Check if a role can create items in a section
 * @param {string} role - User role
 * @param {string} sectionId - Section ID to check
 * @returns {boolean} True if role can create
 */
export const canCreate = (role, sectionId) => {
  const permissions = rolePermissions[role];
  if (!permissions) return false;

  // Super admin can create everything
  if (permissions.canCreate.includes("all")) return true;

  return permissions.canCreate.includes(sectionId);
};

/**
 * Check if a role can edit items in a section
 * @param {string} role - User role
 * @param {string} sectionId - Section ID to check
 * @returns {boolean} True if role can edit
 */
export const canEdit = (role, sectionId) => {
  const permissions = rolePermissions[role];
  if (!permissions) return false;

  // Super admin can edit everything
  if (permissions.canEdit.includes("all")) return true;

  return permissions.canEdit.includes(sectionId);
};

/**
 * Check if a role can delete items in a section
 * @param {string} role - User role
 * @param {string} sectionId - Section ID to check
 * @returns {boolean} True if role can delete
 */
export const canDelete = (role, sectionId) => {
  const permissions = rolePermissions[role];
  if (!permissions) return false;

  // Super admin can delete everything
  if (permissions.canDelete.includes("all")) return true;

  return permissions.canDelete.includes(sectionId);
};

/**
 * Filter navigation sections based on role permissions
 * @param {string} role - User role
 * @param {Array} sections - Array of section objects
 * @returns {Array} Filtered sections array
 */
export const filterSectionsByRole = (role, sections) => {
  const permissions = rolePermissions[role];
  if (!permissions) return [];

  // Super admin sees all sections
  if (permissions.canAccess.includes("all")) return sections;

  // Filter sections based on canAccess array
  return sections.filter((section) =>
    permissions.canAccess.includes(section.id),
  );
};

/**
 * Get display name for a role
 * @param {string} role - User role
 * @returns {string} Human-readable role name
 */
export const getRoleDisplayName = (role) => {
  const permissions = rolePermissions[role];
  return permissions?.displayName || role?.replace("_", " ") || "User";
};

export default rolePermissions;
