const express = require("express");
const router = express.Router();

const normalizeCollegeCode = require("../middlewares/normalizeCollegeCode.middleware");
const { enquirySubmitLimiter } = require("../middlewares/rateLimit.middleware");
const {
  getPublicForm,
  getPublicCourses,
  submitPublicEnquiry,
  getFramePolicy,
} = require("../controllers/publicEnquiry.controller");

// GET /api/public/enquiry/:collegeCode/frame-policy - CSP frame-ancestors for embedding
// Must be before /:collegeCode/form to avoid conflicts
router.get(
  "/:collegeCode/frame-policy",
  normalizeCollegeCode,
  getFramePolicy
);

// GET /api/public/enquiry/:collegeCode/form - Published enquiry form config
router.get("/:collegeCode/form", normalizeCollegeCode, getPublicForm);

// GET /api/public/enquiry/:collegeCode/courses - Active courses across active depts
router.get(
  "/:collegeCode/courses",
  normalizeCollegeCode,
  getPublicCourses
);

// GET /api/public/enquiry/:collegeCode/courses/:departmentId - Active courses for active dept
router.get(
  "/:collegeCode/courses/:departmentId",
  normalizeCollegeCode,
  getPublicCourses
);

// POST /api/public/enquiry/:collegeCode/submit - Public enquiry submission
router.post(
  "/:collegeCode/submit",
  normalizeCollegeCode,
  enquirySubmitLimiter,
  submitPublicEnquiry
);

module.exports = router;
