const crypto = require("crypto");
const mongoose = require("mongoose");
const CollegePaymentConfig = require("../models/collegePaymentConfig.model");
const RegistrationPayment = require("../models/registrationPayment.model");
const RegistrationFeeRule = require("../models/registrationFeeRule.model");
const Student = require("../models/student.model");
const College = require("../models/college.model");
const Course = require("../models/course.model");
const Department = require("../models/department.model");
const User = require("../models/user.model");
const Notification = require("../models/notification.model");
const AppError = require("../utils/AppError");
const logger = require("../utils/logger");
const auditLogService = require("./auditLog.service");
const securityAuditService = require("./securityAudit.service");
const emailService = require("./email.service");
const { buildFrontendUrl } = require("../utils/urlBuilder");
const {
  STUDENT_STATUS,
  REGISTRATION_PAYMENT_STATUS,
  STUDENT_REGISTRATION_FEE_STATUS,
  WAIVER_STATUS,
  ROLE,
} = require("../utils/constants");

const PAYMENT_TOKEN_TTL_MS = 72 * 60 * 60 * 1000;
const REGISTRATION_RESUME_LINK_TTL_MS = 45 * 60 * 1000;

const SETTLED_STATUSES = new Set([
  REGISTRATION_PAYMENT_STATUS.SUCCESSFUL,
  REGISTRATION_PAYMENT_STATUS.PAID,
  REGISTRATION_PAYMENT_STATUS.WAIVED,
]);

const RETRIABLE_STATUSES = new Set([
  REGISTRATION_PAYMENT_STATUS.INITIATED,
  REGISTRATION_PAYMENT_STATUS.FAILED,
  REGISTRATION_PAYMENT_STATUS.CANCELLED,
  REGISTRATION_PAYMENT_STATUS.EXPIRED,
]);

const NON_SETTLED_RECOVERABLE_STATUSES = [
  REGISTRATION_PAYMENT_STATUS.INITIATED,
  REGISTRATION_PAYMENT_STATUS.PROCESSING,
  REGISTRATION_PAYMENT_STATUS.FAILED,
  REGISTRATION_PAYMENT_STATUS.CANCELLED,
  REGISTRATION_PAYMENT_STATUS.EXPIRED,
];

const IMMUTABLE_POST_SETTLEMENT_STATUSES = new Set([
  REGISTRATION_PAYMENT_STATUS.SUCCESSFUL,
  REGISTRATION_PAYMENT_STATUS.PAID,
  REGISTRATION_PAYMENT_STATUS.WAIVED,
  REGISTRATION_PAYMENT_STATUS.REFUNDED,
  REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
  REGISTRATION_PAYMENT_STATUS.DISPUTED,
  REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
]);

/**
 * Hash a raw public payment token using SHA-256 before persistence.
 */
function hashPaymentToken(rawToken) {
  return crypto
    .createHash("sha256")
    .update(String(rawToken || ""))
    .digest("hex");
}

/**
 * Generate a scoped public registration payment token and expiry.
 */
function generatePaymentTokenPair() {
  const rawToken = crypto.randomBytes(32).toString("hex");
  return {
    rawToken,
    tokenHash: hashPaymentToken(rawToken),
    expiresAt: new Date(Date.now() + PAYMENT_TOKEN_TTL_MS),
  };
}

function hashRegistrationResumeToken(rawToken) {
  return crypto
    .createHash("sha256")
    .update(String(rawToken || ""))
    .digest("hex");
}

function generateRegistrationResumeTokenPair() {
  const rawToken = crypto.randomBytes(32).toString("hex");
  return {
    rawToken,
    tokenHash: hashRegistrationResumeToken(rawToken),
    expiresAt: new Date(Date.now() + REGISTRATION_RESUME_LINK_TTL_MS),
  };
}

async function issueRegistrationResumeLinkToken(paymentId) {
  const tokenPair = generateRegistrationResumeTokenPair();
  const payment = await RegistrationPayment.findOneAndUpdate(
    { _id: paymentId },
    {
      $set: {
        resumeLinkTokenHash: tokenPair.tokenHash,
        resumeLinkTokenExpiresAt: tokenPair.expiresAt,
        resumeLinkTokenUsedAt: null,
      },
    },
    { new: true },
  );

  if (!payment) return null;
  return { ...tokenPair, payment };
}

function dispatchRegistrationResumeLinkEmail({ rawToken, payment, student, college }) {
  setImmediate(() => {
    let resumeUrl;
    try {
      resumeUrl = buildFrontendUrl(`/register/pay/${encodeURIComponent(rawToken)}`);
    } catch {
      logger.logError("Could not build registration payment resume link", {
        collegeId: college?._id,
        registrationPaymentId: payment?._id,
      });
      return;
    }

    emailService
      .sendRegistrationPaymentResumeLink({
        to: student.email,
        studentName: student.fullName,
        collegeName: college.name,
        collegeId: college._id,
        resumeUrl,
      })
      .catch(() => {
        logger.logError("Failed to send registration payment resume link", {
          collegeId: college?._id,
          registrationPaymentId: payment?._id,
        });
      });
  });
}

async function markRegistrationResumeLinkUsed(paymentId) {
  return RegistrationPayment.findOneAndUpdate(
    {
      _id: paymentId,
      resumeLinkTokenHash: { $ne: null },
      resumeLinkTokenUsedAt: null,
    },
    { $set: { resumeLinkTokenUsedAt: new Date() } },
    { new: true },
  );
}

/**
 * Resolve normalized flat Registration Fee settings for a college (Phase 1).
 */
function resolveCollegeRegistrationFeePolicy(college) {
  const cfg = college?.registrationFeeConfig || {};
  const amount = Number(cfg.amount) || 0;
  const rawEnabled = Boolean(cfg.enabled);
  const enabled = rawEnabled && amount > 0;
  return {
    enabled,
    rawEnabled,
    amount,
    currency: (cfg.currency || "INR").toUpperCase(),
    allowManualFeeWaiver: Boolean(cfg.allowManualFeeWaiver),
    enableRuleOverrides: cfg.enableRuleOverrides !== false,
  };
}

/**
 * Resolve applicable Registration Fee using 6-tier priority (single source of truth):
 * 1) course + category
 * 2) course (all categories)
 * 3) department + category
 * 4) department (all categories)
 * 5) category only
 * 6) college default (College.registrationFeeConfig)
 *
 * Always scopes every query to college._id and ignores disabled/orphaned rules.
 */
