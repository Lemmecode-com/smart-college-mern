const EnquiryFormConfig = require("../models/enquiryFormConfig.model");
const AppError = require("../utils/AppError");
const {
  ENQUIRY_FIELD_LIBRARY,
  ENQUIRY_FIELD_TYPE_REGISTRY,
  getLibraryFieldKeys,
  getDefaultEnabledLibraryFields,
  validateFieldAgainstRegistry,
  sanitizeText,
  generateCustomFieldKey,
} = require("../constants/enquiryFieldLibrary");
const {
  ENQUIRY_FIELD_SOURCES,
  DUPLICATE_MATCH_OPTIONS,
} = require("../constants/enquiry.constants");
const { validateEmail } = require("../utils/validators");
const { v4: uuidv4 } = require("uuid");

const MAX_FIELDS = 30;
const MAX_EMBED_DOMAINS = 10;
const MAX_STAFF_EMAILS = 10;

const checkForDangerousKeys = (obj, path = "") => {
  if (!obj || typeof obj !== "object") return;

  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => checkForDangerousKeys(item, `${path}[${idx}]`));
    return;
  }

  for (const key of Object.keys(obj)) {
    if (key.startsWith("$") || key.includes(".")) {
      throw new AppError(
        `Invalid key "${key}" at ${path || "root"}: keys cannot start with $ or contain .`,
        400,
        "INVALID_KEY"
      );
    }
    checkForDangerousKeys(obj[key], path ? `${path}.${key}` : key);
  }
};

const normalizeAllowedEmbedDomains = (domains) => {
  if (domains === undefined) return undefined;
  if (!Array.isArray(domains)) {
    throw new AppError("allowedEmbedDomains must be an array", 400, "INVALID_EMBED_DOMAINS");
  }

  const seen = new Set();
  const result = [];

  for (const domain of domains) {
    if (typeof domain !== "string") {
      throw new AppError("Each allowedEmbedDomain must be a string", 400, "INVALID_EMBED_DOMAIN");
    }

    const trimmed = domain.trim();
    if (!trimmed) continue;

    if (trimmed.includes("*")) {
      throw new AppError(
        `Wildcards are not allowed in embed domains: ${trimmed}`,
        400,
        "INVALID_EMBED_DOMAIN"
      );
    }

    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new AppError(
        `Invalid domain format: ${trimmed}. Must be a valid URL origin (scheme + host).`,
        400,
        "INVALID_EMBED_DOMAIN"
      );
    }

    if (parsed.pathname !== "/" && parsed.pathname !== "") {
      throw new AppError(
        `Domain "${trimmed}" must not contain a path`,
        400,
        "INVALID_EMBED_DOMAIN"
      );
    }
    if (parsed.search) {
      throw new AppError(
        `Domain "${trimmed}" must not contain query parameters`,
        400,
        "INVALID_EMBED_DOMAIN"
      );
    }
    if (parsed.hash) {
      throw new AppError(
        `Domain "${trimmed}" must not contain a fragment`,
        400,
        "INVALID_EMBED_DOMAIN"
      );
    }

    if (parsed.protocol !== "https:") {
      const isLocalhost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      const isDev = process.env.NODE_ENV !== "production";
      if (parsed.protocol !== "http:" || !isLocalhost || !isDev) {
        throw new AppError(`Domain "${trimmed}" must use HTTPS`, 400, "INVALID_EMBED_DOMAIN");
      }
    }

    const normalized = `${parsed.protocol}//${parsed.hostname}${parsed.port ? ":" + parsed.port : ""}`.toLowerCase();

    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }

  if (result.length > MAX_EMBED_DOMAINS) {
    throw new AppError(
      `Maximum ${MAX_EMBED_DOMAINS} allowed embed domains`,
      400,
      "TOO_MANY_EMBED_DOMAINS"
    );
  }

  return result;
};

