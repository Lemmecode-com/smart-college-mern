const mongoose = require("mongoose");
const College = require("../models/college.model");
const Department = require("../models/department.model");
const Course = require("../models/course.model");
const RegistrationFeeRule = require("../models/registrationFeeRule.model");
const AppError = require("../utils/AppError");
const ApiResponse = require("../utils/ApiResponse");
const { CATEGORY } = require("../utils/constants");
const auditLogService = require("../services/auditLog.service");
const securityAuditService = require("../services/securityAudit.service");
const {
  resolveCollegeRegistrationFeePolicy,
  assertActiveGatewayConfigured,
} = require("../services/registrationPayment.service");

const VALID_CATEGORIES = new Set(Object.values(CATEGORY));

function normalizeNullableId(val) {
  if (val === undefined || val === null || val === "") return null;
  return String(val).trim();
}

function normalizeNullableCategory(val) {
  if (val === undefined || val === null || val === "") return null;
  return String(val).trim().toUpperCase();
}

function buildRuleSnapshotForAudit(rule) {
  if (!rule) return null;
  return {
    id: rule._id,
    department_id: rule.department_id || null,
    course_id: rule.course_id || null,
    category: rule.category || null,
    amount: rule.amount,
    currency: rule.currency,
    enabled: rule.enabled,
  };
}

async function writeRuleAuditLogs({
  collegeId,
  user,
  req,
  action,
  resourceId,
  oldValues = null,
  newValues = null,
  metadata = {},
}) {
  try {
    await Promise.all([
      auditLogService.logRegistrationFeeEvent({
        collegeId,
        user,
        req,
        action,
        resourceType: "RegistrationFeeRule",
        resourceId,
        oldValues,
        newValues,
        metadata,
      }),
      securityAuditService.logEvent({
        eventType: "ADMIN_ACTION",
        category: "AUTHORIZATION",
        severity: "MEDIUM",
        userId: user?.id,
        userEmail: user?.email,
        userRole: user?.role,
        collegeId,
        ipAddress: securityAuditService.getClientIP(req),
        userAgent: req.get("user-agent"),
        endpoint: req.originalUrl,
        method: req.method,
        statusCode: 200,
        metadata: {
          action,
          resourceType: "RegistrationFeeRule",
          resourceId,
          oldValues,
          newValues,
          ...metadata,
        },
      }),
    ]);
  } catch (err) {
    console.error(`Registration fee rule audit log failed (${action}):`, err.message);
  }
}

/**
 * Validate and normalize a single rule input against college policy, departments, courses, and enums.
 */
