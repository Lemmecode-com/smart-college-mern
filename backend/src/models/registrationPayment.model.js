const mongoose = require("mongoose");
const {
  REGISTRATION_PAYMENT_STATUS,
  WAIVER_STATUS,
  WAIVER_REASON_CATEGORIES,
} = require("../utils/constants");

const attemptSchema = new mongoose.Schema(
  {
    attemptId: {
      type: String,
      required: true,
      trim: true,
    },
    gateway: {
      type: String,
      enum: ["RAZORPAY", "STRIPE"],
      required: true,
    },
    orderId: {
      type: String,
      trim: true,
      default: null,
    },
    sessionId: {
      type: String,
      trim: true,
      default: null,
    },
    transactionId: {
      type: String,
      trim: true,
      default: null,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: Object.values(REGISTRATION_PAYMENT_STATUS),
      required: true,
      default: REGISTRATION_PAYMENT_STATUS.INITIATED,
    },
    failureReason: {
      type: String,
      default: null,
    },
    initiatedAt: {
      type: Date,
      default: Date.now,
    },
    processingAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false },
);

/**
 * Append-only immutable audit history for every state transition & webhook event (#608)
 */
const transactionEventSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      trim: true,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
    },
    source: {
      type: String,
      enum: [
        "REGISTRATION_INIT",
        "CHECKOUT_API",
        "VERIFY_API",
        "WEBHOOK",
        "CRON",
        "MANUAL_RECONCILE",
        "WAIVER_WORKFLOW",
      ],
      required: true,
    },
    previousStatus: {
      type: String,
      default: null,
    },
    newStatus: {
      type: String,
      required: true,
    },
    gateway: {
      type: String,
      enum: ["RAZORPAY", "STRIPE", null],
      default: null,
    },
    gatewayEventId: {
      type: String,
      trim: true,
      default: null,
    },
    gatewayRefId: {
      type: String,
      trim: true,
      default: null,
    },
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    actorRole: {
      type: String,
      default: null,
    },
    notes: {
      type: String,
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    occurredAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
);

