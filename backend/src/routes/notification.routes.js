const express = require("express");
const router = express.Router();

const auth = require("../middlewares/auth.middleware");
const role = require("../middlewares/role.middleware");
const collegeMiddleware = require("../middlewares/college.middleware");
const hodDepartment = require("../middlewares/hodDepartment.middleware");
const { ROLE } = require("../utils/constants");
const {
  createAdminNotification,
  createTeacherNotification,
  createHodNotification,
  getStudentNotifications,
  getTeacherNotifications,
  getHodNotifications,
  getAdminNotifications,
  getParentNotifications,
  getNotificationById,
  updateNotification,
  deleteNotification,
  getAdminNotificationCount,
  getSuperAdminNotificationCount,
  getTeacherNotificationCount,
  getHodNotificationCount,
  getStudentNotificationCount,
  getParentNotificationCount,
  markAsRead,
  markAllAsRead,
  getUnreadForBell,
  sendPromotionNotification,
  getEligibleRecipients,
} = require("../controllers/notification.controller");

router.post(
  "/hod/create",
  auth,
  role("HOD"),
  collegeMiddleware,
  hodDepartment,
  createHodNotification,
);

router.post(
  "/admin/create",
  auth,
  role("COLLEGE_ADMIN"),
  collegeMiddleware,
  createAdminNotification,
);

router.post(
  "/teacher/create",
  auth,
  role("TEACHER"),
  collegeMiddleware,
  createTeacherNotification,
);

router.get(
  "/admin/read",
  auth,
  // Step 8A: ADMISSION_OFFICER added — visibility service restricts this
  // role to SYSTEM enquiry alerts addressed to them only.
  role(ROLE.COLLEGE_ADMIN, ROLE.PRINCIPAL, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  getAdminNotifications,
);

router.get(
  "/teacher/read",
  auth,
  role("TEACHER"),
  collegeMiddleware,
  getTeacherNotifications,
);

router.get(
  "/hod/read",
  auth,
  role("HOD"),
  collegeMiddleware,
  getHodNotifications,
);

router.get(
  "/student/read",
  auth,
  role("STUDENT"),
  collegeMiddleware,
  getStudentNotifications,
);

// Admin
router.get(
  "/count/admin",
  auth,
  // Step 8A: ADMISSION_OFFICER added (same visibility restriction).
  role(ROLE.COLLEGE_ADMIN, ROLE.PRINCIPAL, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  getAdminNotificationCount,
);

// Super Admin
router.get(
  "/count/super-admin",
  auth,
  role(ROLE.SUPER_ADMIN),
  collegeMiddleware,
  getSuperAdminNotificationCount,
);

// Teacher
router.get(
  "/count/teacher",
  auth,
  role("TEACHER"),
  collegeMiddleware,
  getTeacherNotificationCount,
);

// HOD
router.get(
  "/count/hod",
  auth,
  role("HOD"),
  collegeMiddleware,
  getHodNotificationCount,
);

// Student
router.get(
  "/count/student",
  auth,
  role("STUDENT"),
  collegeMiddleware,
  getStudentNotificationCount,
);

router.get(
  "/count/parent",
  auth,
  role("PARENT_GUARDIAN"),
  collegeMiddleware,
  getParentNotificationCount,
);

router.get(
  "/parent/read",
  auth,
  role("PARENT_GUARDIAN"),
  collegeMiddleware,
  getParentNotifications,
);

router.get(
  "/eligible-recipients",
  auth,
  role("COLLEGE_ADMIN", "HOD"),
  collegeMiddleware,
  getEligibleRecipients,
);

router.get("/unread/bell", auth, collegeMiddleware, getUnreadForBell);

router.get("/:notificationId", auth, collegeMiddleware, getNotificationById);

router.post("/:notificationId/mark-read", auth, collegeMiddleware, markAsRead);

router.post("/mark-all-read", auth, collegeMiddleware, markAllAsRead);

router.put("/edit-note/:id", auth, collegeMiddleware, updateNotification);
router.delete("/delete-note/:id", auth, collegeMiddleware, deleteNotification);

/**
 * ================================
 * PROMOTION NOTIFICATION
 * ================================
 */
router.post(
  "/promotion/send",
  auth,
  role("COLLEGE_ADMIN"),
  collegeMiddleware,
  sendPromotionNotification
);

module.exports = router;
