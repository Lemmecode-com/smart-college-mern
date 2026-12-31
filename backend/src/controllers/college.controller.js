const College = require("../models/college.model");
const AppError = require("../utils/AppError");
const Department = require("../models/department.model");
const Course = require("../models/course.model");
const FeeStructure = require("../models/feeStructure.model");
const User = require("../models/user.model");
const CollegeEmailConfig = require("../models/collegeEmailConfig.model");
const CollegePaymentConfig = require("../models/collegePaymentConfig.model");
const RegistrationFeeRule = require("../models/registrationFeeRule.model");
const ApiResponse = require("../utils/ApiResponse");
const { getStorageProvider } = require("../services/storage");
const DocumentService = require("../services/document.service");
const { processCollegeLogo } = require("../utils/logoProcessor");
const auditLogService = require("../services/auditLog.service");
const securityAuditService = require("../services/securityAudit.service");
const { STAFF_ROLES } = require("./staff.controller");
const {
  resolveCollegeRegistrationFeePolicy,
  getCollegePublicPaymentOptions,
  assertActiveGatewayConfigured,
} = require("../services/registrationPayment.service");

/**
 * GET ALL COLLEGES (SUPER ADMIN ONLY)
 * For Security Audit filter dropdown
 */
exports.getAllColleges = async (req, res, next) => {
  try {
    const colleges = await College.find({})
      .select('name code email _id')
      .sort({ name: 1 });

    res.json({
      success: true,
      data: colleges
    });
  } catch (error) {
    next(error);
  }
};

// COLLEGE ADMIN: View own college only
exports.getMyCollege = async (req, res, next) => {
  try {
    if (!req.college_id) {
      throw new AppError("College ID not available. Please login again.", 403, "COLLEGE_ID_MISSING");
    }
    
    const college = await College.findById(req.college_id);
    
    if (!college) {
      throw new AppError("College not found", 404, "COLLEGE_NOT_FOUND");
    }

    const responseData = college.toObject();
    responseData.logoUrl = college.logoDocumentId ? `/api/documents/${college.logoDocumentId}` : null;
    responseData.documentRefs = {
      logo: college.logoDocumentId ? {
        documentId: college.logoDocumentId,
        documentType: "logo",
        url: `/api/documents/${college.logoDocumentId}`,
        downloadUrl: `/api/documents/${college.logoDocumentId}/download`,
      } : null,
      registrationQr: college.registrationQrDocumentId ? {
        documentId: college.registrationQrDocumentId,
        documentType: "registration_qr",
        downloadUrl: `/api/documents/${college.registrationQrDocumentId}/download`,
      } : null,
    };

    // Also include persistent documentRefs array
    if (!responseData.documentRefsArray) {
      responseData.documentRefsArray = college.documentRefs || [];
    }
    
    res.json(responseData);
  } catch (error) {
    next(error);
  }
};

/**
 * UPDATE COLLEGE PROFILE (ONLY COLLEGE ADMIN)
 */
