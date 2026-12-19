const College = require("../models/college.model");
const Student = require("../models/student.model");
const RegistrationPayment = require("../models/registrationPayment.model");
const AppError = require("../utils/AppError");
const ApiResponse = require("../utils/ApiResponse");
const {
  STUDENT_STATUS,
  REGISTRATION_PAYMENT_STATUS,
  STUDENT_REGISTRATION_FEE_STATUS,
  WAIVER_STATUS,
  WAIVER_REASON_CATEGORIES,
} = require("../utils/constants");
const auditLogService = require("../services/auditLog.service");
const securityAuditService = require("../services/securityAudit.service");
const emailService = require("../services/email.service");
const { generateRegistrationReceiptPdf } = require("../utils/pdfReceipt");
const {
  SETTLED_STATUSES,
  generateRegistrationReceiptNumber,
  buildTransactionEvent,
  sanitizePublicRegistrationPayment,
  settleRegistrationPaymentSuccess,
  updateNonSettledPaymentState,
  processRegistrationDispute,
  probeGatewayAndReconcileIfPaid,
} = require("../services/registrationPayment.service");

const NON_WAIVABLE_STATUSES = [
  REGISTRATION_PAYMENT_STATUS.SUCCESSFUL,
  REGISTRATION_PAYMENT_STATUS.PAID,
  REGISTRATION_PAYMENT_STATUS.WAIVED,
  REGISTRATION_PAYMENT_STATUS.PROCESSING,
  REGISTRATION_PAYMENT_STATUS.DISPUTED,
  REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
  REGISTRATION_PAYMENT_STATUS.REFUNDED,
  REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
];

/**
 * POST /api/students/:studentId/registration-waiver/request
 * Maker action (ADMISSION_OFFICER, ACCOUNTANT, COLLEGE_ADMIN):
 * Submit structured waiver request with reasonCategory + reasonDetails.
 * Blocks requests if manual waivers are disabled or payment already succeeded/disputed.
 */
