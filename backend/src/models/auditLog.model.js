const mongoose = require("mongoose");
const { encrypt, decrypt } = require("../utils/encryption.util");

const auditLogSchema = new mongoose.Schema(
  {
    // College Information
    collegeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "College",
      required: true,
      index: true,
    },

    // User who performed the action
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    userEmail: {
      type: String,
      lowercase: true,
      trim: true,
      index: true,
    },

    userRole: {
      type: String,
      enum: [
        "SUPER_ADMIN",
        "COLLEGE_ADMIN",
        "HOD",
        "TEACHER",
        "STUDENT",
        "PRINCIPAL",
        "ACCOUNTANT",
        "ADMISSION_OFFICER",
        "EXAM_COORDINATOR",
        "PARENT_GUARDIAN",
        "PLATFORM_SUPPORT",
      ],
      required: true,
    },

    // Action Information
    action: {
      type: String,
      required: true,
      enum: [
        "CREATE",
        "UPDATE",
        "DELETE",
        "APPROVE",
        "REJECT",
        "BULK_APPROVE",
        "BULK_DELETE",
        "EXPORT",
        "IMPORT",
        "DEACTIVATE",
        "REACTIVATE",
        "STAFF_CREATED",
        "STAFF_UPDATED",
        "STAFF_ROLE_CHANGED",
        "STAFF_DEACTIVATED",
        "STAFF_REACTIVATED",
        "DEPARTMENT_CREATED",
        "DEPARTMENT_UPDATED",
        "DEPARTMENT_DELETED",
        "DEPARTMENT_DEACTIVATED",
        "DEPARTMENT_REACTIVATED",
        "COURSE_DEACTIVATED",
        "COURSE_REACTIVATED",
        "SUBJECT_DEACTIVATED",
        "SUBJECT_REACTIVATED",
        "HOD_ASSIGNED",
        "TIMETABLE_DELETED",
        "TIMETABLE_ARCHIVED",
        "TIMETABLE_UNARCHIVED",
        "TIMETABLE_PUBLISHED",
        "TIMETABLE_EXCEPTION_CREATED",
        "TIMETABLE_EXCEPTION_UPDATED",
        "TIMETABLE_EXCEPTION_DELETED",
        "TIMETABLE_EXCEPTION_APPROVED",
        "TIMETABLE_EXCEPTION_REJECTED",
        "TIMETABLE_EXCEPTION_WITHDRAWN",
        "OFFER_MADE",
        "ENROLL_CONFIRMED",
        "STAFF_PASSWORD_RESET",
        "COLLEGE_DEACTIVATED",
        "COLLEGE_RESTORED",
        "LEAVE_APPLIED",
        "LEAVE_APPROVED",
        "LEAVE_REJECTED",
        "LEAVE_CANCELLED",
        // Exam module actions (foundation for later steps)
        "EXAM_CREATED",
        "EXAM_PUBLISHED",
        "MARKS_ENTERED",
        "MARKS_UPDATED",
        "RESULT_LOCKED",
        "RESULT_UNLOCKED",
        "RESULT_PUBLISHED",
        "RESULT_PUBLISH_BLOCKED",
        "PROMOTION_RECOMMENDED",
        "PROMOTION_APPROVED",
        "PROMOTION_REJECTED",
        "PROMOTION_EXECUTED",
        // Step 7 — Backlog clearance / supplementary attempt lifecycle
        "BACKLOG_ATTEMPT_CREATED",
        "BACKLOG_ATTEMPT_EVALUATED",
        "BACKLOG_CLEARED",
        "BACKLOG_ATTEMPT_FAILED",
        // Registration fee collection, reconciliation, disputes & Maker-Checker waivers (#608)
        "REGISTRATION_FEE_CONFIG_UPDATED",
        "REGISTRATION_FEE_RULE_CREATED",
        "REGISTRATION_FEE_RULE_UPDATED",
        "REGISTRATION_FEE_RULE_DELETED",
        "REGISTRATION_PAYMENT_INITIATED",
        "REGISTRATION_PAYMENT_VERIFIED",
        "REGISTRATION_PAYMENT_RECONCILED",
        "FEE_WAIVER_REQUESTED",
        "FEE_WAIVER_APPROVED",
        "FEE_WAIVER_REJECTED",
        "REGISTRATION_PAYMENT_REFUNDED",
        "REGISTRATION_PAYMENT_DISPUTED",
        "REGISTRATION_PAYMENT_CHARGED_BACK",
        "ENQUIRY_CONFIG_UPDATED",
        "ENQUIRY_FORM_PUBLISHED",
        "ENQUIRY_FORM_UNPUBLISHED",
        "ENQUIRY_ASSIGNED",
        "ENQUIRY_STATUS_UPDATED",
        "ENQUIRY_FOLLOW_UP_UPDATED",
        "ENQUIRY_NOTE_ADDED",
        "ENQUIRY_EXPORTED",
        "ENQUIRY_CONVERTED",
      ],
      index: true,
    },

    // Resource Information
    resourceType: {
      type: String,
      required: true,
      enum: [
        "Student",
        "StudentApproval",
        "FeeStructure",
        "Course",
        "Subject",
        "Teacher",
        "User",
        "Department",
        "Payment",
        "Document",
        "Timetable",
        "TimetableException",
        "College",
        "Leave",
        // Exam module resource types (foundation for later steps)
        "Exam",
        "StudentMarks",
        "SemesterResult",
        "PromotionDecision",
        "Backlog",
        "BacklogAttempt",
        "RegistrationPayment",
        "RegistrationFeeConfig",
        "RegistrationFeeRule",
        "EnquiryFormConfig",
        "CollegeEnquiry",
      ],
      index: true,
    },

    resourceId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },

    // Data Changes (for UPDATE actions)
    oldValues: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },

    newValues: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },

    // Request Information
    ipAddress: {
      type: String,
      required: true,
      index: true,
    },

    userAgent: {
      type: String,
    },

    endpoint: {
      type: String,
    },

    method: {
      type: String,
      enum: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    },

    // Additional Context
    metadata: {
      type: Map,
      of: mongoose.Schema.Types.Mixed,
    },

    // Status
    statusCode: {
      type: Number,
    },
  },
  {
    timestamps: true, // Adds createdAt and updatedAt automatically
  },
);