const normalizeStaffEmails = (emails) => {
  if (!Array.isArray(emails)) {
    throw new AppError("notifications.staffEmails must be an array", 400, "INVALID_STAFF_EMAILS");
  }

  const seen = new Set();
  const result = [];

  for (const email of emails) {
    if (typeof email !== "string") continue;
    const normalized = email.trim().toLowerCase();
    if (!normalized) continue;

    if (!validateEmail(normalized)) {
      throw new AppError(`Invalid email format: ${email}`, 400, "INVALID_STAFF_EMAIL");
    }

    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }

  if (result.length > MAX_STAFF_EMAILS) {
    throw new AppError(
      `Maximum ${MAX_STAFF_EMAILS} staff emails allowed`,
      400,
      "TOO_MANY_STAFF_EMAILS"
    );
  }

  return result;
};

const buildDefaultFields = () => {
  return getDefaultEnabledLibraryFields().map((libField, index) => ({
    fieldId: uuidv4(),
    key: libField.key,
    source: "LIBRARY",
    type: libField.type,
    label: libField.label,
    placeholder: libField.placeholder,
    required: libField.required,
    enabled: libField.enabled,
    order: index,
    options: [],
    validation: libField.validation || {},
  }));
};

const pickAllowedValidation = (type, validation) => {
  if (!validation || typeof validation !== "object") return {};
  const allowedKeys = ENQUIRY_FIELD_TYPE_REGISTRY[type]?.allowedValidationKeys || [];
  const cleaned = {};
  for (const k of allowedKeys) {
    if (validation[k] !== undefined) {
      cleaned[k] = validation[k];
    }
  }
  return cleaned;
};

const validateAndSanitizeFields = (fields, currentFields = []) => {
  if (!fields || !Array.isArray(fields)) {
    throw new AppError("fields must be an array", 400, "INVALID_FIELDS");
  }

  if (fields.length > MAX_FIELDS) {
    throw new AppError(`Maximum ${MAX_FIELDS} fields allowed`, 400, "TOO_MANY_FIELDS");
  }

  const libraryKeys = new Set(getLibraryFieldKeys());
  const seenKeys = new Set();
  const currentFieldMap = new Map(currentFields.map((f) => [f.fieldId, f]));

  return fields.map((field, index) => {
    if (!field || typeof field !== "object" || Array.isArray(field)) {
      throw new AppError(`Field at index ${index} must be an object`, 400, "INVALID_FIELD");
    }

    checkForDangerousKeys(field, `fields[${index}]`);

    if (!field.type || !ENQUIRY_FIELD_TYPE_REGISTRY[field.type]) {
      throw new AppError(
        `Invalid field type at index ${index}: ${field.type}`,
        400,
        "INVALID_FIELD_TYPE"
      );
    }

    const sanitizedLabel = sanitizeText(field.label);
    if (!sanitizedLabel || sanitizedLabel.length === 0) {
      throw new AppError(
        `Field at index ${index} must have a non-empty label`,
        400,
        "INVALID_FIELD_LABEL"
      );
    }
    if (sanitizedLabel.length > 100) {
      throw new AppError(
        `Field label at index ${index} exceeds 100 characters`,
        400,
        "INVALID_FIELD_LABEL"
      );
    }

    const sanitizedPlaceholder = sanitizeText(field.placeholder || "");
    if (sanitizedPlaceholder.length > 150) {
      throw new AppError(
        `Field placeholder at index ${index} exceeds 150 characters`,
        400,
        "INVALID_PLACEHOLDER"
      );
    }

    const source = field.source || "CUSTOM";
    if (!ENQUIRY_FIELD_SOURCES.includes(source)) {
      throw new AppError(
        `Invalid field source at index ${index}: ${source}`,
        400,
        "INVALID_FIELD_SOURCE"
      );
    }

    // Match existing field only if fieldId exists in current config; otherwise treat as new
    const existingField =
      typeof field.fieldId === "string" && currentFieldMap.has(field.fieldId)
        ? currentFieldMap.get(field.fieldId)
        : null;

    let fieldId;
    let key;

    if (existingField) {
      fieldId = existingField.fieldId;

      if (existingField.source !== source) {
        throw new AppError(
          `Cannot change source of existing field ${fieldId}`,
          400,
          "FIELD_SOURCE_IMMUTABLE"
        );
      }

      if (field.key !== undefined && field.key !== existingField.key) {
        throw new AppError(
          `Cannot change key of existing field ${fieldId} from "${existingField.key}" to "${field.key}"`,
          400,
          "FIELD_KEY_IMMUTABLE"
        );
      }
      key = existingField.key;
    } else {
      fieldId = uuidv4();
      if (source === "LIBRARY") {
        if (!field.key || !libraryKeys.has(field.key)) {
          throw new AppError(
            `Library field at index ${index} must have a valid library key: ${field.key}`,
            400,
            "INVALID_LIBRARY_KEY"
          );
        }
        key = field.key;
      } else {
        // Server-generated unique key from label (slug + short suffix) for new CUSTOM fields
        key = generateCustomFieldKey(sanitizedLabel, seenKeys);
      }
    }

    if (seenKeys.has(key)) {
      throw new AppError(`Duplicate field key: ${key}`, 400, "DUPLICATE_FIELD_KEY");
    }
    seenKeys.add(key);

    let options = [];
    if (field.options !== undefined) {
      if (!Array.isArray(field.options)) {
        throw new AppError(`Field "${key}" options must be an array`, 400, "INVALID_OPTION");
      }
      options = field.options.map((opt, optIdx) => {
        if (!opt || typeof opt !== "object") {
          throw new AppError(
            `Field "${key}" option ${optIdx} must be an object`,
            400,
            "INVALID_OPTION"
          );
        }
        const label = sanitizeText(opt.label || "");
        const value = sanitizeText(opt.value || "");
        return { label, value };
      });
    }

    const registryValidation = validateFieldAgainstRegistry({
      type: field.type,
      options,
      validation: field.validation,
    });
    if (!registryValidation.valid) {
      throw new AppError(
        `Field "${key}" (index ${index}): ${registryValidation.error}`,
        400,
        "INVALID_FIELD_CONFIG"
      );
    }

    return {
      fieldId,
      key,
      source,
      type: field.type,
      label: sanitizedLabel,
      placeholder: sanitizedPlaceholder || undefined,
      required: Boolean(field.required),
      enabled: field.enabled !== false,
      order: index,
      options: field.type === "dropdown" ? options : [],
      validation: pickAllowedValidation(field.type, field.validation),
    };
  });
};