async function resolveRegistrationFee({
  college,
  departmentId = null,
  courseId = null,
  category = null,
}) {
  const policy = resolveCollegeRegistrationFeePolicy(college);

  if (!college || !college._id || !policy.rawEnabled) {
    return {
      enabled: false,
      amount: 0,
      currency: policy.currency,
      source: "DISABLED",
      ruleId: null,
      allowManualFeeWaiver: policy.allowManualFeeWaiver,
    };
  }

  if (!policy.enableRuleOverrides) {
    return {
      enabled: policy.enabled,
      amount: policy.enabled ? policy.amount : 0,
      currency: policy.currency,
      source: policy.enabled ? "DEFAULT" : "DISABLED",
      ruleId: null,
      allowManualFeeWaiver: policy.allowManualFeeWaiver,
    };
  }

  const normalizedCategory = category
    ? String(category).trim().toUpperCase()
    : null;

  let activeCourseId = null;
  let effectiveDeptId =
    departmentId && mongoose.Types.ObjectId.isValid(String(departmentId))
      ? String(departmentId)
      : null;

  if (courseId && mongoose.Types.ObjectId.isValid(String(courseId))) {
    const courseDoc = await Course.findOne({
      _id: courseId,
      college_id: college._id,
    })
      .select("department_id status isActive")
      .lean();

    const courseActive =
      courseDoc &&
      courseDoc.status !== "INACTIVE" &&
      courseDoc.isActive !== false;

    if (courseActive) {
      const courseDeptStr = courseDoc.department_id
        ? String(courseDoc.department_id)
        : null;
      if (!effectiveDeptId || (courseDeptStr && courseDeptStr === effectiveDeptId)) {
        activeCourseId = String(courseDoc._id);
        if (!effectiveDeptId && courseDeptStr) {
          effectiveDeptId = courseDeptStr;
        }
      }
    }
  }

  let activeDeptId = null;
  if (effectiveDeptId) {
    const deptDoc = await Department.findOne({
      _id: effectiveDeptId,
      college_id: college._id,
    })
      .select("status isActive")
      .lean();

    if (deptDoc && deptDoc.status !== "INACTIVE" && deptDoc.isActive !== false) {
      activeDeptId = String(deptDoc._id);
    } else {
      // Inactive or deleted department invalidates course-level rules under it as well
      activeCourseId = null;
    }
  }

  const activeRules = await RegistrationFeeRule.find({
    college_id: college._id,
    enabled: true,
    currency: policy.currency,
  }).lean();

  const matchesId = (fieldVal, targetStr) =>
    Boolean(targetStr && fieldVal && String(fieldVal) === targetStr);

  let matchedRule = null;

  if (activeCourseId && normalizedCategory) {
    matchedRule =
      activeRules.find(
        (r) =>
          matchesId(r.course_id, activeCourseId) &&
          (!r.department_id || matchesId(r.department_id, activeDeptId)) &&
          r.category === normalizedCategory,
      ) || null;
  }

  if (!matchedRule && activeCourseId) {
    matchedRule =
      activeRules.find(
        (r) =>
          matchesId(r.course_id, activeCourseId) &&
          (!r.department_id || matchesId(r.department_id, activeDeptId)) &&
          !r.category,
      ) || null;
  }

  if (!matchedRule && activeDeptId && normalizedCategory) {
    matchedRule =
      activeRules.find(
        (r) =>
          matchesId(r.department_id, activeDeptId) &&
          !r.course_id &&
          r.category === normalizedCategory,
      ) || null;
  }

  if (!matchedRule && activeDeptId) {
    matchedRule =
      activeRules.find(
        (r) =>
          matchesId(r.department_id, activeDeptId) &&
          !r.course_id &&
          !r.category,
      ) || null;
  }

  if (!matchedRule && normalizedCategory) {
    matchedRule =
      activeRules.find(
        (r) =>
          !r.department_id &&
          !r.course_id &&
          r.category === normalizedCategory,
      ) || null;
  }

  if (matchedRule) {
    return {
      enabled: true,
      amount: Math.round(Number(matchedRule.amount) * 100) / 100,
      currency: policy.currency,
      source: "RULE",
      ruleId: matchedRule._id,
      allowManualFeeWaiver: policy.allowManualFeeWaiver,
    };
  }

  if (policy.enabled) {
    return {
      enabled: true,
      amount: policy.amount,
      currency: policy.currency,
      source: "DEFAULT",
      ruleId: null,
      allowManualFeeWaiver: policy.allowManualFeeWaiver,
    };
  }

  return {
    enabled: false,
    amount: 0,
    currency: policy.currency,
    source: "DISABLED",
    ruleId: null,
    allowManualFeeWaiver: policy.allowManualFeeWaiver,
  };
}

/**
 * Capture an immutable historical snapshot of College.registrationFeeConfig
 * and the resolved rule at applicant registration time (#608 Safeguard #6).
 */
function buildFeeConfigSnapshot(college, resolvedFee = null, context = {}) {
  const cfg = college?.registrationFeeConfig || {};
  const policy = resolveCollegeRegistrationFeePolicy(college);
  const now = new Date();
  return {
    enabled: resolvedFee ? Boolean(resolvedFee.enabled) : policy.enabled,
    amount:
      resolvedFee && resolvedFee.amount !== undefined
        ? Number(resolvedFee.amount)
        : policy.amount,
    currency: resolvedFee?.currency || policy.currency,
    allowManualFeeWaiver: policy.allowManualFeeWaiver,
    ruleId: resolvedFee?.ruleId || null,
    source: resolvedFee?.source || (policy.enabled ? "DEFAULT" : "DISABLED"),
    departmentId: context?.departmentId || null,
    courseId: context?.courseId || null,
    category: context?.category
      ? String(context.category).trim().toUpperCase()
      : null,
    resolvedAt: resolvedFee ? now : null,
    configUpdatedAt: cfg.updatedAt || null,
    configUpdatedBy: cfg.updatedBy || null,
    capturedAt: now,
  };
}

/**
 * Build an immutable transaction event object for RegistrationPayment.events[].
 */
