const router = require("express").Router();
const auth = require("../middlewares/auth.middleware");
const role = require("../middlewares/role.middleware");
const collegeMiddleware = require("../middlewares/college.middleware");
const studentMiddleware = require("../middlewares/student.middleware");

const {
  createCheckoutSession,
  confirmStripePayment,
} = require("../controllers/stripe.payment.controller");

// Add college and student approval middleware to set req.college_id & req.student
router.post(
  "/create-checkout-session",
  auth,
  role("STUDENT"),
  collegeMiddleware, // ← This sets req.college_id
  studentMiddleware,
  createCheckoutSession,
);

router.post(
  "/confirm-payment",
  auth,
  role("STUDENT"),
  collegeMiddleware, // ← This sets req.college_id
  studentMiddleware,
  confirmStripePayment,
);

module.exports = router;
