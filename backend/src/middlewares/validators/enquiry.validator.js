const mongoose = require("mongoose");
const { query, body, param, validationResult } = require("express-validator");
const AppError = require("../../utils/AppError");
const {
  ENQUIRY_STATUSES,
  ENQUIRY_CHANNELS,
} = require("../../constants/enquiry.constants");

const handleValidation = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return next(
      new AppError(
        errors.array()[0]?.msg || "Validation failed",
        400,
        "VALIDATION_ERROR",
        {
          errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
        }
      )
    );
  }
  next();
};

const SORT_FIELDS = ["createdAt", "fullName", "enquiryNumber", "status", "nextFollowUpDate"];
const isValidSort = (value) => {
  if (typeof value !== "string") return false;
  const m = value.match(/^(-?)([A-Za-z]+)(?::(asc|desc))?$/i);
  if (!m) return false;
  return SORT_FIELDS.includes(m[2]);
};

const validateListEnquiries = [
  query("page").optional().isInt({ min: 1 }).withMessage("page must be a positive integer"),
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("limit must be between 1 and 100"),
  query("q").optional().isString().withMessage("q must be a string").isLength({ max: 100 }).withMessage("q must not exceed 100 characters"),
  query("status").optional().isIn(ENQUIRY_STATUSES).withMessage("Invalid status filter"),
  query("source").optional().isIn(ENQUIRY_CHANNELS).withMessage("Invalid source filter"),
  query("channel").optional().isIn(ENQUIRY_CHANNELS).withMessage("Invalid channel filter"),
  query("sourceChannel").optional().isIn(ENQUIRY_CHANNELS).withMessage("Invalid source channel filter"),
  query("assignedTo")
    .optional()
    .custom((v) => v === "unassigned" || v === "null" || mongoose.Types.ObjectId.isValid(v))
    .withMessage("assignedTo must be a valid id"),
  query("dateFrom").optional().isISO8601().withMessage("dateFrom must be a valid date"),
  query("dateTo").optional().isISO8601().withMessage("dateTo must be a valid date"),
  query("followUpDue").optional().isIn(["true", "false"]).withMessage("followUpDue must be true or false"),
  query("isDuplicate").optional().isIn(["true", "false"]).withMessage("isDuplicate must be true or false"),
  query("sort").optional().custom(isValidSort).withMessage("Invalid sort"),
  handleValidation,
];

const validateEnquiryId = [
  param("id").isMongoId().withMessage("Invalid enquiry id"),
  handleValidation,
];

const validateStatusUpdate = [
  body("status").notEmpty().withMessage("status is required").isIn(ENQUIRY_STATUSES).withMessage("Invalid status"),
  handleValidation,
];

const ASSIGN_KEYS = ["assignedTo", "assignee", "assigneeId", "assignedToId"];
const validateAssignEnquiry = (req, res, next) => {
  const b = req.body || {};
  const key = ASSIGN_KEYS.find((k) => Object.prototype.hasOwnProperty.call(b, k));
  if (!key) {
    return next(new AppError("assignedTo is required", 400, "VALIDATION_ERROR"));
  }
  const v = b[key];
  if (v !== null && !mongoose.Types.ObjectId.isValid(v)) {
    return next(new AppError("assignedTo must be a valid id or null", 400, "VALIDATION_ERROR"));
  }
  next();
};

const isPastDay = (date) => {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return false;
  const day = (x) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  return day(d) < day(new Date());
};

const validateFollowUpDateValue = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" && !(value instanceof Date)) {
    throw new AppError("Invalid follow-up date", 400, "VALIDATION_ERROR");
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new AppError("Invalid follow-up date", 400, "VALIDATION_ERROR");
  }
  if (isPastDay(d)) {
    throw new AppError("Follow-up date must be today or in the future", 400, "VALIDATION_ERROR");
  }
  return d;
};

const validateFollowUpUpdate = (req, res, next) => {
  const b = req.body || {};
  const has = ["nextFollowUpDate", "followUpDate"].some((k) =>
    Object.prototype.hasOwnProperty.call(b, k)
  );
  if (!has) {
    return next(new AppError("nextFollowUpDate is required", 400, "VALIDATION_ERROR"));
  }
  try {
    const v = b.nextFollowUpDate !== undefined ? b.nextFollowUpDate : b.followUpDate;
    validateFollowUpDateValue(v);
  } catch (e) {
    return next(e);
  }
  next();
};

const stripHtml = (s) =>
  String(s).replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").trim();

const validateEnquiryNote = (req, res, next) => {
  const b = req.body || {};
  const raw = b.note !== undefined ? b.note : b.content !== undefined ? b.content : b.text;
  if (typeof raw !== "string" || stripHtml(raw).length < 1 || stripHtml(raw).length > 2000) {
    return next(
      new AppError("note must be between 1 and 2000 characters", 400, "VALIDATION_ERROR")
    );
  }
  if (b.followUpDate !== undefined && b.followUpDate !== null) {
    try {
      validateFollowUpDateValue(b.followUpDate);
    } catch (e) {
      return next(e);
    }
  }
  if (b.nextFollowUpDate !== undefined && b.nextFollowUpDate !== null) {
    try {
      validateFollowUpDateValue(b.nextFollowUpDate);
    } catch (e) {
      return next(e);
    }
  }
  next();
};

module.exports = {
  validateListEnquiries,
  validateEnquiryId,
  validateStatusUpdate,
  validateAssignEnquiry,
  validateFollowUpUpdate,
  validateEnquiryNote,
};