function buildTransactionEvent({
  eventType,
  source,
  previousStatus = null,
  newStatus,
  gateway = null,
  gatewayEventId = null,
  gatewayRefId = null,
  actorUser = null,
  notes = null,
  metadata = null,
}) {
  return {
    eventId: `EVT-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
    eventType,
    source,
    previousStatus,
    newStatus,
    gateway,
    gatewayEventId,
    gatewayRefId,
    actorUserId: actorUser?.id || actorUser?._id || null,
    actorRole: actorUser?.role || null,
    notes,
    metadata,
    occurredAt: new Date(),
  };
}

/**
 * Fetch active public gateway options for a college (never exposes keySecret/webhookSecret).
 */
async function getCollegePublicPaymentOptions(collegeId) {
  const configs = await CollegePaymentConfig.find({
    collegeId,
    isActive: true,
    "configuration.enabled": { $ne: false },
  })
    .select("gatewayCode credentials.keyId configuration.currency configuration.testMode")
    .lean();

  const gateways = configs.map((c) => ({
    code: c.gatewayCode,
    ...(c.gatewayCode === "razorpay" ? { keyId: c.credentials?.keyId || null } : {}),
    currency: (c.configuration?.currency || "INR").toUpperCase(),
    testMode: Boolean(c.configuration?.testMode),
  }));

  const defaultGateway = gateways.length === 1 ? gateways[0].code : null;
  return {
    gateways,
    count: gateways.length,
    defaultGateway,
    allowChoice: gateways.length > 1,
    hasActiveGateway: gateways.length > 0,
  };
}

/**
 * Ensure at least one payment gateway is active before enabling online registration fee.
 */
async function assertActiveGatewayConfigured(collegeId) {
  const options = await getCollegePublicPaymentOptions(collegeId);
  if (!options.hasActiveGateway) {
    throw new AppError(
      "Cannot enable online registration fee without an active payment gateway (Stripe or Razorpay).",
      400,
      "PAYMENT_GATEWAY_NOT_CONFIGURED",
    );
  }
  return options;
}

/**
 * Prevent disabling or deleting the last active gateway while registration fee collection is enabled.
 */
async function assertCanDisableOrDeleteGateway(collegeId, targetGatewayCode) {
  const college = await College.findById(collegeId)
    .select("registrationFeeConfig.enabled")
    .lean();
  if (!college?.registrationFeeConfig?.enabled) {
    return;
  }
  const options = await getCollegePublicPaymentOptions(collegeId);
  const hasOtherActiveGateway = options.gateways.some(
    (g) => g.code !== String(targetGatewayCode || "").toLowerCase(),
  );
  if (!hasOtherActiveGateway) {
    throw new AppError(
      "Cannot disable or delete the last active payment gateway while registration fee collection is enabled. Disable registration fee collection first or enable another gateway.",
      409,
      "REGISTRATION_FEE_REQUIRES_GATEWAY",
    );
  }
}

/**
 * Build deterministic receipt number for a RegistrationPayment document.
 */
function generateRegistrationReceiptNumber(paymentId) {
  const year = new Date().getFullYear();
  return `RCPT-REG-${String(paymentId).slice(-6).toUpperCase()}-${year}`;
}

/**
 * Strip sensitive internal hashes before returning RegistrationPayment to clients.
 */
function sanitizePublicRegistrationPayment(payment) {
  if (!payment) return null;
  const obj = payment.toObject ? payment.toObject() : { ...payment };
  delete obj.paymentTokenHash;
  delete obj.resumeLinkTokenHash;
  delete obj.resumeLinkTokenExpiresAt;
  delete obj.resumeLinkTokenUsedAt;
  return obj;
}

/**
 * Validate a public checkout token against RegistrationPayment (multi-tenant & expiry checked).
 */
async function verifyScopedPaymentToken({ rawToken, studentId = null, collegeId = null }) {
  if (!rawToken || typeof rawToken !== "string" || !rawToken.trim()) {
    throw new AppError("Registration payment token is required", 401, "PAYMENT_TOKEN_MISSING");
  }

  const query = { paymentTokenHash: hashPaymentToken(rawToken.trim()) };
  if (studentId) query.student_id = studentId;
  if (collegeId) query.college_id = collegeId;

  const payment = await RegistrationPayment.findOne(query);
  if (!payment) {
    throw new AppError("Invalid registration payment token", 401, "INVALID_PAYMENT_TOKEN");
  }

  if (
    payment.paymentTokenExpiresAt &&
    new Date(payment.paymentTokenExpiresAt).getTime() < Date.now()
  ) {
    throw new AppError(
      "Registration payment link expired. Request a new email link to continue.",
      401,
      "PAYMENT_TOKEN_EXPIRED",
    );
  }

  return payment;
}

async function claimRegistrationReceiptEmail(paymentId) {
  return RegistrationPayment.findOneAndUpdate(
    { _id: paymentId, receiptEmailSentAt: null },
    { $set: { receiptEmailSentAt: new Date() } },
    { new: true },
  );
}

async function claimRegistrationConfirmationEmail(paymentId) {
  return RegistrationPayment.findOneAndUpdate(
    { _id: paymentId, confirmationEmailSentAt: null },
    { $set: { confirmationEmailSentAt: new Date() } },
    { new: true },
  );
}

/**
 * Dispatch receipt + admission-queue confirmation emails once using atomic claims.
 */
async function dispatchPostPaymentEmails({ payment, student }) {
  if (!payment || !student) return;

  const [claimedReceipt, claimedConfirm] = await Promise.all([
    claimRegistrationReceiptEmail(payment._id),
    claimRegistrationConfirmationEmail(payment._id),
  ]);

  if (!claimedReceipt && !claimedConfirm) return;

  const college = await College.findById(student.college_id).select("name");
  const course = student.course_id
    ? await Course.findById(student.course_id).select("name")
    : null;

  if (claimedReceipt) {
    try {
      await emailService.sendPaymentReceiptEmail({
        to: student.email,
        studentName: student.fullName,
        installment: {
          name: `Registration Fee (${payment.receiptNumber || "Online"})`,
          amount: payment.paidAmount || payment.amount,
          taxBreakdown: null,
        },
        totalFee: payment.amount,
        paidAmount: payment.paidAmount || payment.amount,
        remainingAmount: 0,
        collegeId: student.college_id,
      });
    } catch (emailErr) {
      logger.logError("Failed to send registration receipt email", {
        error: emailErr.message,
        paymentId: payment._id,
        studentId: student._id,
      });
    }
  }

  if (claimedConfirm) {
    try {
      await emailService.sendRegistrationSuccessEmail({
        to: student.email,
        studentName: student.fullName,
        collegeName: college?.name || "Our College",
        courseName: course?.name,
        admissionYear: student.admissionYear,
        collegeId: student.college_id,
      });
    } catch (emailErr) {
      logger.logError("Failed to send registration confirmation email", {
        error: emailErr.message,
        paymentId: payment._id,
        studentId: student._id,
      });
    }
  }
}

/**
 * Notify active COLLEGE_ADMIN & ACCOUNTANT users upon DISPUTED or CHARGED_BACK event.
 */
async function notifyCollegeFinanceOfDispute({
  collegeId,
  student,
  payment,
  reason,
  isChargeback = false,
}) {
  try {
    const targets = await User.find({
      college_id: collegeId,
      role: { $in: [ROLE.COLLEGE_ADMIN, ROLE.ACCOUNTANT] },
      isActive: true,
    })
      .select("_id")
      .lean();

    if (targets.length === 0) return;

    await Notification.create({
      college_id: collegeId,
      createdByRole: "SYSTEM",
      createdBy: null,
      title: isChargeback
        ? "URGENT: Registration Payment Charged Back (Lost)"
        : "Registration Payment Disputed — Admission Frozen",
      message: `A ${payment.paymentGateway || "gateway"} ${
        isChargeback ? "chargeback was finalized (LOST)" : "dispute was opened"
      } (${payment.currency} ${payment.paidAmount || payment.amount}) for applicant ${
        student?.fullName || "Unknown"
      } (${student?.email || ""}). Admission review is blocked.${
        reason ? ` Reason: ${reason}` : ""
      }`,
      type: "FEE",
      priority: "URGENT",
      target: "INDIVIDUAL",
      target_users: targets.map((u) => u._id),
      targetRoles: [ROLE.COLLEGE_ADMIN, ROLE.ACCOUNTANT],
    });
  } catch (err) {
    logger.logError("Failed to create registration dispute notification", {
      error: err.message,
      collegeId,
      paymentId: payment?._id,
    });
  }
}

async function notifyCollegeFinanceOfMismatch({
  collegeId,
  student,
  payment,
  code,
  message,
}) {
  try {
    const targets = await User.find({
      college_id: collegeId,
      role: { $in: [ROLE.ACCOUNTANT, ROLE.COLLEGE_ADMIN] },
      isActive: true,
    })
      .select("_id")
      .lean();

    if (targets.length === 0) return;

    await Notification.create({
      college_id: collegeId,
      createdByRole: "SYSTEM",
      createdBy: null,
      title:
        code === "CURRENCY_MISMATCH"
          ? "URGENT: Registration Payment Currency Mismatch"
          : "URGENT: Registration Payment Amount Mismatch",
      message: `${message} for applicant ${student?.fullName || "Unknown"} (${
        student?.email || ""
      }). Manual Finance reconciliation is required.`,
      type: "FEE",
      priority: "URGENT",
      target: "INDIVIDUAL",
      target_users: targets.map((u) => u._id),
      targetRoles: [ROLE.ACCOUNTANT, ROLE.COLLEGE_ADMIN],
    });
  } catch (err) {
    logger.logError("Failed to create registration mismatch notification", {
      error: err.message,
      collegeId,
      paymentId: payment?._id,
    });
  }
}

async function handleRegistrationSettlementMismatch({
  existing,
  student,
  code,
  eventType,
  message,
  gateway,
  gatewayRefId,
  webhookEventId,
  actorUser,
  req,
  source,
}) {
  const dedupFilter = webhookEventId
    ? { _id: existing._id, processedWebhookEventIds: { $ne: webhookEventId } }
    : { _id: existing._id };

  const updateDoc = {
    $set: {
      reconciliationStatus: "REQUIRES_ACTION",
      reconciliationFlag: message,
      reconciliationCheckedAt: new Date(),
    },
    $push: {
      events: buildTransactionEvent({
        eventType,
        source,
        previousStatus: existing.status,
        newStatus: existing.status,
        gateway: gateway || existing.paymentGateway,
        gatewayEventId: webhookEventId,
        gatewayRefId,
        actorUser,
        notes: message,
      }),
    },
  };

  if (webhookEventId) {
    updateDoc.$addToSet = { processedWebhookEventIds: webhookEventId };
  }

  const claimed = await RegistrationPayment.findOneAndUpdate(
    dedupFilter,
    updateDoc,
    { new: true },
  );

  // If claimed is null due to duplicate webhookEventId, skip duplicate SecurityAudit & Notification
  if (claimed) {
    await securityAuditService.logEvent({
      eventType: "SECURITY_POLICY_VIOLATION",
      category: "DATA_MODIFICATION",
      severity: "HIGH",
      userId: actorUser?.id || student?.user_id || null,
      userEmail: actorUser?.email || student?.email || null,
      userRole: actorUser?.role || "STUDENT",
      collegeId: existing.college_id,
      ipAddress: req ? securityAuditService.getClientIP(req) : "system",
      userAgent: req?.get ? req.get("user-agent") : "payment-webhook",
      endpoint: req?.originalUrl || `/system/registration-fee/${String(source || "").toLowerCase()}`,
      method: req?.method || "POST",
      statusCode: source === "WEBHOOK" ? 200 : 400,
      metadata: {
        code,
        paymentId: existing._id,
        studentId: existing.student_id,
        gateway: gateway || existing.paymentGateway,
        gatewayRefId,
        webhookEventId,
        message,
      },
    });

    await notifyCollegeFinanceOfMismatch({
      collegeId: existing.college_id,
      student,
      payment: claimed,
      code,
      message,
    });
  }

  if (source === "WEBHOOK") {
    return {
      payment: claimed || existing,
      student,
      alreadyPaid: false,
      mismatch: true,
      code,
      message,
    };
  }

  throw new AppError(message, 400, code);
}

/**
 * Authoritative idempotent settlement handler shared across:
 * client verify, Stripe/Razorpay webhooks, scheduled cron, and finance reconciliation.
 * Never auto-approves admission (Student.status only transitions PENDING_PAYMENT -> PENDING).
 */
async function settleRegistrationPaymentSuccess({
  paymentId,
  collegeId,
  gateway,
  orderId = null,
  sessionId = null,
  transactionId,
  razorpayOrderId = null,
  razorpayPaymentId = null,
  stripeSessionId = null,
  stripePaymentIntentId = null,
  paidAmount,
  currency = "INR",
  actorUser = null,
  req = null,
  source = "VERIFY_API",
  webhookEventId = null,
  reconciliationNotes = null,
}) {
  const existing = await RegistrationPayment.findOne({
    _id: paymentId,
    ...(collegeId ? { college_id: collegeId } : {}),
  });

  if (!existing) {
    throw new AppError("Registration payment record not found", 404, "PAYMENT_NOT_FOUND");
  }

  const student = await Student.findById(existing.student_id);
  if (!student) {
    throw new AppError("Applicant record not found", 404, "STUDENT_NOT_FOUND");
  }

  // Webhook event deduplication guard
  if (
    webhookEventId &&
    (existing.processedWebhookEventIds || []).includes(webhookEventId)
  ) {
    if (student.status === STUDENT_STATUS.PENDING_PAYMENT && SETTLED_STATUSES.has(existing.status)) {
      await Student.updateOne(
        { _id: student._id, status: STUDENT_STATUS.PENDING_PAYMENT },
        {
          $set: {
            status: STUDENT_STATUS.PENDING,
            registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.PAID,
            disputeHold: false,
          },
        },
      );
      student.status = STUDENT_STATUS.PENDING;
    }
    if (SETTLED_STATUSES.has(existing.status)) {
      await markRegistrationResumeLinkUsed(existing._id);
      await dispatchPostPaymentEmails({ payment: existing, student });
    }
    return { payment: existing, student, alreadyPaid: SETTLED_STATUSES.has(existing.status) };
  }

  if (
    [
      REGISTRATION_PAYMENT_STATUS.DISPUTED,
      REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
      REGISTRATION_PAYMENT_STATUS.REFUNDED,
    ].includes(existing.status)
  ) {
    throw new AppError(
      `Cannot settle registration payment when status is ${existing.status}`,
      409,
      "PAYMENT_TERMINAL_OR_DISPUTED",
    );
  }

  const normalizedPaid =
    paidAmount !== undefined && paidAmount !== null ? Number(paidAmount) : existing.amount;
  const gatewayRefId = transactionId || razorpayPaymentId || stripePaymentIntentId;

  if (Math.abs(normalizedPaid - existing.amount) > 0.01) {
    return handleRegistrationSettlementMismatch({
      existing,
      student,
      code: "AMOUNT_MISMATCH",
      eventType: "AMOUNT_MISMATCH_DETECTED",
      message: `Amount mismatch: expected ${existing.currency} ${existing.amount}, received ${normalizedPaid}`,
      gateway,
      gatewayRefId,
      webhookEventId,
      actorUser,
      req,
      source,
    });
  }

  if (
    currency &&
    existing.currency &&
    currency.toUpperCase() !== existing.currency.toUpperCase()
  ) {
    return handleRegistrationSettlementMismatch({
      existing,
      student,
      code: "CURRENCY_MISMATCH",
      eventType: "CURRENCY_MISMATCH_DETECTED",
      message: `Currency mismatch: expected ${existing.currency}, received ${currency.toUpperCase()}`,
      gateway,
      gatewayRefId,
      webhookEventId,
      actorUser,
      req,
      source,
    });
  }

  // Idempotent return if already settled
  if (SETTLED_STATUSES.has(existing.status)) {
    await markRegistrationResumeLinkUsed(existing._id);
    if (student.status === STUDENT_STATUS.PENDING_PAYMENT) {
      await Student.updateOne(
        { _id: student._id, status: STUDENT_STATUS.PENDING_PAYMENT },
        {
          $set: {
            status: STUDENT_STATUS.PENDING,
            registrationFeeStatus:
              existing.status === REGISTRATION_PAYMENT_STATUS.WAIVED
                ? STUDENT_REGISTRATION_FEE_STATUS.WAIVED
                : STUDENT_REGISTRATION_FEE_STATUS.PAID,
          },
        },
      );
      student.status = STUDENT_STATUS.PENDING;
    }

    await dispatchPostPaymentEmails({ payment: existing, student });
    return { payment: existing, student, alreadyPaid: true };
  }

  const now = new Date();
  const receiptNumber =
    existing.receiptNumber || generateRegistrationReceiptNumber(existing._id);
  const netAmount = Math.max(0, normalizedPaid - (existing.refundedAmount || 0));
  const resolvedTxnId =
    transactionId || razorpayPaymentId || stripePaymentIntentId || existing.transactionId;
  const wasLateRecovery = [
    REGISTRATION_PAYMENT_STATUS.FAILED,
    REGISTRATION_PAYMENT_STATUS.CANCELLED,
    REGISTRATION_PAYMENT_STATUS.EXPIRED,
  ].includes(existing.status);

  const eventEntry = buildTransactionEvent({
    eventType: wasLateRecovery ? "LATE_SETTLEMENT_RECOVERED" : "PAYMENT_SETTLED",
    source,
    previousStatus: existing.status,
    newStatus: REGISTRATION_PAYMENT_STATUS.SUCCESSFUL,
    gateway: gateway || existing.paymentGateway,
    gatewayEventId: webhookEventId,
    gatewayRefId: resolvedTxnId,
    actorUser,
    notes: reconciliationNotes || (wasLateRecovery ? "Settled from prior non-settled attempt" : null),
    metadata: { paidAmount: normalizedPaid, currency: existing.currency, receiptNumber },
  });

  const supersedePendingWaiver =
    existing.waiver?.status === WAIVER_STATUS.PENDING_APPROVAL;

  const updateOps = {
    $set: {
      status: REGISTRATION_PAYMENT_STATUS.SUCCESSFUL,
      paidAmount: normalizedPaid,
      netAmount,
      paymentGateway: gateway || existing.paymentGateway,
      transactionId: resolvedTxnId,
      ...(razorpayOrderId || orderId ? { razorpayOrderId: razorpayOrderId || orderId } : {}),
      ...(razorpayPaymentId ? { razorpayPaymentId } : {}),
      ...(stripeSessionId || sessionId ? { stripeSessionId: stripeSessionId || sessionId } : {}),
      ...(stripePaymentIntentId ? { stripePaymentIntentId } : {}),
      receiptNumber,
      paidAt: existing.paidAt || now,
      ...(existing.resumeLinkTokenHash
        ? { resumeLinkTokenUsedAt: existing.resumeLinkTokenUsedAt || now }
        : {}),
      activeOrderId: null,
      activeSessionId: null,
      ...(supersedePendingWaiver
        ? {
            "waiver.status": WAIVER_STATUS.REJECTED,
            "waiver.reviewedAt": now,
            "waiver.reviewRemarks": "Superseded by completed online payment",
          }
        : {}),
      ...(source === "CRON" || source === "MANUAL_RECONCILE"
        ? {
            reconciliationStatus: "RECONCILED",
            reconciliationFlag: null,
            reconciledAt: now,
            ...(actorUser?.id ? { reconciledBy: actorUser.id } : {}),
            ...(reconciliationNotes ? { reconciliationNotes } : {}),
          }
        : {}),
    },
    $push: { events: eventEntry },
  };

  if (webhookEventId) {
    updateOps.$addToSet = { processedWebhookEventIds: webhookEventId };
  }

  const updatedPayment = await RegistrationPayment.findOneAndUpdate(
    {
      _id: existing._id,
      status: { $in: NON_SETTLED_RECOVERABLE_STATUSES },
    },
    updateOps,
    { new: true },
  );

  if (!updatedPayment) {
    const reloaded = await RegistrationPayment.findById(existing._id);
    if (reloaded && SETTLED_STATUSES.has(reloaded.status)) {
      await markRegistrationResumeLinkUsed(reloaded._id);
    }
    if (student.status === STUDENT_STATUS.PENDING_PAYMENT && reloaded && SETTLED_STATUSES.has(reloaded.status)) {
      await Student.updateOne(
        { _id: student._id, status: STUDENT_STATUS.PENDING_PAYMENT },
        {
          $set: {
            status: STUDENT_STATUS.PENDING,
            registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.PAID,
          },
        },
      );
      student.status = STUDENT_STATUS.PENDING;
    }
    await dispatchPostPaymentEmails({ payment: reloaded, student });
    return { payment: reloaded, student, alreadyPaid: true };
  }

  // Update matching attempt in history array
  const targetRef = razorpayOrderId || orderId || stripeSessionId || sessionId;
  if (targetRef && updatedPayment.attempts?.length > 0) {
    let dirty = false;
    for (const att of updatedPayment.attempts) {
      if (att.orderId === targetRef || att.sessionId === targetRef) {
        att.status = REGISTRATION_PAYMENT_STATUS.SUCCESSFUL;
        att.transactionId = updatedPayment.transactionId;
        att.completedAt = now;
        dirty = true;
      }
    }
    if (dirty) {
      await updatedPayment.save();
    }
  }

  // Application vs Payment decoupling (#608 Safeguard #5):
  // ONLY transitions PENDING_PAYMENT -> PENDING (Admin Approval Queue), NEVER auto-approves!
  const updatedStudent = await Student.findOneAndUpdate(
    { _id: student._id },
    [
      {
        $set: {
          status: {
            $cond: [
              { $eq: ["$status", STUDENT_STATUS.PENDING_PAYMENT] },
              STUDENT_STATUS.PENDING,
              "$status",
            ],
          },
          registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.PAID,
          registrationPaymentId: updatedPayment._id,
          disputeHold: false,
        },
      },
    ],
    { new: true, updatePipeline: true },
  );

  await dispatchPostPaymentEmails({
    payment: updatedPayment,
    student: updatedStudent || student,
  });

  const action =
    source === "MANUAL_RECONCILE" || source === "CRON"
      ? "REGISTRATION_PAYMENT_RECONCILED"
      : "REGISTRATION_PAYMENT_VERIFIED";

  auditLogService
    .logRegistrationFeeEvent({
      collegeId: updatedPayment.college_id,
      user: actorUser || {
        id: student.user_id || student._id,
        role: ROLE.STUDENT,
        email: student.email,
      },
      req,
      action,
      resourceType: "RegistrationPayment",
      resourceId: updatedPayment._id,
      oldValues: { status: existing.status, studentStatus: student.status },
      newValues: {
        status: updatedPayment.status,
        studentStatus: updatedStudent?.status || STUDENT_STATUS.PENDING,
        paidAmount: updatedPayment.paidAmount,
        transactionId: updatedPayment.transactionId,
        receiptNumber: updatedPayment.receiptNumber,
      },
      metadata: {
        source,
        gateway: updatedPayment.paymentGateway,
        webhookEventId: webhookEventId || undefined,
        reconciliationNotes: reconciliationNotes || undefined,
      },
    })
    .catch(() => {});

  return {
    payment: updatedPayment,
    student: updatedStudent || student,
    alreadyPaid: false,
  };
}

/**
 * Record an explicit non-settled state transition for INITIATED / PROCESSING / FAILED / CANCELLED / EXPIRED.
 * Strictly refuses to revert any settled, refunded, or disputed/charged-back payment.
 */
async function updateNonSettledPaymentState({
  paymentId,
  targetStatus,
  gateway = null,
  orderId = null,
  sessionId = null,
  failureReason = null,
  expiresAt = null,
  attemptId = null,
  source = "CHECKOUT_API",
  webhookEventId = null,
  actorUser = null,
}) {
  const payment = await RegistrationPayment.findById(paymentId);
  if (!payment) {
    throw new AppError("Registration payment record not found", 404, "PAYMENT_NOT_FOUND");
  }

  if (
    webhookEventId &&
    (payment.processedWebhookEventIds || []).includes(webhookEventId)
  ) {
    return payment;
  }

  // Immutable forward guard: never regress settled, refunded, or disputed states
  if (IMMUTABLE_POST_SETTLEMENT_STATUSES.has(payment.status)) {
    return payment;
  }

  const now = new Date();
  const previousStatus = payment.status;
  if (gateway) payment.paymentGateway = gateway;

  if (targetStatus === REGISTRATION_PAYMENT_STATUS.INITIATED) {
    if (gateway === "RAZORPAY" && orderId) {
      payment.razorpayOrderId = orderId;
      payment.activeOrderId = orderId;
    }
    if (gateway === "STRIPE" && sessionId) {
      payment.stripeSessionId = sessionId;
      payment.activeSessionId = sessionId;
    }
    payment.attempts.push({
      attemptId: attemptId || `ATT-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      gateway: gateway || payment.paymentGateway || "RAZORPAY",
      orderId,
      sessionId,
      amount: payment.amount,
      status: REGISTRATION_PAYMENT_STATUS.INITIATED,
      initiatedAt: now,
      expiresAt,
    });
  } else {
    const matchRef =
      orderId || sessionId || payment.activeOrderId || payment.activeSessionId;
    if (matchRef && payment.attempts?.length > 0) {
      const att = [...payment.attempts]
        .reverse()
        .find((a) => a.orderId === matchRef || a.sessionId === matchRef);
      if (att && !SETTLED_STATUSES.has(att.status)) {
        att.status = targetStatus;
        if (targetStatus === REGISTRATION_PAYMENT_STATUS.PROCESSING) {
          att.processingAt = now;
        }
        if (failureReason) att.failureReason = failureReason;
        if (
          [
            REGISTRATION_PAYMENT_STATUS.FAILED,
            REGISTRATION_PAYMENT_STATUS.CANCELLED,
            REGISTRATION_PAYMENT_STATUS.EXPIRED,
          ].includes(targetStatus)
        ) {
          att.completedAt = now;
        }
      }
    }
  }

  payment.status = targetStatus;
  if (
    targetStatus === REGISTRATION_PAYMENT_STATUS.PROCESSING &&
    !payment.activeAttemptExpiresAt
  ) {
    payment.activeAttemptExpiresAt = new Date(now.getTime() + 15 * 60 * 1000);
  }
  if (
    [
      REGISTRATION_PAYMENT_STATUS.FAILED,
      REGISTRATION_PAYMENT_STATUS.CANCELLED,
      REGISTRATION_PAYMENT_STATUS.EXPIRED,
    ].includes(targetStatus)
  ) {
    payment.activeOrderId = null;
    payment.activeSessionId = null;
    payment.activeAttemptExpiresAt = null;
    payment.activeCheckoutUrl = null;
    payment.checkoutLockToken = null;
    payment.checkoutLockExpiresAt = null;
  }

  if (webhookEventId) {
    payment.processedWebhookEventIds.push(webhookEventId);
  }

  payment.events.push(
    buildTransactionEvent({
      eventType: `STATE_${targetStatus}`,
      source,
      previousStatus,
      newStatus: targetStatus,
      gateway: gateway || payment.paymentGateway,
      gatewayEventId: webhookEventId,
      gatewayRefId: orderId || sessionId || payment.activeOrderId || payment.activeSessionId,
      actorUser,
      notes: failureReason || null,
    }),
  );

  await payment.save();
  return payment;
}

