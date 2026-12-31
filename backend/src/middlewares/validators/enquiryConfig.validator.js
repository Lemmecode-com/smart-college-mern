const { body, validationResult } = require("express-validator");
const AppError = require("../../utils/AppError");
const {
  ENQUIRY_FIELD_SOURCES,
  ENQUIRY_FIELD_TYPES,
  DUPLICATE_MATCH_OPTIONS,
} = require("../../constants/enquiry.constants");

const validateEnquiryConfigUpdate = [
  body("title")
    .optional()
    .isString()
    .withMessage("Title must be a string"),

  body("description")
    .optional()
    .isString()
    .withMessage("Description must be a string"),

  body("isEnabled")
    .optional()
    .isBoolean()
    .withMessage("isEnabled must be a boolean"),

  body("fields")
    .optional()
    .isArray()
    .withMessage("fields must be an array"),

  body("fields.*.fieldId")
    .optional()
    .isString()
    .withMessage("fieldId must be a string"),

  body("fields.*.key")
    .optional()
    .isString()
    .withMessage("key must be a string"),

  body("fields.*.source")
    .optional()
    .isIn(ENQUIRY_FIELD_SOURCES)
    .withMessage("source must be LIBRARY or CUSTOM"),

  body("fields.*.type")
    .optional()
    .isIn(ENQUIRY_FIELD_TYPES)
    .withMessage("Invalid field type"),

  body("fields.*.label")
    .optional()
    .isString()
    .withMessage("label must be a string"),

  body("fields.*.placeholder")
    .optional()
    .isString()
    .withMessage("placeholder must be a string"),

  body("fields.*.required")
    .optional()
    .isBoolean()
    .withMessage("required must be a boolean"),

  body("fields.*.enabled")
    .optional()
    .isBoolean()
    .withMessage("enabled must be a boolean"),

  body("fields.*.options")
    .optional()
    .isArray()
    .withMessage("options must be an array"),

  body("allowedEmbedDomains")
    .optional()
    .isArray()
    .withMessage("allowedEmbedDomains must be an array"),

  body("notifications")
    .optional()
    .isObject()
    .withMessage("notifications must be an object"),

  body("notifications.notifyStaffOnNew")
    .optional()
    .isBoolean()
    .withMessage("notifyStaffOnNew must be a boolean"),

  body("notifications.staffEmails")
    .optional()
    .isArray()
    .withMessage("staffEmails must be an array"),

  body("notifications.sendProspectAck")
    .optional()
    .isBoolean()
    .withMessage("sendProspectAck must be a boolean"),

  body("notifications.ackSubject")
    .optional()
    .isString()
    .withMessage("ackSubject must be a string"),

  body("notifications.ackMessage")
    .optional()
    .isString()
    .withMessage("ackMessage must be a string"),

  body("duplicatePolicy")
    .optional()
    .isObject()
    .withMessage("duplicatePolicy must be an object"),

  body("duplicatePolicy.enabled")
    .optional()
    .isBoolean()
    .withMessage("duplicatePolicy.enabled must be a boolean"),

  body("duplicatePolicy.windowDays")
    .optional()
    .isInt({ min: 1, max: 365 })
    .withMessage("duplicatePolicy.windowDays must be between 1 and 365"),

  body("duplicatePolicy.matchOn")
    .optional()
    .isArray()
    .withMessage("duplicatePolicy.matchOn must be an array"),

  body("duplicatePolicy.matchOn.*")
    .optional()
    .isIn(DUPLICATE_MATCH_OPTIONS)
    .withMessage("matchOn items must be email or phone"),

  body("spamProtection")
    .optional()
    .isObject()
    .withMessage("spamProtection must be an object"),

  body("spamProtection.honeypotEnabled")
    .optional()
    .isBoolean()
    .withMessage("honeypotEnabled must be a boolean"),

  body("spamProtection.captchaEnabled")
    .optional()
    .isBoolean()
    .withMessage("captchaEnabled must be a boolean"),

  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const firstMsg = errors.array()[0]?.msg || "Validation failed";
      return next(
        new AppError(firstMsg, 400, "VALIDATION_ERROR", {
          errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
        })
      );
    }
    next();
  },
];

module.exports = {
  validateEnquiryConfigUpdate,
};
