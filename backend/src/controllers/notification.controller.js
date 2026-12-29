const mongoose = require("mongoose");
const Notification = require("../models/notification.model");
const NotificationRead = require("../models/notificationRead.model");
const Student = require("../models/student.model");
const Teacher = require("../models/teacher.model");
const User = require("../models/user.model");
const ParentGuardian = require("../models/parentGuardian.model");
const Department = require("../models/department.model");
const {
  getNotificationVisibilityQuery,
  getReadNotificationIds,
  attachReadStatus,
  toObjectId,
} = require("../services/notificationVisibility.service");
const { getHodAuthorizedRecipientIds } = require("../services/hodDepartment.service");
const AppError = require("../utils/AppError");
const ApiResponse = require("../utils/ApiResponse");
const { validateExpiryDate, expiryDateValidatorMessage } = require("../utils/validators");

// Concurrency lock for simultaneous in-flight submissions
const inFlightAdminSubmissions = new Set();

/**
 * Validate that an actionUrl is a safe relative internal path starting with '/'
 * and does not contain a protocol/scheme, '//', or 'javascript:'.
 */
const validateActionUrl = (actionUrl) => {
  if (actionUrl === undefined || actionUrl === null || actionUrl === "") return;
  if (typeof actionUrl !== "string") {
    throw new AppError("actionUrl must be a string", 400, "INVALID_ACTION_URL");
  }
  const trimmed = actionUrl.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ||
    /javascript:/i.test(trimmed)
  ) {
    throw new AppError(
      "actionUrl must be a relative path starting with '/' and cannot contain a URL scheme, '//', or 'javascript:'",
      400,
      "INVALID_ACTION_URL"
    );
  }
};

/**
 * ================================
 * COLLEGE ADMIN – CREATE NOTIFICATION
 * Enhanced with granular targeting (FIX: Issue #7)
 * ================================
 */
exports.createAdminNotification = async (req, res, next) => {
  let inFlightKey = null;
  try {
    const { title, message, type, target, actionUrl, expiresAt, priority,
            target_department, target_course, target_semester, target_users } = req.body;

    const normalizedTitle = String(title || "").trim();
    const normalizedMessage = String(message || "").trim();
    const effectiveTarget = target || "ALL";

    // 🔒 Concurrency Guard: prevent simultaneous duplicate submissions in flight
    inFlightKey = `${req.college_id}:${req.user.id}:${normalizedTitle}:${effectiveTarget}`;
    if (inFlightAdminSubmissions.has(inFlightKey)) {
      throw new AppError(
        "A notification submission with identical content is already being processed. Please wait.",
        409,
        "DUPLICATE_NOTIFICATION"
      );
    }
    inFlightAdminSubmissions.add(inFlightKey);

    // 🔒 Duplicate Protection: check for identical submission within 30-second window
    const DUPLICATE_WINDOW_MS = 30 * 1000;
    const windowStart = new Date(Date.now() - DUPLICATE_WINDOW_MS);

    const duplicateQuery = {
      college_id: req.college_id,
      createdBy: req.user.id,
      title: normalizedTitle,
      message: normalizedMessage,
      target: effectiveTarget,
      createdAt: { $gte: windowStart },
    };

    if (effectiveTarget === "DEPARTMENT" && target_department) {
      duplicateQuery.target_department = target_department;
    } else if (effectiveTarget === "COURSE" && target_course) {
      duplicateQuery.target_course = target_course;
    } else if (effectiveTarget === "SEMESTER" && target_semester) {
      duplicateQuery.target_semester = target_semester;
    }

    const existingDuplicate = await Notification.findOne(duplicateQuery);
    if (existingDuplicate) {
      throw new AppError(
        "A notification with identical content was recently created. Please wait before submitting again.",
        409,
        "DUPLICATE_NOTIFICATION"
      );
    }

    // Validate actionUrl format
    validateActionUrl(actionUrl);

    // Validate target field
    const validTargets = ["ALL", "STUDENTS", "TEACHERS", "HOD", "PARENTS", "DEPARTMENT", "COURSE", "SEMESTER", "INDIVIDUAL"];
    if (target && !validTargets.includes(target)) {
      throw new AppError(`Invalid target. Must be one of: ${validTargets.join(", ")}`, 400, "INVALID_TARGET");
    }

    // Validate priority field
    const validPriorities = ["LOW", "NORMAL", "MEDIUM", "HIGH", "URGENT"];
    if (priority && !validPriorities.includes(priority)) {
      throw new AppError(`Invalid priority. Must be one of: ${validPriorities.join(", ")}`, 400, "INVALID_PRIORITY");
    }

    // Validate expiresAt date format
    if (expiresAt) {
      const expiresDate = new Date(expiresAt);
      if (isNaN(expiresDate.getTime())) {
        throw new AppError("Invalid expiresAt date format", 400, "INVALID_DATE");
      }
      if (!validateExpiryDate(expiresAt)) {
        throw new AppError(expiryDateValidatorMessage, 400, "PAST_EXPIRY_DATE");
      }
    }

    // Validate granular targeting fields based on target type
    if (target === "DEPARTMENT" && !target_department) {
      throw new AppError("target_department is required when target is DEPARTMENT", 400, "MISSING_TARGET_DEPARTMENT");
    }

    if (target === "COURSE" && !target_course) {
      throw new AppError("target_course is required when target is COURSE", 400, "MISSING_TARGET_COURSE");
    }

    if (target === "SEMESTER" && (!target_semester || target_semester < 1 || target_semester > 8)) {
      throw new AppError("target_semester (1-8) is required when target is SEMESTER", 400, "MISSING_TARGET_SEMESTER");
    }

    if (target === "INDIVIDUAL" && (!target_users || !Array.isArray(target_users) || target_users.length === 0)) {
      throw new AppError("target_users array is required when target is INDIVIDUAL", 400, "MISSING_TARGET_USERS");
    }

    // Server-side INDIVIDUAL recipient validation — never trust client
    if (target === "INDIVIDUAL") {
      const ALLOWED_RECIPIENT_ROLES = ["STUDENT", "TEACHER", "HOD", "PARENT_GUARDIAN"];
      const uniqueUserIds = [...new Set(target_users.map(String))];

      if (uniqueUserIds.length === 0) {
        throw new AppError("target_users must contain at least one valid user ID", 400, "MISSING_TARGET_USERS");
      }

      const validObjectIds = uniqueUserIds.filter(id => mongoose.Types.ObjectId.isValid(id));
      if (validObjectIds.length !== uniqueUserIds.length) {
        throw new AppError("One or more target_users IDs are invalid", 400, "INVALID_TARGET_USER_ID");
      }

      const recipients = await User.find({
        _id: { $in: validObjectIds },
        college_id: req.college_id,
        isActive: true,
        role: { $in: ALLOWED_RECIPIENT_ROLES },
      }).select("_id").lean();

      if (recipients.length !== validObjectIds.length) {
        throw new AppError(
          "One or more selected recipients are invalid, inactive, from another college, or have an ineligible role",
          400,
          "INVALID_RECIPIENTS"
        );
      }

      // Use deduplicated IDs for saving
      req.body.target_users = validObjectIds;
    }

    const notification = await Notification.create({
      college_id: req.college_id,
      createdBy: req.user.id,
      createdByRole: "COLLEGE_ADMIN",
      target: target || "ALL",
      title,
      message,
      type: type || "GENERAL",
      priority: priority || "NORMAL",
      actionUrl,
      expiresAt,
      target_department,
      target_course,
      target_semester,
      target_users: target === "INDIVIDUAL" ? req.body.target_users : undefined,
    });

    ApiResponse.created(res, {
      notification
    }, "Notification created successfully");
  } catch (error) {
    next(error);
  } finally {
    if (inFlightKey) {
      inFlightAdminSubmissions.delete(inFlightKey);
    }
  }
};

