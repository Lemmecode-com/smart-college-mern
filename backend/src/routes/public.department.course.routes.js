const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const College = require("../models/college.model");
const Department = require("../models/department.model");
const Course = require("../models/course.model");
const RegistrationFeeRule = require("../models/registrationFeeRule.model");
const { CATEGORY } = require("../utils/constants");
const normalizeCollegeCode = require("../middlewares/normalizeCollegeCode.middleware");
const {
  resolveCollegeRegistrationFeePolicy,
  resolveRegistrationFee,
  getCollegePublicPaymentOptions,
} = require("../services/registrationPayment.service");

async function buildPublicRegistrationFeeSummary(college) {
  const policy = resolveCollegeRegistrationFeePolicy(college);
  const paymentOptions = await getCollegePublicPaymentOptions(college._id);
  const hasCustomRules =
    policy.enabled && policy.enableRuleOverrides
      ? Boolean(
          await RegistrationFeeRule.exists({
            college_id: college._id,
            enabled: true,
          }),
        )
      : false;

  return {
    registrationFee: {
      required: policy.enabled && paymentOptions.hasActiveGateway,
      configuredEnabled: policy.enabled,
      amount: policy.amount,
      currency: policy.currency,
      allowManualFeeWaiver: policy.allowManualFeeWaiver,
      hasCustomRules,
    },
    paymentOptions,
  };
}

/**
 * GET Departments by College Code (Public)
 */
router.get("/departments/:collegeCode", normalizeCollegeCode, async (req, res) => {
  try {
    const { collegeCode } = req.params;

    // Find college by code
    const college = await College.findOne({ code: collegeCode });
    if (!college) {
      return res.status(404).json({ message: "College not found" });
    }
    if (college.isActive === false) {
      return res.status(403).json({
        message: "College admissions are currently closed.",
        code: "COLLEGE_INACTIVE",
      });
    }

    const { registrationFee, paymentOptions } =
      await buildPublicRegistrationFeeSummary(college);

    if (!college.setupCompleted) {
      return res.json({
        departments: [],
        collegeName: college.name,
        collegeCode: college.code,
        setupCompleted: false,
        registrationFee,
        paymentOptions,
      });
    }

    // Get departments for this college
    const departments = await Department.find({
      college_id: college._id,
      status: "ACTIVE",  // Only return active departments
      isActive: { $ne: false },
    });

    res.json({
      departments: departments,
      collegeName: college.name,
      collegeCode: college.code,
      setupCompleted: college.setupCompleted ?? false,
      registrationFee,
      paymentOptions,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
});

/**
 * GET Courses by Department and College Code (Public)
 */
router.get("/courses/:collegeCode/department/:departmentId", normalizeCollegeCode, async (req, res) => {
  try {
    const { collegeCode, departmentId } = req.params;

    // Find college by code
    const college = await College.findOne({ code: collegeCode });
    if (!college) {
      return res.status(404).json({ message: "College not found" });
    }
    if (college.isActive === false) {
      return res.status(403).json({
        message: "College admissions are currently closed.",
        code: "COLLEGE_INACTIVE",
      });
    }

    if (!college.setupCompleted) {
      return res.status(403).json({
        message: "College admissions are not open yet. Setup is still in progress.",
        code: "COLLEGE_SETUP_INCOMPLETE",
        setupCompleted: false,
      });
    }

    // Verify department belongs to the college and is active
    const department = await Department.findOne({
      _id: departmentId,
      college_id: college._id,
      status: "ACTIVE",
      isActive: { $ne: false },
    });

    if (!department) {
      return res.status(404).json({ message: "Department not found" });
    }

    // Get courses for this department
    const courses = await Course.find({
      department_id: departmentId,
      college_id: college._id,
      status: "ACTIVE"  // Only return active courses
    });

    res.json(courses);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
});

/**
 * GET Public Registration Fee Policy & Active Gateways by College Code
 */
router.get("/registration-fee/:collegeCode", normalizeCollegeCode, async (req, res) => {
  try {
    const { collegeCode } = req.params;
    const college = await College.findOne({ code: collegeCode });
    if (!college) {
      return res.status(404).json({ message: "College not found" });
    }
    if (college.isActive === false) {
      return res.status(403).json({
        message: "College admissions are currently closed.",
        code: "COLLEGE_INACTIVE",
      });
    }

    const { registrationFee, paymentOptions } =
      await buildPublicRegistrationFeeSummary(college);

    res.json({
      collegeName: college.name,
      collegeCode: college.code,
      setupCompleted: college.setupCompleted ?? false,
      registrationFee,
      paymentOptions,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
});

/**
 * GET Public Live Registration Fee Quote by College Code & partial/full selection
 * Query: ?department_id=&course_id=&category=
 * Returns only { required, amount, currency, source } (no ruleId or internal data).
 */
router.get("/registration-fee/:collegeCode/quote", normalizeCollegeCode, async (req, res) => {
  try {
    const { collegeCode } = req.params;
    const rawDeptId = req.query.department_id ? String(req.query.department_id).trim() : "";
    const rawCourseId = req.query.course_id ? String(req.query.course_id).trim() : "";
    const rawCategory = req.query.category ? String(req.query.category).trim().toUpperCase() : "";

    if (rawDeptId && !mongoose.Types.ObjectId.isValid(rawDeptId)) {
      return res.status(400).json({
        message: "Invalid department_id",
        code: "INVALID_DEPARTMENT_ID",
      });
    }
    if (rawCourseId && !mongoose.Types.ObjectId.isValid(rawCourseId)) {
      return res.status(400).json({
        message: "Invalid course_id",
        code: "INVALID_COURSE_ID",
      });
    }
    if (rawCategory && !Object.values(CATEGORY).includes(rawCategory)) {
      return res.status(400).json({
        message: "Invalid category",
        code: "INVALID_CATEGORY",
      });
    }

    const college = await College.findOne({ code: collegeCode });
    if (!college) {
      return res.status(404).json({ message: "College not found" });
    }
    if (college.isActive === false) {
      return res.status(403).json({
        message: "College admissions are currently closed.",
        code: "COLLEGE_INACTIVE",
      });
    }

    const [fee, paymentOptions] = await Promise.all([
      resolveRegistrationFee({
        college,
        departmentId: rawDeptId || null,
        courseId: rawCourseId || null,
        category: rawCategory || null,
      }),
      getCollegePublicPaymentOptions(college._id),
    ]);

    const required = Boolean(fee.enabled && fee.amount > 0 && paymentOptions.hasActiveGateway);

    return res.json({
      required,
      amount: Number(fee.amount || 0),
      currency: fee.currency,
      source: fee.source,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Server error" });
  }
});

module.exports = router;