const express = require("express");
const router = express.Router();

const auth = require("../middlewares/auth.middleware");
const role = require("../middlewares/role.middleware");
const collegeMiddleware = require("../middlewares/college.middleware");
const parentMiddleware = require("../middlewares/parent.middleware");
const { ROLE } = require("../utils/constants");

const parentController = require("../controllers/parent.controller");

// All routes require PARENT_GUARDIAN role and parent scoping middleware
router.use(auth, role(ROLE.PARENT_GUARDIAN), collegeMiddleware, parentMiddleware);

// GET /api/parent/children — list linked students
router.get("/children", parentController.getChildren);

// GET /api/parent/students/search — search students for linking
router.get("/students/search", parentController.searchStudentsForLinking);

// GET /api/parent/student/:studentId/profile — child profile
router.get("/student/:studentId/profile", parentController.getChildProfile);

// GET /api/parent/student/:studentId/attendance — child attendance
router.get("/student/:studentId/attendance", parentController.getChildAttendance);

// GET /api/parent/student/:studentId/fees — child fees
router.get("/student/:studentId/fees", parentController.getChildFees);

// GET /api/parent/student/:studentId/results — child published results
router.get("/student/:studentId/results", parentController.getChildResults);

// GET /api/parent/student/:studentId/consolidated-result — child consolidated result
router.get("/student/:studentId/consolidated-result", parentController.getChildConsolidatedResult);

router.post("/student/:studentId/link", parentController.linkStudentToParent);

router.post("/student/:studentId/payments/create-order", parentController.createParentPaymentOrder);

router.post("/payments/confirm", parentController.confirmParentPayment);

router.get("/payments/status", parentController.getParentPaymentStatus);

// GET /api/parent/my-profile — logged-in parent's own profile
router.get("/my-profile", parentController.getMyProfile);

// PUT /api/parent/update-my-profile — logged-in parent updates own profile
router.put("/update-my-profile", parentController.updateMyProfile);

module.exports = router;
