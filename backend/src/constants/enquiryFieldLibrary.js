const crypto = require("crypto");

/**
 * Enquiry Field Library & Type Registry
 *
 * LIBRARY fields: Pre-defined fields with fixed canonical keys.
 * CUSTOM fields: User-created fields with server-generated keys (slug + short suffix).
 *
 * Type Registry: Defines allowed validation keys per type and whether options are required,
 * allowing new field types to be added later without database schema migrations.
 */

const ENQUIRY_FIELD_LIBRARY = [
  {
    key: "fullName",
    type: "text",
    label: "Full Name",
    placeholder: "Enter your full name",
    required: true,
    enabled: true,
    order: 1,
    validation: {
      minLength: 2,
      maxLength: 100,
    },
  },
  {
    key: "email",
    type: "email",
    label: "Email Address",
    placeholder: "Enter your email address",
    required: true,
    enabled: true,
    order: 2,
    validation: {
      maxLength: 254,
    },
  },
  {
    key: "phone",
    type: "phone",
    label: "Phone Number",
    placeholder: "Enter your phone number",
    required: true,
    enabled: true,
    order: 3,
    validation: {
      minLength: 10,
      maxLength: 15,
    },
  },
  {
    key: "message",
    type: "textarea",
    label: "Message",
    placeholder: "Enter your message",
    required: false,
    enabled: true,
    order: 4,
    validation: {
      maxLength: 1000,
    },
  },
  {
    key: "department",
    type: "department",
    label: "Department",
    placeholder: "Select department",
    required: false,
    enabled: true,
    order: 5,
    validation: {},
  },
  {
    key: "course",
    type: "course",
    label: "Course Interested In",
    placeholder: "Select course",
    required: false,
    enabled: true,
    order: 6,
    validation: {},
  },
  {
    key: "city",
    type: "text",
    label: "City",
    placeholder: "Enter your city",
    required: false,
    enabled: true,
    order: 7,
    validation: {
      maxLength: 100,
    },
  },
  {
    key: "state",
    type: "text",
    label: "State",
    placeholder: "Enter your state",
    required: false,
    enabled: true,
    order: 8,
    validation: {
      maxLength: 100,
    },
  },
  {
    key: "dateOfBirth",
    type: "date",
    label: "Date of Birth",
    placeholder: "Select your date of birth",
    required: false,
    enabled: true,
    order: 9,
    validation: {},
  },
  {
    key: "qualification",
    type: "text",
    label: "Qualification",
    placeholder: "Enter your qualification",
    required: false,
    enabled: true,
    order: 10,
    validation: {
      maxLength: 200,
    },
  },
];

const ENQUIRY_FIELD_TYPE_REGISTRY = {
  text: {
    allowedValidationKeys: ["minLength", "maxLength", "pattern"],
    requiresOptions: false,
    description: "Single-line text input",
  },
  number: {
    allowedValidationKeys: ["min", "max"],
    requiresOptions: false,
    description: "Numeric input",
  },
  email: {
    allowedValidationKeys: ["maxLength"],
    requiresOptions: false,
    description: "Email address input",
  },
  phone: {
    allowedValidationKeys: ["minLength", "maxLength", "pattern"],
    requiresOptions: false,
    description: "Phone number input",
  },
  textarea: {
    allowedValidationKeys: ["minLength", "maxLength"],
    requiresOptions: false,
    description: "Multi-line text input",
  },
  dropdown: {
    allowedValidationKeys: [],
    requiresOptions: true,
    description: "Dropdown select with options",
  },
  date: {
    allowedValidationKeys: [],
    requiresOptions: false,
    description: "Date picker",
  },
  department: {
    allowedValidationKeys: [],
    requiresOptions: false,
    description: "Department selector (populated from college departments)",
  },
  course: {
    allowedValidationKeys: [],
    requiresOptions: false,
    description: "Course selector (populated from college courses)",
  },
};

const getLibraryField = (key) => {
  return ENQUIRY_FIELD_LIBRARY.find((f) => f.key === key) || null;
};

const getLibraryFieldKeys = () => {
  return ENQUIRY_FIELD_LIBRARY.map((f) => f.key);
};

// Default enabled library fields on initial draft config: Full Name, Email, Phone, Course
const getDefaultEnabledLibraryFields = () => {
  return ENQUIRY_FIELD_LIBRARY.filter((f) =>
    ["fullName", "email", "phone", "course"].includes(f.key)
  );
};