async function validateRulePayload(
  rawRule,
  { collegeId, collegeCurrency, deptMap, courseMap },
) {
  const departmentId = normalizeNullableId(rawRule?.department_id);
  const courseId = normalizeNullableId(rawRule?.course_id);
  const category = normalizeNullableCategory(rawRule?.category);
  const enabled = rawRule?.enabled !== undefined ? Boolean(rawRule.enabled) : true;

  if (departmentId && !mongoose.Types.ObjectId.isValid(departmentId)) {
    return { error: { field: "department_id", message: "Invalid department_id", code: "INVALID_DEPARTMENT_ID" } };
  }
  if (courseId && !mongoose.Types.ObjectId.isValid(courseId)) {
    return { error: { field: "course_id", message: "Invalid course_id", code: "INVALID_COURSE_ID" } };
  }
  if (courseId && !departmentId) {
    return {
      error: {
        field: "department_id",
        message: "department_id is required when course_id is specified",
        code: "DEPARTMENT_REQUIRED_FOR_COURSE",
      },
    };
  }

  let deptDoc = null;
  if (departmentId) {
    deptDoc = deptMap.get(departmentId) || null;
    if (!deptDoc) {
      return {
        error: {
          field: "department_id",
          message: "Department does not belong to this college or does not exist",
          code: "DEPARTMENT_NOT_FOUND",
        },
      };
    }
    if (deptDoc.status === "INACTIVE" || deptDoc.isActive === false) {
      return {
        error: {
          field: "department_id",
          message: "Cannot configure fee rules for an inactive department",
          code: "DEPARTMENT_INACTIVE",
        },
      };
    }
  }

  if (courseId) {
    const courseDoc = courseMap.get(courseId) || null;
    if (!courseDoc) {
      return {
        error: {
          field: "course_id",
          message: "Course does not belong to this college or does not exist",
          code: "COURSE_NOT_FOUND",
        },
      };
    }
    if (courseDoc.status === "INACTIVE" || courseDoc.isActive === false) {
      return {
        error: {
          field: "course_id",
          message: "Cannot configure fee rules for an inactive course",
          code: "COURSE_INACTIVE",
        },
      };
    }
    if (String(courseDoc.department_id) !== String(departmentId)) {
      return {
        error: {
          field: "course_id",
          message: "Selected course does not belong to the selected department",
          code: "COURSE_DEPARTMENT_MISMATCH",
        },
      };
    }
  }

  if (category !== null && !VALID_CATEGORIES.has(category)) {
    return {
      error: {
        field: "category",
        message: `Category must be one of ${Array.from(VALID_CATEGORIES).join(", ")}`,
        code: "INVALID_CATEGORY",
      },
    };
  }

  if (rawRule?.amount === undefined || rawRule?.amount === null || rawRule?.amount === "") {
    return {
      error: {
        field: "amount",
        message: "Registration fee amount is required",
        code: "INVALID_FEE_AMOUNT",
      },
    };
  }
  const rawAmount = Number(rawRule.amount);
  if (!Number.isFinite(rawAmount) || rawAmount < 0 || rawAmount > 1000000) {
    return {
      error: {
        field: "amount",
        message: "Registration fee amount must be between 0 and 1,000,000",
        code: "INVALID_FEE_AMOUNT",
      },
    };
  }
  const amount = Math.round(rawAmount * 100) / 100;

  const currency = rawRule?.currency
    ? String(rawRule.currency).trim().toUpperCase()
    : collegeCurrency;
  if (currency !== collegeCurrency) {
    return {
      error: {
        field: "currency",
        message: `Rule currency (${currency}) must match college currency (${collegeCurrency})`,
        code: "CURRENCY_MISMATCH",
      },
    };
  }

  const combinationKey = RegistrationFeeRule.buildCombinationKey({
    college_id: collegeId,
    department_id: departmentId,
    course_id: courseId,
    category,
  });

  return {
    data: {
      college_id: collegeId,
      department_id: departmentId,
      course_id: courseId,
      category,
      combinationKey,
      amount,
      currency,
      enabled,
    },
  };
}

async function loadCollegeScopeLookups(collegeId) {
  const [college, departments, courses] = await Promise.all([
    College.findById(collegeId).select("name code registrationFeeConfig").lean(),
    Department.find({ college_id: collegeId }).select("name code status isActive").lean(),
    Course.find({ college_id: collegeId }).select("name code department_id status isActive").lean(),
  ]);

  if (!college) {
    throw new AppError("College not found", 404, "COLLEGE_NOT_FOUND");
  }

  const policy = resolveCollegeRegistrationFeePolicy(college);
  const deptMap = new Map(departments.map((d) => [String(d._id), d]));
  const courseMap = new Map(courses.map((c) => [String(c._id), c]));

  return { college, policy, deptMap, courseMap };
}

/**
 * GET /api/college/registration-fee-rules
 * Readable by COLLEGE_ADMIN, PRINCIPAL, ACCOUNTANT, ADMISSION_OFFICER (college-scoped).
 */