/**
 * Record full or partial refund for a RegistrationPayment (via refund webhook).
 */
async function processRegistrationRefund({
  paymentId = null,
  collegeId = null,
  transactionId = null,
  refundId,
  gateway,
  refundAmount,
  reason = null,
  actorUser = null,
  req = null,
  webhookEventId = null,
}) {
  const query = paymentId
    ? { _id: paymentId, ...(collegeId ? { college_id: collegeId } : {}) }
    : { transactionId, ...(collegeId ? { college_id: collegeId } : {}) };

  const payment = await RegistrationPayment.findOne(query);
  if (!payment) return null;

  if (
    webhookEventId &&
    (payment.processedWebhookEventIds || []).includes(webhookEventId)
  ) {
    return payment;
  }

  if ((payment.refunds || []).some((r) => r.refundId === refundId)) {
    return payment;
  }

  if (
    [
      REGISTRATION_PAYMENT_STATUS.WAIVED,
      REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
    ].includes(payment.status)
  ) {
    return payment;
  }

  const paidBase = payment.paidAmount > 0 ? payment.paidAmount : payment.amount;
  const incRefund =
    refundAmount !== undefined && refundAmount !== null
      ? Number(refundAmount)
      : paidBase;
  if (!Number.isFinite(incRefund) || incRefund <= 0) {
    return payment;
  }
  const previousStatus = payment.status;
  const nextTotalRefunded = Math.min(paidBase, (payment.refundedAmount || 0) + incRefund);
  const netAmount = Math.max(0, paidBase - nextTotalRefunded);
  const nextStatus =
    nextTotalRefunded >= paidBase - 0.01
      ? REGISTRATION_PAYMENT_STATUS.REFUNDED
      : REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED;

  payment.refunds.push({
    refundId,
    gateway: gateway || payment.paymentGateway || "RAZORPAY",
    amount: incRefund,
    reason,
    status: "PROCESSED",
    processedAt: new Date(),
  });
  payment.refundedAmount = nextTotalRefunded;
  payment.netAmount = netAmount;
  payment.status = nextStatus;

  if (webhookEventId) {
    payment.processedWebhookEventIds.push(webhookEventId);
  }

  payment.events.push(
    buildTransactionEvent({
      eventType:
        nextStatus === REGISTRATION_PAYMENT_STATUS.REFUNDED
          ? "PAYMENT_REFUNDED"
          : "PAYMENT_PARTIALLY_REFUNDED",
      source: "WEBHOOK",
      previousStatus,
      newStatus: nextStatus,
      gateway: gateway || payment.paymentGateway,
      gatewayEventId: webhookEventId,
      gatewayRefId: refundId,
      actorUser,
      notes: reason || "Refund processed",
      metadata: { refundAmount: incRefund, totalRefunded: nextTotalRefunded, netAmount },
    }),
  );

  await payment.save();

  await Student.updateOne(
    { _id: payment.student_id },
    {
      $set: {
        registrationFeeStatus:
          nextStatus === REGISTRATION_PAYMENT_STATUS.REFUNDED
            ? STUDENT_REGISTRATION_FEE_STATUS.REFUNDED
            : STUDENT_REGISTRATION_FEE_STATUS.PARTIALLY_REFUNDED,
      },
    },
  );

  auditLogService
    .logRegistrationFeeEvent({
      collegeId: payment.college_id,
      user: actorUser || { id: payment.college_id, role: ROLE.COLLEGE_ADMIN },
      req,
      action: "REGISTRATION_PAYMENT_REFUNDED",
      resourceType: "RegistrationPayment",
      resourceId: payment._id,
      oldValues: { status: previousStatus },
      newValues: {
        status: nextStatus,
        refundedAmount: nextTotalRefunded,
        netAmount,
      },
      metadata: { refundId, reason, gateway },
    })
    .catch(() => {});

  return payment;
}