/**
 * ================================
 * TEACHER – CREATE NOTIFICATION
 * Enhanced with granular targeting (FIX: Issue #7)
 * ================================
 */
exports.createTeacherNotification = async (req, res, next) => {
  try {
    const { title, message, type, target, actionUrl, expiresAt, priority,
            target_department, target_users } = req.body;

    // Validate actionUrl format
    validateActionUrl(actionUrl);

    // Teachers can only target STUDENTS or DEPARTMENT
    const validTeacherTargets = ["STUDENTS", "DEPARTMENT"];
    const effectiveTarget = target || "STUDENTS";

    if (!validTeacherTargets.includes(effectiveTarget)) {
      throw new AppError(`Teachers can only target: ${validTeacherTargets.join(", ")}`, 400, "INVALID_TEACHER_TARGET");
    }

    // Validate priority field
    const validPriorities = ["LOW", "NORMAL", "MEDIUM", "HIGH", "URGENT"];
    if (priority && !validPriorities.includes(priority)) {
      throw new AppError(`Invalid priority. Must be one of: ${validPriorities.join(", ")}`, 400, "INVALID_PRIORITY");
    }

    // Validate expiresAt date format
    if (expiresAt) {
      const expiresDate = new Date(expiresAt);
      if (isNaN(expiresDate.getTime())) {
        throw new AppError("Invalid expiresAt date format", 400, "INVALID_DATE");
      }
      if (!validateExpiryDate(expiresAt)) {
        throw new AppError(expiryDateValidatorMessage, 400, "PAST_EXPIRY_DATE");
      }
    }

    // Validate granular targeting fields
    let validatedDepartmentId;
    if (effectiveTarget === "DEPARTMENT") {
      if (!target_department) {
        throw new AppError("target_department is required when target is DEPARTMENT", 400, "MISSING_TARGET_DEPARTMENT");
      }
      if (!mongoose.Types.ObjectId.isValid(target_department)) {
        throw new AppError("Invalid target_department", 400, "INVALID_TARGET_DEPARTMENT");
      }
      const department = await Department.findOne({
        _id: target_department,
        college_id: req.college_id,
      })
        .select("_id")
        .lean();
      if (!department) {
        throw new AppError("Selected department does not belong to this college", 403, "INVALID_TARGET_DEPARTMENT");
      }
      validatedDepartmentId = department._id;
    }

    const notification = await Notification.create({
      college_id: req.college_id,
      createdBy: req.user.id,
      createdByRole: "TEACHER",
      target: effectiveTarget,
      title,
      message,
      type: type || "GENERAL",
      priority: priority || "NORMAL",
      actionUrl,
      expiresAt,
      target_department: validatedDepartmentId,
      target_users: undefined,
    });

    ApiResponse.created(res, {
      notification
    }, "Notification created successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * ================================
 * HOD – CREATE NOTIFICATION
 *
 * Security model (HOD):
 *   HOD -> Own College -> Own Department -> Authorized recipients only
 *
 * The authoritative HOD department is resolved by hodDepartment.middleware
 * (req.hodDepartment) from the authenticated user's Teacher record. The
 * backend NEVER trusts client-supplied college_id, department_id,
 * target_department, createdBy, createdByRole or createdByDepartment.
 * ================================
 */
exports.createHodNotification = async (req, res, next) => {
  try {
    // Authoritative HOD department resolved by hodDepartment middleware
    const hodDepartmentId = req.hodDepartment;

    const { title, message, type, target, actionUrl, expiresAt, priority,
            target_department, target_users } = req.body;

    // Validate actionUrl format
    validateActionUrl(actionUrl);

    const validHodTargets = ["STUDENTS", "TEACHERS", "HOD", "DEPARTMENT", "INDIVIDUAL"];
    const effectiveTarget = target || "STUDENTS";

    if (!validHodTargets.includes(effectiveTarget)) {
      throw new AppError(`HODs can only target: ${validHodTargets.join(", ")}`, 400, "INVALID_HOD_TARGET");
    }

    const validPriorities = ["LOW", "NORMAL", "MEDIUM", "HIGH", "URGENT"];
    if (priority && !validPriorities.includes(priority)) {
      throw new AppError(`Invalid priority. Must be one of: ${validPriorities.join(", ")}`, 400, "INVALID_PRIORITY");
    }

    if (expiresAt) {
      const expiresDate = new Date(expiresAt);
      if (isNaN(expiresDate.getTime())) {
        throw new AppError("Invalid expiresAt date format", 400, "INVALID_DATE");
      }
      if (!validateExpiryDate(expiresAt)) {
        throw new AppError(expiryDateValidatorMessage, 400, "PAST_EXPIRY_DATE");
      }
    }

    // --- DEPARTMENT target: must equal the HOD's own department ---
    if (effectiveTarget === "DEPARTMENT") {
      if (!target_department) {
        throw new AppError("target_department is required when target is DEPARTMENT", 400, "MISSING_TARGET_DEPARTMENT");
      }
      if (!mongoose.Types.ObjectId.isValid(target_department)) {
        throw new AppError("Invalid target_department", 400, "INVALID_TARGET_DEPARTMENT");
      }
      if (target_department.toString() !== hodDepartmentId.toString()) {
        throw new AppError(
          "HOD can only target their own department",
          403,
          "HOD_DEPARTMENT_MISMATCH"
        );
      }
    }

    // --- INDIVIDUAL target: every recipient must be within HOD's department ---
    if (effectiveTarget === "INDIVIDUAL") {
      if (!target_users || !Array.isArray(target_users) || target_users.length === 0) {
        throw new AppError("target_users array is required when target is INDIVIDUAL", 400, "MISSING_TARGET_USERS");
      }

      const uniqueUserIds = [...new Set(target_users.map(String))];
      if (uniqueUserIds.length === 0) {
        throw new AppError("target_users must contain at least one valid user ID", 400, "MISSING_TARGET_USERS");
      }

      const validObjectIds = uniqueUserIds.filter((id) =>
        mongoose.Types.ObjectId.isValid(id)
      );
      if (validObjectIds.length !== uniqueUserIds.length) {
        throw new AppError("One or more target_users IDs are invalid", 400, "INVALID_TARGET_USER_ID");
      }

      // Server-side department authorization for every selected recipient
      const authorizedIds = await getHodAuthorizedRecipientIds({
        userIds: validObjectIds,
        collegeId: req.college_id,
        departmentId: hodDepartmentId,
      });

      if (authorizedIds.size !== validObjectIds.length) {
        throw new AppError(
          "One or more selected recipients are outside your department, from another college, inactive, or have an ineligible role",
          403,
          "UNAUTHORIZED_RECIPIENTS"
        );
      }

      req.body.target_users = validObjectIds;
    }

    // --- Build notification. college_id / createdBy / createdByRole /
    // createdByDepartment are SERVER-SIDE TRUTH only. ---
    const notification = await Notification.create({
      college_id: req.college_id,
      createdBy: req.user.id,
      createdByRole: "HOD",
      createdByDepartment: hodDepartmentId,
      target: effectiveTarget,
      title,
      message,
      type: type || "GENERAL",
      priority: priority || "NORMAL",
      actionUrl,
      expiresAt,
      target_department: effectiveTarget === "DEPARTMENT" ? hodDepartmentId : undefined,
      target_users: effectiveTarget === "INDIVIDUAL" ? req.body.target_users : undefined,
    });

    ApiResponse.created(res, {
      notification,
    }, "Notification created successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * ================================
 * STUDENT – VIEW NOTIFICATIONS
 * Sees: Admin + Teacher notifications (with granular targeting - FIX: Issue #7)
 * ================================
 */
exports.getStudentNotifications = async (req, res, next) => {
  try {
    const student = await Student.findOne({
      user_id: req.user.id,
      college_id: req.college_id,
      status: { $in: ["APPROVED", "ENROLLED"] }
    }).select("department_id course_id currentSemester approvedAt createdAt");

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student profile not found"
      });
    }

    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId: req.user.id,
      studentProfile: student,
    });

     const notifications = await Notification.find(visibilityQuery)
       .populate("target_department", "name code")
       .populate("target_course", "name code")
       .populate({ path: "createdBy", model: "User", select: "name role email" })
       .sort({ createdAt: -1 });

     const adminNotifications = [];
     const teacherNotifications = [];
     const hodNotifications = [];

     notifications.forEach((n) => {
       if (n.createdByRole === "TEACHER") {
         teacherNotifications.push(n);
       } else if (n.createdByRole === "HOD") {
         hodNotifications.push(n);
       } else {
         adminNotifications.push(n);
       }
     });

     ApiResponse.success(res, {
       count: notifications.length,
       adminNotifications: await attachReadStatus(adminNotifications, req.user.id),
       teacherNotifications: await attachReadStatus(teacherNotifications, req.user.id),
       hodNotifications: await attachReadStatus(hodNotifications, req.user.id),
     }, "Admin notifications fetched successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * ================================
 * HOD – VIEW NOTIFICATIONS
 * Sees: Admin + HOD notifications (same pattern as Teacher)
 * ================================
 */
exports.getHodNotifications = async (req, res, next) => {
  try {
    let teacherProfile = null;
    if (req.user.role === "TEACHER" || req.user.role === "HOD") {
      teacherProfile = await Teacher.findOne({
        user_id: req.user.id,
        college_id: req.college_id,
        status: "ACTIVE",
      }).select("_id user_id department_id");
    }

    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId: req.user.id,
      teacherProfile,
    });

    const notifications = await Notification.find(visibilityQuery)
      .populate("target_department", "name code")
      .populate("target_course", "name code")
      .populate({ path: "createdBy", model: "User", select: "name role email" })
      .sort({ createdAt: -1 });

    const myNotifications = [];
    const adminNotifications = [];
    const teacherNotifications = [];

    notifications.forEach((n) => {
      const creatorIdStr = n.createdBy ? String(n.createdBy._id || n.createdBy) : null;
      if (n.createdByRole === "HOD" && creatorIdStr === req.user.id) {
        myNotifications.push(n);
      } else if (n.createdByRole === "TEACHER") {
        teacherNotifications.push(n);
      } else if (n.createdByRole === "COLLEGE_ADMIN") {
        adminNotifications.push(n);
      }
    });

    ApiResponse.success(res, {
      myNotifications: await attachReadStatus(myNotifications, req.user.id),
      adminNotifications: await attachReadStatus(adminNotifications, req.user.id),
      teacherNotifications: await attachReadStatus(teacherNotifications, req.user.id),
    }, "HOD notifications fetched successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * ================================
 * TEACHER – VIEW NOTIFICATIONS
 * Sees: Admin notifications + HOD notifications (targeted individually)
 * ================================
 */
exports.getTeacherNotifications = async (req, res, next) => {
  try {
    let teacherProfile = null;
    if (req.user.role === "TEACHER" || req.user.role === "HOD") {
      teacherProfile = await Teacher.findOne({
        user_id: req.user.id,
        college_id: req.college_id,
        status: "ACTIVE",
      }).select("_id user_id department_id");
    }

    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId: req.user.id,
      teacherProfile,
    });

    const notifications = await Notification.find(visibilityQuery)
      .populate("target_department", "name code")
      .populate("target_course", "name code")
      .populate({ path: "createdBy", model: "User", select: "name role email" })
      .sort({ createdAt: -1 });

    const myNotifications = [];
    const adminNotifications = [];
    const hodNotifications = [];

    notifications.forEach((n) => {
      const creatorIdStr = n.createdBy ? String(n.createdBy._id || n.createdBy) : null;
      if (n.createdByRole === "TEACHER" && creatorIdStr === req.user.id) {
        myNotifications.push(n);
      } else if (n.createdByRole === "COLLEGE_ADMIN") {
        adminNotifications.push(n);
      } else if (n.createdByRole === "HOD") {
        hodNotifications.push(n);
      }
    });

    ApiResponse.success(res, {
      myNotifications: await attachReadStatus(myNotifications, req.user.id),
      adminNotifications: await attachReadStatus(adminNotifications, req.user.id),
      hodNotifications: await attachReadStatus(hodNotifications, req.user.id),
    }, "Teacher notifications fetched successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * ================================
 * COLLEGE ADMIN – VIEW ALL NOTIFICATIONS
 * (Admin + Teacher)
 * ================================
 */
exports.getAdminNotifications = async (req, res, next) => {
  try {
    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId: req.user.id,
      includeOwnBroadcasts: true,
    });

    const notifications = await Notification.find(visibilityQuery)
      .populate("target_department", "name code")
      .populate("target_course", "name code")
      .populate({ path: "createdBy", model: "User", select: "name role email" })
      .sort({ createdAt: -1 });

    const myNotifications = [];
    const staffNotifications = [];
    const enquiryNotifications = [];

    const STAFF_ALL_READER_ROLES = new Set(["PRINCIPAL", "ACCOUNTANT", "EXAM_COORDINATOR"]);

    notifications.forEach((n) => {
      const creatorIdStr = n.createdBy ? String(n.createdBy._id || n.createdBy) : null;
      const isTargetedToSelf =
        Array.isArray(n.target_users) &&
        n.target_users.some((u) => u.toString() === req.user.id);
      const isTargetedSystemEnquiry =
        n.createdByRole === "SYSTEM" &&
        n.type === "ENQUIRY" &&
        isTargetedToSelf;
      if (isTargetedSystemEnquiry) {
        // Step 8A: SYSTEM enquiry alerts addressed to this user.
        myNotifications.push(n);
        enquiryNotifications.push(n);
      } else if (n.createdByRole === "SYSTEM" && isTargetedToSelf) {
        // System alerts (e.g. FEE dispute/mismatch alerts to ACCOUNTANT)
        myNotifications.push(n);
      } else if (
        n.createdByRole === "COLLEGE_ADMIN" &&
        (creatorIdStr === req.user.id ||
          isTargetedToSelf ||
          (n.target === "ALL" && STAFF_ALL_READER_ROLES.has(req.user.role)))
      ) {
        myNotifications.push(n);
      } else if (n.createdByRole === "TEACHER") {
        staffNotifications.push(n);
      }
    });

    ApiResponse.success(res, {
      myNotifications: await attachReadStatus(myNotifications, req.user.id),
      staffNotifications: await attachReadStatus(staffNotifications, req.user.id),
      enquiryNotifications: await attachReadStatus(enquiryNotifications, req.user.id),
    }, "Admin notifications fetched successfully");
  } catch (error) {
    next(error);
  }
};

exports.getNotificationById = async (req, res, next) => {
  try {
    const notificationId = toObjectId(req.params.notificationId, "Notification ID");
    let studentProfile = null;
    let teacherProfile = null;

    if (req.user.role === "STUDENT") {
      studentProfile = await Student.findOne({
        user_id: req.user.id,
        college_id: req.college_id,
        status: { $in: ["APPROVED", "ENROLLED"] }
      }).select("department_id course_id currentSemester approvedAt createdAt");

      if (!studentProfile) {
        return res.status(404).json({
          success: false,
          message: "Student profile not found"
        });
      }
    }

    if (req.user.role === "TEACHER" || req.user.role === "HOD") {
      teacherProfile = await Teacher.findOne({
        user_id: req.user.id,
        college_id: req.college_id,
        status: "ACTIVE",
      }).select("_id user_id department_id");
    }

    // PARENT_GUARDIAN: visibility query handles student lookup internally
    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId: req.user.id,
      studentProfile,
      teacherProfile,
    });

    const notification = await Notification.findOne({
      ...visibilityQuery,
      _id: notificationId,
    })
      .populate("target_department", "name code")
      .populate("target_course", "name code")
      .populate({ path: "createdBy", model: "User", select: "name role email" });

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found"
      });
    }

    const [notificationWithReadStatus] = await attachReadStatus([notification], req.user.id);

    return res.status(200).json({
      success: true,
      notification: notificationWithReadStatus,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * ================================
 * UPDATE NOTIFICATION
 * Rule:
 * - Admin can update ONLY admin notifications
 * - Teacher can update ONLY teacher notifications
 * ================================
 */
exports.updateNotification = async (req, res, next) => {
  try {
    const notification = await Notification.findById(req.params.id);

    if (!notification) {
      return res.status(404).json({ message: "Notification not found" });
    }

    // Ownership + role check
    if (
      !notification.createdBy ||
      notification.createdBy.toString() !== req.user.id ||
      notification.createdByRole !== req.user.role
    ) {
      return res.status(403).json({
        message: "Access denied: cannot update this notification"
      });
    }

    // Validate expiresAt if provided
    if (req.body.expiresAt) {
      const expiresDate = new Date(req.body.expiresAt);
      if (isNaN(expiresDate.getTime())) {
        throw new AppError("Invalid expiresAt date format", 400, "INVALID_DATE");
      }
      if (!validateExpiryDate(req.body.expiresAt)) {
        throw new AppError(expiryDateValidatorMessage, 400, "PAST_EXPIRY_DATE");
      }
    }

    // Validate actionUrl if provided
    if (req.body.actionUrl !== undefined) {
      validateActionUrl(req.body.actionUrl);
    }

    notification.title = req.body.title ?? notification.title;
    notification.message = req.body.message ?? notification.message;
    notification.type = req.body.type ?? notification.type;
    notification.actionUrl = req.body.actionUrl ?? notification.actionUrl;
    notification.expiresAt = req.body.expiresAt ?? notification.expiresAt;
    notification.isActive =
      typeof req.body.isActive === "boolean"
        ? req.body.isActive
        : notification.isActive;

    await notification.save();

    ApiResponse.success(res, {
      notification
    }, "Notification updated successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * ================================
 * DELETE NOTIFICATION
 * Rule:
 * - Admin deletes admin notifications
 * - Teacher deletes teacher notifications
 * ================================
 */
exports.deleteNotification = async (req, res, next) => {
  try {
    const notification = await Notification.findById(req.params.id);

    if (!notification) {
      return res.status(404).json({ message: "Notification not found" });
    }

    if (
      !notification.createdBy ||
      notification.createdBy.toString() !== req.user.id ||
      notification.createdByRole !== req.user.role
    ) {
      return res.status(403).json({
        message: "Access denied: cannot delete this notification"
      });
    }

    await notification.deleteOne();

    ApiResponse.success(res, null, "Notification deleted successfully");
  } catch (error) {
    next(error);
  }
};


exports.getStudentNotificationCount = async (req, res, next) => {
  try {
    const userId = req.user.id;

    if (!req.college_id) {
      throw new AppError("College ID not available. Please login again.", 403, "COLLEGE_ID_MISSING");
    }

    const student = await Student.findOne({
      user_id: userId,
      college_id: req.college_id,
      status: { $in: ["APPROVED", "ENROLLED"] }
    }).select("department_id course_id currentSemester approvedAt createdAt");

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student profile not found"
      });
    }

     const readIds = await getReadNotificationIds(userId);
     const visibilityQuery = await getNotificationVisibilityQuery({
       collegeId: req.college_id,
       role: req.user.role,
       userId,
       studentProfile: student,
     });

     const adminCount = await Notification.countDocuments({
       ...visibilityQuery,
       _id: { $nin: readIds },
       createdByRole: { $nin: ["TEACHER", "HOD"] }
     });

     const teacherCount = await Notification.countDocuments({
       ...visibilityQuery,
       _id: { $nin: readIds },
       createdByRole: "TEACHER"
     });

     // HOD created (department-scoped) notifications visible to this student
     const hodCount = await Notification.countDocuments({
       ...visibilityQuery,
       _id: { $nin: readIds },
       createdByRole: "HOD"
     });

     ApiResponse.success(res, {
       adminCount,
       teacherCount,
       hodCount,
       total: adminCount + teacherCount + hodCount
     }, "Notification count fetched successfully");
  } catch (error) {
    next(error);
  }
};

exports.getTeacherNotificationCount = async (req, res, next) => {
  try {
    const userId = req.user.id;

    if (!req.college_id) {
      throw new AppError("College ID not available. Please login again.", 403, "COLLEGE_ID_MISSING");
    }

    let teacherProfile = null;
    if (req.user.role === "TEACHER" || req.user.role === "HOD") {
      teacherProfile = await Teacher.findOne({
        user_id: userId,
        college_id: req.college_id,
        status: "ACTIVE",
      }).select("_id user_id department_id");
    }

    const readIds = await getReadNotificationIds(userId);
    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId,
      teacherProfile,
    });

    const total = await Notification.countDocuments({
      ...visibilityQuery,
      _id: { $nin: readIds },
    });

    const adminCount = await Notification.countDocuments({
      ...visibilityQuery,
      _id: { $nin: readIds },
      createdByRole: { $nin: ["TEACHER", "HOD"] },
    });

    const hodCount = await Notification.countDocuments({
      ...visibilityQuery,
      _id: { $nin: readIds },
      createdByRole: "HOD",
    });

    ApiResponse.success(res, {
      myCount: total,
      adminCount,
      hodCount,
      total,
    }, "Teacher notification count fetched successfully");
  } catch (error) {
    next(error);
  }
};

exports.getHodNotificationCount = async (req, res, next) => {
  try {
    const userId = req.user.id;

    if (!req.college_id) {
      throw new AppError("College ID not available. Please login again.", 403, "COLLEGE_ID_MISSING");
    }

    let teacherProfile = null;
    if (req.user.role === "TEACHER" || req.user.role === "HOD") {
      teacherProfile = await Teacher.findOne({
        user_id: userId,
        college_id: req.college_id,
        status: "ACTIVE",
      }).select("_id user_id department_id");
    }

    const userObjectId = toObjectId(userId, "User ID");
    const readIds = await getReadNotificationIds(userId);
    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId,
      teacherProfile,
    });

    const unreadQuery = {
      ...visibilityQuery,
      _id: { $nin: readIds },
      createdBy: { $ne: userObjectId },
    };

    const total = await Notification.countDocuments(unreadQuery);

    const adminCount = await Notification.countDocuments({
      ...unreadQuery,
      createdByRole: { $nin: ["TEACHER", "HOD"] },
    });

    const teacherCount = await Notification.countDocuments({
      ...unreadQuery,
      createdByRole: "TEACHER",
    });

    ApiResponse.success(res, {
      myCount: total,
      adminCount,
      teacherCount,
      total,
    }, "HOD notification count fetched successfully");
  } catch (error) {
    next(error);
  }
};

