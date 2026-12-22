const router = require("express").Router();
const auth = require("../middlewares/auth.middleware");
const role = require("../middlewares/role.middleware");
const collegeMiddleware = require("../middlewares/college.middleware");
const studentMiddleware = require("../middlewares/student.middleware");

const {
  createRazorpayOrder,
  verifyRazorpayPayment,
  handleRazorpayPaymentFailure,
} = require("../controllers/razorpay.payment.controller");

// Add college and student approval middleware to set req.college_id & req.student
router.post(
  "/create-order",
  auth,
  role("STUDENT"),
  collegeMiddleware,
  studentMiddleware,
  createRazorpayOrder,
);

router.post(
  "/verify-payment",
  auth,
  role("STUDENT"),
  collegeMiddleware,
  studentMiddleware,
  verifyRazorpayPayment,
);

router.post(
  "/payment-failed",
  auth,
  role("STUDENT"),
  collegeMiddleware,
  studentMiddleware,
  handleRazorpayPaymentFailure,
);

module.exports = router;