exports.updateMyCollegeProfile = async (req, res) => {
  try {
    const collegeId = req.college_id;

    // ── BLOCK direct email update via profile editing ──
    // College.email is the institution's official email and must only be
    // changed through the secure email-change flow (OTP + password + audit).
    // This guard executes BEFORE any database write.
    if (req.body && req.body.email !== undefined) {
      return res.status(400).json({
        success: false,
        code: "COLLEGE_EMAIL_CHANGE_NOT_ALLOWED",
        message:
          "Official college email cannot be changed through profile editing. Use the secure email-change flow.",
      });
    }

    // ── BLOCK direct code update via profile editing ──
    // College.code is the immutable public slug used across registration URLs,
    // QR codes, enquiry links, document configs, and payment resume hashes.
    // This guard executes BEFORE any file upload or database write.
    const existingCollege = await College.findById(collegeId)
      .select("code documentRefs")
      .lean();

    if (!existingCollege) {
      return res.status(404).json({
        message: "College not found",
      });
    }

    if (req.body && req.body.code !== undefined) {
      const incomingCode = String(req.body.code).trim().toLowerCase();
      const currentCode = String(existingCollege.code || "").trim().toLowerCase();
      if (incomingCode !== currentCode) {
        return res.status(400).json({
          success: false,
          code: "COLLEGE_CODE_CHANGE_NOT_ALLOWED",
          message:
            "College code cannot be changed after creation because registration links, QR codes, and configurations depend on it.",
        });
      }
    }

    // Allowed fields (whitelist) — email and code deliberately excluded
    const allowedUpdates = [
      "name",
      "contactNumber",
      "address",
      "establishedYear",
      "logo"
    ];

    const updates = {};

    // Pick only allowed fields from body (skip logo — it comes from multer upload)
    allowedUpdates.forEach((field) => {
      if (field === 'logo') return;
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    });

    if (req.file) {
      const processedLogo = await processCollegeLogo(
        req.file.buffer,
        req.file.originalname,
        req.file.mimetype
      );
      const storageService = getStorageProvider().getAdapter();
      const uploadResult = await storageService.uploadFile(
        processedLogo.buffer,
        processedLogo.originalName,
        "college-logo",
        {
          originalName: processedLogo.originalName,
          mimetype: processedLogo.mimeType,
          size: processedLogo.size,
        }
      );

      const Document = require("../models/document.model");
      const existingDoc = await Document.findOne({
        ownerType: "College",
        ownerId: collegeId,
        documentType: "logo",
        status: "ACTIVE",
      });

      if (existingDoc) {
        await Document.findOneAndUpdate(
          { documentId: existingDoc.documentId },
          { status: "ARCHIVED", archivedAt: new Date() }
        ).catch(() => {});
      }

      const document = await DocumentService.createDocument({
        ownerType: "College",
        ownerId: collegeId,
        documentType: "logo",
        fileBuffer: processedLogo.buffer,
        originalFileName: processedLogo.originalName,
        mimeType: processedLogo.mimeType,
        size: processedLogo.size,
        uploadedBy: req.user.id,
        category: "college-logo",
        storageKey: uploadResult.storagePath,
      });

       updates.logo = uploadResult.storagePath;
       updates.logoDocumentId = document.documentId;
       
       // Update documentRefs array
       const refs = existingCollege.documentRefs || [];
       const logoRefIdx = refs.findIndex(r => r.documentType === "logo");
       const newRef = { documentId: document.documentId, documentType: "logo" };
       if (logoRefIdx >= 0) {
         refs[logoRefIdx] = newRef;
       } else {
         refs.push(newRef);
       }
       updates.documentRefs = refs;
     }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        message: "No valid fields provided for update"
      });
    }

    const college = await College.findByIdAndUpdate(
      collegeId,
      { $set: updates },
      { new: true }
    ).select("-__v");

    if (!college) {
      return res.status(404).json({
        message: "College not found"
      });
    }

    ApiResponse.success(
      res,
      { college },
      "College profile updated successfully",
    );

  } catch (error) {
    console.error("Update college profile error:", error);
    ApiResponse.error(
      res,
      error.message || "Internal server error",
      "INTERNAL_SERVER_ERROR",
      500,
    );
  }
};

/**
 * GET /api/college/setup-status
 * Returns which onboarding steps are actually complete
 */
