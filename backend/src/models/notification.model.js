const mongoose = require("mongoose");
const {
  validateExpiryDate,
  expiryDateValidatorMessage,
} = require("../utils/validators");

const notificationSchema = new mongoose.Schema(
  {
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "College",
      required: function () {
        return this.target !== "SUPER_ADMIN" && this.createdByRole !== "SYSTEM";
      },
      default: null,
    },

    createdByRole: {
      type: String,
      enum: [
        "COLLEGE_ADMIN",
        "ADMISSION_OFFICER",
        "TEACHER",
        "HOD",
        "EXAM_COORDINATOR",
        "SYSTEM",
      ],
      required: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      required: function () {
        return this.createdByRole !== "SYSTEM";
      },
      default: null,
    },

    // Department scope of the creator.
    // Set ONLY for HOD-created notifications (from the authenticated HOD's
    // resolved department). Never accepted from the client. Used by the
    // visibility service to enforce HOD department isolation. Optional for
    // backward-compatibility with existing COLLEGE_ADMIN/TEACHER notifications.
    createdByDepartment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      default: null,
    },

    // 📢 Notification Content
    title: {
      type: String,
      required: true,
      trim: true,
    },

    message: {
      type: String,
      required: true,
    },

    type: {
      type: String,
      enum: [
        "GENERAL",
        "ACADEMIC",
        "EXAM",
        "FEE",
        "ATTENDANCE",
        "EVENT",
        "ASSIGNMENT",
        "URGENT",
        "ENQUIRY",
      ],
      default: "GENERAL",
    },

    // Priority level for notifications
    priority: {
      type: String,
      enum: ["LOW", "NORMAL", "MEDIUM", "HIGH", "URGENT"],
      default: "NORMAL",
    },

    // 🎯 Target audience (enhanced for granular targeting - FIX: Issue #7)
    target: {
      type: String,
      enum: [
        "ALL",
        "STUDENTS",
        "TEACHERS",
        "HOD",
        "PARENTS",
        "DEPARTMENT",
        "COURSE",
        "SEMESTER",
        "INDIVIDUAL",
        "SUPER_ADMIN",
      ],
      required: true,
      default: "ALL",
    },

    // Granular targeting fields (FIX: Issue #7 - Notification Target Audience Limitation)
    target_department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      default: null,
    },

    target_course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      default: null,
    },

    target_semester: {
      type: Number,
      min: 1,
      max: 8,
      default: null,
    },

    // For individual targeting (multiple users)
    target_users: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    // Explicit role-level audience restriction (used for auto-generated & targeted alerts)
    targetRoles: [
      {
        type: String,
        enum: [
          "SUPER_ADMIN",
          "COLLEGE_ADMIN",
          "PRINCIPAL",
          "HOD",
          "TEACHER",
          "STUDENT",
          "PARENT_GUARDIAN",
          "ACCOUNTANT",
          "ADMISSION_OFFICER",
          "EXAM_COORDINATOR",
        ],
      },
    ],

    // Optional metadata
    actionUrl: String, // frontend redirect
    promotionDecisionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PromotionDecision",
      default: null,
    },
    relatedInquiryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Inquiry",
      default: null,
    },
    // College enquiry (Step 8A) — separate from the Super Admin B2B
    // relatedInquiryId above; never reuse that field/index for enquiries.
    relatedCollegeEnquiryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CollegeEnquiry",
      default: null,
    },
    expiresAt: {
      type: Date,
      validate: {
        validator: function (value) {
          if (!value) return true;
          return validateExpiryDate(value);
        },
        message: (props) =>
          `${props.value} is not a valid expiry date. ${expiryDateValidatorMessage}`,
      },
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    isRead: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

// ⚡ PERFORMANCE: Indexes for common queries
notificationSchema.index({ college_id: 1, target: 1 }); // College and target filtering
notificationSchema.index({ college_id: 1, createdAt: -1 }); // Latest notifications
notificationSchema.index({ college_id: 1, isActive: 1 }); // Active notifications
notificationSchema.index({ target: 1, type: 1 }); // Target and type filtering
// New indexes for granular targeting
notificationSchema.index({ college_id: 1, target_department: 1 }); // Department targeting
// Department scope of the HOD creator (for HOD department-isolation scoping)
notificationSchema.index({
  college_id: 1,
  createdByRole: 1,
  createdByDepartment: 1,
}); // HOD department scoping
notificationSchema.index({ college_id: 1, target_course: 1 }); // Course targeting
notificationSchema.index({ college_id: 1, target_semester: 1 }); // Semester targeting
// Optimized compound index for dashboard queries
notificationSchema.index({ college_id: 1, target: 1, isActive: 1 }); // Exact match for dashboard
notificationSchema.index({ college_id: 1, isActive: 1, createdAt: -1 }); // Active notifications sorted
// Index for INDIVIDUAL targeting
notificationSchema.index({ college_id: 1, target_users: 1 }); // Individual user targeting
notificationSchema.index({ college_id: 1, targetRoles: 1 }); // Role-scoped visibility filtering
// Unique index to prevent duplicate notifications for same workflow action
notificationSchema.index(
  {
    college_id: 1,
    createdByRole: 1,
    target: 1,
    target_users: 1,
    title: 1,
    createdAt: 1,
  },
  {
    name: "idx_notification_dedupe",
    unique: true,
    partialFilterExpression: {
      target: "INDIVIDUAL",
      isActive: true,
    },
  },
);

notificationSchema.index(
  { promotionDecisionId: 1, target_users: 1 },
  {
    name: "idx_promotion_notification_dedupe",
    unique: true,
    partialFilterExpression: { promotionDecisionId: { $type: "objectId" } },
  },
);

// Unique index to prevent duplicate notifications for the same inquiry
notificationSchema.index(
  { relatedInquiryId: 1 },
  {
    name: "idx_enquiry_notification_dedupe",
    unique: true,
    partialFilterExpression: { relatedInquiryId: { $type: "objectId" } },
  },
);

// Dedupe for college-enquiry notifications (Step 8A), modeled on
// idx_promotion_notification_dedupe. Enquiry notifications are created
// per-recipient with a single-element target_users array, so a unique
// compound index on { relatedCollegeEnquiryId, target_users } is safe
// here (unlike a multi-recipient array, where multikey uniqueness could
// reject unrelated documents sharing one recipient). The partial filter
// scopes it to college-enquiry notifications only; existing documents
// without the field are unaffected. The service also checks existence
// first and treats duplicate-key errors as a no-op.
notificationSchema.index(
  { relatedCollegeEnquiryId: 1, target_users: 1 },
  {
    name: "idx_college_enquiry_notification_dedupe",
    unique: true,
    partialFilterExpression: { relatedCollegeEnquiryId: { $type: "objectId" } },
  },
);

notificationSchema.index({ target: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
