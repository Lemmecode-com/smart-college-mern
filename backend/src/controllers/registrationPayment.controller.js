const crypto = require("crypto");
const College = require("../models/college.model");
const Student = require("../models/student.model");
const User = require("../models/user.model");
const Course = require("../models/course.model");
const Department = require("../models/department.model");
const RegistrationPayment = require("../models/registrationPayment.model");
const AppError = require("../utils/AppError");
const ApiResponse = require("../utils/ApiResponse");
const {
  STUDENT_STATUS,
  REGISTRATION_PAYMENT_STATUS,
  STUDENT_REGISTRATION_FEE_STATUS,
  WAIVER_STATUS,
} = require("../utils/constants");
const collegeRazorpayService = require("../services/collegeRazorpay.service");
const collegeStripeService = require("../services/collegeStripe.service");
const { generateRegistrationReceiptPdf } = require("../utils/pdfReceipt");
const securityAuditService = require("../services/securityAudit.service");
const logger = require("../utils/logger");
const { getFrontendBaseUrl } = require("../utils/urlBuilder");
const {
  REGISTRATION_RESUME_LINK_MESSAGE,
  hashRegistrationResumeEmail,
} = require("../utils/registrationResume.utils");
const {
  SETTLED_STATUSES,
  generatePaymentTokenPair,
  hashRegistrationResumeToken,
  issueRegistrationResumeLinkToken,
  dispatchRegistrationResumeLinkEmail,
  markRegistrationResumeLinkUsed,
  buildTransactionEvent,
  getCollegePublicPaymentOptions,
  sanitizePublicRegistrationPayment,
  verifyScopedPaymentToken,
  handleRegistrationSettlementMismatch,
  settleRegistrationPaymentSuccess,
  updateNonSettledPaymentState,
  probeGatewayAndReconcileIfPaid,
} = require("../services/registrationPayment.service");

const RESUME_LINK_GENERIC_ERROR =
  "This payment link has expired or was already used. Request a new one.";
const RESUME_LINK_RESPONSE_FLOOR_MS = 200;
const RESUME_LINK_INELIGIBLE_STATUSES = new Set([
  REGISTRATION_PAYMENT_STATUS.SUCCESSFUL,
  REGISTRATION_PAYMENT_STATUS.PAID,
  REGISTRATION_PAYMENT_STATUS.WAIVED,
  REGISTRATION_PAYMENT_STATUS.REFUNDED,
  REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
  REGISTRATION_PAYMENT_STATUS.DISPUTED,
  REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
]);

function extractPaymentToken(req) {
  return (
    req.body?.token ||
    req.query?.token ||
    req.headers["x-registration-payment-token"] ||
    null
  );
}

async function logRegistrationResumeSecurityEvent({
  req,
  eventType,
  collegeId = null,
  hashedEmail = null,
  severity = "LOW",
  metadata = {},
}) {
  await securityAuditService.logEvent({
    eventType,
    category: "AUTHENTICATION",
    severity,
    collegeId,
    ipAddress: req.ip || req.connection?.remoteAddress || "unknown",
    userAgent: req.get?.("user-agent"),
    endpoint: req.originalUrl,
    method: req.method,
    statusCode: 200,
    metadata: {
      ...(hashedEmail ? { hashedEmail } : {}),
      ...metadata,
    },
  });
}

async function respondWithGenericResumeLinkMessage(res, startedAt) {
  const remainingDelay =
    RESUME_LINK_RESPONSE_FLOOR_MS - (Date.now() - startedAt);
  if (remainingDelay > 0) {
    await new Promise((resolve) => setTimeout(resolve, remainingDelay));
  }
  return ApiResponse.success(res, null, REGISTRATION_RESUME_LINK_MESSAGE);
}

function respondWithInvalidResumeLink(res) {
  return res.status(410).json({
    success: false,
    error: {
      code: "RESUME_LINK_INVALID",
      message: RESUME_LINK_GENERIC_ERROR,
      details: {},
    },
  });
}

async function authorizePublicPaymentRequest(req, paymentId) {
  const rawToken = extractPaymentToken(req);
  const payment = await verifyScopedPaymentToken({ rawToken });
  if (String(payment._id) !== String(paymentId)) {
    throw new AppError(
      "Payment token does not match the requested payment record",
      403,
      "PAYMENT_TOKEN_SCOPE_MISMATCH",
    );
  }
  return payment;
}

/**
 * POST /api/public/registration-fee/resume
 * Retired password-based resume endpoint.
 */
exports.resumeRegistrationPayment = async (req, res, next) => {
  return ApiResponse.error(
    res,
    "Password-based payment resume is no longer available. Request a new email link.",
    "RESUME_FLOW_RETIRED",
    410,
  );
};

