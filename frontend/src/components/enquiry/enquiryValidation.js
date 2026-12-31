// Mirrors backend/src/constants/enquiryFieldLibrary.js sanitizeText & validators.js validateEmail
const sanitizeText = (str) =>
  typeof str === "string" ? str.replace(/<[^>]*>/g, "").trim() : "";

const EMAIL_REGEX = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

const parseStrictDate = (str) => {
  const trimmed = String(str || "").trim();
  if (!trimmed) return null;
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() + 1 !== month ||
      dt.getUTCDate() !== day
    ) {
      return null;
    }
    return dt;
  }
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt;
};

/**
 * Validates enabled enquiry fields using the same rules as backend enquirySubmission.service.js.
 */
export const validateEnquiryFields = (enabledFields = [], values = {}) => {
  const errors = {};
  for (const field of enabledFields) {
    if (!field || field.enabled === false) continue;
    const rawVal = values[field.key];

    if (field.type === "number") {
      const strNum =
        typeof rawVal === "number"
          ? String(rawVal)
          : sanitizeText(rawVal === undefined || rawVal === null ? "" : String(rawVal));
      if (strNum === "") {
        if (field.required) errors[field.key] = `${field.label} is required`;
        continue;
      }
      const num = Number(strNum);
      if (!Number.isFinite(num)) {
        errors[field.key] = "Please enter a valid number";
        continue;
      }
      if (field.validation?.min !== undefined && num < field.validation.min) {
        errors[field.key] = `Value must be at least ${field.validation.min}`;
        continue;
      }
      if (field.validation?.max !== undefined && num > field.validation.max) {
        errors[field.key] = `Value must be at most ${field.validation.max}`;
        continue;
      }
      continue;
    }

    const cleaned = sanitizeText(
      rawVal === undefined || rawVal === null ? "" : String(rawVal)
    );
    if (cleaned === "") {
      if (field.required) errors[field.key] = `${field.label} is required`;
      continue;
    }

    switch (field.type) {
      case "text":
      case "textarea": {
        const minLen = field.validation?.minLength;
        const maxLen =
          field.validation?.maxLength ??
          (field.type === "textarea" ? 2000 : 500);
        if (minLen !== undefined && cleaned.length < minLen) {
          errors[field.key] = `Must be at least ${minLen} characters`;
        } else if (cleaned.length > maxLen) {
          errors[field.key] = `Must not exceed ${maxLen} characters`;
        }
        break;
      }
      case "email": {
        const lower = cleaned.toLowerCase();
        const maxLen = field.validation?.maxLength ?? 254;
        if (lower.length > maxLen) {
          errors[field.key] = `Must not exceed ${maxLen} characters`;
        } else if (!EMAIL_REGEX.test(lower)) {
          errors[field.key] = "Please enter a valid email address";
        }
        break;
      }
      case "phone": {
        const digits = cleaned.replace(/\D/g, "");
        if (digits.length < 7 || digits.length > 15 || cleaned.length > 25) {
          errors[field.key] = "Phone number must contain 7 to 15 digits";
        }
        break;
      }
      case "dropdown": {
        const validValues = new Set((field.options || []).map((o) => o.value));
        if (!validValues.has(cleaned)) {
          errors[field.key] = "Please select a valid option";
        }
        break;
      }
      case "date": {
        const dt = parseStrictDate(cleaned);
        if (!dt) {
          errors[field.key] = "Please enter a valid date";
          break;
        }
        if (field.key === "dateOfBirth") {
          if (dt.getTime() > Date.now()) {
            errors[field.key] = "Date of birth cannot be in the future";
          } else if (dt.getUTCFullYear() < 1900) {
            errors[field.key] = "Please enter a valid date of birth";
          }
        }
        break;
      }
      default:
        break;
    }
  }
  return errors;
};