exports.getSetupStatus = async (req, res, next) => {
  try {
    const collegeId = req.college_id;

    const [deptCount, courseCount, feeCount, staffCount, emailConfig, activeGateways] = await Promise.all([
      Department.countDocuments({ college_id: collegeId }),
      Course.countDocuments({ college_id: collegeId }),
      FeeStructure.countDocuments({ college_id: collegeId }),
      User.countDocuments({ college_id: collegeId, role: { $in: STAFF_ROLES }, isActive: { $ne: false } }),
      CollegeEmailConfig.getActiveConfig(collegeId),
      CollegePaymentConfig.find({ collegeId, isActive: true }).select("gatewayCode").lean(),
    ]);

    const college = await College.findById(collegeId).select("setupCompleted");
    const activePaymentGateways = activeGateways.map((g) => g.gatewayCode);
    const paymentGatewayConfigured = activePaymentGateways.length > 0;

    res.json({
      success: true,
      data: {
        setupCompleted: college.setupCompleted || false,
        emailConfigured: !!emailConfig,
        paymentGatewayConfigured,
        activePaymentGateways,
        departmentsCreated: deptCount,
        coursesCreated: courseCount,
        feeStructuresCreated: feeCount,
        staffAdded: staffCount,
        steps: {
          email: !!emailConfig,
          departments: deptCount > 0,
          courses: courseCount > 0,
          fees: feeCount > 0,
          staff: staffCount > 0,
          paymentGateway: paymentGatewayConfigured,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

const { requestCollegeEmailChange, verifyCollegeEmailChange } = require("../services/collegeEmailChange.service");

/**
 * POST /api/college/change-email/request
 * Step 1 of secure College official email change flow.
 * Verifies current password, checks email uniqueness, sends OTP to NEW email.
 */
exports.requestCollegeEmailChange = async (req, res, next) => {
  await requestCollegeEmailChange(req, res, next);
};

/**
 * POST /api/college/change-email/verify
 * Step 2 of secure College official email change flow.
 * Verifies OTP, atomically claims it, transactionally updates College.email,
 * creates security audit, and sends notifications after commit.
 */
exports.verifyCollegeEmailChange = async (req, res, next) => {
  await verifyCollegeEmailChange(req, res, next);
};

/**
 * GET /api/college/registration-fee-settings
 * Retrieve Phase-1 flat registration fee policy and gateway readiness.
 */
exports.getRegistrationFeeSettings = async (req, res, next) => {
  try {
    const college = await College.findById(req.college_id)
      .select("name code registrationFeeConfig")
      .lean();

    if (!college) {
      throw new AppError("College not found", 404, "COLLEGE_NOT_FOUND");
    }

    const policy = resolveCollegeRegistrationFeePolicy(college);
    const paymentOptions = await getCollegePublicPaymentOptions(college._id);

    return ApiResponse.success(
      res,
      {
        enabled: policy.rawEnabled,
        effectiveEnabled: policy.enabled && paymentOptions.hasActiveGateway,
        amount: policy.amount,
        currency: policy.currency,
        allowManualFeeWaiver: policy.allowManualFeeWaiver,
        enableRuleOverrides: policy.enableRuleOverrides,
        updatedAt: college.registrationFeeConfig?.updatedAt || null,
        updatedBy: college.registrationFeeConfig?.updatedBy || null,
        paymentGatewayConfigured: paymentOptions.hasActiveGateway,
        activePaymentGateways: paymentOptions.gateways.map((g) => g.code),
      },
      "Registration fee settings retrieved",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/college/registration-fee-settings
 * Update Phase-1 flat registration fee policy for new applicants.
 * Existing registrations keep their historical feeConfigSnapshot.
 */
exports.updateRegistrationFeeSettings = async (req, res, next) => {
  try {
    const college = await College.findById(req.college_id);
    if (!college) {
      throw new AppError("College not found", 404, "COLLEGE_NOT_FOUND");
    }

    const { enabled, amount, currency, allowManualFeeWaiver, enableRuleOverrides } = req.body || {};
    const oldPolicy = resolveCollegeRegistrationFeePolicy(college);

    const nextEnabled =
      enabled !== undefined ? Boolean(enabled) : Boolean(oldPolicy.rawEnabled);
    const rawAmount =
      amount !== undefined ? Number(amount) : Number(oldPolicy.amount || 0);

    if (!Number.isFinite(rawAmount) || rawAmount < 0 || rawAmount > 1000000) {
      throw new AppError(
        "Registration fee amount must be between 0 and 1,000,000",
        400,
        "INVALID_FEE_AMOUNT",
      );
    }

    const nextAmount = Math.round(rawAmount * 100) / 100;
    if (nextEnabled && nextAmount <= 0) {
      throw new AppError(
        "Registration fee amount must be greater than 0 when enabled",
        400,
        "INVALID_FEE_AMOUNT",
      );
    }

    const nextCurrency =
      currency !== undefined
        ? String(currency).trim().toUpperCase()
        : oldPolicy.currency || "INR";

    if (!["INR", "USD"].includes(nextCurrency)) {
      throw new AppError(
        "Supported currencies for Phase 1 are INR and USD",
        400,
        "INVALID_CURRENCY",
      );
    }

    const nextAllowManualFeeWaiver =
      allowManualFeeWaiver !== undefined
        ? Boolean(allowManualFeeWaiver)
        : Boolean(oldPolicy.allowManualFeeWaiver);

    const nextEnableRuleOverrides =
      enableRuleOverrides !== undefined
        ? Boolean(enableRuleOverrides)
        : Boolean(oldPolicy.enableRuleOverrides);

    if (nextEnabled) {
      await assertActiveGatewayConfigured(college._id);
    }

    college.registrationFeeConfig = {
      enabled: nextEnabled,
      amount: nextAmount,
      currency: nextCurrency,
      allowManualFeeWaiver: nextAllowManualFeeWaiver,
      enableRuleOverrides: nextEnableRuleOverrides,
      updatedBy: req.user?.id || null,
      updatedAt: new Date(),
    };
    await college.save();

    let disabledRulesCount = 0;
    if (nextCurrency !== oldPolicy.currency) {
      const disableRes = await RegistrationFeeRule.updateMany(
        {
          college_id: college._id,
          enabled: true,
          currency: { $ne: nextCurrency },
        },
        { $set: { enabled: false, updatedBy: req.user?.id || null } },
      );
      disabledRulesCount = disableRes?.modifiedCount || 0;
    }

    const paymentOptions = await getCollegePublicPaymentOptions(college._id);
    const newPolicy = resolveCollegeRegistrationFeePolicy(college);

    try {
      await auditLogService.logRegistrationFeeEvent({
        collegeId: college._id,
        user: req.user,
        req,
        action: "REGISTRATION_FEE_CONFIG_UPDATED",
        resourceType: "RegistrationFeeConfig",
        resourceId: college._id,
        oldValues: oldPolicy,
        newValues: newPolicy,
      });

      await securityAuditService.logEvent({
        eventType: "ADMIN_ACTION",
        category: "AUTHORIZATION",
        severity: "MEDIUM",
        userId: req.user?.id,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        collegeId: college._id,
        ipAddress: securityAuditService.getClientIP(req),
        userAgent: req.get("user-agent"),
        endpoint: req.originalUrl,
        method: req.method,
        statusCode: 200,
        metadata: {
          action: "REGISTRATION_FEE_CONFIG_UPDATED",
          oldValues: oldPolicy,
          newValues: newPolicy,
        },
      });
    } catch (logErr) {
      console.error("Registration fee config audit log failed:", logErr.message);
    }

    return ApiResponse.success(
      res,
      {
        enabled: newPolicy.rawEnabled,
        effectiveEnabled: newPolicy.enabled && paymentOptions.hasActiveGateway,
        amount: newPolicy.amount,
        currency: newPolicy.currency,
        allowManualFeeWaiver: newPolicy.allowManualFeeWaiver,
        enableRuleOverrides: newPolicy.enableRuleOverrides,
        updatedAt: college.registrationFeeConfig.updatedAt,
        updatedBy: college.registrationFeeConfig.updatedBy,
        paymentGatewayConfigured: paymentOptions.hasActiveGateway,
        activePaymentGateways: paymentOptions.gateways.map((g) => g.code),
        disabledRulesCount,
      },
      "Registration fee settings updated",
    );
  } catch (error) {
    next(error);
  }
};