const buildConfigAuditDiff = (oldConfig, newConfig) => {
  const oldValues = { settings: {} };
  const newValues = {
    settings: {},
    fieldsAdded: [],
    fieldsRemoved: [],
    fieldsChanged: [],
  };

  const settingsToCompare = [
    "title",
    "description",
    "isEnabled",
    "allowedEmbedDomains",
    "notifications",
    "duplicatePolicy",
    "spamProtection",
  ];

  for (const setting of settingsToCompare) {
    const oldVal = oldConfig?.[setting];
    const newVal = newConfig?.[setting];
    if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
      oldValues.settings[setting] = oldVal;
      newValues.settings[setting] = newVal;
    }
  }

  const oldFields = new Map((oldConfig?.fields || []).map((f) => [f.fieldId, f]));
  const newFields = new Map((newConfig?.fields || []).map((f) => [f.fieldId, f]));

  for (const [fieldId, field] of newFields) {
    if (!oldFields.has(fieldId)) {
      newValues.fieldsAdded.push({ fieldId, key: field.key, label: field.label });
    } else {
      const oldField = oldFields.get(fieldId);
      const changedProps = [];
      for (const prop of [
        "type",
        "label",
        "placeholder",
        "required",
        "enabled",
        "order",
        "options",
        "validation",
      ]) {
        if (JSON.stringify(oldField[prop]) !== JSON.stringify(field[prop])) {
          changedProps.push(prop);
        }
      }
      if (changedProps.length > 0) {
        newValues.fieldsChanged.push({ fieldId, key: field.key, changed: changedProps });
      }
    }
  }

  for (const [fieldId, field] of oldFields) {
    if (!newFields.has(fieldId)) {
      newValues.fieldsRemoved.push({ fieldId, key: field.key, label: field.label });
    }
  }

  return { oldValues, newValues };
};

// ==================== SERVICE METHODS ====================