exports.getRegistrationFeeRules = async (req, res, next) => {
  try {
    const { policy } = await loadCollegeScopeLookups(req.college_id);
    const rules = await RegistrationFeeRule.find({ college_id: req.college_id })
      .populate("department_id", "name code status isActive")
      .populate("course_id", "name code department_id status isActive")
      .sort({ department_id: 1, course_id: 1, category: 1, createdAt: 1 })
      .lean();

    const formatted = rules.map((r) => {
      const hasDeptRef = Boolean(r.department_id);
      const hasCourseRef = Boolean(r.course_id);
      // Note: if department/course was deleted, populate returns null while raw ObjectId existed only before populate;
      // detect via populated status/isActive OR combinationKey segment != ALL when populated doc is null
      const parts = String(r.combinationKey || "").split(":");
      const expectedDeptKey = parts[1] && parts[1] !== "ALL" ? parts[1] : null;
      const expectedCourseKey = parts[2] && parts[2] !== "ALL" ? parts[2] : null;

      let isOrphaned = false;
      let orphanReason = null;

      if (expectedDeptKey && !hasDeptRef) {
        isOrphaned = true;
        orphanReason = "Referenced department no longer exists";
      } else if (
        r.department_id &&
        (r.department_id.status === "INACTIVE" || r.department_id.isActive === false)
      ) {
        isOrphaned = true;
        orphanReason = "Referenced department is inactive";
      } else if (expectedCourseKey && !hasCourseRef) {
        isOrphaned = true;
        orphanReason = "Referenced course no longer exists";
      } else if (
        r.course_id &&
        (r.course_id.status === "INACTIVE" || r.course_id.isActive === false)
      ) {
        isOrphaned = true;
        orphanReason = "Referenced course is inactive";
      } else if (
        r.course_id &&
        r.department_id &&
        String(r.course_id.department_id) !== String(r.department_id._id)
      ) {
        isOrphaned = true;
        orphanReason = "Course no longer belongs to the configured department";
      }

      return {
        ...r,
        isOrphaned,
        orphanReason,
        effectiveEnabled: Boolean(r.enabled) && !isOrphaned,
      };
    });

    return ApiResponse.success(
      res,
      {
        rules: formatted,
        collegeCurrency: policy.currency,
        defaultEnabled: policy.rawEnabled,
        defaultAmount: policy.amount,
      },
      "Registration fee rules retrieved",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/college/registration-fee-rules
 * Create a single scoped registration fee rule (COLLEGE_ADMIN only).
 */
exports.createRegistrationFeeRule = async (req, res, next) => {
  try {
    const { policy, deptMap, courseMap } = await loadCollegeScopeLookups(req.college_id);
    const { data, error } = await validateRulePayload(req.body, {
      collegeId: req.college_id,
      collegeCurrency: policy.currency,
      deptMap,
      courseMap,
    });

    if (error) {
      throw new AppError(error.message, 400, error.code);
    }

    if (data.enabled && data.amount > 0) {
      await assertActiveGatewayConfigured(req.college_id);
    }

    const existing = await RegistrationFeeRule.findOne({
      college_id: req.college_id,
      combinationKey: data.combinationKey,
    }).lean();

    if (existing) {
      throw new AppError(
        "A registration fee rule already exists for this department, course, and category combination.",
        409,
        "DUPLICATE_FEE_RULE",
      );
    }

    const rule = await RegistrationFeeRule.create({
      ...data,
      updatedBy: req.user?.id || null,
    });

    await writeRuleAuditLogs({
      collegeId: req.college_id,
      user: req.user,
      req,
      action: "REGISTRATION_FEE_RULE_CREATED",
      resourceId: rule._id,
      oldValues: null,
      newValues: buildRuleSnapshotForAudit(rule),
    });

    const populated = await RegistrationFeeRule.findById(rule._id)
      .populate("department_id", "name code status isActive")
      .populate("course_id", "name code department_id status isActive")
      .lean();

    return ApiResponse.created(
      res,
      { rule: { ...populated, isOrphaned: false, orphanReason: null, effectiveEnabled: rule.enabled } },
      "Registration fee rule created",
    );
  } catch (error) {
    if (error?.code === 11000) {
      return next(
        new AppError(
          "A registration fee rule already exists for this department, course, and category combination.",
          409,
          "DUPLICATE_FEE_RULE",
        ),
      );
    }
    next(error);
  }
};

/**
 * PUT /api/college/registration-fee-rules/:id
 * Update an existing registration fee rule (COLLEGE_ADMIN only).
 */
exports.updateRegistrationFeeRule = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError("Invalid rule ID", 400, "INVALID_RULE_ID");
    }

    const existing = await RegistrationFeeRule.findOne({
      _id: id,
      college_id: req.college_id,
    });

    if (!existing) {
      throw new AppError("Registration fee rule not found", 404, "FEE_RULE_NOT_FOUND");
    }

    const oldSnapshot = buildRuleSnapshotForAudit(existing);
    const { policy, deptMap, courseMap } = await loadCollegeScopeLookups(req.college_id);

    const mergedPayload = {
      department_id:
        req.body.department_id !== undefined
          ? req.body.department_id
          : existing.department_id,
      course_id:
        req.body.course_id !== undefined ? req.body.course_id : existing.course_id,
      category:
        req.body.category !== undefined ? req.body.category : existing.category,
      amount: req.body.amount !== undefined ? req.body.amount : existing.amount,
      currency:
        req.body.currency !== undefined ? req.body.currency : existing.currency,
      enabled: req.body.enabled !== undefined ? req.body.enabled : existing.enabled,
    };

    const { data, error } = await validateRulePayload(mergedPayload, {
      collegeId: req.college_id,
      collegeCurrency: policy.currency,
      deptMap,
      courseMap,
    });

    if (error) {
      throw new AppError(error.message, 400, error.code);
    }

    if (data.enabled && data.amount > 0) {
      await assertActiveGatewayConfigured(req.college_id);
    }

    const duplicate = await RegistrationFeeRule.findOne({
      college_id: req.college_id,
      combinationKey: data.combinationKey,
      _id: { $ne: existing._id },
    }).lean();

    if (duplicate) {
      throw new AppError(
        "Another registration fee rule already exists for this department, course, and category combination.",
        409,
        "DUPLICATE_FEE_RULE",
      );
    }

    existing.department_id = data.department_id;
    existing.course_id = data.course_id;
    existing.category = data.category;
    existing.combinationKey = data.combinationKey;
    existing.amount = data.amount;
    existing.currency = data.currency;
    existing.enabled = data.enabled;
    existing.updatedBy = req.user?.id || null;
    await existing.save();

    await writeRuleAuditLogs({
      collegeId: req.college_id,
      user: req.user,
      req,
      action: "REGISTRATION_FEE_RULE_UPDATED",
      resourceId: existing._id,
      oldValues: oldSnapshot,
      newValues: buildRuleSnapshotForAudit(existing),
    });

    const populated = await RegistrationFeeRule.findById(existing._id)
      .populate("department_id", "name code status isActive")
      .populate("course_id", "name code department_id status isActive")
      .lean();

    return ApiResponse.success(
      res,
      { rule: { ...populated, isOrphaned: false, orphanReason: null, effectiveEnabled: existing.enabled } },
      "Registration fee rule updated",
    );
  } catch (error) {
    if (error?.code === 11000) {
      return next(
        new AppError(
          "Another registration fee rule already exists for this department, course, and category combination.",
          409,
          "DUPLICATE_FEE_RULE",
        ),
      );
    }
    next(error);
  }
};

