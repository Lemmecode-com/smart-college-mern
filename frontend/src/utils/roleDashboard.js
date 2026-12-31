const ROLE_DASHBOARD_PATHS = {
  SUPER_ADMIN: "/super-admin/dashboard",
  COLLEGE_ADMIN: "/dashboard",
  PRINCIPAL: "/dashboard/principal",
  ACCOUNTANT: "/dashboard/accountant",
  ADMISSION_OFFICER: "/dashboard/admission",
  HOD: "/dashboard/hod",
  TEACHER: "/dashboard/teacher",
  STUDENT: "/dashboard/student",
  PARENT_GUARDIAN: "/dashboard/parent",
};

/**
 * Returns the home dashboard route for a given user role.
 * @param {string | undefined | null} role
 * @returns {string}
 */
export function getRoleDashboardPath(role) {
  return ROLE_DASHBOARD_PATHS[role] || "/dashboard";
}