exports.requestRegistrationFeeWaiver = async (req, res, next) => {
  try {
    const { studentId } = req.params;
    const { reasonCategory, reasonDetails } = req.body || {};

    const student = await Student.findOne({
      _id: studentId,
      college_id: req.college_id,
    });
    if (!student) {
      throw new AppError("Applicant not found", 404, "STUDENT_NOT_FOUND");
    }

    if (
      ![STUDENT_STATUS.PENDING_PAYMENT, STUDENT_STATUS.PENDING].includes(
        student.status,
      )
    ) {
      throw new AppError(
        `Cannot request fee waiver for applicant in ${student.status} status.`,
        409,
        "INVALID_STUDENT_STATE",
      );
    }

    const regPayment = await RegistrationPayment.findOne({
      college_id: req.college_id,
      student_id: student._id,
    });

    if (
      !regPayment ||
      student.registrationFeeStatus === STUDENT_REGISTRATION_FEE_STATUS.NOT_REQUIRED
    ) {
      throw new AppError(
        "No registration fee is applicable to this student",
        400,
        "NO_REGISTRATION_FEE_REQUIRED",
      );
    }

    const college = await College.findById(req.college_id)
      .select("registrationFeeConfig")
      .lean();
    const allowWaiver = Boolean(
      regPayment.feeConfigSnapshot?.allowManualFeeWaiver ||
        college?.registrationFeeConfig?.allowManualFeeWaiver,
    );
    if (!allowWaiver) {
      throw new AppError(
        "Manual fee waivers are not enabled for this college.",
        403,
        "WAIVER_DISABLED",
      );
    }

    if (NON_WAIVABLE_STATUSES.includes(regPayment.status)) {
      throw new AppError(
        `Cannot request a waiver because payment status is ${regPayment.status}.`,
        409,
        "WAIVER_NOT_PERMITTED_AFTER_PAYMENT",
      );
    }

    if (regPayment.waiver?.status === WAIVER_STATUS.PENDING_APPROVAL) {
      throw new AppError(
        "A waiver request is already pending approval for this student.",
        409,
        "WAIVER_ALREADY_PENDING",
      );
    }

    if (!WAIVER_REASON_CATEGORIES.includes(reasonCategory)) {
      throw new AppError(
        "Invalid or missing waiver reasonCategory",
        400,
        "INVALID_WAIVER_REASON",
      );
    }

    const cleanDetails = String(reasonDetails || "").trim();
    if (cleanDetails.length < 10) {
      throw new AppError(
        "Waiver reasonDetails must be at least 10 characters long",
        400,
        "INVALID_WAIVER_REASON",
      );
    }

    const now = new Date();
    const previousStatus = regPayment.status;
    regPayment.waiver = {
      status: WAIVER_STATUS.PENDING_APPROVAL,
      reasonCategory,
      reasonDetails: cleanDetails,
      requestedBy: req.user.id,
      requestedByRole: req.user.role,
      requestedAt: now,
      reviewedBy: null,
      reviewedByRole: null,
      reviewedAt: null,
      reviewRemarks: null,
    };

    regPayment.events.push(
      buildTransactionEvent({
        eventType: "FEE_WAIVER_REQUESTED",
        source: "WAIVER_WORKFLOW",
        previousStatus,
        newStatus: regPayment.status,
        actorUser: req.user,
        notes: `${reasonCategory}: ${cleanDetails}`,
      }),
    );

    await regPayment.save();

    student.registrationFeeStatus = STUDENT_REGISTRATION_FEE_STATUS.WAIVER_PENDING;
    await student.save();

    try {
      await auditLogService.logRegistrationFeeEvent({
        collegeId: req.college_id,
        user: req.user,
        req,
        action: "FEE_WAIVER_REQUESTED",
        resourceType: "RegistrationPayment",
        resourceId: regPayment._id,
        newValues: {
          studentId: student._id,
          reasonCategory,
          reasonDetails: cleanDetails,
        },
      });
    } catch (logErr) {
      console.error("Failed to audit FEE_WAIVER_REQUESTED:", logErr.message);
    }

    return ApiResponse.success(
      res,
      {
        registrationPayment: sanitizePublicRegistrationPayment(regPayment),
        student,
      },
      "Registration fee waiver request submitted for Checker approval.",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/students/:studentId/registration-waiver/review
 * Checker action (PRINCIPAL and distinct COLLEGE_ADMIN ONLY):
 * Strictly enforces approvedBy !== requestedBy (Maker-Checker separation).
 * Approving transitions Student PENDING_PAYMENT -> PENDING (Admin Approval Queue), never APPROVED.
 */
exports.reviewRegistrationFeeWaiver = async (req, res, next) => {
  try {
    const { studentId } = req.params;
    const { decision, reviewRemarks } = req.body || {};

    if (!["APPROVE", "REJECT"].includes(decision)) {
      throw new AppError(
        "Decision must be APPROVE or REJECT",
        400,
        "INVALID_DECISION",
      );
    }

    const student = await Student.findOne({
      _id: studentId,
      college_id: req.college_id,
    });
    if (!student) {
      throw new AppError("Applicant not found", 404, "STUDENT_NOT_FOUND");
    }

    if (
      ![STUDENT_STATUS.PENDING_PAYMENT, STUDENT_STATUS.PENDING].includes(
        student.status,
      )
    ) {
      throw new AppError(
        `Cannot review fee waiver for applicant in ${student.status} status.`,
        409,
        "INVALID_STUDENT_STATE",
      );
    }

    const regPayment = await RegistrationPayment.findOne({
      college_id: req.college_id,
      student_id: student._id,
    });

    if (!regPayment || regPayment.waiver?.status !== WAIVER_STATUS.PENDING_APPROVAL) {
      throw new AppError(
        "No pending waiver request found for this student",
        409,
        "WAIVER_NOT_PENDING",
      );
    }

    if (NON_WAIVABLE_STATUSES.includes(regPayment.status)) {
      throw new AppError(
        `Cannot process waiver because payment is already ${regPayment.status}.`,
        409,
        "WAIVER_NOT_PERMITTED_AFTER_PAYMENT",
      );
    }

    // Strict Maker-Checker isolation: submitter cannot approve or reject own request
    if (String(regPayment.waiver.requestedBy) === String(req.user.id)) {
      await securityAuditService.logEvent({
        eventType: "SECURITY_POLICY_VIOLATION",
        category: "AUTHORIZATION",
        severity: "HIGH",
        userId: req.user.id,
        userEmail: req.user.email,
        userRole: req.user.role,
        collegeId: req.college_id,
        ipAddress: req ? securityAuditService.getClientIP(req) : "system",
        userAgent: req?.get ? req.get("user-agent") : "api",
        endpoint: req.originalUrl,
        method: req.method,
        statusCode: 403,
        metadata: {
          action: "FEE_WAIVER_SELF_APPROVAL_ATTEMPT",
          paymentId: regPayment._id,
          studentId: student._id,
          requestedBy: regPayment.waiver.requestedBy,
          attemptedDecision: decision,
        },
      });
      throw new AppError(
        "Maker-Checker violation: You cannot review or approve your own fee waiver request.",
        403,
        "SELF_APPROVAL_FORBIDDEN",
      );
    }

    const now = new Date();
    const cleanRemarks = String(reviewRemarks || "").trim();

    if (decision === "REJECT") {
      if (cleanRemarks.length < 5) {
        throw new AppError(
          "Rejection remarks (at least 5 characters) are required when rejecting a waiver",
          400,
          "INVALID_REVIEW_REMARKS",
        );
      }

      regPayment.waiver.status = WAIVER_STATUS.REJECTED;
      regPayment.waiver.reviewedBy = req.user.id;
      regPayment.waiver.reviewedByRole = req.user.role;
      regPayment.waiver.reviewedAt = now;
      regPayment.waiver.reviewRemarks = cleanRemarks;

      regPayment.events.push(
        buildTransactionEvent({
          eventType: "FEE_WAIVER_REJECTED",
          source: "WAIVER_WORKFLOW",
          previousStatus: regPayment.status,
          newStatus: regPayment.status,
          actorUser: req.user,
          notes: cleanRemarks,
        }),
      );
      await regPayment.save();

      student.registrationFeeStatus = STUDENT_REGISTRATION_FEE_STATUS.WAIVER_REJECTED;
      await student.save();

      try {
        await Promise.all([
          auditLogService.logRegistrationFeeEvent({
            collegeId: req.college_id,
            user: req.user,
            req,
            action: "FEE_WAIVER_REJECTED",
            resourceType: "RegistrationPayment",
            resourceId: regPayment._id,
            newValues: { reviewRemarks: cleanRemarks, studentId: student._id },
          }),
          securityAuditService.logEvent({
            eventType: "ADMIN_ACTION",
            category: "AUTHORIZATION",
            severity: "MEDIUM",
            userId: req.user.id,
            userEmail: req.user.email,
            userRole: req.user.role,
            collegeId: req.college_id,
            ipAddress: securityAuditService.getClientIP(req),
            userAgent: req.get("user-agent"),
            endpoint: req.originalUrl,
            method: req.method,
            statusCode: 200,
            metadata: { action: "FEE_WAIVER_REJECTED", studentId: student._id },
          }),
        ]);
      } catch (logErr) {
        console.error("Failed to audit FEE_WAIVER_REJECTED:", logErr.message);
      }

      return ApiResponse.success(
        res,
        {
          registrationPayment: sanitizePublicRegistrationPayment(regPayment),
          student,
        },
        "Fee waiver request rejected.",
      );
    }

    // APPROVE path
    const previousStatus = regPayment.status;
    const receiptNumber =
      regPayment.receiptNumber || generateRegistrationReceiptNumber(regPayment._id);
    const waiverTxId = `WAIVER-${String(regPayment._id).slice(-8).toUpperCase()}-${Date.now()}`;

    regPayment.status = REGISTRATION_PAYMENT_STATUS.WAIVED;
    regPayment.paidAmount = 0;
    regPayment.netAmount = 0;
    regPayment.transactionId = waiverTxId;
    regPayment.receiptNumber = receiptNumber;
    regPayment.paidAt = now;
    regPayment.activeOrderId = null;
    regPayment.activeSessionId = null;
    regPayment.reconciliationStatus = "RECONCILED";
    regPayment.waiver.status = WAIVER_STATUS.APPROVED;
    regPayment.waiver.reviewedBy = req.user.id;
    regPayment.waiver.reviewedByRole = req.user.role;
    regPayment.waiver.reviewedAt = now;
    regPayment.waiver.reviewRemarks =
      cleanRemarks || "Approved by authorizedChecker";

    regPayment.events.push(
      buildTransactionEvent({
        eventType: "FEE_WAIVER_APPROVED",
        source: "WAIVER_WORKFLOW",
        previousStatus,
        newStatus: REGISTRATION_PAYMENT_STATUS.WAIVED,
        gatewayRefId: waiverTxId,
        actorUser: req.user,
        notes: regPayment.waiver.reviewRemarks,
      }),
    );

    await regPayment.save();

    // Only transition PENDING_PAYMENT -> PENDING (Admin Approval Queue)
    await Student.updateOne(
      { _id: student._id, status: STUDENT_STATUS.PENDING_PAYMENT },
      {
        $set: {
          status: STUDENT_STATUS.PENDING,
          registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.WAIVED,
          disputeHold: false,
        },
      },
    );

    // Ensure registrationFeeStatus is updated even if student was already PENDING
    if (student.status !== STUDENT_STATUS.PENDING_PAYMENT) {
      await Student.updateOne(
        { _id: student._id },
        {
          $set: {
            registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.WAIVED,
            disputeHold: false,
          },
        },
      );
    }

    const updatedStudent = await Student.findById(student._id).populate(
      "course_id",
      "name",
    );

    // Non-blocking application confirmation email once claimed
    (async () => {
      try {
        const claimed = await RegistrationPayment.findOneAndUpdate(
          { _id: regPayment._id, confirmationEmailSentAt: null },
          { $set: { confirmationEmailSentAt: new Date() } },
          { new: true },
        );
        if (claimed) {
          const collegeDoc = await College.findById(req.college_id).select("name").lean();
          await emailService.sendRegistrationSuccessEmail({
            to: updatedStudent.email,
            studentName: updatedStudent.fullName,
            collegeName: collegeDoc?.name || "Our College",
            courseName: updatedStudent.course_id?.name || undefined,
            admissionYear: updatedStudent.admissionYear,
            collegeId: req.college_id,
          });
        }
      } catch (emailErr) {
        console.error("Waiver confirmation email warning:", emailErr.message);
      }
    })();

    try {
      await Promise.all([
        auditLogService.logRegistrationFeeEvent({
          collegeId: req.college_id,
          user: req.user,
          req,
          action: "FEE_WAIVER_APPROVED",
          resourceType: "RegistrationPayment",
          resourceId: regPayment._id,
          newValues: {
            studentId: updatedStudent._id,
            receiptNumber,
            reviewRemarks: regPayment.waiver.reviewRemarks,
          },
        }),
        securityAuditService.logEvent({
          eventType: "ADMIN_ACTION",
          category: "AUTHORIZATION",
          severity: "HIGH",
          userId: req.user.id,
          userEmail: req.user.email,
          userRole: req.user.role,
          collegeId: req.college_id,
          ipAddress: securityAuditService.getClientIP(req),
          userAgent: req.get("user-agent"),
          endpoint: req.originalUrl,
          method: req.method,
          statusCode: 200,
          metadata: {
            action: "FEE_WAIVER_APPROVED",
            studentId: updatedStudent._id,
            receiptNumber,
          },
        }),
      ]);
    } catch (logErr) {
      console.error("Failed to audit FEE_WAIVER_APPROVED:", logErr.message);
    }

    return ApiResponse.success(
      res,
      {
        registrationPayment: sanitizePublicRegistrationPayment(regPayment),
        student: updatedStudent,
      },
      "Fee waiver approved. Applicant moved to Admin Approval Queue.",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/payments/registration-waivers
 * List Maker-Checker waiver requests scoped to req.college_id.
 */
exports.listRegistrationWaivers = async (req, res, next) => {
  try {
    const rawStatus = String(req.query.status || "ALL").toUpperCase();
    const statusParam = rawStatus === "REQUESTED" ? WAIVER_STATUS.PENDING_APPROVAL : rawStatus;
    const filter = {
      college_id: req.college_id,
      "waiver.status":
        statusParam === "ALL"
          ? {
              $in: [
                WAIVER_STATUS.PENDING_APPROVAL,
                WAIVER_STATUS.APPROVED,
                WAIVER_STATUS.REJECTED,
              ],
            }
          : statusParam,
    };

    const records = await RegistrationPayment.find(filter)
      .select("-paymentTokenHash -resumeLinkTokenHash -resumeLinkTokenExpiresAt -resumeLinkTokenUsedAt")
      .populate({
        path: "student_id",
        select: "fullName email mobileNumber status registrationFeeStatus course_id department_id",
        populate: [
          { path: "course_id", select: "name" },
          { path: "department_id", select: "name" },
        ],
      })
      .populate("waiver.requestedBy", "name email role")
      .populate("waiver.reviewedBy", "name email role")
      .sort({ "waiver.requestedAt": -1, updatedAt: -1 })
      .lean();

    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : "";
    const filtered = search
      ? records.filter(
          (r) =>
            r.student_id?.fullName?.toLowerCase().includes(search) ||
            r.student_id?.email?.toLowerCase().includes(search),
        )
      : records;

    return ApiResponse.success(
      res,
      { waivers: filtered, total: filtered.length },
      "Registration fee waivers retrieved",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/payments/registration-waiver-eligible
 * List pending applicants eligible for a Maker fee waiver request (Maker roles only).
 */
exports.listWaiverEligibleApplicants = async (req, res, next) => {
  try {
    const college = await College.findById(req.college_id)
      .select("registrationFeeConfig.allowManualFeeWaiver")
      .lean();
    const collegeAllowWaiver = Boolean(
      college?.registrationFeeConfig?.allowManualFeeWaiver,
    );

    const records = await RegistrationPayment.find({
      college_id: req.college_id,
      status: { $nin: NON_WAIVABLE_STATUSES },
      "waiver.status": {
        $nin: [WAIVER_STATUS.PENDING_APPROVAL, WAIVER_STATUS.APPROVED],
      },
    })
      .select("student_id amount currency status feeConfigSnapshot.allowManualFeeWaiver waiver.status")
      .populate({
        path: "student_id",
        select: "fullName email status registrationFeeStatus course_id department_id",
        populate: [
          { path: "course_id", select: "name" },
          { path: "department_id", select: "name" },
        ],
      })
      .sort({ createdAt: -1 })
      .lean();

    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : "";
    const applicants = records
      .filter((r) => {
        const st = r.student_id;
        if (!st) return false;
        if (![STUDENT_STATUS.PENDING_PAYMENT, STUDENT_STATUS.PENDING].includes(st.status)) {
          return false;
        }
        if (st.registrationFeeStatus === STUDENT_REGISTRATION_FEE_STATUS.NOT_REQUIRED) {
          return false;
        }
        const allowed = Boolean(
          collegeAllowWaiver || r.feeConfigSnapshot?.allowManualFeeWaiver,
        );
        if (!allowed) return false;
        if (!search) return true;
        return (
          st.fullName?.toLowerCase().includes(search) ||
          st.email?.toLowerCase().includes(search)
        );
      })
      .slice(0, 50)
      .map((r) => ({
        paymentId: r._id,
        studentId: r.student_id._id,
        fullName: r.student_id.fullName,
        email: r.student_id.email,
        courseName: r.student_id.course_id?.name || "—",
        departmentName: r.student_id.department_id?.name || "—",
        studentStatus: r.student_id.status,
        registrationFeeStatus: r.student_id.registrationFeeStatus,
        paymentStatus: r.status,
        amount: r.amount,
        currency: r.currency || "INR",
      }));

    return ApiResponse.success(
      res,
      {
        applicants,
        total: applicants.length,
        allowManualFeeWaiver: collegeAllowWaiver,
      },
      "Eligible waiver applicants retrieved",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/payments/registration-reconciliation
 * Registration fee exception & reconciliation queue (ACCOUNTANT & COLLEGE_ADMIN only).
 */
exports.getRegistrationReconciliationQueue = async (req, res, next) => {
  try {
    const filterMode = String(req.query.filter || "EXCEPTIONS").toUpperCase();
    const query = { college_id: req.college_id };

    if (filterMode === "DISPUTES") {
      query.status = {
        $in: [
          REGISTRATION_PAYMENT_STATUS.DISPUTED,
          REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
          REGISTRATION_PAYMENT_STATUS.REFUNDED,
          REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
        ],
      };
    } else if (filterMode === "EXCEPTIONS") {
      query.$or = [
        {
          status: {
            $in: [
              REGISTRATION_PAYMENT_STATUS.PROCESSING,
              REGISTRATION_PAYMENT_STATUS.FAILED,
              REGISTRATION_PAYMENT_STATUS.CANCELLED,
              REGISTRATION_PAYMENT_STATUS.EXPIRED,
              REGISTRATION_PAYMENT_STATUS.DISPUTED,
              REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
              REGISTRATION_PAYMENT_STATUS.REFUNDED,
              REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
            ],
          },
        },
        { reconciliationStatus: { $in: ["FLAGGED", "REQUIRES_ACTION"] } },
        {
          status: REGISTRATION_PAYMENT_STATUS.INITIATED,
          "attempts.0": { $exists: true },
        },
      ];
    }

    const payments = await RegistrationPayment.find(query)
      .select("-paymentTokenHash -resumeLinkTokenHash -resumeLinkTokenExpiresAt -resumeLinkTokenUsedAt")
      .populate({
        path: "student_id",
        select: "fullName email mobileNumber status registrationFeeStatus disputeHold course_id",
        populate: { path: "course_id", select: "name" },
      })
      .populate("reconciledBy", "name email role")
      .sort({ updatedAt: -1 })
      .lean();

    const summary = {
      total: payments.length,
      requiresActionCount: payments.filter(
        (p) =>
          p.reconciliationStatus === "REQUIRES_ACTION" ||
          p.reconciliationStatus === "FLAGGED",
      ).length,
      processingCount: payments.filter(
        (p) => p.status === REGISTRATION_PAYMENT_STATUS.PROCESSING,
      ).length,
      disputedCount: payments.filter(
        (p) => p.status === REGISTRATION_PAYMENT_STATUS.DISPUTED,
      ).length,
      chargedBackCount: payments.filter(
        (p) => p.status === REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
      ).length,
    };

    return ApiResponse.success(
      res,
      { payments, summary },
      "Registration payment reconciliation queue fetched",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/payments/registration-reconciliation/:paymentId/reconcile
 * Manual Layer-3 Finance reconciliation (ACCOUNTANT & COLLEGE_ADMIN ONLY).
 * Never auto-approves admission (only moves PENDING_PAYMENT -> PENDING).
 * Keeps CHARGED_BACK final (blocks dispute release on CHARGED_BACK).
 */
exports.reconcileRegistrationPaymentManual = async (req, res, next) => {
  try {
    const { paymentId } = req.params;
    const { action, transactionId, gateway, paidAmount, notes } = req.body || {};

    const payment = await RegistrationPayment.findOne({
      _id: paymentId,
      college_id: req.college_id,
    });
    if (!payment) {
      throw new AppError("Registration payment record not found", 404, "PAYMENT_NOT_FOUND");
    }

    const cleanNotes = String(notes || "").trim();
    if (action !== "PROBE_GATEWAY" && cleanNotes.length < 5) {
      throw new AppError(
        "Reconciliation notes (minimum 5 characters) are required",
        400,
        "NOTES_REQUIRED",
      );
    }

    if (action === "PROBE_GATEWAY") {
      let probe;
      try {
        probe = await probeGatewayAndReconcileIfPaid(payment, {
          source: "MANUAL_RECONCILE",
          actorUser: req.user,
          req,
          throwOnGatewayError: true,
        });
      } catch (probeErr) {
        throw new AppError(
          probeErr.message || "Unable to poll payment gateway. Please verify gateway credentials and try again.",
          probeErr.statusCode || 502,
          probeErr.code || "GATEWAY_PROBE_FAILED",
        );
      }

      const latest = await RegistrationPayment.findById(payment._id)
        .select("-paymentTokenHash -resumeLinkTokenHash -resumeLinkTokenExpiresAt -resumeLinkTokenUsedAt")
        .populate("student_id", "fullName email status registrationFeeStatus disputeHold");

      return ApiResponse.success(
        res,
        {
          settled: probe.settled,
          payment: latest,
        },
        probe.settled
          ? "Gateway confirmed payment and application moved to approval queue."
          : "Gateway polled: payment is still not captured.",
      );
    }

    if (action === "MARK_PAID") {
      if (
        [
          REGISTRATION_PAYMENT_STATUS.WAIVED,
          REGISTRATION_PAYMENT_STATUS.DISPUTED,
          REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
          REGISTRATION_PAYMENT_STATUS.REFUNDED,
          REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
        ].includes(payment.status)
      ) {
        throw new AppError(
          `Cannot mark ${payment.status} payment as paid via reconciliation`,
          409,
          "PAYMENT_STATE_LOCKED",
        );
      }

      const settled = await settleRegistrationPaymentSuccess({
        paymentId: payment._id,
        collegeId: req.college_id,
        gateway: gateway ? String(gateway).toUpperCase() : payment.paymentGateway || "RAZORPAY",
        transactionId: transactionId || `MANUAL-${Date.now()}`,
        paidAmount: paidAmount !== undefined ? Number(paidAmount) : payment.amount,
        currency: payment.currency || "INR",
        actorUser: req.user,
        req,
        source: "MANUAL_RECONCILE",
        reconciliationNotes: cleanNotes,
      });

      return ApiResponse.success(
        res,
        {
          settled: true,
          payment: sanitizePublicRegistrationPayment(settled.payment),
          student: settled.student,
        },
        "Payment manually reconciled as PAID. Application moved to Admin Approval Queue.",
      );
    }

    if (action === "MARK_FAILED") {
      if (
        SETTLED_STATUSES.has(payment.status) ||
        [
          REGISTRATION_PAYMENT_STATUS.DISPUTED,
          REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
          REGISTRATION_PAYMENT_STATUS.REFUNDED,
          REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
        ].includes(payment.status)
      ) {
        throw new AppError(
          `Cannot mark ${payment.status} payment as FAILED`,
          409,
          "PAYMENT_STATE_LOCKED",
        );
      }

      const updated = await updateNonSettledPaymentState({
        paymentId: payment._id,
        targetStatus: REGISTRATION_PAYMENT_STATUS.FAILED,
        gateway: gateway ? String(gateway).toUpperCase() : payment.paymentGateway,
        failureReason: cleanNotes,
        source: "MANUAL_RECONCILE",
        actorUser: req.user,
      });

      updated.reconciliationStatus = "RECONCILED";
      updated.reconciledBy = req.user.id;
      updated.reconciledAt = new Date();
      updated.reconciliationNotes = cleanNotes;
      await updated.save();

      await auditLogService.logRegistrationFeeEvent({
        collegeId: req.college_id,
        user: req.user,
        req,
        action: "REGISTRATION_PAYMENT_RECONCILED",
        resourceType: "RegistrationPayment",
        resourceId: updated._id,
        newValues: { action: "MARK_FAILED", notes: cleanNotes },
      });

      return ApiResponse.success(
        res,
        { payment: sanitizePublicRegistrationPayment(updated) },
        "Payment marked FAILED for applicant retry.",
      );
    }

    if (action === "RESOLVE_DISPUTE_HOLD") {
      if (payment.status === REGISTRATION_PAYMENT_STATUS.CHARGED_BACK) {
        throw new AppError(
          "Chargeback is terminal and cannot be reopened via dispute hold resolution.",
          409,
          "CHARGEBACK_FINAL",
        );
      }

      if (payment.status !== REGISTRATION_PAYMENT_STATUS.DISPUTED) {
        throw new AppError(
          "RESOLVE_DISPUTE_HOLD is only valid for payments currently in DISPUTED state.",
          409,
          "NOT_IN_DISPUTE",
        );
      }

      const resolved = await processRegistrationDispute({
        paymentId: payment._id,
        collegeId: req.college_id,
        disputeId: payment.dispute?.disputeId || `DISP-RES-${Date.now()}`,
        gateway: payment.dispute?.gateway || payment.paymentGateway || "RAZORPAY",
        outcome: "WON",
        notes: `Finance resolved dispute hold: ${cleanNotes}`,
        req,
      });

      resolved.reconciliationStatus = "RECONCILED";
      resolved.reconciledBy = req.user.id;
      resolved.reconciledAt = new Date();
      resolved.reconciliationNotes = cleanNotes;
      await resolved.save();

      await auditLogService.logRegistrationFeeEvent({
        collegeId: req.college_id,
        user: req.user,
        req,
        action: "REGISTRATION_PAYMENT_RECONCILED",
        resourceType: "RegistrationPayment",
        resourceId: resolved._id,
        newValues: { action: "RESOLVE_DISPUTE_HOLD", notes: cleanNotes },
      });

      return ApiResponse.success(
        res,
        { payment: sanitizePublicRegistrationPayment(resolved) },
        "Dispute hold lifted and payment restored to SUCCESSFUL.",
      );
    }

    throw new AppError(
      "Invalid reconciliation action. Allowed: PROBE_GATEWAY, MARK_PAID, MARK_FAILED, RESOLVE_DISPUTE_HOLD",
      400,
      "INVALID_ACTION",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/payments/registration-report
 * Registration fee reporting isolated from course tuition StudentFee reports.
 */
exports.getRegistrationPaymentReport = async (req, res, next) => {
  try {
    const payments = await RegistrationPayment.find({ college_id: req.college_id })
      .select("-paymentTokenHash -resumeLinkTokenHash -resumeLinkTokenExpiresAt -resumeLinkTokenUsedAt")
      .populate("student_id", "fullName email status registrationFeeStatus")
      .sort({ createdAt: -1 })
      .lean();

    const summary = {
      totalRecords: payments.length,
      settledCount: payments.filter((p) =>
        [
          REGISTRATION_PAYMENT_STATUS.SUCCESSFUL,
          REGISTRATION_PAYMENT_STATUS.PAID,
        ].includes(p.status),
      ).length,
      waivedCount: payments.filter(
        (p) => p.status === REGISTRATION_PAYMENT_STATUS.WAIVED,
      ).length,
      pendingCount: payments.filter((p) =>
        [
          REGISTRATION_PAYMENT_STATUS.INITIATED,
          REGISTRATION_PAYMENT_STATUS.PROCESSING,
        ].includes(p.status),
      ).length,
      failedOrExpiredCount: payments.filter((p) =>
        [
          REGISTRATION_PAYMENT_STATUS.FAILED,
          REGISTRATION_PAYMENT_STATUS.CANCELLED,
          REGISTRATION_PAYMENT_STATUS.EXPIRED,
        ].includes(p.status),
      ).length,
      disputedCount: payments.filter(
        (p) => p.status === REGISTRATION_PAYMENT_STATUS.DISPUTED,
      ).length,
      chargedBackCount: payments.filter(
        (p) => p.status === REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
      ).length,
      refundedCount: payments.filter(
        (p) => p.status === REGISTRATION_PAYMENT_STATUS.REFUNDED,
      ).length,
      partiallyRefundedCount: payments.filter(
        (p) => p.status === REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
      ).length,
      totalCollected: payments.reduce((sum, p) => sum + (p.paidAmount || 0), 0),
      totalRefunded: payments.reduce((sum, p) => sum + (p.refundedAmount || 0), 0),
      netCollected: payments.reduce((sum, p) => sum + (p.netAmount || 0), 0),
      currencyBreakdown: payments.reduce((acc, p) => {
        const curr = String(p.currency || "INR").toUpperCase();
        if (!acc[curr]) {
          acc[curr] = { totalCollected: 0, totalRefunded: 0, netCollected: 0, count: 0 };
        }
        acc[curr].totalCollected += p.paidAmount || 0;
        acc[curr].totalRefunded += p.refundedAmount || 0;
        acc[curr].netCollected += p.netAmount || 0;
        acc[curr].count += 1;
        return acc;
      }, {}),
    };

    return ApiResponse.success(
      res,
      { summary, payments },
      "Registration fee payment report retrieved",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/payments/registration-receipt/:paymentId
 * Staff receipt download scoped to req.college_id.
 */
exports.getStaffRegistrationReceipt = async (req, res, next) => {
  try {
    const payment = await RegistrationPayment.findOne({
      _id: req.params.paymentId,
      college_id: req.college_id,
    });
    if (!payment) {
      throw new AppError("Registration payment not found", 404, "PAYMENT_NOT_FOUND");
    }

    const staffReceiptEligible =
      SETTLED_STATUSES.has(payment.status) ||
      [
        REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
        REGISTRATION_PAYMENT_STATUS.REFUNDED,
      ].includes(payment.status);

    if (!staffReceiptEligible) {
      throw new AppError(
        "Receipt unavailable until payment is settled or waived",
        409,
        "RECEIPT_NOT_AVAILABLE",
      );
    }

    const [student, college] = await Promise.all([
      Student.findById(payment.student_id)
        .populate("department_id", "name")
        .populate("course_id", "name")
        .lean(),
      College.findById(req.college_id).select("name code").lean(),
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

