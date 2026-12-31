const { body, validationResult } = require("express-validator");
const { validateEmail, validatePassword, passwordValidationMessage } = require("../../utils/validators");
const normalizeEmail = require("../../utils/normalizeEmail");

const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    console.error("Validation Errors:", errors.array());
    return res.status(400).json({
      success: false,
      errors: errors.array().map((err) => ({
        field: err.path,
        message: err.msg,
      })),
    });
  }
  next();
};

exports.validateLogin = [
  body("email")
    .trim()
    .notEmpty().withMessage("Email is required")
    .isEmail().withMessage("Invalid email format")
    .customSanitizer(normalizeEmail),

  body("password")
    .notEmpty().withMessage("Password is required"),

  handleValidationErrors,
];

exports.validatePasswordReset = [
  body("email")
    .trim()
    .notEmpty().withMessage("Email is required")
    .isEmail().withMessage("Invalid email format")
    .customSanitizer(normalizeEmail),

  handleValidationErrors,
];

exports.validateVerifyOTP = [
  body("email")
    .trim()
    .notEmpty().withMessage("Email is required")
    .isEmail().withMessage("Invalid email format")
    .customSanitizer(normalizeEmail),

  body("otp")
    .notEmpty().withMessage("OTP is required")
    .isLength({ min: 6, max: 6 }).withMessage("OTP must be 6 digits"),

  body("newPassword")
    .notEmpty().withMessage("New password is required")
    .custom(validatePassword).withMessage(passwordValidationMessage),

  handleValidationErrors,
];

exports.validateChangePassword = [
  body("currentPassword")
    .notEmpty().withMessage("Current password is required"),

  body("newPassword")
    .notEmpty().withMessage("New password is required")
    .custom(validatePassword).withMessage(passwordValidationMessage),

  handleValidationErrors,
];

exports.validateEmailChangeRequest = [
  body("email")
    .trim()
    .notEmpty().withMessage("New email is required")
    .isEmail().withMessage("Invalid email format")
    .customSanitizer(normalizeEmail),

  body("currentPassword")
    .notEmpty().withMessage("Current password is required"),

  handleValidationErrors,
];

exports.validateEmailChangeVerify = [
  body("email")
    .trim()
    .notEmpty().withMessage("New email is required")
    .isEmail().withMessage("Invalid email format")
    .customSanitizer(normalizeEmail),

  body("otp")
    .notEmpty().withMessage("OTP is required")
    .isLength({ min: 6, max: 6 }).withMessage("OTP must be 6 digits"),

  handleValidationErrors,
];
