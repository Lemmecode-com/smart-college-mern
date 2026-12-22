const express = require("express");
const router = express.Router();
const {
  registrationCheckoutLimiter,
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
router.get("/:paymentId/status", registrationCheckoutLimiter, getCheckoutSessionDetails);
router.post("/:paymentId/checkout", registrationCheckoutLimiter, createCheckoutOrder);
router.post("/:paymentId/cancel-attempt", registrationCheckoutLimiter, cancelActiveAttempt);
router.post("/:paymentId/verify/razorpay", registrationCheckoutLimiter, verifyRazorpayRegistrationPayment);
router.post("/:paymentId/verify/stripe", registrationCheckoutLimiter, verifyStripeRegistrationSession);
router.post("/:paymentId/mark-client-state", registrationCheckoutLimiter, markClientPaymentState);
router.get("/:paymentId/receipt", registrationCheckoutLimiter, downloadPublicRegistrationReceipt);

module.exports = router;