/**
 * Record chargeback / dispute events cleanly keeping DISPUTED and CHARGED_BACK separate:
 * - OPEN / UNDER_REVIEW -> DISPUTED (reversible hold)
 * - WON -> SUCCESSFUL (clears hold)
 * - LOST -> CHARGED_BACK (final adverse reversal, netAmount: 0)
 */
async function processRegistrationDispute({
  paymentId = null,
  collegeId = null,
  transactionId = null,
  disputeId,
  gateway,
  reason = null,
  amount = null,
  outcome = "OPEN",
  notes = null,
  req = null,
  webhookEventId = null,
}) {
  const query = paymentId
    ? { _id: paymentId, ...(collegeId ? { college_id: collegeId } : {}) }
    : { transactionId, ...(collegeId ? { college_id: collegeId } : {}) };

  const payment = await RegistrationPayment.findOne(query);
  if (!payment) return null;

  if (
    webhookEventId &&
    (payment.processedWebhookEventIds || []).includes(webhookEventId)
  ) {
    return payment;
  }

  const now = new Date();
  const previousStatus = payment.status;
  let nextStatus = REGISTRATION_PAYMENT_STATUS.DISPUTED;
  let disputeHold = true;
  let studentFeeStatus = STUDENT_REGISTRATION_FEE_STATUS.DISPUTE_HOLD;
  let disputeSubStatus = outcome === "UNDER_REVIEW" ? "UNDER_REVIEW" : "OPEN";

  if (outcome === "WON") {
    nextStatus = REGISTRATION_PAYMENT_STATUS.SUCCESSFUL;
    disputeHold = false;
    studentFeeStatus = STUDENT_REGISTRATION_FEE_STATUS.PAID;
    disputeSubStatus = "WON";
  } else if (outcome === "LOST") {
    nextStatus = REGISTRATION_PAYMENT_STATUS.CHARGED_BACK;
    disputeHold = true;
    studentFeeStatus = STUDENT_REGISTRATION_FEE_STATUS.CHARGED_BACK;
    disputeSubStatus = "LOST";
    payment.netAmount = 0;
  }

  payment.status = nextStatus;
  payment.dispute = {
    disputeId: disputeId || payment.dispute?.disputeId || null,
    gateway: gateway || payment.paymentGateway,
    reason: reason || payment.dispute?.reason || null,
    amount:
      amount !== null
        ? Number(amount)
        : payment.dispute?.amount || payment.paidAmount || payment.amount,
    status: disputeSubStatus,
    openedAt: payment.dispute?.openedAt || now,
    resolvedAt: outcome === "WON" || outcome === "LOST" ? now : null,
    notes: notes || payment.dispute?.notes || null,
  };

  if (webhookEventId) {
    payment.processedWebhookEventIds.push(webhookEventId);
  }

  payment.events.push(
    buildTransactionEvent({
      eventType:
        outcome === "WON"
          ? "DISPUTE_WON_REINSTATED"
          : outcome === "LOST"
            ? "CHARGEBACK_FINALIZED"
            : "DISPUTE_OPENED",
      source: "WEBHOOK",
      previousStatus,
      newStatus: nextStatus,
      gateway: gateway || payment.paymentGateway,
      gatewayEventId: webhookEventId,
      gatewayRefId: disputeId,
      notes: reason || notes || outcome,
      metadata: { outcome, disputeHold },
    }),
  );

  await payment.save();

  const updatedStudent = await Student.findByIdAndUpdate(
    payment.student_id,
    {
      $set: {
        disputeHold,
        registrationFeeStatus: studentFeeStatus,
      },
    },
    { new: true },
  );

  if (outcome !== "WON") {
    await notifyCollegeFinanceOfDispute({
      collegeId: payment.college_id,
      student: updatedStudent,
      payment,
      reason,
      isChargeback: outcome === "LOST",
    });
  }

  auditLogService
    .logRegistrationFeeEvent({
      collegeId: payment.college_id,
      user: { id: payment.college_id, role: ROLE.COLLEGE_ADMIN },
      req,
      action:
        outcome === "LOST"
          ? "REGISTRATION_PAYMENT_CHARGED_BACK"
          : "REGISTRATION_PAYMENT_DISPUTED",
      resourceType: "RegistrationPayment",
      resourceId: payment._id,
      oldValues: { status: previousStatus },
      newValues: {
        status: nextStatus,
        disputeId,
        outcome,
        disputeHold,
      },
      metadata: { reason, gateway },
    })
    .catch(() => {});

  securityAuditService
    .logEvent({
      eventType: "SECURITY_POLICY_VIOLATION",
      category: "DATA_MODIFICATION",
      severity: outcome === "LOST" ? "CRITICAL" : outcome === "WON" ? "LOW" : "HIGH",
      collegeId: payment.college_id,
      ipAddress: req?.ip || "webhook",
      userAgent: req?.get ? req.get("user-agent") : "gateway-webhook",
      endpoint: "/api/webhook/registration-dispute",
      method: "POST",
      statusCode: 200,
      metadata: {
        action:
          outcome === "LOST"
            ? "REGISTRATION_PAYMENT_CHARGED_BACK"
            : "REGISTRATION_PAYMENT_DISPUTED",
        paymentId: payment._id,
        studentId: payment.student_id,
        outcome,
        disputeId,
      },
    })
    .catch(() => {});

  return payment;
}