exports.requestRegistrationPaymentResumeLink = async (req, res, next) => {
  const startedAt = Date.now();
  const { collegeCode, email } = req.body || {};
  const normalizedCode = String(collegeCode || "").trim().toUpperCase();
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const hashedEmail = hashRegistrationResumeEmail(normalizedCode, normalizedEmail);

  try {
    if (req.registrationResumeRateLimited) {
      await logRegistrationResumeSecurityEvent({
        req,
        eventType: "RATE_LIMIT_HIT",
        hashedEmail,
        metadata: { action: "REGISTRATION_RESUME_LINK_REQUEST" },
      });
      return respondWithGenericResumeLinkMessage(res, startedAt);
    }

    await logRegistrationResumeSecurityEvent({
      req,
      eventType: "REGISTRATION_RESUME_LINK_REQUESTED",
      hashedEmail,
    });

    let college = null;
    let student = null;
    let payment = null;
    let user = null;

    if (normalizedCode && normalizedEmail) {
      college = await College.findOne({ code: normalizedCode }).select("name code");
      if (college) {
        student = await Student.findOne({
          college_id: college._id,
          email: normalizedEmail,
        }).select("fullName email status registrationFeeStatus user_id disputeHold college_id");
        if (student) {
          [payment, user] = await Promise.all([
            RegistrationPayment.findOne({
              college_id: college._id,
              student_id: student._id,
            }),
            User.findById(student.user_id).select("isActive"),
          ]);
        }
      }
    }

    const eligible = Boolean(
      college &&
        student &&
        student.status === STUDENT_STATUS.PENDING_PAYMENT &&
        student.registrationFeeStatus !== STUDENT_REGISTRATION_FEE_STATUS.WAIVER_PENDING &&
        user?.isActive === true &&
        payment &&
        payment.waiver?.status !== WAIVER_STATUS.PENDING_APPROVAL &&
        !RESUME_LINK_INELIGIBLE_STATUSES.has(payment.status) &&
        student.disputeHold === false &&
        payment.dispute?.status !== "OPEN" &&
        payment.dispute?.status !== "UNDER_REVIEW",
    );

    if (!eligible) {
      await logRegistrationResumeSecurityEvent({
        req,
        eventType: "REGISTRATION_RESUME_LINK_INELIGIBLE",
        collegeId: college?._id || null,
        hashedEmail,
      });
      return respondWithGenericResumeLinkMessage(res, startedAt);
    }

    const issued = await issueRegistrationResumeLinkToken(payment._id);
    if (issued) {
      dispatchRegistrationResumeLinkEmail({
        rawToken: issued.rawToken,
        payment: issued.payment,
        student,
        college,
      });
    } else {
      await logRegistrationResumeSecurityEvent({
        req,
        eventType: "REGISTRATION_RESUME_LINK_INELIGIBLE",
        collegeId: college._id,
        hashedEmail,
      });
    }

    return respondWithGenericResumeLinkMessage(res, startedAt);
  } catch (error) {
    next(error);
  }
};