exports.getAdminNotificationCount = async (req, res, next) => {
  try {
    const userId = req.user.id;

    if (!req.college_id) {
      throw new AppError("College ID not available. Please login again.", 403, "COLLEGE_ID_MISSING");
    }

    const userObjectId = toObjectId(userId, "User ID");
    const readIds = await getReadNotificationIds(userId);
    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId,
      // Unread badge = inbox. Admin-authored broadcasts aimed at STUDENTS,
      // PARENTS, TEACHERS, HOD, DEPARTMENT, COURSE or SEMESTER must not be
      // counted against the admin who sent them.
      includeOwnBroadcasts: false,
    });

    const unreadQuery = {
      ...visibilityQuery,
      _id: { $nin: readIds },
      createdBy: { $ne: userObjectId },
    };

    const total = await Notification.countDocuments(unreadQuery);

    const staffCount = await Notification.countDocuments({
      ...unreadQuery,
      createdByRole: "TEACHER",
    });

    const myCount = total - staffCount;

    ApiResponse.success(res, {
      myCount,
      staffCount,
      total,
    }, "Admin notification count fetched successfully");
  } catch (error) {
    next(error);
  }
};

exports.getSuperAdminNotificationCount = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const userObjectId = toObjectId(userId, "User ID");
    const readIds = await getReadNotificationIds(userId);
    const visibilityQuery = await getNotificationVisibilityQuery({
      role: "SUPER_ADMIN",
      userId,
    });

    const unreadQuery = {
      ...visibilityQuery,
      _id: { $nin: readIds },
      createdBy: { $ne: userObjectId },
    };

    const total = await Notification.countDocuments(unreadQuery);

    ApiResponse.success(
      res,
      { total },
      "Super Admin notification count fetched successfully"
    );
  } catch (error) {
    next(error);
  }
};