/**
 * Active gateway polling helper shared across resume/status endpoints, duplicate-order
 * guards, and Layer 2 reconciliation cron.
 */
async function probeGatewayAndReconcileIfPaid(
  payment,
  { source = "VERIFY_API", actorUser = null, req = null, throwOnGatewayError = false } = {},
) {
  if (!payment) return { resolved: false, settled: false, payment: null };

  if (SETTLED_STATUSES.has(payment.status)) {
    return { resolved: true, settled: true, payment };
  }

  const rzpOrderIds = [
    ...new Set(
      [
        payment.activeOrderId,
        payment.razorpayOrderId,
        ...(payment.attempts || [])
          .filter((a) => a.gateway === "RAZORPAY" && a.orderId)
          .map((a) => a.orderId)
          .reverse(),
      ].filter(Boolean),
    ),
  ];

  if (rzpOrderIds.length > 0) {
    try {
      const collegeRazorpayService = require("./collegeRazorpay.service");
      const razorpay = await collegeRazorpayService.getRazorpayInstance(payment.college_id);

      for (const orderId of rzpOrderIds) {
        try {
          const order = await razorpay.orders.fetch(orderId);
          let paymentsList = [];
          if (razorpay.orders?.fetchPayments) {
            const pRes = await razorpay.orders.fetchPayments(orderId);
            paymentsList = pRes?.items || [];
          }

          const captured = paymentsList.find((p) => p.status === "captured");
          const authorized = paymentsList.find((p) => p.status === "authorized");

          if (order?.status === "paid" || captured) {
            const settled = await settleRegistrationPaymentSuccess({
              paymentId: payment._id,
              collegeId: payment.college_id,
              gateway: "RAZORPAY",
              razorpayOrderId: orderId,
              razorpayPaymentId: captured?.id || null,
              transactionId: captured?.id || order.receipt || orderId,
              paidAmount: captured?.amount
                ? captured.amount / 100
                : order?.amount_paid
                  ? order.amount_paid / 100
                  : payment.amount,
              currency: (captured?.currency || order?.currency || payment.currency || "INR").toUpperCase(),
              actorUser,
              req,
              source,
              reconciliationNotes:
                source === "CRON"
                  ? `Auto-settled by reconciliation cron from Razorpay order ${orderId}`
                  : undefined,
            });
            return {
              resolved: true,
              settled: true,
              payment: settled.payment,
              student: settled.student,
            };
          }

          if (authorized && payment.status === REGISTRATION_PAYMENT_STATUS.INITIATED) {
            const updated = await updateNonSettledPaymentState({
              paymentId: payment._id,
              targetStatus: REGISTRATION_PAYMENT_STATUS.PROCESSING,
              gateway: "RAZORPAY",
              orderId,
              source,
            });
            return { resolved: true, settled: false, payment: updated };
          }
        } catch (orderErr) {
          logger.logWarning("Razorpay order probe warning", {
            paymentId: payment._id,
            orderId,
            error: orderErr.message,
          });
          if (throwOnGatewayError) throw orderErr;
        }
      }
    } catch (cfgErr) {
      logger.logWarning("Skipping Razorpay probe - config unavailable", {
        paymentId: payment._id,
        error: cfgErr.message,
      });
      if (throwOnGatewayError) throw cfgErr;
    }
  }

  const stripeSessionIds = [
    ...new Set(
      [
        payment.activeSessionId,
        payment.stripeSessionId,
        ...(payment.attempts || [])
          .filter((a) => a.gateway === "STRIPE" && a.sessionId)
          .map((a) => a.sessionId)
          .reverse(),
      ].filter(Boolean),
    ),
  ];

  if (stripeSessionIds.length > 0) {
    try {
      const collegeStripeService = require("./collegeStripe.service");
      const stripe = await collegeStripeService.getStripeInstance(payment.college_id);

      for (const sessionId of stripeSessionIds) {
        try {
          const session = await stripe.checkout.sessions.retrieve(sessionId);

          if (session?.payment_status === "paid") {
            const rawPi = session.payment_intent;
            const stripePiId =
              typeof rawPi === "string" ? rawPi : rawPi?.id || null;
            let paymentIntent =
              rawPi && typeof rawPi === "object" ? rawPi : null;
            if (stripePiId && !paymentIntent && stripe.paymentIntents?.retrieve) {
              paymentIntent = await stripe.paymentIntents.retrieve(stripePiId);
            }

            if (!paymentIntent || paymentIntent.status === "succeeded") {
              const settled = await settleRegistrationPaymentSuccess({
                paymentId: payment._id,
                collegeId: payment.college_id,
                gateway: "STRIPE",
                stripeSessionId: sessionId,
                stripePaymentIntentId: paymentIntent?.id || stripePiId || null,
                transactionId: paymentIntent?.id || stripePiId || sessionId,
                paidAmount: session.amount_total
                  ? session.amount_total / 100
                  : payment.amount,
                currency: (session.currency || payment.currency || "INR").toUpperCase(),
                actorUser,
                req,
                source,
                reconciliationNotes:
                  source === "CRON"
                    ? `Auto-settled by reconciliation cron from Stripe session ${sessionId}`
                    : undefined,
              });
              return {
                resolved: true,
                settled: true,
                payment: settled.payment,
                student: settled.student,
              };
            }

            if (
              paymentIntent?.status === "processing" &&
              payment.status === REGISTRATION_PAYMENT_STATUS.INITIATED
            ) {
              const updated = await updateNonSettledPaymentState({
                paymentId: payment._id,
                targetStatus: REGISTRATION_PAYMENT_STATUS.PROCESSING,
                gateway: "STRIPE",
                sessionId,
                source,
              });
              return { resolved: true, settled: false, payment: updated };
            }
          } else if (
            session?.status === "expired" &&
            sessionId === (payment.activeSessionId || payment.stripeSessionId) &&
            [
              REGISTRATION_PAYMENT_STATUS.INITIATED,
              REGISTRATION_PAYMENT_STATUS.PROCESSING,
            ].includes(payment.status)
          ) {
            const updated = await updateNonSettledPaymentState({
              paymentId: payment._id,
              targetStatus: REGISTRATION_PAYMENT_STATUS.EXPIRED,
              gateway: "STRIPE",
              sessionId,
              source,
              failureReason: "Stripe Checkout session expired",
            });
            return { resolved: true, settled: false, payment: updated };
          }
        } catch (sessionErr) {
          logger.logWarning("Stripe session probe warning", {
            paymentId: payment._id,
            sessionId,
            error: sessionErr.message,
          });
          if (throwOnGatewayError) throw sessionErr;
        }
      }
    } catch (cfgErr) {
      logger.logWarning("Skipping Stripe probe - config unavailable", {
        paymentId: payment._id,
        error: cfgErr.message,
      });
      if (throwOnGatewayError) throw cfgErr;
    }
  }

  return { resolved: false, settled: false, payment };
}

module.exports = {
  SETTLED_STATUSES,
  RETRIABLE_STATUSES,
  hashPaymentToken,
  generatePaymentTokenPair,
  hashRegistrationResumeToken,
  generateRegistrationResumeTokenPair,
  issueRegistrationResumeLinkToken,
  dispatchRegistrationResumeLinkEmail,
  markRegistrationResumeLinkUsed,
  resolveCollegeRegistrationFeePolicy,
  resolveRegistrationFee,
  buildFeeConfigSnapshot,
  buildTransactionEvent,
  getCollegePublicPaymentOptions,
  assertActiveGatewayConfigured,
  assertCanDisableOrDeleteGateway,
  generateRegistrationReceiptNumber,
  sanitizePublicRegistrationPayment,
  verifyScopedPaymentToken,
  handleRegistrationSettlementMismatch,
  settleRegistrationPaymentSuccess,
  updateNonSettledPaymentState,
  processRegistrationRefund,
  processRegistrationDispute,
  probeGatewayAndReconcileIfPaid,
};