const getOrCreateConfig = async (college_id, collegeCode) => {
  let config = await EnquiryFormConfig.findOne({ college_id }).lean();
  if (config) {
    return config;
  }

  const defaultFields = buildDefaultFields();

  try {
    config = await EnquiryFormConfig.findOneAndUpdate(
      { college_id },
      {
        $setOnInsert: {
          college_id,
          collegeCode: collegeCode ? String(collegeCode).trim().toLowerCase() : undefined,
          isEnabled: false,
          isPublished: false,
          version: 1,
          title: "Enquiry Form",
          description: "",
          fields: defaultFields,
          allowedEmbedDomains: [],
          notifications: {
            notifyStaffOnNew: true,
            staffEmails: [],
            notifyUserIds: [],
            sendProspectAck: false,
            ackSubject: "",
            ackMessage: "",
          },
          duplicatePolicy: {
            enabled: true,
            windowDays: 7,
            matchOn: ["email", "phone"],
          },
          spamProtection: {
            honeypotEnabled: true,
            captchaEnabled: false,
          },
          updatedBy: null,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    return config;
  } catch (error) {
    if (error.code === 11000) {
      return await EnquiryFormConfig.findOne({ college_id }).lean();
    }
    throw error;
  }
};

const getPreviewConfig = async (college_id, collegeCode) => {
  return await getOrCreateConfig(college_id, collegeCode);
};

const updateConfig = async (college_id, payload, userId, collegeCode) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new AppError("Invalid config payload", 400, "INVALID_PAYLOAD");
  }

  checkForDangerousKeys(payload);

  const currentConfig = await getOrCreateConfig(college_id, collegeCode);

  const updateData = {
    updatedBy: userId,
  };

  if (payload.fields !== undefined) {
    updateData.fields = validateAndSanitizeFields(payload.fields, currentConfig.fields || []);
  }

  if (payload.title !== undefined) {
    if (typeof payload.title !== "string") {
      throw new AppError("Title must be a string", 400, "INVALID_TITLE");
    }
    const title = sanitizeText(payload.title);
    if (!title || title.length > 120) {
      throw new AppError("Title must be 1-120 characters", 400, "INVALID_TITLE");
    }
    updateData.title = title;
  }

  if (payload.description !== undefined) {
    if (typeof payload.description !== "string") {
      throw new AppError("Description must be a string", 400, "INVALID_DESCRIPTION");
    }
    const desc = sanitizeText(payload.description);
    if (desc.length > 1000) {
      throw new AppError("Description exceeds 1000 characters", 400, "INVALID_DESCRIPTION");
    }
    updateData.description = desc;
  }

  if (payload.isEnabled !== undefined) {
    updateData.isEnabled = Boolean(payload.isEnabled);
  }

  if (payload.allowedEmbedDomains !== undefined) {
    updateData.allowedEmbedDomains = normalizeAllowedEmbedDomains(payload.allowedEmbedDomains);
  }

  if (payload.notifications !== undefined) {
    const prev = currentConfig.notifications || {};
    const notif = payload.notifications;
    updateData.notifications = {
      notifyStaffOnNew:
        notif.notifyStaffOnNew !== undefined
          ? Boolean(notif.notifyStaffOnNew)
          : prev.notifyStaffOnNew !== false,
      staffEmails:
        notif.staffEmails !== undefined
          ? normalizeStaffEmails(notif.staffEmails)
          : prev.staffEmails || [],
      notifyUserIds: prev.notifyUserIds || [],
      sendProspectAck:
        notif.sendProspectAck !== undefined
          ? Boolean(notif.sendProspectAck)
          : Boolean(prev.sendProspectAck),
      ackSubject:
        notif.ackSubject !== undefined
          ? sanitizeText(notif.ackSubject).substring(0, 200)
          : prev.ackSubject || "",
      ackMessage:
        notif.ackMessage !== undefined
          ? sanitizeText(notif.ackMessage).substring(0, 1000)
          : prev.ackMessage || "",
    };
  }

  if (payload.duplicatePolicy !== undefined) {
    const prev = currentConfig.duplicatePolicy || {};
    const dp = payload.duplicatePolicy;
    const windowDays =
      dp.windowDays !== undefined ? Number(dp.windowDays) : (prev.windowDays ?? 7);
    if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > 365) {
      throw new AppError(
        "duplicatePolicy.windowDays must be an integer between 1 and 365",
        400,
        "INVALID_WINDOW_DAYS"
      );
    }
    const matchOn =
      dp.matchOn !== undefined ? dp.matchOn : (prev.matchOn || ["email", "phone"]);
    if (
      !Array.isArray(matchOn) ||
      matchOn.length === 0 ||
      !matchOn.every((m) => DUPLICATE_MATCH_OPTIONS.includes(m))
    ) {
      throw new AppError(
        'duplicatePolicy.matchOn must contain only "email" and/or "phone"',
        400,
        "INVALID_MATCH_ON"
      );
    }
    updateData.duplicatePolicy = {
      enabled: dp.enabled !== undefined ? Boolean(dp.enabled) : prev.enabled !== false,
      windowDays,
      matchOn: [...new Set(matchOn)],
    };
  }

  if (payload.spamProtection !== undefined) {
    const prev = currentConfig.spamProtection || {};
    const sp = payload.spamProtection;
    updateData.spamProtection = {
      honeypotEnabled:
        sp.honeypotEnabled !== undefined
          ? Boolean(sp.honeypotEnabled)
          : prev.honeypotEnabled !== false,
      captchaEnabled:
        sp.captchaEnabled !== undefined
          ? Boolean(sp.captchaEnabled)
          : Boolean(prev.captchaEnabled),
    };
  }

  const updatedConfig = await EnquiryFormConfig.findOneAndUpdate(
    { college_id },
    { $set: updateData },
    { new: true, runValidators: true }
  ).lean();

  const { oldValues, newValues } = buildConfigAuditDiff(currentConfig, updatedConfig);

  return { config: updatedConfig, oldValues, newValues };
};