exports.getParentNotifications = async (req, res, next) => {
  try {
    const parent = await ParentGuardian.findOne({
      user_id: req.user.id,
      college_id: req.college_id,
    }).select("student_ids");

    if (!parent || !parent.student_ids || parent.student_ids.length === 0) {
      return ApiResponse.success(res, {
        adminNotifications: [],
        teacherNotifications: [],
        hodNotifications: [],
      }, "Parent notifications fetched successfully");
    }

    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId: req.user.id,
    });

    const notifications = await Notification.find(visibilityQuery)
      .populate("target_department", "name code")
      .populate("target_course", "name code")
      .populate({ path: "createdBy", model: "User", select: "name role email" })
      .sort({ createdAt: -1 });

    const adminNotifications = [];
    const teacherNotifications = [];
    const hodNotifications = [];

    notifications.forEach((n) => {
      if (n.createdByRole === "TEACHER") {
        teacherNotifications.push(n);
      } else if (n.createdByRole === "HOD") {
        hodNotifications.push(n);
      } else {
        adminNotifications.push(n);
      }
    });

    ApiResponse.success(res, {
      adminNotifications: await attachReadStatus(adminNotifications, req.user.id),
      teacherNotifications: await attachReadStatus(teacherNotifications, req.user.id),
      hodNotifications: await attachReadStatus(hodNotifications, req.user.id),
    }, "Parent notifications fetched successfully");
  } catch (error) {
    next(error);
  }
};

