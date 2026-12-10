const express = require("express");
const router = express.Router();
const {
  registrationResumeEmailLimiter,
  registrationResumeIpLimiter,
} = require("../middlewares/rateLimit.middleware");
const {
  resumeRegistrationPayment,
  requestRegistrationPaymentResumeLink,
  redeemRegistrationPaymentResumeLink,
  getCheckoutSessionDetails,
  createCheckoutOrder,
  cancelActiveAttempt,
  verifyRazorpayRegistrationPayment,
  verifyStripeRegistrationSession,
  markClientPaymentState,
  downloadPublicRegistrationReceipt,
} = require("../controllers/registrationPayment.controller");

// Public scoped endpoints under /api/public/registration-fee
router.post("/resume", resumeRegistrationPayment);
router.post(
  "/resume-link",
  registrationResumeIpLimiter,
  registrationResumeEmailLimiter,
  requestRegistrationPaymentResumeLink,
);
router.post("/resume-link/redeem", redeemRegistrationPaymentResumeLink);
router.get("/:paymentId/status", getCheckoutSessionDetails);
router.post("/:paymentId/checkout", createCheckoutOrder);
router.post("/:paymentId/cancel-attempt", cancelActiveAttempt);
router.post("/:paymentId/verify/razorpay", verifyRazorpayRegistrationPayment);
router.post("/:paymentId/verify/stripe", verifyStripeRegistrationSession);
router.post("/:paymentId/mark-client-state", markClientPaymentState);
router.get("/:paymentId/receipt", downloadPublicRegistrationReceipt);

module.exports = router;

