/**
 * Navigation Configuration - Enterprise SaaS Standard
 * Centralized navigation definitions for all roles
 *
 * Benefits:
 * - Single source of truth for all navigation items
 * - Easy to add/remove menu items (3 lines vs editing 50+ lines)
 * - Consistent structure across all roles
 * - Easier to test and maintain
 */

import {
  FaTachometerAlt,
  FaUniversity,
  FaBook,
  FaLayerGroup,
  FaUserGraduate,
  FaFileInvoiceDollar,
  FaClipboardList,
  FaCog,
  FaCalendarAlt,
  FaMoneyBillWave,
  FaBell,
  FaPlus,
  FaListOl,
  FaChartPie,
  FaEnvelope,
  FaUsers,
  FaGraduationCap,
  FaCheckCircle,
  FaChartLine,
  FaMoneyBill,
  FaFileAlt,
  FaUser,
  FaEdit,
  FaClock,
  FaChartBar,
  FaUserTimes,
  FaExclamationTriangle,
  FaChalkboardTeacher,
  FaHistory,
  FaShieldAlt,
  FaUserPlus,
  FaHeartbeat,
  FaDatabase,
  FaTicketAlt,
  FaPlug,
  FaBug,
  FaArrowUp,
  FaEye,
  FaClipboardCheck,
  FaEnvelopeOpenText,
} from "react-icons/fa";