exports.getParentNotificationCount = async (req, res, next) => {
  try {
    const userId = req.user.id;

    if (!req.college_id) {
      throw new AppError("College ID not available. Please login again.", 403, "COLLEGE_ID_MISSING");
    }

    const parent = await ParentGuardian.findOne({
      user_id: userId,
      college_id: req.college_id,
    }).select("student_ids");

    if (!parent || !parent.student_ids || parent.student_ids.length === 0) {
      return ApiResponse.success(res, {
        adminCount: 0,
        teacherCount: 0,
        hodCount: 0,
        total: 0,
      }, "Parent notification count fetched successfully");
    }

    const readIds = await getReadNotificationIds(userId);
    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId,
    });

    const adminCount = await Notification.countDocuments({
      ...visibilityQuery,
      _id: { $nin: readIds },
      createdByRole: { $nin: ["TEACHER", "HOD"] },
    });

    const teacherCount = await Notification.countDocuments({
      ...visibilityQuery,
      _id: { $nin: readIds },
      createdByRole: "TEACHER",
    });

    const hodCount = await Notification.countDocuments({
      ...visibilityQuery,
      _id: { $nin: readIds },
      createdByRole: "HOD",
    });

    ApiResponse.success(res, {
      adminCount,
      teacherCount,
      hodCount,
      total: adminCount + teacherCount + hodCount,
    }, "Parent notification count fetched successfully");
  } catch (error) {
    next(error);
  }
};