const sanitizeText = (str) => {
  if (typeof str !== "string") return "";
  return str.replace(/<[^>]*>/g, "").trim();
};

const validateFieldAgainstRegistry = (field) => {
  const registry = ENQUIRY_FIELD_TYPE_REGISTRY[field.type];
  if (!registry) {
    return { valid: false, error: `Unknown field type: ${field.type}` };
  }

  if (registry.requiresOptions) {
    if (!field.options || !Array.isArray(field.options) || field.options.length === 0) {
      return { valid: false, error: `Field type "${field.type}" requires at least one option` };
    }
    if (field.options.length > 50) {
      return { valid: false, error: `Field type "${field.type}" cannot have more than 50 options` };
    }
    const seen = new Set();
    for (const opt of field.options) {
      const label = sanitizeText(opt?.label || "");
      const value = sanitizeText(opt?.value || "");
      if (!label || !value) {
        return { valid: false, error: "Each option must have a non-empty label and value" };
      }
      const pairKey = `${label.toLowerCase()}|${value.toLowerCase()}`;
      if (seen.has(pairKey)) {
        return { valid: false, error: "Duplicate option label/value pair" };
      }
      seen.add(pairKey);
    }
  } else if (field.options && Array.isArray(field.options) && field.options.length > 0) {
    return { valid: false, error: `Field type "${field.type}" does not support options` };
  }

  if (field.validation && typeof field.validation === "object") {
    const allowedKeys = registry.allowedValidationKeys;
    for (const key of Object.keys(field.validation)) {
      if (!allowedKeys.includes(key)) {
        return {
          valid: false,
          error: `Validation key "${key}" not allowed for field type "${field.type}"`,
        };
      }
    }

    // Custom regex patterns are intentionally disallowed in v1 to eliminate ReDoS /
    // catastrophic backtracking risks on public unauthenticated form submissions.
    if (field.validation.pattern !== undefined) {
      return { valid: false, error: "Custom regex patterns are not supported in v1" };
    }

    if (field.validation.minLength !== undefined) {
      const val = field.validation.minLength;
      if (!Number.isInteger(val) || val < 0 || val > 5000) {
        return { valid: false, error: "minLength must be an integer between 0 and 5000" };
      }
    }
    if (field.validation.maxLength !== undefined) {
      const val = field.validation.maxLength;
      if (!Number.isInteger(val) || val < 1 || val > 5000) {
        return { valid: false, error: "maxLength must be an integer between 1 and 5000" };
      }
    }
    if (
      field.validation.minLength !== undefined &&
      field.validation.maxLength !== undefined &&
      field.validation.minLength > field.validation.maxLength
    ) {
      return { valid: false, error: "minLength cannot exceed maxLength" };
    }

    if (field.validation.min !== undefined) {
      if (typeof field.validation.min !== "number" || !Number.isFinite(field.validation.min)) {
        return { valid: false, error: "min must be a finite number" };
      }
    }
    if (field.validation.max !== undefined) {
      if (typeof field.validation.max !== "number" || !Number.isFinite(field.validation.max)) {
        return { valid: false, error: "max must be a finite number" };
      }
    }
    if (
      field.validation.min !== undefined &&
      field.validation.max !== undefined &&
      field.validation.min > field.validation.max
    ) {
      return { valid: false, error: "min cannot exceed max" };
    }
  }

  return { valid: true };
};

/**
 * Generate a unique server-owned custom field key from label (slug + short suffix)
 * so deleting and re-creating fields with the same label never collides with historical snapshots.
 */
const generateCustomFieldKey = (label, existingKeys = new Set()) => {
  const base = sanitizeText(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .substring(0, 40) || "custom";

  const safeBase = /^[a-z]/.test(base) ? base : `f_${base}`;

  let candidate;
  do {
    const suffix = crypto.randomBytes(2).toString("hex");
    candidate = `${safeBase}_${suffix}`;
  } while (existingKeys.has(candidate));

  return candidate;
};

module.exports = {
  ENQUIRY_FIELD_LIBRARY,
  ENQUIRY_FIELD_TYPE_REGISTRY,
  getLibraryField,
  getLibraryFieldKeys,
  getDefaultEnabledLibraryFields,
  validateFieldAgainstRegistry,
  sanitizeText,
  generateCustomFieldKey,
};