exports.redeemRegistrationPaymentResumeLink = async (req, res, next) => {
  const rawToken = String(req.body?.token || "").trim();
  const tokenHash = hashRegistrationResumeToken(rawToken);

  try {
    if (!rawToken) {
      await logRegistrationResumeSecurityEvent({
        req,
        eventType: "REGISTRATION_RESUME_LINK_INELIGIBLE",
      });
      return respondWithInvalidResumeLink(res);
    }

    const payment = await RegistrationPayment.findOne({
      resumeLinkTokenHash: tokenHash,
    });
    if (!payment) {
      await logRegistrationResumeSecurityEvent({
        req,
        eventType: "REGISTRATION_RESUME_LINK_EXPIRED",
      });
      return respondWithInvalidResumeLink(res);
    }

    if (
      !payment.resumeLinkTokenExpiresAt ||
      new Date(payment.resumeLinkTokenExpiresAt).getTime() <= Date.now()
    ) {
      await logRegistrationResumeSecurityEvent({
        req,
        eventType: "REGISTRATION_RESUME_LINK_EXPIRED",
        collegeId: payment.college_id,
      });
      return respondWithInvalidResumeLink(res);
    }

    const [college, student] = await Promise.all([
      College.findById(payment.college_id).select("name code"),
      Student.findOne({
        _id: payment.student_id,
        college_id: payment.college_id,
      }).select("fullName email status registrationFeeStatus user_id disputeHold college_id"),
    ]);
    const user = student
      ? await User.findById(student.user_id).select("isActive")
      : null;

    if (!college || !student || user?.isActive !== true) {
      await logRegistrationResumeSecurityEvent({
        req,
        eventType: "REGISTRATION_RESUME_LINK_INELIGIBLE",
        collegeId: payment.college_id,
      });
      return respondWithInvalidResumeLink(res);
    }

    if (
      [REGISTRATION_PAYMENT_STATUS.SUCCESSFUL, REGISTRATION_PAYMENT_STATUS.PAID].includes(
        payment.status,
      )
    ) {
      await markRegistrationResumeLinkUsed(payment._id);
      await logRegistrationResumeSecurityEvent({
        req,
        eventType: "REGISTRATION_RESUME_LINK_REDEEMED",
        collegeId: college._id,
        hashedEmail: hashRegistrationResumeEmail(college.code, student.email),
      });
      return res.status(200).json({ success: true, message: "Payment received" });
    }

    if (payment.resumeLinkTokenUsedAt) {
      await logRegistrationResumeSecurityEvent({
        req,
        eventType: "REGISTRATION_RESUME_LINK_REPLAYED",
        collegeId: payment.college_id,
      });
      return respondWithInvalidResumeLink(res);
    }

    const eligible =
      student.status === STUDENT_STATUS.PENDING_PAYMENT &&
      student.registrationFeeStatus !== STUDENT_REGISTRATION_FEE_STATUS.WAIVER_PENDING &&
      payment.waiver?.status !== WAIVER_STATUS.PENDING_APPROVAL &&
      !RESUME_LINK_INELIGIBLE_STATUSES.has(payment.status) &&
      student.disputeHold === false &&
      payment.dispute?.status !== "OPEN" &&
      payment.dispute?.status !== "UNDER_REVIEW";
    if (!eligible) {
      await logRegistrationResumeSecurityEvent({
        req,
        eventType: "REGISTRATION_RESUME_LINK_INELIGIBLE",
        collegeId: college._id,
        hashedEmail: hashRegistrationResumeEmail(college.code, student.email),
      });
      return respondWithInvalidResumeLink(res);
    }

    const paymentOptions = await getCollegePublicPaymentOptions(college._id);
    const paymentToken = generatePaymentTokenPair();
    const refreshedPayment = await RegistrationPayment.findOneAndUpdate(
      {
        _id: payment._id,
        college_id: college._id,
        student_id: student._id,
        resumeLinkTokenHash: tokenHash,
        resumeLinkTokenUsedAt: null,
        resumeLinkTokenExpiresAt: { $gt: new Date() },
        status: { $nin: [...RESUME_LINK_INELIGIBLE_STATUSES] },
      },
      {
        $set: {
          paymentTokenHash: paymentToken.tokenHash,
          paymentTokenExpiresAt: paymentToken.expiresAt,
        },
      },
      { new: true },
    );
    if (!refreshedPayment) return respondWithInvalidResumeLink(res);

    await logRegistrationResumeSecurityEvent({
      req,
      eventType: "REGISTRATION_RESUME_LINK_REDEEMED",
      collegeId: college._id,
      hashedEmail: hashRegistrationResumeEmail(college.code, student.email),
    });

    return ApiResponse.success(
      res,
      {
        paymentId: String(refreshedPayment._id),
        paymentToken: paymentToken.rawToken,
        amount: refreshedPayment.amount,
        currency: refreshedPayment.currency,
        status: refreshedPayment.status,
        paymentOptions,
        college: { name: college.name, code: college.code },
        applicantFirstName: String(student.fullName || "").trim().split(/\s+/)[0] || "",
      },
      "Registration payment link verified",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/public/registration-fee/:paymentId/status
 * Fetch current payment status, snapshotted fee details, event timeline, and gateway options.
 * Optional `?sync=true` polls Stripe/Razorpay APIs for missed callbacks.
 */
exports.getCheckoutSessionDetails = async (req, res, next) => {
  try {
    const payment = await authorizePublicPaymentRequest(req, req.params.paymentId);

    if (req.query.sync === "true" && !SETTLED_STATUSES.has(payment.status)) {
      await probeGatewayAndReconcileIfPaid(payment, { source: "VERIFY_API", req });
    }

    const refreshed = await RegistrationPayment.findById(payment._id);
    const [student, college, paymentOptions] = await Promise.all([
      Student.findById(refreshed.student_id)
        .populate("department_id", "name")
        .populate("course_id", "name")
        .select("fullName email status registrationFeeStatus disputeHold department_id course_id college_id"),
      College.findById(refreshed.college_id).select("name code"),
      getCollegePublicPaymentOptions(refreshed.college_id),
    ]);

    return ApiResponse.success(
      res,
      {
        payment: sanitizePublicRegistrationPayment(refreshed),
        student,
        college,
        paymentOptions,
      },
      "Registration payment status retrieved",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/public/registration-fee/:paymentId/checkout
 * Initialize a Razorpay order or Stripe Checkout Session using snapshotted fee amount.
 */
exports.createCheckoutOrder = async (req, res, next) => {
  try {
    const authPayment = await authorizePublicPaymentRequest(req, req.params.paymentId);

    // Layer-2 pre-flight probe: prevent double charging if a prior attempt already settled!
    if (!SETTLED_STATUSES.has(authPayment.status)) {
      await probeGatewayAndReconcileIfPaid(authPayment, { source: "CHECKOUT_API", req });
    }

    const payment = await RegistrationPayment.findById(authPayment._id);
    const student = await Student.findById(payment.student_id).populate("course_id", "name");

    if (
      payment.status === REGISTRATION_PAYMENT_STATUS.WAIVED ||
      payment.waiver?.status === WAIVER_STATUS.APPROVED
    ) {
      throw new AppError(
        "Registration fee has already been waived.",
        409,
        "FEE_ALREADY_WAIVED",
      );
    }

    if (
      payment.waiver?.status === WAIVER_STATUS.PENDING_APPROVAL ||
      student?.registrationFeeStatus === STUDENT_REGISTRATION_FEE_STATUS.WAIVER_PENDING
    ) {
      throw new AppError(
        "A fee waiver request is pending review for this application. Online checkout is paused until the review is completed.",
        409,
        "WAIVER_PENDING_REVIEW",
      );
    }

    if (SETTLED_STATUSES.has(payment.status)) {
      throw new AppError(
        "Registration fee has already been paid. No additional payment is required.",
        409,
        "ALREADY_PAID",
      );
    }

    if (
      [
        REGISTRATION_PAYMENT_STATUS.DISPUTED,
        REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
        REGISTRATION_PAYMENT_STATUS.REFUNDED,
        REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
      ].includes(payment.status)
    ) {
      throw new AppError(
        `Checkout blocked because payment is in ${payment.status} state. Please contact college finance.`,
        409,
        "PAYMENT_STATE_LOCKED",
      );
    }

    if (payment.reconciliationStatus === "REQUIRES_ACTION") {
      throw new AppError(
        "This payment has a pending reconciliation flag under finance review. Please contact the college finance office before retrying.",
        409,
        "PAYMENT_REQUIRES_RECONCILIATION",
      );
    }

    const now = new Date();
    const isProcessingActive =
      payment.status === REGISTRATION_PAYMENT_STATUS.PROCESSING &&
      ((payment.checkoutLockExpiresAt &&
        new Date(payment.checkoutLockExpiresAt) > now) ||
        (payment.activeAttemptExpiresAt &&
          new Date(payment.activeAttemptExpiresAt) > now) ||
        (!payment.activeAttemptExpiresAt &&
          payment.updatedAt &&
          new Date(payment.updatedAt).getTime() + 15 * 60 * 1000 > now.getTime()));

    if (isProcessingActive) {
      throw new AppError(
        "A payment attempt is already in progress. Please wait or refresh payment status.",
        409,
        "PAYMENT_IN_PROGRESS",
      );
    }

    const paymentOptions = await getCollegePublicPaymentOptions(payment.college_id);
    if (!paymentOptions.hasActiveGateway) {
      throw new AppError(
        "No active payment gateway is configured for this college.",
        503,
        "PAYMENT_GATEWAY_UNAVAILABLE",
      );
    }

    const requestedGateway = req.body?.gateway
      ? String(req.body.gateway).trim().toLowerCase()
      : paymentOptions.defaultGateway;

    if (!requestedGateway || !["razorpay", "stripe"].includes(requestedGateway)) {
      throw new AppError(
        "Please select a supported payment gateway (razorpay or stripe).",
        400,
        "INVALID_GATEWAY",
      );
    }

    const isGatewayActive = paymentOptions.gateways.some(
      (g) => g.code === requestedGateway,
    );
    if (!isGatewayActive) {
      throw new AppError(
        `${requestedGateway} is not enabled for this college.`,
        400,
        "GATEWAY_NOT_ACTIVE",
      );
    }

    const gatewayUpper = requestedGateway.toUpperCase();
    const lockedAmount = Number(payment.amount);
    const lockedCurrency = (payment.currency || "INR").toUpperCase();

    // If an active unexpired gateway order/session already exists for INITIATED state & same gateway, reuse it cleanly
    const hasReusableActiveOrder =
      payment.status === REGISTRATION_PAYMENT_STATUS.INITIATED &&
      payment.paymentGateway === gatewayUpper &&
      payment.activeAttemptExpiresAt &&
      new Date(payment.activeAttemptExpiresAt) > now &&
      ((gatewayUpper === "RAZORPAY" && payment.activeOrderId) ||
        (gatewayUpper === "STRIPE" &&
          payment.activeSessionId &&
          payment.activeCheckoutUrl));

    if (hasReusableActiveOrder) {
      if (gatewayUpper === "RAZORPAY") {
        const rzpCfg = await collegeRazorpayService.getCollegeRazorpayConfig(
          payment.college_id,
        );
        await markRegistrationResumeLinkUsed(payment._id);
        return ApiResponse.success(
          res,
          {
            alreadyPaid: false,
            reused: true,
            gateway: "RAZORPAY",
            keyId: rzpCfg.config?.credentials?.keyId || null,
            orderId: payment.activeOrderId,
            amount: Math.round(lockedAmount * 100),
            currency: lockedCurrency,
            prefill: {
              name: student?.fullName || "",
              email: student?.email || "",
              contact: student?.mobileNumber || "",
            },
            registrationPayment: sanitizePublicRegistrationPayment(payment),
          },
          "Active Razorpay registration checkout order reused",
        );
      }

      await markRegistrationResumeLinkUsed(payment._id);
      return ApiResponse.success(
        res,
        {
          alreadyPaid: false,
          reused: true,
          gateway: "STRIPE",
          sessionId: payment.activeSessionId,
          checkoutUrl: payment.activeCheckoutUrl,
          amount: lockedAmount,
          currency: lockedCurrency,
          registrationPayment: sanitizePublicRegistrationPayment(payment),
        },
        "Active Stripe registration checkout session reused",
      );
    }

    // Atomic concurrency lock: only ONE concurrent checkout call can reserve slot and invoke gateway SDK
    const lockToken = crypto.randomBytes(16).toString("hex");
    const lockUntil = new Date(now.getTime() + 60 * 1000);
    const previousStatus = payment.status;

    const lockedDoc = await RegistrationPayment.findOneAndUpdate(
      {
        _id: payment._id,
        status: {
          $in: [
            REGISTRATION_PAYMENT_STATUS.INITIATED,
            REGISTRATION_PAYMENT_STATUS.FAILED,
            REGISTRATION_PAYMENT_STATUS.CANCELLED,
            REGISTRATION_PAYMENT_STATUS.EXPIRED,
            ...(payment.status === REGISTRATION_PAYMENT_STATUS.PROCESSING &&
            !isProcessingActive
              ? [REGISTRATION_PAYMENT_STATUS.PROCESSING]
              : []),
          ],
        },
        $or: [
          { checkoutLockExpiresAt: null },
          { checkoutLockExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: {
          status: REGISTRATION_PAYMENT_STATUS.PROCESSING,
          paymentGateway: gatewayUpper,
          checkoutLockToken: lockToken,
          checkoutLockExpiresAt: lockUntil,
        },
      },
      { new: true },
    );

    if (!lockedDoc) {
      throw new AppError(
        "A payment attempt is already in progress. Please wait or refresh payment status.",
        409,
        "PAYMENT_IN_PROGRESS",
      );
    }

    // If switching away from an open attempt (e.g., Razorpay <-> Stripe), retire the old attempt cleanly
    if (payment.activeSessionId && requestedGateway !== "stripe") {
      try {
        const prevStripe = await collegeStripeService.getStripeInstance(payment.college_id);
        await prevStripe.checkout.sessions.expire(payment.activeSessionId);
      } catch (expireErr) {
        logger.logWarning("Failed to expire prior Stripe session during gateway switch", {
          paymentId: payment._id,
          sessionId: payment.activeSessionId,
          error: expireErr.message,
        });
      }
    }
    if (
      (payment.activeOrderId || payment.activeSessionId) &&
      Array.isArray(lockedDoc.attempts) &&
      lockedDoc.attempts.some((a) => a.status === REGISTRATION_PAYMENT_STATUS.INITIATED)
    ) {
      await RegistrationPayment.updateOne(
        { _id: payment._id, checkoutLockToken: lockToken },
        {
          $set: {
            "attempts.$[openAttempt].status": REGISTRATION_PAYMENT_STATUS.CANCELLED,
            "attempts.$[openAttempt].completedAt": now,
            "attempts.$[openAttempt].failureReason": `Superseded by ${gatewayUpper} checkout`,
          },
        },
        {
          arrayFilters: [
            { "openAttempt.status": REGISTRATION_PAYMENT_STATUS.INITIATED },
          ],
        },
      );
    }

    const college = await College.findById(payment.college_id).select("name code");
    const metadataPayload = {
      paymentPurpose: "REGISTRATION_FEE",
      collegeId: String(payment.college_id),
      studentId: String(payment.student_id),
      registrationPaymentId: String(payment._id),
    };

    try {
      if (requestedGateway === "razorpay") {
        const [razorpay, rzpCfg] = await Promise.all([
          collegeRazorpayService.getRazorpayInstance(payment.college_id),
          collegeRazorpayService.getCollegeRazorpayConfig(payment.college_id),
        ]);

        const order = await razorpay.orders.create({
          amount: Math.round(lockedAmount * 100),
          currency: lockedCurrency,
          receipt: `REG_${String(payment._id).slice(-12)}`,
          notes: metadataPayload,
        });

        const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
        const attemptEntry = {
          attemptId: `ATT-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          gateway: "RAZORPAY",
          orderId: order.id,
          amount: lockedAmount,
          status: REGISTRATION_PAYMENT_STATUS.INITIATED,
          initiatedAt: new Date(),
          expiresAt,
        };

        const updated = await RegistrationPayment.findOneAndUpdate(
          { _id: payment._id, checkoutLockToken: lockToken },
          {
            $set: {
              status: REGISTRATION_PAYMENT_STATUS.INITIATED,
              paymentGateway: "RAZORPAY",
              ...(payment.resumeLinkTokenHash
                ? { resumeLinkTokenUsedAt: payment.resumeLinkTokenUsedAt || new Date() }
                : {}),
              razorpayOrderId: order.id,
              activeOrderId: order.id,
              activeSessionId: null,
              activeCheckoutUrl: null,
              activeAttemptExpiresAt: expiresAt,
              checkoutLockToken: null,
              checkoutLockExpiresAt: null,
            },
            $push: {
              attempts: attemptEntry,
              events: buildTransactionEvent({
                eventType: `STATE_${REGISTRATION_PAYMENT_STATUS.INITIATED}`,
                source: "CHECKOUT_API",
                previousStatus,
                newStatus: REGISTRATION_PAYMENT_STATUS.INITIATED,
                gateway: "RAZORPAY",
                gatewayRefId: order.id,
              }),
            },
          },
          { new: true },
        );

        return ApiResponse.success(
          res,
          {
            alreadyPaid: false,
            gateway: "RAZORPAY",
            keyId: rzpCfg.config?.credentials?.keyId || null,
            orderId: order.id,
            amount: order.amount,
            currency: order.currency || lockedCurrency,
            prefill: {
              name: student?.fullName || "",
              email: student?.email || "",
              contact: student?.mobileNumber || "",
            },
            registrationPayment: sanitizePublicRegistrationPayment(updated),
          },
          "Razorpay registration checkout order created",
        );
      }

      // Stripe Checkout Session
      const stripe = await collegeStripeService.getStripeInstance(payment.college_id);
      const frontendOrigin = getFrontendBaseUrl().replace(/\/$/, "");

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        payment_method_types: ["card"],
        customer_email: student?.email,
        client_reference_id: String(payment._id),
        line_items: [
          {
            price_data: {
              currency: lockedCurrency.toLowerCase(),
              product_data: {
                name: `Registration Fee — ${college?.name || "NOVAA College"}`,
                description: `Application for ${student?.course_id?.name || "Admission"}`,
              },
              unit_amount: Math.round(lockedAmount * 100),
            },
            quantity: 1,
          },
        ],
        metadata: metadataPayload,
        payment_intent_data: {
          metadata: metadataPayload,
        },
        success_url: `${frontendOrigin}/registration-payment/success?paymentId=${payment._id}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${frontendOrigin}/registration-payment/cancel?paymentId=${payment._id}`,
      });

      const expiresAt = session.expires_at
        ? new Date(session.expires_at * 1000)
        : new Date(Date.now() + 30 * 60 * 1000);
      const attemptEntry = {
        attemptId: `ATT-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        gateway: "STRIPE",
        sessionId: session.id,
        amount: lockedAmount,
        status: REGISTRATION_PAYMENT_STATUS.INITIATED,
        initiatedAt: new Date(),
        expiresAt,
      };

      const updated = await RegistrationPayment.findOneAndUpdate(
        { _id: payment._id, checkoutLockToken: lockToken },
        {
          $set: {
            status: REGISTRATION_PAYMENT_STATUS.INITIATED,
            paymentGateway: "STRIPE",
            ...(payment.resumeLinkTokenHash
              ? { resumeLinkTokenUsedAt: payment.resumeLinkTokenUsedAt || new Date() }
              : {}),
            stripeSessionId: session.id,
            activeSessionId: session.id,
            activeOrderId: null,
            activeCheckoutUrl: session.url || null,
            activeAttemptExpiresAt: expiresAt,
            checkoutLockToken: null,
            checkoutLockExpiresAt: null,
          },
          $push: {
            attempts: attemptEntry,
            events: buildTransactionEvent({
              eventType: `STATE_${REGISTRATION_PAYMENT_STATUS.INITIATED}`,
              source: "CHECKOUT_API",
              previousStatus,
              newStatus: REGISTRATION_PAYMENT_STATUS.INITIATED,
              gateway: "STRIPE",
              gatewayRefId: session.id,
            }),
          },
        },
        { new: true },
      );

      return ApiResponse.success(
        res,
        {
          alreadyPaid: false,
          gateway: "STRIPE",
          sessionId: session.id,
          checkoutUrl: session.url,
          amount: lockedAmount,
          currency: lockedCurrency,
          registrationPayment: sanitizePublicRegistrationPayment(updated),
        },
        "Stripe registration checkout session created",
      );
    } catch (gatewayErr) {
      await RegistrationPayment.updateOne(
        { _id: payment._id, checkoutLockToken: lockToken },
        {
          $set: {
            status:
              previousStatus === REGISTRATION_PAYMENT_STATUS.PROCESSING
                ? REGISTRATION_PAYMENT_STATUS.FAILED
                : previousStatus,
            checkoutLockToken: null,
            checkoutLockExpiresAt: null,
          },
        },
      );
      throw gatewayErr;
    }
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/public/registration-fee/:paymentId/cancel-attempt
 * Safely cancel an active unpaid PROCESSING/INITIATED attempt so an applicant
 * who backed out or closed checkout can retry without admin intervention.
 * Always probes the gateway first so already-captured payments settle cleanly.
 */
exports.cancelActiveAttempt = async (req, res, next) => {
  try {
    const authPayment = await authorizePublicPaymentRequest(req, req.params.paymentId);

    if (!SETTLED_STATUSES.has(authPayment.status)) {
      await probeGatewayAndReconcileIfPaid(authPayment, {
        source: "CHECKOUT_API",
        req,
      });
    }

    const payment = await RegistrationPayment.findById(authPayment._id);
    const student = await Student.findById(payment.student_id)
      .populate("department_id", "name")
      .populate("course_id", "name")
      .select("fullName email status registrationFeeStatus disputeHold department_id course_id college_id");

    if (SETTLED_STATUSES.has(payment.status)) {
      return ApiResponse.success(
        res,
        {
          alreadyPaid: true,
          settled: true,
          cancelled: false,
          payment: sanitizePublicRegistrationPayment(payment),
          student,
        },
        "Payment was already confirmed by the gateway. Application submitted to approval queue.",
      );
    }

    if (
      [
        REGISTRATION_PAYMENT_STATUS.DISPUTED,
        REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
        REGISTRATION_PAYMENT_STATUS.REFUNDED,
        REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
      ].includes(payment.status)
    ) {
      throw new AppError(
        `Cannot cancel attempt when payment is in ${payment.status} state.`,
        409,
        "PAYMENT_STATE_LOCKED",
      );
    }

    // Expire active Stripe Checkout Session (if still open) so user cannot complete stale session
    if (payment.paymentGateway === "STRIPE" && payment.activeSessionId) {
      try {
        const stripe = await collegeStripeService.getStripeInstance(payment.college_id);
        if (stripe?.checkout?.sessions?.expire) {
          await stripe.checkout.sessions.expire(payment.activeSessionId);
        }
      } catch (stripeErr) {
        // Ignore if session already expired or completed; pre-flight probe above checked payment_status
      }
    }

    const updated = await updateNonSettledPaymentState({
      paymentId: payment._id,
      targetStatus: REGISTRATION_PAYMENT_STATUS.CANCELLED,
      gateway: payment.paymentGateway,
      orderId: payment.activeOrderId || null,
      sessionId: payment.activeSessionId || null,
      failureReason: "Previous unpaid attempt cancelled by applicant to retry",
      source: "CHECKOUT_API",
    });

    await RegistrationPayment.updateOne(
      {
        _id: payment._id,
        status: REGISTRATION_PAYMENT_STATUS.CANCELLED,
      },
      {
        $set: {
          activeOrderId: null,
          activeSessionId: null,
          activeCheckoutUrl: null,
          activeAttemptExpiresAt: null,
          checkoutLockToken: null,
          checkoutLockExpiresAt: null,
        },
      },
    );

    const refreshed = await RegistrationPayment.findById(payment._id);

    return ApiResponse.success(
      res,
      {
        alreadyPaid: false,
        settled: false,
        cancelled: true,
        payment: sanitizePublicRegistrationPayment(refreshed || updated),
        student,
      },
      "Previous unpaid payment attempt cleared. You can choose a payment method and pay now.",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/public/registration-fee/:paymentId/verify/razorpay
 * Verify Razorpay signature and settle payment idempotently.
 */
exports.verifyRazorpayRegistrationPayment = async (req, res, next) => {
  try {
    const payment = await authorizePublicPaymentRequest(req, req.params.paymentId);
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body || {};

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      throw new AppError(
        "Razorpay order ID, payment ID, and signature are required",
        400,
        "VALIDATION_ERROR",
      );
    }

    if (SETTLED_STATUSES.has(payment.status)) {
      const student = await Student.findById(payment.student_id);
      return ApiResponse.success(
        res,
        {
          alreadyPaid: true,
          payment: sanitizePublicRegistrationPayment(payment),
          student,
        },
        "Registration payment already verified",
      );
    }

    const orderMatches =
      payment.razorpayOrderId === razorpay_order_id ||
      payment.activeOrderId === razorpay_order_id ||
      (payment.attempts || []).some((a) => a.orderId === razorpay_order_id);

    if (!orderMatches) {
      throw new AppError(
        "Razorpay order does not belong to this registration payment",
        400,
        "ORDER_MISMATCH",
      );
    }

    const { keySecret } = await collegeRazorpayService.getCollegeRazorpayConfig(
      payment.college_id,
    );
    const expectedSig = crypto
      .createHmac("sha256", keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const sigBuf = Buffer.from(String(razorpay_signature), "utf8");
    const expBuf = Buffer.from(expectedSig, "utf8");
    const valid =
      sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

    if (!valid) {
      await updateNonSettledPaymentState({
        paymentId: payment._id,
        targetStatus: REGISTRATION_PAYMENT_STATUS.FAILED,
        gateway: "RAZORPAY",
        orderId: razorpay_order_id,
        failureReason: "Invalid Razorpay payment signature",
        source: "VERIFY_API",
      });
      throw new AppError("Invalid payment signature", 400, "INVALID_SIGNATURE");
    }

    // Fetch the actual payment from Razorpay to verify capture status and amount
    let paymentEntity;
    try {
      const razorpay = await collegeRazorpayService.getRazorpayInstance(payment.college_id);
      paymentEntity = await razorpay.payments.fetch(razorpay_payment_id);
    } catch (gatewayErr) {
      // Gateway unreachable or timeout — do not settle, do not mark FAILED; let client retry
      throw new AppError(
        "Unable to verify payment with Razorpay. Please try again in a moment.",
        503,
        "GATEWAY_FETCH_ERROR",
      );
    }

    if (!paymentEntity) {
      throw new AppError(
        "Unable to verify payment with Razorpay. Please try again in a moment.",
        503,
        "GATEWAY_FETCH_ERROR",
      );
    }

    // Confirm the fetched payment belongs to the order in this request
    if (paymentEntity.order_id !== razorpay_order_id) {
      throw new AppError(
        "Razorpay payment does not belong to the expected order",
        400,
        "ORDER_MISMATCH",
      );
    }

    if (paymentEntity.status === "captured") {
      const expectedAmountPaise = Math.round(Number(payment.amount) * 100);
      const gatewayAmountPaise = Number(paymentEntity.amount);
      const expectedCurrency = String(payment.currency || "INR").toUpperCase();
      const gatewayCurrency = String(paymentEntity.currency || "").toUpperCase();

      if (!Number.isFinite(gatewayAmountPaise) || gatewayAmountPaise !== expectedAmountPaise) {
        logger.logWarning("Razorpay captured amount mismatch on verify", {
          paymentId: payment._id,
          razorpayOrderId: razorpay_order_id,
          razorpayPaymentId: razorpay_payment_id,
          expectedAmountPaise,
          gatewayAmountPaise: paymentEntity.amount ?? null,
          currency: gatewayCurrency || null,
        });
        const student = await Student.findById(payment.student_id);
        await handleRegistrationSettlementMismatch({
          existing: payment,
          student,
          code: "AMOUNT_MISMATCH",
          eventType: "AMOUNT_MISMATCH_DETECTED",
          message: `Amount mismatch: expected ${expectedCurrency} ${payment.amount} (${expectedAmountPaise} paise), received ${paymentEntity.amount ?? "missing"} paise`,
          gateway: "RAZORPAY",
          gatewayRefId: razorpay_payment_id,
          webhookEventId: null,
          actorUser: null,
          req,
          source: "VERIFY_API",
        });
        throw new AppError("Payment amount mismatch", 400, "AMOUNT_MISMATCH");
      }

      if (gatewayCurrency !== expectedCurrency) {
        logger.logWarning("Razorpay captured currency mismatch on verify", {
          paymentId: payment._id,
          razorpayOrderId: razorpay_order_id,
          razorpayPaymentId: razorpay_payment_id,
          amountPaise: gatewayAmountPaise,
          expectedCurrency,
          gatewayCurrency: gatewayCurrency || null,
        });
        const student = await Student.findById(payment.student_id);
        await handleRegistrationSettlementMismatch({
          existing: payment,
          student,
          code: "CURRENCY_MISMATCH",
          eventType: "CURRENCY_MISMATCH_DETECTED",
          message: `Currency mismatch: expected ${expectedCurrency}, received ${gatewayCurrency || "missing"}`,
          gateway: "RAZORPAY",
          gatewayRefId: razorpay_payment_id,
          webhookEventId: null,
          actorUser: null,
          req,
          source: "VERIFY_API",
        });
        throw new AppError("Payment currency mismatch", 400, "CURRENCY_MISMATCH");
      }

      const settled = await settleRegistrationPaymentSuccess({
        paymentId: payment._id,
        collegeId: payment.college_id,
        gateway: "RAZORPAY",
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        transactionId: razorpay_payment_id,
        paidAmount: paymentEntity.amount / 100,
        currency: (paymentEntity.currency || "INR").toUpperCase(),
        req,
        source: "VERIFY_API",
      });

      return ApiResponse.success(
        res,
        {
          alreadyPaid: settled.alreadyPaid,
          payment: sanitizePublicRegistrationPayment(settled.payment),
          student: settled.student,
        },
        "Registration fee verified. Application is now in the college approval queue.",
      );
    }

    if (paymentEntity.status === "authorized") {
      // Payment authorized but not yet captured — move to PROCESSING, do not settle
      const updated = await updateNonSettledPaymentState({
        paymentId: payment._id,
        targetStatus: REGISTRATION_PAYMENT_STATUS.PROCESSING,
        gateway: "RAZORPAY",
        orderId: razorpay_order_id,
        source: "VERIFY_API",
      });
      return ApiResponse.success(
        res,
        {
          alreadyPaid: false,
          settled: false,
          processing: true,
          payment: sanitizePublicRegistrationPayment(updated),
        },
        "Payment is authorized and awaiting capture. Your application will be submitted once capture is confirmed.",
      );
    }

    if (paymentEntity.status === "failed") {
      await updateNonSettledPaymentState({
        paymentId: payment._id,
        targetStatus: REGISTRATION_PAYMENT_STATUS.FAILED,
        gateway: "RAZORPAY",
        orderId: razorpay_order_id,
        failureReason: `Razorpay payment status: ${paymentEntity.status}`,
        source: "VERIFY_API",
      });
      throw new AppError(
        "Payment failed at Razorpay. Please retry.",
        400,
        "PAYMENT_NOT_CAPTURED",
      );
    }

    const updated = await updateNonSettledPaymentState({
      paymentId: payment._id,
      targetStatus: REGISTRATION_PAYMENT_STATUS.PROCESSING,
      gateway: "RAZORPAY",
      orderId: razorpay_order_id,
      failureReason: `Razorpay payment status: ${paymentEntity.status}`,
      source: "VERIFY_API",
    });
    return ApiResponse.success(
      res,
      {
        alreadyPaid: false,
        settled: false,
        processing: true,
        payment: sanitizePublicRegistrationPayment(updated),
      },
      "Payment is authorized and awaiting capture. Your application will be submitted once capture is confirmed.",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/public/registration-fee/:paymentId/verify/stripe
 * Retrieve Stripe Checkout session from gateway API and settle idempotently.
 */
exports.verifyStripeRegistrationSession = async (req, res, next) => {
  try {
    const rawToken = extractPaymentToken(req);
    const { sessionId } = req.body || {};

    let payment;
    if (rawToken) {
      payment = await authorizePublicPaymentRequest(req, req.params.paymentId);
    } else if (sessionId) {
      payment = await RegistrationPayment.findById(req.params.paymentId);
      if (!payment) {
        throw new AppError("Registration payment record not found", 404, "PAYMENT_NOT_FOUND");
      }
      const sessionMatched =
        payment.activeSessionId === sessionId ||
        payment.stripeSessionId === sessionId ||
        (payment.attempts || []).some((a) => a.sessionId === sessionId);
      if (!sessionMatched) {
        throw new AppError(
          "Invalid session for this registration payment",
          403,
          "SESSION_MISMATCH",
        );
      }
    } else {
      throw new AppError(
        "Registration payment token or Stripe session ID is required",
        401,
        "PAYMENT_TOKEN_MISSING",
      );
    }

    if (SETTLED_STATUSES.has(payment.status)) {
      const student = await Student.findById(payment.student_id);
      return ApiResponse.success(
        res,
        {
          alreadyPaid: true,
          payment: sanitizePublicRegistrationPayment(payment),
          student,
        },
        "Registration payment already verified",
      );
    }

    const effectiveSessionId =
      sessionId || payment.activeSessionId || payment.stripeSessionId;
    if (!effectiveSessionId) {
      throw new AppError("Stripe session ID is required", 400, "SESSION_ID_MISSING");
    }

    const stripe = await collegeStripeService.getStripeInstance(payment.college_id);
    const session = await stripe.checkout.sessions.retrieve(effectiveSessionId, {
      expand: ["payment_intent"],
    });

    if (
      session.metadata?.registrationPaymentId &&
      String(session.metadata.registrationPaymentId) !== String(payment._id)
    ) {
      throw new AppError(
        "Stripe session metadata mismatch",
        403,
        "SESSION_MISMATCH",
      );
    }

    if (session.payment_status === "paid") {
      const piObj =
        typeof session.payment_intent === "object" ? session.payment_intent : null;
      const stripePiId =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : piObj?.id || null;
      const settled = await settleRegistrationPaymentSuccess({
        paymentId: payment._id,
        collegeId: payment.college_id,
        gateway: "STRIPE",
        stripeSessionId: session.id,
        stripePaymentIntentId: stripePiId,
        transactionId: stripePiId || session.id,
        paidAmount: session.amount_total ? session.amount_total / 100 : payment.amount,
        currency: (session.currency || payment.currency || "INR").toUpperCase(),
        req,
        source: "VERIFY_API",
      });

      return ApiResponse.success(
        res,
        {
          alreadyPaid: settled.alreadyPaid,
          payment: sanitizePublicRegistrationPayment(settled.payment),
          student: settled.student,
        },
        "Stripe registration payment verified. Application submitted for approval.",
      );
    }

    if (session.status === "expired") {
      const updated = await updateNonSettledPaymentState({
        paymentId: payment._id,
        targetStatus: REGISTRATION_PAYMENT_STATUS.EXPIRED,
        gateway: "STRIPE",
        sessionId: session.id,
        failureReason: "Stripe Checkout session expired",
        source: "VERIFY_API",
      });
      return ApiResponse.success(
        res,
        {
          alreadyPaid: false,
          settled: false,
          payment: sanitizePublicRegistrationPayment(updated),
        },
        "Payment session expired. You may retry payment.",
      );
    }

    const piStatus =
      typeof session.payment_intent === "object"
        ? session.payment_intent?.status
        : null;
    if (piStatus === "processing") {
      const updated = await updateNonSettledPaymentState({
        paymentId: payment._id,
        targetStatus: REGISTRATION_PAYMENT_STATUS.PROCESSING,
        gateway: "STRIPE",
        sessionId: session.id,
        source: "VERIFY_API",
      });
      return ApiResponse.success(
        res,
        {
          alreadyPaid: false,
          settled: false,
          payment: sanitizePublicRegistrationPayment(updated),
        },
        "Payment is currently processing.",
      );
    }

    return ApiResponse.success(
      res,
      {
        alreadyPaid: false,
        settled: false,
        payment: sanitizePublicRegistrationPayment(payment),
      },
      "Payment is not completed yet.",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/public/registration-fee/:paymentId/mark-client-state
 * Record PROCESSING / CANCELLED / FAILED client telemetry safely without regressing settled records.
 */
exports.markClientPaymentState = async (req, res, next) => {
  try {
    const payment = await authorizePublicPaymentRequest(req, req.params.paymentId);
    const { targetState, gateway, orderId, sessionId, reason } = req.body || {};

    const allowed = [
      REGISTRATION_PAYMENT_STATUS.PROCESSING,
      REGISTRATION_PAYMENT_STATUS.CANCELLED,
      REGISTRATION_PAYMENT_STATUS.FAILED,
    ];
    if (!allowed.includes(targetState)) {
      throw new AppError("Invalid client state transition", 400, "INVALID_STATE");
    }

    if (
      targetState === REGISTRATION_PAYMENT_STATUS.PROCESSING &&
      !payment.activeOrderId &&
      !payment.activeSessionId &&
      !orderId &&
      !sessionId
    ) {
      throw new AppError(
        "Cannot enter PROCESSING state without an active checkout order or session.",
        409,
        "INVALID_STATE",
      );
    }

    const updated = await updateNonSettledPaymentState({
      paymentId: payment._id,
      targetStatus: targetState,
      gateway: gateway ? String(gateway).toUpperCase() : payment.paymentGateway,
      orderId: orderId || null,
      sessionId: sessionId || null,
      failureReason: reason || null,
      source: "CHECKOUT_API",
    });

    return ApiResponse.success(
      res,
      { payment: sanitizePublicRegistrationPayment(updated) },
      "Registration payment state updated",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/public/registration-fee/:paymentId/receipt
 * Download Phase-1 non-GST Registration Fee PDF Receipt for settled/waived payment.
 */
exports.downloadPublicRegistrationReceipt = async (req, res, next) => {
  try {
    const rawToken = extractPaymentToken(req);
    const rawSessionId = String(
      req.query?.sessionId || req.headers["x-stripe-session-id"] || "",
    ).trim();

    let payment;
    if (rawToken) {
      payment = await authorizePublicPaymentRequest(req, req.params.paymentId);
    } else if (rawSessionId) {
      payment = await RegistrationPayment.findById(req.params.paymentId);
      if (!payment) {
        throw new AppError("Registration payment record not found", 404, "PAYMENT_NOT_FOUND");
      }
      const sessionMatched =
        payment.activeSessionId === rawSessionId ||
        payment.stripeSessionId === rawSessionId ||
        (payment.attempts || []).some(
          (a) => a.gateway === "STRIPE" && a.sessionId === rawSessionId,
        );
      if (!sessionMatched) {
        throw new AppError(
          "Invalid session for this registration payment",
          403,
          "SESSION_MISMATCH",
        );
      }
    } else {
      payment = await authorizePublicPaymentRequest(req, req.params.paymentId);
    }

    if (!SETTLED_STATUSES.has(payment.status)) {
      throw new AppError(
        "Receipt is available only after payment is settled or waived",
        409,
        "RECEIPT_NOT_AVAILABLE",
      );
    }

    const [student, college] = await Promise.all([
      Student.findById(payment.student_id)
        .populate("department_id", "name")
        .populate("course_id", "name")
        .lean(),
      College.findById(payment.college_id).select("name code").lean(),
    ]);

    const pdfBuffer = await generateRegistrationReceiptPdf({
      collegeName: college?.name,
      collegeCode: college?.code,
      studentName: student?.fullName,
      applicantEmail: student?.email,
      departmentName: student?.department_id?.name,
      courseName: student?.course_id?.name,
      receiptNumber: payment.receiptNumber,
      transactionId: payment.transactionId,
      paymentGateway: payment.paymentGateway,
      paidAmount:
        payment.status === REGISTRATION_PAYMENT_STATUS.WAIVED
          ? payment.amount
          : payment.paidAmount || payment.amount,
      currency: payment.currency || "INR",
      paidAt: payment.paidAt || payment.updatedAt,
      waived: payment.status === REGISTRATION_PAYMENT_STATUS.WAIVED,
      waiverRemarks: payment.waiver?.reviewRemarks || payment.waiver?.reasonDetails || null,
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="registration-receipt-${payment.receiptNumber || payment._id}.pdf"`,
    );
    return res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