const refundEntrySchema = new mongoose.Schema(
  {
    refundId: {
      type: String,
      required: true,
      trim: true,
    },
    gateway: {
      type: String,
      enum: ["RAZORPAY", "STRIPE"],
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    reason: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      default: "PROCESSED",
    },
    processedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
);

/**
 * Authoritative ledger for public admission Registration Fee payments (#608).
 * Intentionally separated from post-approval course StudentFee installments.
 */
const registrationPaymentSchema = new mongoose.Schema(
  {
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "College",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    // Historical snapshot of College registrationFeeConfig at time of registration
    feeConfigSnapshot: {
      enabled: { type: Boolean, default: true },
      amount: { type: Number, required: true, min: 0 },
      currency: { type: String, default: "INR", uppercase: true, trim: true },
      allowManualFeeWaiver: { type: Boolean, default: false },
      ruleId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "RegistrationFeeRule",
        default: null,
      },
      source: {
        type: String,
        enum: ["RULE", "DEFAULT", "DISABLED", null],
        default: null,
      },
      departmentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Department",
        default: null,
      },
      courseId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Course",
        default: null,
      },
      category: { type: String, default: null },
      resolvedAt: { type: Date, default: null },
      configUpdatedAt: { type: Date, default: null },
      configUpdatedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },
      capturedAt: { type: Date, default: Date.now },
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    refundedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    netAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: Object.values(REGISTRATION_PAYMENT_STATUS),
      default: REGISTRATION_PAYMENT_STATUS.INITIATED,
      index: true,
    },
    paymentGateway: {
      type: String,
      enum: ["RAZORPAY", "STRIPE", null],
      default: null,
    },
    activeOrderId: {
      type: String,
      trim: true,
      default: null,
    },
    activeSessionId: {
      type: String,
      trim: true,
      default: null,
    },
    activeAttemptExpiresAt: {
      type: Date,
      default: null,
    },
    activeCheckoutUrl: {
      type: String,
      default: null,
    },
    checkoutLockToken: {
      type: String,
      default: null,
    },
    checkoutLockExpiresAt: {
      type: Date,
      default: null,
    },
    razorpayOrderId: {
      type: String,
      trim: true,
      default: null,
    },
    razorpayPaymentId: {
      type: String,
      trim: true,
      default: null,
    },
    stripeSessionId: {
      type: String,
      trim: true,
      default: null,
    },
    stripePaymentIntentId: {
      type: String,
      trim: true,
      default: null,
    },
    transactionId: {
      type: String,
      trim: true,
      default: null,
    },
    receiptNumber: {
      type: String,
      trim: true,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    receiptEmailSentAt: {
      type: Date,
      default: null,
    },
    confirmationEmailSentAt: {
      type: Date,
      default: null,
    },
    paymentTokenHash: {
      type: String,
      default: null,
    },
    paymentTokenExpiresAt: {
      type: Date,
      default: null,
    },
    resumeLinkTokenHash: {
      type: String,
      default: null,
    },
    resumeLinkTokenExpiresAt: {
      type: Date,
      default: null,
    },
    resumeLinkTokenUsedAt: {
      type: Date,
      default: null,
    },
    processedWebhookEventIds: {
      type: [String],
      default: [],
    },
    attempts: {
      type: [attemptSchema],
      default: [],
    },
    events: {
      type: [transactionEventSchema],
      default: [],
    },
    refunds: {
      type: [refundEntrySchema],
      default: [],
    },
    dispute: {
      disputeId: { type: String, trim: true, default: null },
      gateway: { type: String, enum: ["RAZORPAY", "STRIPE", null], default: null },
      reason: { type: String, default: null },
      amount: { type: Number, default: 0 },
      status: {
        type: String,
        enum: ["NONE", "OPEN", "UNDER_REVIEW", "WON", "LOST"],
        default: "NONE",
      },
      openedAt: { type: Date, default: null },
      resolvedAt: { type: Date, default: null },
      notes: { type: String, default: null },
    },
    reconciliationStatus: {
      type: String,
      enum: ["FLAGGED", "REQUIRES_ACTION", "RECONCILED", null],
      default: null,
      index: true,
    },
    reconciliationFlag: {
      type: String,
      default: null,
    },
    reconciliationCheckedAt: {
      type: Date,
      default: null,
    },
    reconciliationNotes: {
      type: String,
      default: null,
    },
    reconciledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reconciledAt: {
      type: Date,
      default: null,
    },
    waiver: {
      status: {
        type: String,
        enum: Object.values(WAIVER_STATUS),
        default: WAIVER_STATUS.NONE,
        index: true,
      },
      reasonCategory: {
        type: String,
        enum: [...WAIVER_REASON_CATEGORIES, null],
        default: null,
      },
      reasonDetails: {
        type: String,
        trim: true,
        default: null,
      },
      requestedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },
      requestedByRole: {
        type: String,
        default: null,
      },
      requestedAt: {
        type: Date,
        default: null,
      },
      reviewedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },
      reviewedByRole: {
        type: String,
        default: null,
      },
      reviewedAt: {
        type: Date,
        default: null,
      },
      reviewRemarks: {
        type: String,
        trim: true,
        default: null,
      },
    },
  },
  { timestamps: true },
);

registrationPaymentSchema.index(
  { college_id: 1, student_id: 1 },
  { unique: true, name: "college_student_registration_payment_unique" },
);
registrationPaymentSchema.index({ college_id: 1, status: 1 });
registrationPaymentSchema.index({ college_id: 1, reconciliationStatus: 1 });
registrationPaymentSchema.index({ college_id: 1, "waiver.status": 1 });
registrationPaymentSchema.index({ razorpayOrderId: 1 }, { sparse: true });
registrationPaymentSchema.index({ razorpayPaymentId: 1 }, { sparse: true });
registrationPaymentSchema.index({ stripeSessionId: 1 }, { sparse: true });
registrationPaymentSchema.index({ stripePaymentIntentId: 1 }, { sparse: true });
registrationPaymentSchema.index({ transactionId: 1 }, { sparse: true });
registrationPaymentSchema.index({ paymentTokenHash: 1 }, { sparse: true });
registrationPaymentSchema.index({ resumeLinkTokenHash: 1 }, { sparse: true });
registrationPaymentSchema.index({ "attempts.orderId": 1 }, { sparse: true });
registrationPaymentSchema.index({ "attempts.sessionId": 1 }, { sparse: true });
registrationPaymentSchema.index({ processedWebhookEventIds: 1 }, { sparse: true });

module.exports = mongoose.model(
  "RegistrationPayment",
  registrationPaymentSchema,
);