exports.getUnreadForBell = async (req, res, next) => {
  try {
    if (!req.college_id && req.user?.role !== "SUPER_ADMIN") {
      throw new AppError("College ID not available. Please login again.", 403, "COLLEGE_ID_MISSING");
    }

    const readIds = await getReadNotificationIds(req.user.id);
    let studentProfile = null;
    let teacherProfile = null;

    if (req.user.role === "STUDENT") {
      studentProfile = await Student.findOne({
        user_id: req.user.id,
        college_id: req.college_id,
        status: { $in: ["APPROVED", "ENROLLED"] }
      }).select("department_id course_id currentSemester approvedAt createdAt");

      if (!studentProfile) {
        return ApiResponse.success(res, [], "Unread notifications fetched successfully");
      }
    }

    if (req.user.role === "TEACHER" || req.user.role === "HOD") {
      teacherProfile = await Teacher.findOne({
        user_id: req.user.id,
        college_id: req.college_id,
        status: "ACTIVE",
      }).select("_id user_id department_id");
    }

    // PARENT_GUARDIAN: visibility query handles student lookup internally
    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: req.user.role,
      userId: req.user.id,
      studentProfile,
      teacherProfile,
      // Bell = inbox. For COLLEGE_ADMIN/PRINCIPAL this stops the admin from
      // seeing their own student/parent/teacher/HOD-only broadcasts here.
      includeOwnBroadcasts: false,
    });

    const userObjectId = toObjectId(req.user.id, "User ID");
    const unread = await Notification.find({
      ...visibilityQuery,
      _id: { $nin: readIds },
      createdBy: { $ne: userObjectId },
    })
      .sort({ createdAt: -1 })
      .limit(20);

    ApiResponse.success(res, unread, "Unread notifications fetched successfully");
  } catch (err) {
    next(err);
  }
};