const publishConfig = async (college_id, userId, collegeCode) => {
  const config = await getOrCreateConfig(college_id, collegeCode);

  const enabledFields = (config.fields || []).filter((f) => f.enabled);
  if (enabledFields.length === 0) {
    throw new AppError(
      "Cannot publish: at least one enabled field is required",
      400,
      "ENQUIRY_CONFIG_INVALID",
      { reason: "NO_ENABLED_FIELDS" }
    );
  }

  const hasEmailOrPhone = enabledFields.some(
    (f) => f.key === "email" || f.key === "phone"
  );
  if (!hasEmailOrPhone) {
    throw new AppError(
      "Cannot publish: at least one of email or phone must be enabled",
      400,
      "ENQUIRY_CONFIG_INVALID",
      { reason: "NO_EMAIL_OR_PHONE" }
    );
  }

  for (const field of enabledFields) {
    if (field.type === "dropdown" && (!field.options || field.options.length === 0)) {
      throw new AppError(
        `Cannot publish: dropdown field "${field.label}" has no options`,
        400,
        "ENQUIRY_CONFIG_INVALID",
        { reason: "DROPDOWN_NO_OPTIONS", fieldKey: field.key }
      );
    }
  }

  const updatedConfig = await EnquiryFormConfig.findOneAndUpdate(
    { college_id },
    {
      $set: {
        isPublished: true,
        publishedAt: new Date(),
        updatedBy: userId,
      },
      $inc: { version: 1 },
    },
    { new: true, runValidators: true }
  ).lean();

  return updatedConfig;
};

const unpublishConfig = async (college_id, userId, collegeCode) => {
  await getOrCreateConfig(college_id, collegeCode);

  const updatedConfig = await EnquiryFormConfig.findOneAndUpdate(
    { college_id },
    {
      $set: {
        isPublished: false,
        updatedBy: userId,
      },
    },
    { new: true, runValidators: true }
  ).lean();

  return updatedConfig;
};

const getFieldLibrary = () => {
  return {
    library: ENQUIRY_FIELD_LIBRARY,
    types: ENQUIRY_FIELD_TYPE_REGISTRY,
  };
};

module.exports = {
  getOrCreateConfig,
  getPreviewConfig,
  updateConfig,
  publishConfig,
  unpublishConfig,
  getFieldLibrary,
  validateAndSanitizeFields,
  normalizeAllowedEmbedDomains,
  normalizeStaffEmails,
  buildConfigAuditDiff,
};