export const navigationConfig = {
  /**
   * SUPER ADMIN Navigation
   * Manages multiple colleges across the system
   */
  SUPER_ADMIN: {
    dashboard: {
      path: "/super-admin/dashboard",
      icon: FaTachometerAlt,
      label: "Dashboard",
    },
    sections: [
      {
        id: "super-colleges",
        title: "College Management",
        icon: FaUniversity,
        defaultOpen: true,
        items: [
          {
            path: "/super-admin/create-college",
            icon: FaPlus,
            label: "Add New College",
            exact: true,
          },
          {
            path: "/super-admin/colleges-list",
            icon: FaListOl,
            label: "Colleges List",
            exact: true,
          },
        ],
      },
      {
        id: "super-reports",
        title: "Reports & Analytics",
        icon: FaChartPie,
        defaultOpen: true,
        items: [
          {
            path: "/super-admin/reports",
            icon: FaUniversity,
            label: "College Analytics",
            exact: true,
          },
          {
            path: "/admin/security-audit",
            icon: FaCheckCircle,
            label: "Security Audit",
            exact: true,
          },
        ],
      },
      {
        id: "super-inquiries",
        title: "Enquiries & Leads",
        icon: FaEnvelopeOpenText,
        defaultOpen: true,
        items: [
          {
            path: "/super-admin/enquiries",
            icon: FaEnvelopeOpenText,
            label: "All Enquiries",
            exact: true,
          },
        ],
      },
      // {
      //   id: "super-platform",
      //   title: "Platform Support",
      //   icon: FaShieldAlt,
      //   defaultOpen: true,
      //   items: [
      //     {
      //       path: "/super-admin/platform-support-config",
      //       icon: FaCog,
      //       label: "Platform Support Config",
      //       exact: true,
      //     },
      //   ],
      // },
      {
        id: "super-settings",
        title: "System Settings",
        icon: FaCog,
        defaultOpen: true,
        items: [
          {
            path: "/super-admin/system-settings/general",
            icon: FaCog,
            label: "General Settings",
            exact: true,
          },
          {
            path: "/super-admin/system-settings/user-management",
            icon: FaUsers,
            label: "User Management",
            exact: false,
          },
        ],
      },
    ],
  },

  /**
   * COLLEGE ADMIN Navigation
   * Manages single college operations
   */
  COLLEGE_ADMIN: {
    dashboard: {
      path: "/dashboard",
      icon: FaTachometerAlt,
      label: "Dashboard",
    },
    sections: [
      {
        id: "college",
        title: "College",
        icon: FaUniversity,
        defaultOpen: true,
        items: [
          {
            path: "/college/profile",
            icon: FaUniversity,
            label: "Profile",
            exact: true,
          },
          {
            path: "/college/setup-wizard",
            icon: FaClipboardCheck,
            label: "College Setup",
            exact: true,
          },
        ],
      },
      {
        id: "departments",
        title: "Departments",
        icon: FaBook,
        defaultOpen: true,
        items: [
          {
            path: "/departments",
            icon: FaListOl,
            label: "Departments",
            exact: true,
          },
          {
            path: "/departments/add",
            icon: FaPlus,
            label: "Add Department",
            exact: true,
          },
        ],
      },
      {
        id: "courses",
        title: "Courses",
        icon: FaLayerGroup,
        defaultOpen: true,
        items: [
          {
            path: "/courses",
            icon: FaListOl,
            label: "Course List",
            exact: true,
          },
          {
            path: "/courses/add",
            icon: FaPlus,
            label: "Add Course",
            exact: true,
          },
          {
            path: "/subjects/course/:courseId",
            activePaths: [{ path: "/subjects", exact: true }],
            icon: FaBook,
            label: "Subject List",
            exact: false,
          },
          {
            path: "/subjects/add",
            icon: FaPlus,
            label: "Add Subject",
            exact: true,
          },
        ],
      },
      {
        id: "students",
        title: "Students",
        icon: FaUserGraduate,
        defaultOpen: true,
        items: [
          {
            path: "/students/pending-approvals",
            icon: FaClock,
            label: "Pending Approvals",
            exact: true,
          },
          {
            path: "/admissions/registration-waivers",
            icon: FaClipboardCheck,
            label: "Fee Waivers",
            exact: true,
          },
          {
            path: "/students/approve",
            icon: FaCheckCircle,
            label: "Approve Students",
            exact: true,
          },
          {
            path: "/students/deactivated",
            icon: FaUserTimes,
            label: "Deactivated Students",
            exact: true,
          },
          {
            path: "/students/promotion",
            icon: FaGraduationCap,
            label: "Student Promotion",
            exact: true,
          },
          {
            path: "/students/alumni",
            icon: FaUserGraduate,
            label: "Alumni List",
            exact: true,
          },
        ],
      },
      {
        id: "enquiries",
        title: "Enquiries",
        icon: FaEnvelopeOpenText,
        defaultOpen: true,
        items: [
          {
            path: "/enquiries",
            icon: FaEnvelopeOpenText,
            label: "Enquiries",
            exact: true,
          },
          {
            path: "/enquiries/form-builder",
            icon: FaClipboardList,
            label: "Form builder",
            exact: true,
          },
        ],
      },
      {
        id: "fee-structure",
        title: "Fee Management",
        icon: FaMoneyBillWave,
        defaultOpen: true,
        items: [
          {
            path: "/fees/create",
            icon: FaPlus,
            label: "Create Fee Structure",
            exact: true,
          },
          {
            path: "/fees/list",
            icon: FaListOl,
            label: "Fee Structures List",
            exact: true,
          },
          {
            path: "/finance/registration-reconciliation",
            icon: FaHistory,
            label: "Registration Reconciliation",
            exact: true,
          },
        ],
      },
      {
        id: "reports",
        title: "Reports & Analytics",
        icon: FaChartPie,
        defaultOpen: true,
        items: [
          {
            path: "/college-admin/reports-dashboard",
            icon: FaChartBar,
            label: "Reports Dashboard",
            exact: true,
          },
          {
            path: "/college-admin/reports",
            icon: FaGraduationCap,
            label: "Admission Reports",
            exact: true,
          },
          {
            path: "/college-admin/reports/payment-summary",
            icon: FaMoneyBillWave,
            label: "Payment Reports",
            exact: false,
          },
          {
            path: "/college-admin/reports/registration-revenue",
            icon: FaFileInvoiceDollar,
            label: "Registration Revenue Report",
            exact: true,
          },
          {
            path: "/college-admin/payment-history",
            icon: FaFileInvoiceDollar,
            label: "Payment History",
            exact: true,
          },
          {
            path: "/college-admin/reports/attendance",
            icon: FaClipboardList,
            label: "Attendance Reports",
            exact: true,
          },
          {
            path: "/college-admin/audit-logs",
            icon: FaCheckCircle,
            label: "Audit Logs",
            exact: true,
          },
        ],
      },
      {
        id: "notifications",
        title: "Notifications",
        icon: FaBell,
        defaultOpen: true,
        items: [
          {
            path: "/notification/create",
            icon: FaPlus,
            label: "Send Notification",
            exact: true,
          },
          {
            path: "/notification/list",
            icon: FaListOl,
            label: "Notifications List",
            exact: true,
          },
        ],
      },
      {
        id: "staff",
        title: "Staff Management",
        icon: FaUsers,
        defaultOpen: true,
        items: [
          {
            path: "/college/staff",
            icon: FaUsers,
            label: "Staff List",
            exact: true,
          },

          {
            path: "/college/staff/create",
            icon: FaUserPlus,
            label: "Create Staff Account",
            exact: true,
          },
        ],
      },
      {
        id: "parent-guardian",
        title: "Parent / Guardian Management",
        icon: FaUsers,
        defaultOpen: false,
        items: [
          {
            path: "/college/parents",
            icon: FaUsers,
            label: "Parent / Guardian List",
            exact: true,
          },
        ],
      },
      {
        id: "system-settings",
        title: "System Settings",
        icon: FaCog,
        defaultOpen: true,
        items: [
          {
            path: "/system-settings/general",
            icon: FaCog,
            label: "General Settings",
            exact: true,
          },
          {
            path: "/system-settings/academic",
            icon: FaGraduationCap,
            label: "Academic Settings",
            exact: true,
          },
          {
            path: "/timetable/create/exceptions",
            icon: FaCalendarAlt,
            label: "Declare Holidays",
            exact: true,
          },
          {
            path: "/system-settings/promotion",
            icon: FaGraduationCap,
            label: "Promotion Settings",
            exact: true,
          },
          {
            path: "/system-settings/alumni",
            icon: FaGraduationCap,
            label: "Alumni Settings",
            exact: true,
          },
          {
            path: "/system-settings/fees",
            icon: FaMoneyBill,
            label: "Fee Settings",
            exact: true,
          },
          {
            path: "/system-settings/notifications",
            icon: FaBell,
            label: "Notification Settings",
            exact: true,
          },
          {
            path: "/system-settings/email-configuration",
            icon: FaEnvelope,
            label: "Email Configuration",
            exact: true,
          },
          {
            path: "/college/document-settings",
            icon: FaFileAlt,
            label: "Document Settings",
            exact: true,
          },
        ],
      },
    ],
  },

  /**
   * TEACHER Navigation
   * Manages teaching activities and classes
   */
  TEACHER: {
    dashboard: {
      path: "/teacher/dashboard",
      icon: FaTachometerAlt,
      label: "Dashboard",
    },
    sections: [
      {
        id: "profile-teacher",
        title: "My Profile",
        icon: FaCog,
        defaultOpen: true,
        items: [
          {
            path: "/profile/my-profile",
            icon: FaUser,
            label: "Profile Details",
            exact: true,
          },
          {
            path: "/profile/edit-profile",
            icon: FaEdit,
            label: "Edit Profile",
            exact: true,
          },
        ],
      },
      {
        id: "timetable-teacher",
        title: "Timetable",
        icon: FaCalendarAlt,
        defaultOpen: true,
        items: [
          {
            path: "/timetable/my-timetable",
            icon: FaListOl,
            label: "My Timetables",
            exact: true,
          },
          {
            path: "/timetable/weekly-timetable",
            icon: FaClock,
            label: "Today's Schedule",
            exact: true,
          },
        ],
      },
      {
        id: "exam-teacher",
        title: "Exam",
        icon: FaClipboardList,
        defaultOpen: true,
        items: [
          {
            path: "/teacher/exam-timetable",
            icon: FaCalendarAlt,
            label: "Exam Timetable",
            exact: true,
          },
        ],
      },
      {
        id: "sessions-teacher",
        title: "Attendance Sessions",
        icon: FaClipboardList,
        defaultOpen: true,
        items: [
          {
            path: "/attendance/my-sessions-list",
            icon: FaListOl,
            label: "My Sessions",
            exact: true,
          },
        ],
      },
      {
        id: "marks-teacher",
        title: "Marks Entry",
        icon: FaEdit,
        defaultOpen: true,
        items: [
          {
            path: "/teacher/marks-entry",
            icon: FaEdit,
            label: "Enter Marks",
            exact: true,
          },
        ],
      },
      {
        id: "attendance-teacher",
        title: "Attendance",
        icon: FaClipboardList,
        defaultOpen: true,
        items: [
          {
            path: "/attendance/report",
            icon: FaChartLine,
            label: "Attendance Report",
            exact: true,
          },
        ],
      },
      {
        id: "manage-exceptions",
        title: "Exceptions",
        icon: FaExclamationTriangle,
        defaultOpen: true,
        items: [
          {
            path: "/timetable/create/exceptions",
            icon: FaPlus,
            label: "New Request",
            exact: true,
          },
          {
            path: "/timetable/exceptions",
            icon: FaListOl,
            label: "My Requests",
            exact: true,
          },
        ],
      },
      {
        id: "notifications-teacher",
        title: "Notifications",
        icon: FaBell,
        defaultOpen: true,
        items: [
          {
            path: "/teacher/notifications/create",
            icon: FaPlus,
            label: "Create Notification",
            exact: true,
          },
          {
            path: "/teacher/notifications/list",
            icon: FaEnvelope,
            label: "All Notifications",
            exact: true,
          },
        ],
      },
    ],
  },

  /**
   * STUDENT Navigation
   * View-only access to personal academic information
   */
  STUDENT: {
    dashboard: {
      path: "/student/dashboard",
      icon: FaTachometerAlt,
      label: "Dashboard",
    },
    sections: [
      {
        id: "profile-student",
        title: "My Profile",
        icon: FaCog,
        defaultOpen: false,
        items: [
          {
            path: "/student/profile",
            icon: FaUser,
            label: "Profile",
            exact: true,
          },
        ],
      },
      {
        id: "timetable-student",
        title: "Timetable",
        icon: FaCalendarAlt,
        defaultOpen: false,
        items: [
          {
            path: "/student/timetable",
            icon: FaCalendarAlt,
            label: "My Timetable",
            exact: true,
          },
          {
            path: "/student/exam-timetable",
            icon: FaCalendarAlt,
            label: "Exam Timetable",
            exact: true,
          },
        ],
      },
      {
        id: "fees-student",
        title: "Fees",
        icon: FaMoneyBillWave,
        defaultOpen: false,
        items: [
          {
            path: "/student/fees",
            icon: FaMoneyBillWave,
            label: "My Fees",
            exact: true,
          },
        ],
      },
      {
        id: "attendance-student",
        title: "My Attendance",
        icon: FaClipboardList,
        defaultOpen: false,
        items: [
          {
            path: "/my-attendance",
            icon: FaClipboardList,
            label: "View Attendance",
            exact: true,
          },
        ],
      },
      {
        id: "results-student",
        title: "Exam Results",
        icon: FaFileAlt,
        defaultOpen: false,
        items: [
          {
            path: "/student/results",
            icon: FaFileAlt,
            label: "My Results",
            exact: true,
          },
        ],
      },
      {
        id: "notifications-student",
        title: "Notifications",
        icon: FaBell,
        defaultOpen: false,
        items: [
          {
            path: "/notification/student",
            icon: FaBell,
            label: "View Notifications",
            exact: true,
          },
        ],
      },
    ],
  },

  /**
   * PRINCIPAL Navigation
   * Read-only access to all academic and administrative data
   */
  PRINCIPAL: {
    dashboard: {
      path: "/dashboard/principal",
      icon: FaTachometerAlt,
      label: "Dashboard",
    },
    sections: [
      {
        id: "college-view",
        title: "College",
        icon: FaUniversity,
        defaultOpen: false,
        items: [
          {
            path: "/college/profile",
            icon: FaUniversity,
            label: "College Profile",
            exact: true,
          },
        ],
      },
      {
        id: "departments-view",
        title: "Departments",
        icon: FaBook,
        defaultOpen: false,
        items: [
          {
            path: "/departments",
            icon: FaListOl,
            label: "All Departments",
            exact: true,
          },
        ],
      },
      {
        id: "courses-view",
        title: "Courses",
        icon: FaLayerGroup,
        defaultOpen: false,
        items: [
          {
            path: "/courses",
            icon: FaListOl,
            label: "Course List",
            exact: true,
          },
        ],
      },
      {
        id: "subjects-view",
        title: "Subjects",
        icon: FaBook,
        defaultOpen: false,
        items: [
          {
            path: "/subjects",
            icon: FaListOl,
            label: "Subject List",
            exact: true,
          },
        ],
      },
      {
        id: "students-view",
        title: "Students",
        icon: FaUserGraduate,
        defaultOpen: false,
        items: [
          {
            path: "/students/pending-approvals",
            icon: FaClock,
            label: "Pending Approvals",
            exact: true,
          },
          {
            path: "/admissions/registration-waivers",
            icon: FaClipboardCheck,
            label: "Registration Fee Waivers",
            exact: true,
          },
          {
            path: "/students/alumni",
            icon: FaUserGraduate,
            label: "Alumni List",
            exact: true,
          },
        ],
      },
      {
        id: "fees-view",
        title: "Fee Structures",
        icon: FaMoneyBillWave,
        defaultOpen: false,
        items: [
          {
            path: "/fees/list",
            icon: FaListOl,
            label: "Fee Structures",
            exact: true,
          },
        ],
      },
      {
        id: "reports-view",
        title: "Reports & Analytics",
        icon: FaChartPie,
        defaultOpen: false,
        items: [
          {
            path: "/college-admin/reports-dashboard",
            icon: FaChartBar,
            label: "Reports Dashboard",
            exact: true,
          },
          {
            path: "/college-admin/reports",
            icon: FaGraduationCap,
            label: "Admission Reports",
            exact: true,
          },
          {
            path: "/college-admin/reports/payment-summary",
            icon: FaMoneyBillWave,
            label: "Payment Reports",
            exact: false,
          },
          {
            path: "/college-admin/reports/registration-revenue",
            icon: FaFileInvoiceDollar,
            label: "Registration Revenue Report",
            exact: true,
          },
          {
            path: "/college-admin/payment-history",
            icon: FaFileInvoiceDollar,
            label: "Payment History",
            exact: true,
          },
          {
            path: "/college-admin/reports/attendance",
            icon: FaClipboardList,
            label: "Attendance Reports",
            exact: true,
          },
          {
            path: "/college-admin/audit-logs",
            icon: FaCheckCircle,
            label: "Audit Logs",
            exact: true,
          },
        ],
      },
      {
        id: "principal-enquiries",
        title: "Enquiries",
        icon: FaEnvelopeOpenText,
        defaultOpen: false,
        items: [
          {
            path: "/enquiries",
            icon: FaEnvelopeOpenText,
            label: "Enquiries",
            exact: true,
          },
          {
            path: "/enquiries/form-builder",
            icon: FaClipboardList,
            label: "Form builder",
            exact: true,
          },
        ],
      },
      {
        id: "principal-notifications",
        title: "Notifications",
        icon: FaBell,
        defaultOpen: false,
        items: [
          {
            path: "/notification/list",
            icon: FaBell,
            label: "Notifications List",
            exact: true,
          },
        ],
      },
    ],
  },

  /**
   * ACCOUNTANT Navigation
   * Fee collection, payment tracking, receipts, financial reports
   */
  ACCOUNTANT: {
    dashboard: {
      path: "/dashboard/accountant",
      icon: FaTachometerAlt,
      label: "Dashboard",
    },
    sections: [
      {
        id: "accountant-fees",
        title: "Fee Management",
        icon: FaMoneyBillWave,
        defaultOpen: true,
        items: [
          {
            path: "/fees/list",
            icon: FaListOl,
            label: "Fee Structures",
            exact: true,
          },
          {
            path: "/accountant/record-offline-payment",
            icon: FaMoneyBillWave,
            label: "Record Offline Payment",
            exact: true,
          },
          {
            path: "/college-admin/payment-history",
            icon: FaHistory,
            label: "Payment History",
            exact: true,
          },
          {
            path: "/finance/registration-reconciliation",
            icon: FaHistory,
            label: "Registration Reconciliation",
            exact: true,
          },
          {
            path: "/admissions/registration-waivers",
            icon: FaClipboardCheck,
            label: "Registration Fee Waivers",
            exact: true,
          },
          {
            path: "/accountant/defaulters",
            icon: FaUserTimes,
            label: "Pending Dues",
            exact: true,
          },
          {
            path: "/college-admin/reports/payment-summary",
            icon: FaChartBar,
            label: "Payment Reports",
            exact: true,
          },
          {
            path: "/college-admin/reports/registration-revenue",
            icon: FaFileInvoiceDollar,
            label: "Registration Revenue Report",
            exact: true,
          },
          {
            path: "/college-admin/reports/payment-trends",
            icon: FaChartLine,
            label: "Payment Trends",
            exact: true,
          },
          {
            path: "/college-admin/student-reports",
            icon: FaUser,
            label: "Student Reports",
            exact: true,
          },
        ],
      },
    ],
  },

  /**
   * ADMISSION_OFFICER Navigation
   * Full admission lifecycle management (mirrors College Admin's student access)
   */
  ADMISSION_OFFICER: {
    dashboard: {
      path: "/dashboard/admission",
      icon: FaTachometerAlt,
      label: "Dashboard",
    },
    sections: [
      {
        id: "admission",
        title: "Admissions",
        icon: FaUserGraduate,
        defaultOpen: true,
        items: [
          {
            path: "/admission/applications",
            icon: FaClock,
            label: "Pending Approvals",
            exact: true,
          },
          {
            path: "/admissions/registration-waivers",
            icon: FaClipboardCheck,
            label: "Registration Fee Waivers",
            exact: true,
          },
          {
            path: "/admission/approved",
            icon: FaCheckCircle,
            label: "Approved Students",
            exact: true,
          },
          {
            path: "/admission/promotion",
            icon: FaArrowUp,
            label: "Student Promotion",
            exact: true,
          },
          {
            path: "/admission/alumni",
            icon: FaGraduationCap,
            label: "Alumni List",
            exact: true,
          },
          {
            path: "/admission/deactivated",
            icon: FaUserTimes,
            label: "Deactivated Students",
            exact: true,
          },
        ],
      },
      {
        id: "admission-enquiries",
        title: "Enquiries",
        icon: FaEnvelopeOpenText,
        defaultOpen: true,
        items: [
          {
            path: "/enquiries",
            icon: FaEnvelopeOpenText,
            label: "Enquiries",
            exact: true,
          },
          {
            path: "/enquiries/form-builder",
            icon: FaClipboardList,
            label: "Form builder",
            exact: true,
          },
        ],
      },
    ],
  },

  /**
   * EXAM_COORDINATOR Navigation
   * Exam management and planning
   */
  EXAM_COORDINATOR: {
    dashboard: {
      path: "/dashboard/exam",
      icon: FaTachometerAlt,
      label: "Dashboard",
    },
    sections: [
      {
        id: "exam",
        title: "Exam Management",
        icon: FaClipboardList,
        defaultOpen: false,
        matchPath: undefined,
        items: [
          {
            path: "/dashboard/exam/create",
            icon: FaPlus,
            label: "Create Exam",
            exact: true,
          },
          {
            path: "/dashboard/exam/list",
            icon: FaListOl,
            label: "Exam List",
            exact: true,
          },
        ],
      },
      {
        id: "exam-results",
        title: "Results",
        icon: FaClipboardList,
        defaultOpen: false,
        matchPath: undefined,
        items: [
          {
            path: "/dashboard/exam/results",
            icon: FaChartBar,
            label: "Results Dashboard",
            exact: true,
          },
          {
            path: "/dashboard/exam/results/generate",
            icon: FaFileAlt,
            label: "Generate Result",
            exact: true,
          },
        ],
      },
    ],
  },

  /**
   * PARENT_GUARDIAN Navigation
   * Access to own children's data
   */
  PARENT_GUARDIAN: {
    dashboard: {
      path: "/dashboard/parent",
      icon: FaTachometerAlt,
      label: "Dashboard",
    },
    sections: [
      {
        id: "parent-profile",
        title: "My Profile",
        icon: FaUser,
        defaultOpen: true,
        items: [
          {
            path: "/dashboard/parent/profile",
            icon: FaUser,
            label: "Profile",
            exact: true,
          },
        ],
      },
      {
        id: "parent-children",
        title: "My Children",
        icon: FaUsers,
        defaultOpen: true,
        items: [
          {
            path: "/dashboard/parent/children",
            icon: FaListOl,
            label: "Children List",
            exact: true,
          },
          {
            path: "/dashboard/parent/child/:childId",
            icon: FaUser,
            label: "Child Profile",
            exact: false,
            dynamic: true,
          },
        ],
      },
      {
        id: "parent-academic",
        title: "Academic Info",
        icon: FaBook,
        defaultOpen: true,
        items: [
          {
            path: "/dashboard/parent/child/:childId/attendance",
            icon: FaClipboardList,
            label: "Child Attendance",
            exact: false,
            dynamic: true,
          },
          {
            path: "/dashboard/parent/child/:childId/results",
            icon: FaFileAlt,
            label: "Child Results",
            exact: false,
            dynamic: true,
          },
        ],
      },
      {
        id: "parent-finance",
        title: "Finance",
        icon: FaMoneyBillWave,
        defaultOpen: true,
        items: [
          {
            path: "/dashboard/parent/child/:childId/fees",
            icon: FaFileInvoiceDollar,
            label: "Child Fees",
            exact: false,
            dynamic: true,
          },
        ],
      },
      {
        id: "parent-notifications",
        title: "Notifications",
        icon: FaBell,
        defaultOpen: true,
        items: [
          {
            path: "/parent/notifications",
            icon: FaBell,
            label: "View Notifications",
            exact: true,
          },
        ],
      },
    ],
  },

  /**
   * PLATFORM_SUPPORT Navigation
   * System health, monitoring, support tickets, diagnostics
   */
  PLATFORM_SUPPORT: {
    dashboard: {
      path: "/dashboard/support",
      icon: FaTachometerAlt,
      label: "Dashboard",
    },
    sections: [
      {
        id: "support-overview",
        title: "Overview",
        icon: FaTachometerAlt,
        defaultOpen: true,
        items: [
          {
            path: "/dashboard/support",
            icon: FaTachometerAlt,
            label: "Support Dashboard",
            exact: true,
          },
          {
            path: "/platform-support/colleges",
            icon: FaUniversity,
            label: "Colleges Health",
            exact: true,
          },
        ],
      },
      {
        id: "support-health",
        title: "System Health",
        icon: FaHeartbeat,
        defaultOpen: false,
        items: [
          {
            path: "/platform-support/health",
            icon: FaChartLine,
            label: "Health Monitor",
            exact: true,
          },
          {
            path: "/platform-support/database",
            icon: FaDatabase,
            label: "Database Diagnostics",
            exact: true,
          },
        ],
      },
      {
        id: "support-logs",
        title: "Logs & Audit",
        icon: FaClipboardList,
        defaultOpen: false,
        items: [
          {
            path: "/platform-support/audit-logs",
            icon: FaClipboardList,
            label: "Audit Logs",
            exact: true,
          },
          {
            path: "/platform-support/system-logs",
            icon: FaBug,
            label: "System Logs",
            exact: true,
          },
          {
            path: "/platform-support/errors",
            icon: FaExclamationTriangle,
            label: "Error Analytics",
            exact: true,
          },
        ],
      },
      {
        id: "support-integrations",
        title: "Integrations",
        icon: FaPlug,
        defaultOpen: false,
        items: [
          {
            path: "/platform-support/integrations",
            icon: FaPlug,
            label: "Service Health",
            exact: true,
          },
        ],
      },
      {
        id: "support-tickets",
        title: "Support Tickets",
        icon: FaTicketAlt,
        defaultOpen: false,
        items: [
          {
            path: "/platform-support/tickets",
            icon: FaTicketAlt,
            label: "All Tickets",
            exact: true,
          },
        ],
      },
      {
        id: "support-config",
        title: "Configuration",
        icon: FaCog,
        defaultOpen: false,
        items: [
          {
            path: "/platform-support/config",
            icon: FaCog,
            label: "System Config",
            exact: true,
          },
        ],
      },
    ],
  },

  /**
   * HOD Navigation
   * Head of Department – manages timetables, teachers, and department overview
   */
  HOD: {
    dashboard: {
      path: "/hod/dashboard",
      icon: FaChalkboardTeacher,
      label: "Dashboard",
    },

    sections: [
      {
        id: "hod-profile",
        title: "My Profile",
        icon: FaUser,
        defaultOpen: true,
        items: [
          {
            path: "/hod/profile",
            icon: FaUser,
            label: "Profile",
            exact: true,
          },
        ],
      },

            {
        id: "hod-teachers",
        title: "Department Teachers",
        icon: FaUsers,
        defaultOpen: true,
        items: [
          {
            path: "/hod/teachers",
            icon: FaUsers,
            label: "All Teachers",
            exact: true,
          },

        ],
      },
      {
        id: "hod-reports",
        title: "Reports",
        icon: FaChartPie,
        defaultOpen: true,
        items: [
          {
            path: "/hod/reports",
            icon: FaChartPie,
            label: "Department Reports",
            exact: true,
          },
        ],
      },
      {
        id: "hod-timetable",
        title: "Timetable",
        icon: FaCalendarAlt,
        defaultOpen: true,
        items: [
          {
            path: "/timetable/list",
            icon: FaListOl,
            label: "Timetable Management",
            exact: true,
          },
          {
            path: "/timetable/weekly-timetable",
            icon: FaClock,
            label: "Today's Schedule",
            exact: true,
          },
          {
            path: "/timetable/create-timetable",
            icon: FaPlus,
            label: "Create Timetable",
            exact: true,
          },
        ],
      },
      {
        id: "hod-sessions",
        title: "Attendance Sessions",
        icon: FaClipboardList,
        defaultOpen: true,
        items: [
          {
            path: "/attendance/my-sessions-list",
            icon: FaListOl,
            label: "Department Sessions",
            exact: true,
          },
        ],
      },
      {
        id: "hod-exam",
        title: "Exam",
        icon: FaClipboardList,
        defaultOpen: true,
        items: [
          {
            path: "/teacher/marks-entry",
            icon: FaEdit,
            label: "Enter Marks",
            exact: true,
          },
          {
            path: "/hod/exam-timetable",
            icon: FaCalendarAlt,
            label: "Exams Timetable",
            exact: true,
          },
        ],
      },
      {
        id: "hod-exceptions",
        title: "Exceptions",
        icon: FaExclamationTriangle,
        defaultOpen: true,
        items: [
          {
            path: "/hod/exception-approvals",
            icon: FaExclamationTriangle,
            label: "Approvals",
            exact: true,
          },
          {
            path: "/timetable/create/exceptions",
            icon: FaPlus,
            label: "Add Holiday / Change",
            exact: true,
          },
          {
            path: "/timetable/exceptions",
            icon: FaListOl,
            label: "My Entries",
            exact: true,
          },
        ],
      },
      {
        id: "hod-notifications",
        title: "Notifications",
        icon: FaBell,
        defaultOpen: true,
        items: [
          {
            path: "/hod/notifications/create",
            icon: FaPlus,
            label: "Send Notification",
            exact: true,
          },
          {
            path: "/hod/notifications/list",
            icon: FaListOl,
            label: "All Notifications",
            exact: true,
          },
        ],
      },
    ],
  },

  /**
   * Get dashboard path for a given role
   * @param {string} role - User role
   * @returns {string} Dashboard path for the role
   */
  getDashboardPath: (role) => {
    const paths = {
      SUPER_ADMIN: "/super-admin/dashboard",
      COLLEGE_ADMIN: "/dashboard",
      PRINCIPAL: "/dashboard/principal",
      ACCOUNTANT: "/dashboard/accountant",
      ADMISSION_OFFICER: "/dashboard/admission",
      EXAM_COORDINATOR: "/dashboard/exam",
      PARENT_GUARDIAN: "/dashboard/parent",
      PLATFORM_SUPPORT: "/dashboard/support",
      TEACHER: "/teacher/dashboard",
      HOD: "/hod/dashboard",
      STUDENT: "/student/dashboard",
    };
    return paths[role] || "/dashboard";
  },
};

export const getDashboardPath = navigationConfig.getDashboardPath;

export default navigationConfig;