exports.markAllAsRead = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role;

    if (!req.college_id && userRole !== "SUPER_ADMIN") {
      throw new AppError(
        "College ID not available. Please login again.",
        403,
        "COLLEGE_ID_MISSING",
      );
    }

    const readIds = await getReadNotificationIds(userId);
    let studentProfile = null;
    let teacherProfile = null;

    if (userRole === "STUDENT") {
      studentProfile = await Student.findOne({
        user_id: userId,
        college_id: req.college_id,
        status: { $in: ["APPROVED", "ENROLLED"] }
      }).select("department_id course_id currentSemester approvedAt createdAt");

      if (!studentProfile) {
        return ApiResponse.success(
          res,
          { markedCount: 0, totalUnread: 0 },
          "No unread notifications",
        );
      }
    }

    if (userRole === "TEACHER" || userRole === "HOD") {
      teacherProfile = await Teacher.findOne({
        user_id: userId,
        college_id: req.college_id,
        status: "ACTIVE",
      }).select("_id user_id department_id");
    }

    // PARENT_GUARDIAN: visibility query handles student lookup internally
    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role: userRole,
      userId,
      studentProfile,
      teacherProfile,
    });

    const unreadNotifications = await Notification.find({
      ...visibilityQuery,
      _id: { $nin: readIds },
    }).select("_id");
    const unreadIds = unreadNotifications.map((n) => n._id);

    if (unreadIds.length === 0) {
      return ApiResponse.success(
        res,
        { markedCount: 0, totalUnread: 0 },
        "No unread notifications",
      );
    }

    await NotificationRead.insertMany(
      unreadIds.map((notificationId) => ({
        notification_id: notificationId,
        user_id: userId,
        role: userRole,
        readAt: new Date(),
      })),
      { ordered: false },
    );

    ApiResponse.success(
      res,
      { markedCount: unreadIds.length, totalUnread: 0 },
      `Marked ${unreadIds.length} notifications as read`,
    );
  } catch (error) {
    next(error);
  }
};

exports.markAsRead = async (req, res, next) => {
  try {
    const { notificationId } = req.params;
    const { id: userId, role } = req.user;
    const safeNotificationId = toObjectId(notificationId, "Notification ID");
    let studentProfile = null;
    let teacherProfile = null;

    if (role === "STUDENT") {
      studentProfile = await Student.findOne({
        user_id: userId,
        college_id: req.college_id,
        status: { $in: ["APPROVED", "ENROLLED"] }
      }).select("department_id course_id currentSemester approvedAt createdAt");

      if (!studentProfile) {
        return res.status(404).json({
          success: false,
          message: "Student profile not found"
        });
      }
    }

    if (role === "TEACHER" || role === "HOD") {
      teacherProfile = await Teacher.findOne({
        user_id: userId,
        college_id: req.college_id,
        status: "ACTIVE",
      }).select("_id user_id department_id");
    }

    // PARENT_GUARDIAN: visibility query handles student lookup internally
    const visibilityQuery = await getNotificationVisibilityQuery({
      collegeId: req.college_id,
      role,
      userId,
      studentProfile,
      teacherProfile,
    });

    const notification = await Notification.findOne({
      ...visibilityQuery,
      _id: safeNotificationId,
    }).select("_id");

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found"
      });
    }

    await NotificationRead.findOneAndUpdate(
      {
        notification_id: safeNotificationId,
        user_id: userId,
      },
      {
        notification_id: safeNotificationId,
        user_id: userId,
        role,
        readAt: new Date(),
      },
      { upsert: true },
    );

    ApiResponse.success(res, null, "Notification marked as read");
  } catch (error) {
    next(error);
  }
};

