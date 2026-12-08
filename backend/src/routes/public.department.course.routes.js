const express = require("express");
const router = express.Router();
const College = require("../models/college.model");
const Department = require("../models/department.model");
const Course = require("../models/course.model");
const normalizeCollegeCode = require("../middlewares/normalizeCollegeCode.middleware");
const {
  resolveCollegeRegistrationFeePolicy,
  getCollegePublicPaymentOptions,
} = require("../services/registrationPayment.service");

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

    const policy = resolveCollegeRegistrationFeePolicy(college);
    const paymentOptions = await getCollegePublicPaymentOptions(college._id);
    const registrationFee = {
      required: policy.enabled && paymentOptions.hasActiveGateway,
      configuredEnabled: policy.enabled,
      amount: policy.amount,
      currency: policy.currency,
      allowManualFeeWaiver: policy.allowManualFeeWaiver,
    };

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

    const policy = resolveCollegeRegistrationFeePolicy(college);
    const paymentOptions = await getCollegePublicPaymentOptions(college._id);

    res.json({
      collegeName: college.name,
      collegeCode: college.code,
      setupCompleted: college.setupCompleted ?? false,
      registrationFee: {
        required: policy.enabled && paymentOptions.hasActiveGateway,
        configuredEnabled: policy.enabled,
        amount: policy.amount,
        currency: policy.currency,
        allowManualFeeWaiver: policy.allowManualFeeWaiver,
      },
      paymentOptions,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
});

module.exports = router;