/**
 * DELETE /api/college/registration-fee-rules/:id
 * Delete a registration fee rule (COLLEGE_ADMIN only).
 */
exports.deleteRegistrationFeeRule = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError("Invalid rule ID", 400, "INVALID_RULE_ID");
    }

    const deleted = await RegistrationFeeRule.findOneAndDelete({
      _id: id,
      college_id: req.college_id,
    });

    if (!deleted) {
      throw new AppError("Registration fee rule not found", 404, "FEE_RULE_NOT_FOUND");
    }

    await writeRuleAuditLogs({
      collegeId: req.college_id,
      user: req.user,
      req,
      action: "REGISTRATION_FEE_RULE_DELETED",
      resourceId: deleted._id,
      oldValues: buildRuleSnapshotForAudit(deleted),
      newValues: null,
    });

    return ApiResponse.success(res, { deletedId: deleted._id }, "Registration fee rule deleted");
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/college/registration-fee-rules/bulk
 * All-or-nothing validation & upsert for the matrix UI (COLLEGE_ADMIN only).
 */
exports.bulkUpsertRegistrationFeeRules = async (req, res, next) => {
  try {
    const incoming = req.body?.rules;
    if (!Array.isArray(incoming) || incoming.length === 0) {
      throw new AppError(
        "Provide a non-empty rules array",
        400,
        "VALIDATION_ERROR",
      );
    }

    if (incoming.length > 200) {
      throw new AppError(
        "Cannot process more than 200 rules in a single request",
        400,
        "BATCH_LIMIT_EXCEEDED",
      );
    }

    const { policy, deptMap, courseMap } = await loadCollegeScopeLookups(req.college_id);
    const validatedItems = [];
    const errors = [];
    const seenKeys = new Map();

    for (let i = 0; i < incoming.length; i++) {
      const item = incoming[i];
      const { data, error } = await validateRulePayload(item, {
        collegeId: req.college_id,
        collegeCurrency: policy.currency,
        deptMap,
        courseMap,
      });

      if (error) {
        errors.push({ index: i, ...error });
        continue;
      }

      if (seenKeys.has(data.combinationKey)) {
        errors.push({
          index: i,
          field: "combination",
          code: "DUPLICATE_FEE_RULE",
          message: `Duplicate rule combination in payload (conflicts with row ${seenKeys.get(data.combinationKey) + 1})`,
        });
        continue;
      }

      seenKeys.set(data.combinationKey, i);
      validatedItems.push(data);
    }

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        code: "BULK_VALIDATION_FAILED",
        message: errors[0].message,
        errors,
      });
    }

    const requiresActiveGateway = validatedItems.some(
      (r) => r.enabled && r.amount > 0,
    );
    if (requiresActiveGateway) {
      await assertActiveGatewayConfigured(req.college_id);
    }

    const keys = validatedItems.map((v) => v.combinationKey);
    const existingDocs = await RegistrationFeeRule.find({
      college_id: req.college_id,
      combinationKey: { $in: keys },
    }).lean();
    const existingByKey = new Map(existingDocs.map((d) => [d.combinationKey, d]));

    const upsertedRules = [];
    for (const item of validatedItems) {
      const prev = existingByKey.get(item.combinationKey) || null;
      const saved = await RegistrationFeeRule.findOneAndUpdate(
        {
          college_id: req.college_id,
          combinationKey: item.combinationKey,
        },
        {
          $set: {
            college_id: req.college_id,
            department_id: item.department_id,
            course_id: item.course_id,
            category: item.category,
            combinationKey: item.combinationKey,
            amount: item.amount,
            currency: item.currency,
            enabled: item.enabled,
            updatedBy: req.user?.id || null,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );

      upsertedRules.push(saved);

      await writeRuleAuditLogs({
        collegeId: req.college_id,
        user: req.user,
        req,
        action: prev ? "REGISTRATION_FEE_RULE_UPDATED" : "REGISTRATION_FEE_RULE_CREATED",
        resourceId: saved._id,
        oldValues: buildRuleSnapshotForAudit(prev),
        newValues: buildRuleSnapshotForAudit(saved),
        metadata: { bulk: true },
      });
    }

    const populatedRules = await RegistrationFeeRule.find({
      college_id: req.college_id,
      _id: { $in: upsertedRules.map((r) => r._id) },
    })
      .populate("department_id", "name code status isActive")
      .populate("course_id", "name code department_id status isActive")
      .lean();

    return ApiResponse.success(
      res,
      {
        rules: populatedRules.map((r) => ({
          ...r,
          isOrphaned: false,
          orphanReason: null,
          effectiveEnabled: Boolean(r.enabled),
        })),
        updatedCount: populatedRules.length,
      },
      "Registration fee rules saved",
    );
  } catch (error) {
    if (error?.code === 11000) {
      return next(
        new AppError(
          "A registration fee rule already exists for one of these department, course, and category combinations.",
          409,
          "DUPLICATE_FEE_RULE",
        ),
      );
    }
    next(error);
  }
};