/**
 * ================================
 * ELIGIBLE RECIPIENTS FOR INDIVIDUAL TARGET
 * Secure tenant-scoped endpoint for the recipient selector.
 *
 * COLLEGE_ADMIN: college-wide eligible recipients (existing behavior, unchanged).
 * HOD:          ONLY users within the HOD's own department + same college.
 * Authorization/filtering always happens server-side — never "fetch-all then
 * filter on the frontend".
 * ================================
 */
exports.getEligibleRecipients = async (req, res, next) => {
  try {
    const { search = "" } = req.query;
    const ALLOWED_ROLES = ["STUDENT", "TEACHER", "HOD", "PARENT_GUARDIAN"];

    const normalizedRole = String(req.user.role || "").toUpperCase();

    // Base candidate query (active + same college + allowed roles)
    const query = {
      college_id: req.college_id,
      isActive: true,
      role: { $in: ALLOWED_ROLES },
    };

    if (search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { email: { $regex: escaped, $options: "i" } },
      ];
    }

    // HOD: narrow candidates to the HOD's own department (server-side only).
    // Query dept-scoped directly — never fetch college-wide then filter.
    if (normalizedRole === "HOD") {
      const { resolveHodDepartment, getHodAuthorizedRecipientIds } = require("../services/hodDepartment.service");
      const { department } = await resolveHodDepartment({
        userId: req.user.id,
        collegeId: req.college_id,
      });

      // Collect user_ids that belong to this department via Student/Teacher records,
      // then intersect with the active-user + allowed-role + search filter.
      const Teacher = require("../models/teacher.model");
      const Student = require("../models/student.model");
      const ParentGuardian = require("../models/parentGuardian.model");

      const deptTeachers = await Teacher.find({
        college_id: req.college_id,
        department_id: department._id,
        status: "ACTIVE",
      }).select("user_id").lean();

      const deptStudents = await Student.find({
        college_id: req.college_id,
        department_id: department._id,
        status: { $in: ["APPROVED", "ENROLLED"] },
      }).select("user_id _id").lean();

      const deptStudentIds = deptStudents.map((s) => s._id);
      const deptParents = deptStudentIds.length > 0
        ? await ParentGuardian.find({
            college_id: req.college_id,
            student_ids: { $in: deptStudentIds },
          }).select("user_id").lean()
        : [];

      const deptUserIds = [
        ...deptTeachers.map((t) => t.user_id),
        ...deptStudents.map((s) => s.user_id),
        ...deptParents.map((p) => p.user_id),
      ].filter(Boolean);

      if (deptUserIds.length === 0) {
        ApiResponse.success(res, [], "Eligible recipients fetched successfully");
        return;
      }

      const scopedQuery = {
        ...query,
        _id: { $in: deptUserIds },
      };

      const users = await User.find(scopedQuery)
        .select("_id name email role")
        .limit(50)
        .lean();

      ApiResponse.success(res, users, "Eligible recipients fetched successfully");
      return;
    }

    // COLLEGE_ADMIN (and PRINCIPAL fallback): existing college-wide behavior
    const users = await User.find(query)
      .select("_id name email role")
      .limit(50)
      .lean();

    ApiResponse.success(res, users, "Eligible recipients fetched successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * ================================
 * SEND PROMOTION NOTIFICATION
 * Rule: Only COLLEGE_ADMIN can send promotion notifications
 * ================================
 */
exports.sendPromotionNotification = async (req, res, next) => {
  try {
    const { studentId, studentName, newSemester, newAcademicYear, adminName } = req.body;

    if (!studentId) {
      return ApiResponse.error(res, "Student ID is required", "MISSING_STUDENT_ID", 400);
    }

    const studentQuery = mongoose.Types.ObjectId.isValid(studentId)
      ? { $or: [{ _id: studentId }, { user_id: studentId }], college_id: req.college_id }
      : { user_id: studentId, college_id: req.college_id };

    const student = await Student.findOne(studentQuery)
      .select("_id user_id name")
      .lean();

    if (!student || !student.user_id) {
      return ApiResponse.error(
        res,
        "Student not found or student has no linked user account in this college",
        "STUDENT_NOT_FOUND",
        404
      );
    }

    const resolvedStudentName = studentName || student.name || "Student";

    await Notification.create({
      college_id: req.college_id,
      createdBy: new mongoose.Types.ObjectId(req.user.id),
      createdByRole: "COLLEGE_ADMIN",
      target: "INDIVIDUAL",
      target_users: [student.user_id],
      title: "🎓 Promotion Approved",
      message: `Congratulations ${resolvedStudentName}! You have been promoted to Semester ${newSemester} (${newAcademicYear}) by ${adminName || "College Administration"}.`,
      type: "ACADEMIC",
      priority: "HIGH",
      actionUrl: "/student/profile",
    });

    ApiResponse.success(res, null, "Notification sent successfully");
  } catch (error) {
    next(error);
  }
}; 