// ==================== INDEXES FOR PERFORMANCE ====================

// Compound index for querying by college and resource
auditLogSchema.index({ collegeId: 1, resourceType: 1, createdAt: -1 });

// Compound index for querying by user actions
auditLogSchema.index({ collegeId: 1, userId: 1, createdAt: -1 });

// Compound index for action types
auditLogSchema.index({ collegeId: 1, action: 1, createdAt: -1 });

// Index for time-range queries
auditLogSchema.index({ createdAt: -1 });

// ==================== STATIC METHODS ====================

// Log an audit event
auditLogSchema.statics.logAudit = async function (auditData) {
  return await this.create(auditData);
};

// ==================== ENCRYPTION HOOKS ===================

const SENSITIVE_FIELDS = ["endpoint", "ipAddress", "userAgent", "userEmail"];

function encryptField(value) {
  if (!value || typeof value !== "string") return value;
  if (String(value).startsWith("ENC:")) return value;
  return "ENC:" + encrypt(String(value));
}

function decryptField(value) {
  if (!value || typeof value !== "string") return value;
  if (!value.startsWith("ENC:")) return value;
  try {
    return decrypt(value.substring(4));
  } catch (e) {
    return "[DECRYPTION_ERROR]";
  }
}

function decryptDoc(doc) {
  if (!doc) return;
  for (const field of SENSITIVE_FIELDS) {
    if (doc[field] !== undefined) {
      doc[field] = decryptField(doc[field]);
    }
  }
}

auditLogSchema.pre("save", async function () {
  for (const field of SENSITIVE_FIELDS) {
    this[field] = encryptField(this[field]);
  }
});

auditLogSchema.pre("findOneAndUpdate", async function () {
  const update = this.getUpdate();
  const paths = update.$set || update;
  for (const field of SENSITIVE_FIELDS) {
    if (paths[field] !== undefined) {
      paths[field] = encryptField(paths[field]);
    }
  }
});

auditLogSchema.post("find", function (docs) {
  docs.forEach(decryptDoc);
});

auditLogSchema.post("findOne", function (doc) {
  decryptDoc(doc);
});

auditLogSchema.statics.findDecrypted = function (query) {
  return this.find(query).then((docs) => {
    docs.forEach(decryptDoc);
    return docs;
  });
};

auditLogSchema.statics.findByIdDecrypted = function (id) {
  return this.findById(id).then((doc) => {
    if (doc) decryptDoc(doc);
    return doc;
  });
};

const AuditLog = mongoose.model("AuditLog", auditLogSchema);
AuditLog.encryptField = encryptField;
AuditLog.decryptField = decryptField;

module.exports = AuditLog;
